"""Hybrid RAG over HR/IT policy markdown files using pgvector + Postgres FTS + RRF.

Embeddings run 100% locally via sentence-transformers (`BAAI/bge-small-en-v1.5`, 384-dim)
so indexing and retrieval incur $0 API cost and zero rate limits.
"""

from __future__ import annotations

import logging
import math
import re
import threading
from pathlib import Path
from typing import Any

import httpx
import psycopg
from psycopg.rows import dict_row

from app.config import get_settings

logger = logging.getLogger("hr_agent.rag")

_BGE_QUERY_PREFIX = "Represent this sentence for searching relevant passages: "
_MODEL_LOCK = threading.Lock()
_EMBED_MODEL: Any = None


def get_embedder() -> Any:
    global _EMBED_MODEL
    if _EMBED_MODEL is not None:
        return _EMBED_MODEL
    with _MODEL_LOCK:
        if _EMBED_MODEL is None:
            # Lazy import so lite deploys (EMBEDDING_PROVIDER=gemini) don't need torch/sentence-transformers
            from sentence_transformers import SentenceTransformer

            model_name = get_settings().embedding_model
            logger.info("Loading local embedding model: %s", model_name)
            _EMBED_MODEL = SentenceTransformer(model_name)
    return _EMBED_MODEL


def _l2_normalize(vec: list[float]) -> list[float]:
    norm = math.sqrt(sum(x * x for x in vec))
    if norm == 0.0:
        return vec
    return [x / norm for x in vec]


def _embed_with_gemini(texts: list[str], task_type: str) -> list[list[float]]:
    settings = get_settings()
    if not settings.gemini_api_key or "your_" in settings.gemini_api_key:
        raise RuntimeError(
            "GEMINI_API_KEY is required when EMBEDDING_PROVIDER=gemini."
        )

    model = settings.gemini_embedding_model.strip()
    dim = settings.gemini_embedding_dim
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:batchEmbedContents?key={settings.gemini_api_key}"

    results: list[list[float]] = []
    batch_size = 20
    with httpx.Client(timeout=30.0) as client:
        for i in range(0, len(texts), batch_size):
            batch = texts[i : i + batch_size]
            payload = {
                "requests": [
                    {
                        "model": f"models/{model}",
                        "content": {"parts": [{"text": t}]},
                        "taskType": task_type,
                        "outputDimensionality": dim,
                    }
                    for t in batch
                ]
            }
            resp = client.post(url, json=payload)
            resp.raise_for_status()
            data = resp.json()
            for emb in data.get("embeddings", []):
                results.append(_l2_normalize([float(v) for v in emb.get("values", [])]))

    if len(results) != len(texts):
        raise RuntimeError(f"Gemini returned {len(results)} embeddings for {len(texts)} inputs.")
    return results


def _embed_documents(texts: list[str]) -> list[list[float]]:
    if get_settings().embedding_provider.lower() == "gemini":
        return _embed_with_gemini(texts, task_type="RETRIEVAL_DOCUMENT")
    vecs = get_embedder().encode(texts, normalize_embeddings=True, show_progress_bar=False)
    return [v.tolist() for v in vecs]


def _embed_query(query: str) -> list[float]:
    if get_settings().embedding_provider.lower() == "gemini":
        return _embed_with_gemini([query.strip()], task_type="RETRIEVAL_QUERY")[0]
    vec = get_embedder().encode(
        [_BGE_QUERY_PREFIX + query.strip()],
        normalize_embeddings=True,
        show_progress_bar=False,
    )[0]
    return vec.tolist()


def _vec_literal(vec: list[float]) -> str:
    return "[" + ",".join(f"{float(x):.6f}" for x in vec) + "]"


