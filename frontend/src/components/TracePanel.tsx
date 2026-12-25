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

/** 10-segment Minecraft XP-bar meter for Prompt Guard 2 score */
function PixelXpBar({ score, blocked }: { score: number; blocked: boolean }) {
  const segments = 10;
  const filled = Math.max(blocked ? 10 : 1, Math.round(Math.max(0, Math.min(1, score)) * segments));
  const fillColor = blocked
    ? '#d93838'
    : filled >= 4
      ? '#e8a825'
      : '#4e9f3d';

  return (
    <div className="grid grid-cols-10 gap-1 p-1 bg-[#2d2219]" aria-label={`Guard score ${score}`}>
      {Array.from({ length: segments }).map((_, i) => (
        <div
          key={i}
          className="h-3 border border-[#1a120b]"
          style={{
            backgroundColor: i < filled ? fillColor : '#4a3d30',
            boxShadow: i < filled ? 'inset 0 2px 0 rgba(255,255,255,0.35)' : 'none',
          }}
        />
      ))}
    </div>
  );
}

export function TracePanel({ trace }: TracePanelProps) {
  if (!trace) {
    return (
      <div className="h-full flex flex-col items-center justify-center text-center px-6 py-10">
        <div className="voxel-slot w-14 h-14 flex items-center justify-center mb-3">
          <Activity className="w-7 h-7 text-[#5c3d28]" />
        </div>
        <p className="font-pixel text-xs font-bold text-[#2d2219]">GUARDRAIL INSPECTOR</p>
        <p className="text-xs text-[#594838] mt-2 max-w-xs leading-relaxed">
          Send a text or voice block to inspect each LangGraph node: Prompt Guard 2 XP meter,
          scope router, hybrid RAG / FastMCP calls, and Presidio PII redactions.
        </p>
      </div>
    );
  }

  const g = trace.guardrail_input;
  const s = trace.scope_check;
  const r = trace.rag;
  const p = trace.pii_redaction;

  return (
    <div className="space-y-3 p-4 overflow-y-auto h-full">
      <div className="flex items-center justify-between gap-2 pb-2.5 border-b-[3px] border-[#2d2219]">
        <div>
          <h2 className="font-pixel text-[11px] font-bold uppercase text-[#2d2219] flex items-center gap-1.5">
            <Activity className="w-4 h-4 text-[#2e6e22]" />
            GUARDRAIL TRACE
          </h2>
          <p className="text-[11px] text-[#594838] mt-0.5 font-mono">
            ch={trace.channel} | {trace.latency_ms}ms
          </p>
        </div>
        <span
          className={`font-pixel text-[9px] font-bold uppercase px-2 py-1 border-2 ${
            g.blocked
              ? 'bg-[#ffd6d6] text-[#6e1111] border-[#8c1d1d]'
              : !s.in_scope
                ? 'bg-[#ffe4c4] text-[#73320a] border-[#9c4410]'
                : 'bg-[#d4f5d0] text-[#1e4d17] border-[#2e6e22]'
          }`}
        >
          {g.blocked ? 'BLOCKED' : !s.in_scope ? 'REFUSED' : 'PASSED'}
        </span>
      </div>

      {/* Node path blocks */}
      <div className="flex flex-wrap gap-1 items-center">
        {trace.node_path.map((node, i) => (
          <span key={`${node}-${i}`} className="flex items-center gap-1">
            <span className="font-mono text-[10px] font-medium px-1.5 py-0.5 bg-[#fffaf0] border-2 border-[#2d2219] text-[#2d2219]">
              {node}
            </span>
            {i < trace.node_path.length - 1 && (
              <span className="font-pixel text-[10px] text-[#5c3d28]">▸</span>
            )}
          </span>
        ))}
      </div>

      {/* 1. Input Guard */}
      <section className="voxel-card p-3 space-y-2">
        <div className="flex items-center justify-between">
          <span className="font-pixel text-[10px] font-bold text-[#2d2219] flex items-center gap-1.5">
            {g.blocked ? (
              <ShieldAlert className="w-4 h-4 text-[#a61e1e]" />
            ) : (
              <ShieldCheck className="w-4 h-4 text-[#2e6e22]" />
            )}
            1. INJECTION GUARD
          </span>
          <span className="font-mono text-xs font-bold text-[#2d2219]">
            {g.score.toFixed(2)}
          </span>
        </div>
        <PixelXpBar score={g.score} blocked={g.blocked} />
        <p className="text-[11px] text-[#594838] leading-snug">{g.reason}</p>
        <div className="flex flex-wrap gap-1 text-[10px] font-mono">
          <span className="px-1.5 py-0.5 bg-[#e6dcc2] border border-[#2d2219] text-[#2d2219]">
            {g.method}
          </span>
          {g.matched_rules.map((rule) => (
            <span
              key={rule}
              className="px-1.5 py-0.5 bg-[#ffd6d6] border border-[#8c1d1d] text-[#6e1111] font-semibold"
            >
              {rule}
            </span>
          ))}
          {g.indirect_chunks_sanitized > 0 && (
            <span className="px-1.5 py-0.5 bg-[#ffe27a] border border-[#9e6b00] text-[#4a3000]">
              sanitized:{g.indirect_chunks_sanitized}
            </span>
          )}
        </div>
      </section>

      {/* 2. Scope Router */}
      <section className="voxel-card p-3 space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="font-pixel text-[10px] font-bold text-[#2d2219] flex items-center gap-1.5">
            <Filter className="w-3.5 h-3.5 text-[#1c6d8c]" />
            2. SCOPE ROUTER
          </span>
          <span className="font-mono text-[10px] font-semibold px-1.5 py-0.5 bg-[#c7f0ff] border-2 border-[#1c6d8c] text-[#17546e]">
            {trace.route}
          </span>
        </div>
        <p className="text-[11px] text-[#594838]">{s.reason}</p>
        <div className="flex flex-wrap gap-1.5 text-[10px] font-mono">
          <span className="px-1.5 py-0.5 bg-[#e6dcc2] border border-[#2d2219] text-[#2d2219]">
            {s.method}
          </span>
          {s.employee_id && (
            <span className="px-1.5 py-0.5 bg-[#c7f0ff] border border-[#1c6d8c] text-[#17546e] font-bold">
              id={s.employee_id}
            </span>
          )}
        </div>
      </section>

      {/* 3. RAG & MCP */}
      <section className="voxel-card p-3 space-y-2">
        <div className="flex items-center justify-between">
          <span className="font-pixel text-[10px] font-bold text-[#2d2219] flex items-center gap-1.5">
            <Database className="w-3.5 h-3.5 text-[#2e6e22]" />
            3. RAG & FASTMCP
          </span>
          <span className="font-mono text-[10px] font-semibold text-[#594838]">
            {r.chunks_retrieved} chunks
          </span>
        </div>

        {r.chunks_retrieved > 0 && (
          <div className="flex flex-wrap gap-1.5 text-[10px] font-mono">
            <span className="px-1.5 py-0.5 bg-[#d4f5d0] border border-[#2e6e22] text-[#1e4d17] font-semibold">
              cos={r.max_vector_score.toFixed(3)}
            </span>
            {r.low_confidence && (
              <span className="px-1.5 py-0.5 bg-[#ffe27a] border border-[#9e6b00] text-[#4a3000]">
                low_conf
              </span>
            )}
            {r.abstained && (
              <span className="px-1.5 py-0.5 bg-[#e6dcc2] border border-[#2d2219] text-[#2d2219]">
                abstained
              </span>
            )}
          </div>
        )}

        {trace.tools_called.length > 0 ? (
          <div className="space-y-1.5">
            {trace.tools_called.map((tc, i) => (
              <div key={`${tc.tool}-${i}`} className="voxel-slot p-2 text-[11px]">
                <div className="flex items-center gap-1.5 font-mono font-bold text-[#17546e]">
                  <Wrench className="w-3 h-3" />
                  <span>{tc.tool}</span>
                  <span
                    className={`ml-auto font-pixel text-[9px] px-1 border ${
                      tc.ok
                        ? 'bg-[#d4f5d0] border-[#2e6e22] text-[#1e4d17]'
                        : 'bg-[#ffd6d6] border-[#8c1d1d] text-[#6e1111]'
                    }`}
                  >
                    {tc.ok ? 'OK' : 'ERR'}
                  </span>
                </div>
                <pre className="mt-1 text-[10px] text-[#3d3124] overflow-x-auto font-mono">
                  {JSON.stringify(tc.arguments)}
                </pre>
                {typeof tc.pii_scrubbed === 'number' && tc.pii_scrubbed > 0 && (
                  <p className="mt-1 text-[10px] font-bold text-[#7d5200]">
                    Scrubbed {tc.pii_scrubbed} PII field(s) pre-LLM
                  </p>
                )}
              </div>
            ))}
          </div>
        ) : (
          r.chunks_retrieved === 0 && (
            <p className="text-[11px] text-[#6b5d4d]">No DB/RAG lookup needed on this route.</p>
          )
        )}
      </section>

      {/* 4. PII Redactor */}
      <section className="voxel-card p-3 space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="font-pixel text-[10px] font-bold text-[#2d2219] flex items-center gap-1.5">
            <EyeOff
              className={`w-3.5 h-3.5 ${
                p.total_redactions > 0 ? 'text-[#9e6b00]' : 'text-[#2e6e22]'
              }`}
            />
            4. PII REDACTOR
          </span>
          <span
            className={`font-pixel text-[9px] font-bold px-1.5 py-0.5 border-2 ${
              p.total_redactions > 0
                ? 'bg-[#ffe27a] border-[#9e6b00] text-[#4a3000]'
                : 'bg-[#d4f5d0] border-[#2e6e22] text-[#1e4d17]'
            }`}
          >
            {p.total_redactions} SCRUBBED
          </span>
        </div>
        {p.entity_types.length > 0 ? (
          <div className="flex flex-wrap gap-1 pt-0.5">
            {p.entity_types.map((ent) => (
              <span
                key={ent}
                className="font-mono text-[10px] font-semibold px-1.5 py-0.5 bg-[#fff1b5] border border-[#9e6b00] text-[#4a3000]"
              >
                {ent}
              </span>
            ))}
          </div>
        ) : (
          <p className="text-[11px] text-[#6b5d4d]">
            Presidio + regex scanned output & TTS — zero raw PII leaked.
          </p>
        )}
      </section>

      {/* 5. Engine */}
      <section className="voxel-card p-3 flex items-center justify-between gap-2">
        <span className="font-pixel text-[10px] font-bold text-[#2d2219] flex items-center gap-1.5">
          <Cpu className="w-3.5 h-3.5 text-[#5a3399]" />
          ENGINE
        </span>
        <span className="font-mono text-[10px] font-medium text-[#3d3124] truncate max-w-[180px]">
          {trace.llm_provider || 'n/a'}
        </span>
      </section>
    </div>
  );
}
