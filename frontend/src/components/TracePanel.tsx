import {
  Activity,
  Cpu,
  Database,
  EyeOff,
  Filter,
  ShieldAlert,
  ShieldCheck,
  Wrench,
} from 'lucide-react';
import type { GuardrailTrace } from '../types';

interface TracePanelProps {
  trace: GuardrailTrace | null;
}

export function TracePanel({ trace }: TracePanelProps) {
  if (!trace) {
    return (
      <div className="h-full flex flex-col items-center justify-center text-center px-6 py-10 text-slate-500">
        <Activity className="w-8 h-8 mb-3 text-slate-600" />
        <p className="text-sm font-medium text-slate-300">Live Guardrail Inspector</p>
        <p className="text-xs text-slate-500 mt-1 max-w-xs leading-relaxed">
          Send a text or voice query to inspect every LangGraph node: Prompt Guard 2 score,
          HR/IT scope routing, hybrid RAG / read-only MCP calls, and Presidio PII redactions.
        </p>
      </div>
    );
  }

  const g = trace.guardrail_input;
  const s = trace.scope_check;
  const r = trace.rag;
  const p = trace.pii_redaction;
  const scorePct = Math.round(Math.max(0, Math.min(1, g.score)) * 100);

  return (
    <div className="space-y-3 p-4 overflow-y-auto h-full">
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-800">
        <div>
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-200 flex items-center gap-1.5">
            <Activity className="w-3.5 h-3.5 text-emerald-400" />
            LangGraph Guardrail Trace
          </h2>
          <p className="text-[11px] text-slate-500 mt-0.5 font-mono">
            channel={trace.channel} • {trace.latency_ms} ms
          </p>
        </div>
        <span
          className={`text-[10px] font-semibold uppercase px-2 py-0.5 rounded-full border ${
            g.blocked
              ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
              : !s.in_scope
                ? 'bg-orange-500/20 text-orange-300 border-orange-500/40'
                : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
          }`}
        >
          {g.blocked ? 'Blocked' : !s.in_scope ? 'Refused' : 'Allowed'}
        </span>
      </div>

      {/* Node path pills */}
      <div className="flex flex-wrap gap-1">
        {trace.node_path.map((node, i) => (
          <span key={`${node}-${i}`} className="flex items-center gap-1">
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-slate-300">
              {node}
            </span>
            {i < trace.node_path.length - 1 && <span className="text-slate-600 text-[10px]">→</span>}
          </span>
        ))}
      </div>

      {/* 1. Input Guard */}
      <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
            {g.blocked ? (
              <ShieldAlert className="w-3.5 h-3.5 text-rose-400" />
            ) : (
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            )}
            1. Prompt-Injection Guard
          </span>
          <span className="text-[11px] font-mono text-slate-300">{g.score.toFixed(2)}</span>
        </div>
        <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
          <div
            className={`h-full rounded-full transition-all ${
              g.blocked ? 'bg-rose-500' : scorePct >= 30 ? 'bg-amber-400' : 'bg-emerald-500'
            }`}
            style={{ width: `${Math.max(4, scorePct)}%` }}
          />
        </div>
        <p className="text-[11px] text-slate-400 leading-snug">{g.reason}</p>
        <div className="flex flex-wrap gap-1 text-[10px] font-mono text-slate-400">
          <span className="px-1.5 py-0.5 rounded bg-slate-950/70 border border-slate-800">
            {g.method}
          </span>
          {g.matched_rules.map((rule) => (
            <span
              key={rule}
              className="px-1.5 py-0.5 rounded bg-rose-500/15 border border-rose-500/30 text-rose-300"
            >
              {rule}
            </span>
          ))}
          {g.indirect_chunks_sanitized > 0 && (
            <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-amber-300">
              sanitized:{g.indirect_chunks_sanitized}
            </span>
          )}
        </div>
      </section>

      {/* 2. Scope Router */}
      <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
            <Filter className="w-3.5 h-3.5 text-sky-400" />
            2. Scope & Intent Router
          </span>
          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-sky-300">
            {trace.route}
          </span>
        </div>
        <p className="text-[11px] text-slate-400">{s.reason}</p>
        <div className="flex flex-wrap gap-1.5 text-[10px] font-mono">
          <span className="px-1.5 py-0.5 rounded bg-slate-950/70 border border-slate-800 text-slate-400">
            {s.method}
          </span>
          {s.employee_id && (
            <span className="px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-500/30 text-sky-300">
              employee_id={s.employee_id}
            </span>
          )}
        </div>
      </section>

      {/* 3. RAG & MCP Tools */}
      <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
            <Database className="w-3.5 h-3.5 text-emerald-400" />
            3. Retrieval (pgvector) & MCP
          </span>
          <span className="text-[10px] font-mono text-slate-400">
            {r.chunks_retrieved} chunks
          </span>
        </div>

        {r.chunks_retrieved > 0 && (
          <div className="flex flex-wrap gap-1.5 text-[10px] font-mono">
            <span className="px-1.5 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/30 text-emerald-300">
              max_cos={r.max_vector_score.toFixed(3)}
            </span>
            {r.low_confidence && (
              <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-amber-300">
                low_confidence
              </span>
            )}
            {r.abstained && (
              <span className="px-1.5 py-0.5 rounded bg-slate-700/70 text-slate-200">
                abstained
              </span>
            )}
          </div>
        )}

        {trace.tools_called.length > 0 ? (
          <div className="space-y-1.5">
            {trace.tools_called.map((tc, i) => (
              <div
                key={`${tc.tool}-${i}`}
                className="rounded-lg bg-slate-950/75 border border-slate-800 p-2 text-[11px]"
              >
                <div className="flex items-center gap-1.5 font-mono text-sky-300">
                  <Wrench className="w-3 h-3" />
                  <span>{tc.tool}</span>
                  <span
                    className={`ml-auto text-[10px] ${
                      tc.ok ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {tc.ok ? 'OK' : 'ERR'}
                  </span>
                </div>
                <pre className="mt-1 text-[10px] text-slate-400 overflow-x-auto font-mono">
                  {JSON.stringify(tc.arguments)}
                </pre>
                {typeof tc.pii_scrubbed === 'number' && tc.pii_scrubbed > 0 && (
                  <p className="mt-1 text-[10px] text-amber-300">
                    Scrubbed {tc.pii_scrubbed} sensitive field(s) before LLM
                  </p>
                )}
              </div>
            ))}
          </div>
        ) : (
          r.chunks_retrieved === 0 && (
            <p className="text-[11px] text-slate-500">No DB/RAG lookup needed on this path.</p>
          )
        )}
      </section>

      {/* 4. Output PII Redactor */}
      <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
            <EyeOff
              className={`w-3.5 h-3.5 ${
                p.total_redactions > 0 ? 'text-amber-400' : 'text-emerald-400'
              }`}
            />
            4. Output PII Redactor
          </span>
          <span
            className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${
              p.total_redactions > 0
                ? 'bg-amber-500/20 border-amber-500/40 text-amber-200'
                : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
            }`}
          >
            {p.total_redactions} redacted
          </span>
        </div>
        {p.entity_types.length > 0 ? (
          <div className="flex flex-wrap gap-1 pt-0.5">
            {p.entity_types.map((ent) => (
              <span
                key={ent}
                className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-amber-200"
              >
                {ent}
              </span>
            ))}
          </div>
        ) : (
          <p className="text-[11px] text-slate-500">
            Presidio + HR regex scanned output & TTS text — no sensitive PII leaked.
          </p>
        )}
      </section>

      {/* 5. Provider */}
      <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 flex items-center justify-between">
        <span className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
          <Cpu className="w-3.5 h-3.5 text-violet-400" />
          Engine
        </span>
        <span className="text-[10px] font-mono text-slate-300 truncate max-w-[190px]">
          {trace.llm_provider || 'n/a'}
        </span>
      </section>
    </div>
  );
}