def _chunk_markdown(path: Path, max_chars: int = 1100) -> list[dict[str, Any]]:
    text = path.read_text(encoding="utf-8").strip()
    lines = text.splitlines()

    doc_title = path.stem.replace("_", " ").title()
    for line in lines:
        if line.startswith("# "):
            doc_title = line[2:].strip()
            break

    # Split into ## sections while keeping titles intact
    sections: list[tuple[str, str]] = []
    current_heading = "Overview"
    buf: list[str] = []

    for line in lines:
        if line.startswith("# "):
            continue
        if line.startswith("## "):
            body = "\n".join(buf).strip()
            if body:
                sections.append((current_heading, body))
            current_heading = line[3:].strip()
            buf = []
        else:
            buf.append(line)

    tail = "\n".join(buf).strip()
    if tail:
        sections.append((current_heading, tail))

    chunks: list[dict[str, Any]] = []
    idx = 0
    for section_title, body in sections:
        if len(body) <= max_chars:
            chunks.append(
                {
                    "source_file": path.name,
                    "doc_title": doc_title,
                    "section_title": section_title,
                    "chunk_index": idx,
                    "content": body,
                }
            )
            idx += 1
        else:
            # Paragraph-level sliding split for very long sections
            paragraphs = [p.strip() for p in re.split(r"\n\s*\n", body) if p.strip()]
            current_piece = ""
            for p in paragraphs:
                if len(current_piece) + len(p) + 2 <= max_chars:
                    current_piece = f"{current_piece}\n\n{p}".strip()
                else:
                    if current_piece:
                        chunks.append(
                            {
                                "source_file": path.name,
                                "doc_title": doc_title,
                                "section_title": section_title,
                                "chunk_index": idx,
                                "content": current_piece,
                            }
                        )
                        idx += 1
                    current_piece = p
            if current_piece:
                chunks.append(
                    {
                        "source_file": path.name,
                        "doc_title": doc_title,
                        "section_title": section_title,
                        "chunk_index": idx,
                        "content": current_piece,
                    }
                )
                idx += 1

    return chunks


def index_policies(force: bool = False) -> dict[str, Any]:
    """Parse markdown policy docs, embed locally, and upsert into pgvector."""
    settings = get_settings()
    policies_path = Path(settings.policies_dir)
    if not policies_path.exists():
        logger.warning("Policies directory not found: %s", policies_path)
        return {"indexed_docs": 0, "indexed_chunks": 0, "skipped": True}

    md_files = sorted(policies_path.glob("*.md"))
    if not md_files:
        return {"indexed_docs": 0, "indexed_chunks": 0, "skipped": True}

    with psycopg.connect(settings.db_dsn) as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT COUNT(*) FROM policy_chunks")
            existing_count = cur.fetchone()[0]
            if existing_count > 0 and not force:
                logger.info("policy_chunks already populated (%s rows); skipping startup reindex.", existing_count)
                return {"indexed_docs": len(md_files), "indexed_chunks": existing_count, "skipped": True}

    all_chunks: list[dict[str, Any]] = []
    for path in md_files:
        all_chunks.extend(_chunk_markdown(path))

    if not all_chunks:
        return {"indexed_docs": len(md_files), "indexed_chunks": 0, "skipped": False}

    texts = [
        f"{c['doc_title']} — {c['section_title']}\n{c['content']}"
        for c in all_chunks
    ]
    embeddings = _embed_documents(texts)

    with psycopg.connect(settings.db_dsn) as conn:
        with conn.cursor() as cur:
            if force:
                cur.execute("DELETE FROM policy_chunks")
            for chunk, vec in zip(all_chunks, embeddings):
                cur.execute(
                    """
                    INSERT INTO policy_chunks (
                        source_file, doc_title, section_title, chunk_index, content, embedding, updated_at
                    )
                    VALUES (%s, %s, %s, %s, %s, %s::vector, NOW())
                    ON CONFLICT (source_file, chunk_index) DO UPDATE SET
                        doc_title = EXCLUDED.doc_title,
                        section_title = EXCLUDED.section_title,
                        content = EXCLUDED.content,
                        embedding = EXCLUDED.embedding,
                        updated_at = NOW()
                    """,
                    (
                        chunk["source_file"],
                        chunk["doc_title"],
                        chunk["section_title"],
                        chunk["chunk_index"],
                        chunk["content"],
                        _vec_literal(vec),
                    ),
                )
        conn.commit()

    logger.info("Indexed %d chunks from %d policy docs into pgvector.", len(all_chunks), len(md_files))
    return {"indexed_docs": len(md_files), "indexed_chunks": len(all_chunks), "skipped": False}


