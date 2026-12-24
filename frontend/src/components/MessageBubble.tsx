import { type ReactNode } from 'react';
import {
  Bot,
  ExternalLink,
  FileText,
  Mic,
  ShieldAlert,
  ShieldCheck,
  Ticket,
  User,
  Volume2,
} from 'lucide-react';
import type { ChatMessage } from '../types';

interface MessageBubbleProps {
  message: ChatMessage;
  isSelected: boolean;
  onSelect: () => void;
}

function renderInline(text: string): ReactNode[] {
  const tokenRegex = /(\*\*[^*]+\*\*|`[^`]+`|\[REDACTED_[A-Z_]+\]|\[Source:[^\]]+\])/g;
  const parts = text.split(tokenRegex);
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={i} className="font-semibold text-white">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code
          key={i}
          className="px-1.5 py-0.5 rounded bg-slate-950/80 border border-slate-700/70 font-mono text-[11px] text-sky-300"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith('[REDACTED_') && part.endsWith(']')) {
      return (
        <span
          key={i}
          className="inline-flex items-center px-1.5 py-0.5 mx-0.5 rounded bg-amber-500/20 border border-amber-500/40 font-mono text-[11px] font-semibold text-amber-200"
        >
          {part}
        </span>
      );
    }
    if (part.startsWith('[Source:') && part.endsWith(']')) {
      return (
        <span
          key={i}
          className="inline-flex items-center px-1.5 py-0.5 mx-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-[11px] text-emerald-300"
        >
          {part.slice(1, -1)}
        </span>
      );
    }
    return <span key={i}>{part}</span>;
  });
}

function renderFormattedText(content: string): ReactNode {
  const lines = content.split('\n');
  return (
    <div className="space-y-1.5 text-sm leading-relaxed">
      {lines.map((line, idx) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={idx} className="h-1" />;
        if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
          return (
            <div key={idx} className="flex gap-2 pl-1">
              <span className="text-emerald-400 select-none">•</span>
              <span className="flex-1">{renderInline(trimmed.slice(2))}</span>
            </div>
          );
        }
        return <p key={idx}>{renderInline(line)}</p>;
      })}
    </div>
  );
}

export function MessageBubble({ message, isSelected, onSelect }: MessageBubbleProps) {
  const isUser = message.role === 'user';
  const blocked = message.trace?.guardrail_input?.blocked;
  const refused = message.trace && !blocked && !message.trace.scope_check.in_scope;
  const piiCount = message.trace?.pii_redaction?.total_redactions ?? 0;

  if (isUser) {
    return (
      <div className="flex justify-end gap-2.5">
        <div className="max-w-[82%] rounded-2xl rounded-tr-sm bg-sky-600/20 border border-sky-500/35 px-4 py-2.5 text-sm text-slate-100">
          <div className="flex items-center gap-1.5 mb-1 text-[10px] uppercase tracking-wider text-sky-300/90">
            {message.channel === 'voice' ? (
              <>
                <Mic className="w-3 h-3" />
                <span>Spoken Transcript (Whisper STT)</span>
              </>
            ) : (
              <span>You</span>
            )}
            <span className="ml-auto text-slate-400">{message.timestamp}</span>
          </div>
          <p className="leading-relaxed">{message.content}</p>
        </div>
        <div className="w-8 h-8 rounded-full bg-sky-500/20 border border-sky-500/40 flex items-center justify-center shrink-0">
          <User className="w-4 h-4 text-sky-300" />
        </div>
      </div>
    );
  }

  return (
    <div className="flex justify-start gap-2.5">
      <div
        className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 border ${
          blocked
            ? 'bg-rose-500/20 border-rose-500/40'
            : refused
              ? 'bg-orange-500/20 border-orange-500/40'
              : 'bg-emerald-500/20 border-emerald-500/40'
        }`}
      >
        {blocked ? (
          <ShieldAlert className="w-4 h-4 text-rose-300" />
        ) : (
          <Bot className={`w-4 h-4 ${refused ? 'text-orange-300' : 'text-emerald-300'}`} />
        )}
      </div>

      <div
        role="button"
        tabIndex={0}
        onClick={onSelect}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelect();
          }
        }}
        className={`text-left max-w-[88%] rounded-2xl rounded-tl-sm px-4 py-3 border transition cursor-pointer ${
          isSelected
            ? 'bg-slate-900/95 border-emerald-500/50 ring-1 ring-emerald-500/20'
            : 'bg-slate-900/75 border-slate-800 hover:border-slate-700'
        }`}
      >
        <div className="flex flex-wrap items-center gap-1.5 mb-2">
          <span className="text-[11px] font-semibold text-slate-300">Acme Helpdesk</span>
          {message.channel === 'voice' && (
            <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30">
              <Volume2 className="w-2.5 h-2.5" /> Voice Guarded
            </span>
          )}
          {blocked && (
            <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/40">
              <ShieldAlert className="w-2.5 h-2.5" /> Injection Blocked
            </span>
          )}
          {!blocked && refused && (
            <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-orange-500/20 text-orange-300 border border-orange-500/40">
              Out of Scope
            </span>
          )}
          {!blocked && !refused && piiCount > 0 && (
            <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-200 border border-amber-500/40">
              <ShieldCheck className="w-2.5 h-2.5" /> {piiCount} PII Redacted
            </span>
          )}
          {message.abstained && (
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-700/60 text-slate-300 border border-slate-600/60">
              Abstained (no hallucination)
            </span>
          )}
          <span className="ml-auto text-[10px] text-slate-500">{message.timestamp}</span>
        </div>

        <div className="text-slate-200">{renderFormattedText(message.content)}</div>

        {message.ticket?.created && (
          <div className="mt-3 rounded-xl border border-violet-500/35 bg-violet-500/10 p-3">
            <div className="flex items-center justify-between gap-2 mb-1">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-violet-200">
                <Ticket className="w-3.5 h-3.5" />
                <span>{message.ticket.ticket_id}</span>
              </div>
              <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-violet-500/20 text-violet-200 border border-violet-500/30">
                {message.ticket.provider === 'monday.com' ? 'monday.com live' : 'local_mock'}
              </span>
            </div>
            <p className="text-xs text-slate-200">{message.ticket.title}</p>
            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
              <span>{message.ticket.category}</span>
              <span>•</span>
              <span className="uppercase">{message.ticket.priority}</span>
              {message.ticket.employee_id && (
                <>
                  <span>•</span>
                  <span className="font-mono text-slate-300">{message.ticket.employee_id}</span>
                </>
              )}
              {message.ticket.external_url && (
                <a
                  href={message.ticket.external_url}
                  target="_blank"
                  rel="noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className="ml-auto inline-flex items-center gap-1 text-violet-300 hover:text-violet-200 underline"
                >
                  Open in monday.com <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          </div>
        )}

        {message.sources && message.sources.length > 0 && (
          <div className="mt-3 pt-2.5 border-t border-slate-800/80">
            <div className="text-[10px] uppercase tracking-wider text-slate-500 mb-1.5 flex items-center gap-1">
              <FileText className="w-3 h-3" /> Sources (pgvector + FTS hybrid)
            </div>
            <div className="flex flex-wrap gap-1.5">
              {message.sources.slice(0, 4).map((src, i) => (
                <span
                  key={`${src.source_file}-${src.section_title}-${i}`}
                  title={`Vector: ${src.vector_score} | FTS: ${src.fts_score} | RRF: ${src.rrf_score}`}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-500/25 text-[11px] text-emerald-300"
                >
                  <span className="font-mono">{src.source_file}</span>
                  <span className="text-emerald-500">#</span>
                  <span className="truncate max-w-[150px]">{src.section_title}</span>
                  <span className="text-[10px] font-mono text-emerald-400/70">
                    {src.vector_score.toFixed(2)}
                  </span>
                </span>
              ))}
            </div>
          </div>
        )}

        {message.audioUrl && (
          <div
            className="mt-3 pt-2.5 border-t border-slate-800/80"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-sky-400 mb-1.5">
              <Volume2 className="w-3 h-3" /> Spoken Reply (edge-tts, PII-redacted)
            </div>
            <audio controls src={message.audioUrl} className="w-full h-8" />
          </div>
        )}

        {message.ttsError && (
          <p className="mt-2 text-[11px] text-amber-400/90">TTS note: {message.ttsError}</p>
        )}
      </div>
    </div>
  );
}