def search_policies(query: str, top_k: int | None = None) -> dict[str, Any]:
    """Hybrid search: pgvector cosine similarity + Postgres FTS combined via RRF."""
    settings = get_settings()
    k = top_k or settings.rag_top_k
    candidate_k = max(k * 2, 10)

    vec_str = _vec_literal(_embed_query(query))

    with psycopg.connect(settings.db_dsn, row_factory=dict_row) as conn:
        with conn.cursor() as cur:
            # Dense vector retrieval
            cur.execute(
                """
                SELECT id, source_file, doc_title, section_title, chunk_index, content,
                       (1 - (embedding <=> %s::vector)) AS vector_score
                FROM policy_chunks
                ORDER BY embedding <=> %s::vector
                LIMIT %s
                """,
                (vec_str, vec_str, candidate_k),
            )
            vec_rows = cur.fetchall()

            # Sparse full-text search
            cur.execute(
                """
                SELECT id, source_file, doc_title, section_title, chunk_index, content,
                       ts_rank_cd(content_tsv, websearch_to_tsquery('english', %s)) AS fts_score
                FROM policy_chunks
                WHERE content_tsv @@ websearch_to_tsquery('english', %s)
                ORDER BY fts_score DESC
                LIMIT %s
                """,
                (query, query, candidate_k),
            )
            fts_rows = cur.fetchall()

    # Reciprocal Rank Fusion (RRF, k=60)
    rrf_k = 60
    merged: dict[int, dict[str, Any]] = {}

    for rank, row in enumerate(vec_rows, start=1):
        cid = int(row["id"])
        entry = merged.setdefault(
            cid,
            {
                "id": cid,
                "source_file": row["source_file"],
                "doc_title": row["doc_title"],
                "section_title": row["section_title"],
                "chunk_index": row["chunk_index"],
                "content": row["content"],
                "vector_score": 0.0,
                "fts_score": 0.0,
                "rrf_score": 0.0,
            },
        )
        entry["vector_score"] = round(float(row["vector_score"]), 4)
        entry["rrf_score"] += 1.0 / (rrf_k + rank)

    for rank, row in enumerate(fts_rows, start=1):
        cid = int(row["id"])
        entry = merged.setdefault(
            cid,
            {
                "id": cid,
                "source_file": row["source_file"],
                "doc_title": row["doc_title"],
                "section_title": row["section_title"],
                "chunk_index": row["chunk_index"],
                "content": row["content"],
                "vector_score": 0.0,
                "fts_score": 0.0,
                "rrf_score": 0.0,
            },
        )
        entry["fts_score"] = round(float(row["fts_score"]), 4)
        entry["rrf_score"] += 1.0 / (rrf_k + rank)

    ranked = sorted(merged.values(), key=lambda x: x["rrf_score"], reverse=True)[:k]
    for item in ranked:
        item["rrf_score"] = round(item["rrf_score"], 5)

    max_vec = max((r["vector_score"] for r in ranked), default=0.0)
    max_fts = max((r["fts_score"] for r in ranked), default=0.0)

    return {
        "chunks": ranked,
        "max_vector_score": round(max_vec, 4),
        "max_fts_score": round(max_fts, 4),
        "low_confidence": (max_vec < settings.rag_min_vector_score and max_fts == 0.0),
    }


def list_policy_docs() -> list[dict[str, Any]]:
    settings = get_settings()
    with psycopg.connect(settings.db_dsn, row_factory=dict_row) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT source_file, doc_title, COUNT(*) AS chunk_count, MAX(updated_at) AS updated_at
                FROM policy_chunks
                GROUP BY source_file, doc_title
                ORDER BY source_file ASC
                """
            )
            rows = cur.fetchall()
    return [
        {
            "source_file": r["source_file"],
            "doc_title": r["doc_title"],
            "chunk_count": int(r["chunk_count"]),
            "updated_at": r["updated_at"].isoformat() if r["updated_at"] else None,
        }
        for r in rows
    ]
