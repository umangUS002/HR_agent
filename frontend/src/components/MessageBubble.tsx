import { type ReactNode } from 'react';
import {
  ExternalLink,
  FileText,
  Mic,
  ShieldAlert,
  ShieldCheck,
  Ticket,
  Volume2,
} from 'lucide-react';
import type { ChatMessage } from '../types';
import { BotBlockAvatar, PlayerBlockAvatar } from './PixelIcons';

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
        <strong key={i} className="font-bold text-[#1a120b]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code
          key={i}
          className="px-1.5 py-0.5 bg-[#e6dcc2] border-2 border-[#75644d] font-mono text-[11px] text-[#2d2219]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith('[REDACTED_') && part.endsWith(']')) {
      return (
        <span
          key={i}
          className="inline-flex items-center px-1.5 py-0.5 mx-0.5 bg-[#ffe27a] border-2 border-[#9e6b00] font-mono text-[11px] font-semibold text-[#4a3000]"
        >
          {part}
        </span>
      );
    }
    if (part.startsWith('[Source:') && part.endsWith(']')) {
      return (
        <span
          key={i}
          className="inline-flex items-center px-1.5 py-0.5 mx-0.5 bg-[#d4f5d0] border-2 border-[#2e6e22] font-mono text-[10px] font-medium text-[#1e4d17]"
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
            <div key={idx} className="flex gap-2 pl-1 items-start">
              <span className="inline-block w-2 h-2 mt-2 bg-[#4e9f3d] border border-[#2d2219] shrink-0" />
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
      <div className="flex justify-end gap-3 items-start">
        <div className="max-w-[80%] bg-[#c7f0ff] border-[3px] border-[#2d2219] shadow-voxel px-4 py-2.5 text-sm text-[#14374a]">
          <div className="flex items-center gap-2 mb-1 pb-1 border-b-2 border-[#7ac1d9] text-[10px] font-pixel uppercase text-[#1c5f7a]">
            {message.channel === 'voice' ? (
              <>
                <Mic className="w-3 h-3" />
                <span>VOICE TRANSCRIPT</span>
              </>
            ) : (
              <span>EMPLOYEE</span>
            )}
            <span className="ml-auto font-mono text-[10px] text-[#286d8f]">
              {message.timestamp}
            </span>
          </div>
          <p className="leading-relaxed font-medium">{message.content}</p>
        </div>
        <div className="border-[3px] border-[#2d2219] shadow-voxel-sm shrink-0 bg-[#2ea9c9]">
          <PlayerBlockAvatar className="w-9 h-9" />
        </div>
      </div>
    );
  }

  return (
    <div className="flex justify-start gap-3 items-start">
      <div className="border-[3px] border-[#2d2219] shadow-voxel-sm shrink-0">
        <BotBlockAvatar
          variant={blocked ? 'blocked' : refused ? 'refused' : 'normal'}
          className="w-9 h-9"
        />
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
        className={`text-left max-w-[86%] border-[3px] px-4 py-3 cursor-pointer transition ${
          blocked
            ? 'bg-[#fff0f0] border-[#8c1d1d] shadow-[4px_4px_0_0_#8c1d1d]'
            : refused
              ? 'bg-[#fff5eb] border-[#9c4410] shadow-[4px_4px_0_0_#9c4410]'
              : isSelected
                ? 'bg-[#fffaf0] border-[#2e6e22] shadow-[5px_5px_0_0_#2e6e22]'
                : 'bg-[#fffaf0] border-[#2d2219] shadow-voxel hover:bg-[#fffdf7]'
        }`}
      >
        <div className="flex flex-wrap items-center gap-1.5 mb-2 pb-1.5 border-b-2 border-[#e6dcc2]">
          <span className="font-pixel text-[10px] font-bold text-[#2d2219]">
            ACME BOT
          </span>
          {message.channel === 'voice' && (
            <span className="inline-flex items-center gap-1 font-pixel text-[9px] px-1.5 py-0.5 bg-[#c7f0ff] text-[#17546e] border-2 border-[#1c6d8c]">
              <Volume2 className="w-2.5 h-2.5" /> VOICE
            </span>
          )}
          {blocked && (
            <span className="inline-flex items-center gap-1 font-pixel text-[9px] px-1.5 py-0.5 bg-[#ffd6d6] text-[#6e1111] border-2 border-[#8c1d1d]">
              <ShieldAlert className="w-2.5 h-2.5" /> BLOCKED
            </span>
          )}
          {!blocked && refused && (
            <span className="inline-flex items-center gap-1 font-pixel text-[9px] px-1.5 py-0.5 bg-[#ffe4c4] text-[#73320a] border-2 border-[#9c4410]">
              OUT OF SCOPE
            </span>
          )}
          {!blocked && !refused && piiCount > 0 && (
            <span className="inline-flex items-center gap-1 font-pixel text-[9px] px-1.5 py-0.5 bg-[#ffe27a] text-[#4a3000] border-2 border-[#9e6b00]">
              <ShieldCheck className="w-2.5 h-2.5" /> {piiCount} PII
            </span>
          )}
          {message.abstained && (
            <span className="font-pixel text-[9px] px-1.5 py-0.5 bg-[#e6dcc2] text-[#4a3f30] border-2 border-[#6b5d4d]">
              ABSTAINED
            </span>
          )}
          <span className="ml-auto font-mono text-[10px] text-[#7a6852]">
            {message.timestamp}
          </span>
        </div>

        <div className="text-[#2d2219]">{renderFormattedText(message.content)}</div>

        {message.ticket?.created && (
          <div className="mt-3 border-[3px] border-[#4d288a] bg-[#e8dbff] shadow-[3px_3px_0_0_#4d288a] p-3">
            <div className="flex items-center justify-between gap-2 mb-1">
              <div className="flex items-center gap-1.5 font-pixel text-[11px] font-bold text-[#351766]">
                <Ticket className="w-3.5 h-3.5" />
                <span>{message.ticket.ticket_id}</span>
              </div>
              <span className="font-pixel text-[9px] uppercase px-1.5 py-0.5 bg-[#fffaf0] text-[#4d288a] border-2 border-[#4d288a]">
                {message.ticket.provider === 'monday.com' ? 'MONDAY.COM' : 'LOCAL_MOCK'}
              </span>
            </div>
            <p className="text-xs font-semibold text-[#2d2219]">{message.ticket.title}</p>
            <div className="mt-1.5 flex flex-wrap items-center gap-2 font-mono text-[11px] text-[#4d288a]">
              <span>{message.ticket.category}</span>
              <span>|</span>
              <span className="uppercase font-bold">{message.ticket.priority}</span>
              {message.ticket.employee_id && (
                <>
                  <span>|</span>
                  <span>{message.ticket.employee_id}</span>
                </>
              )}
              {message.ticket.external_url && (
                <a
                  href={message.ticket.external_url}
                  target="_blank"
                  rel="noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className="ml-auto inline-flex items-center gap-1 font-bold text-[#351766] underline"
                >
                  Open <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          </div>
        )}

        {message.sources && message.sources.length > 0 && (
          <div className="mt-3 pt-2.5 border-t-2 border-[#e6dcc2]">
            <div className="font-pixel text-[9px] uppercase text-[#594838] mb-1.5 flex items-center gap-1">
              <FileText className="w-3 h-3 text-[#2e6e22]" /> Sources (pgvector + FTS)
            </div>
            <div className="flex flex-wrap gap-1.5">
              {message.sources.slice(0, 4).map((src, i) => (
                <span
                  key={`${src.source_file}-${src.section_title}-${i}`}
                  title={`Vector: ${src.vector_score} | FTS: ${src.fts_score} | RRF: ${src.rrf_score}`}
                  className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#d4f5d0] border-2 border-[#2e6e22] text-[11px] text-[#1e4d17]"
                >
                  <span className="font-mono font-medium">{src.source_file}</span>
                  <span>#</span>
                  <span className="truncate max-w-[140px]">{src.section_title}</span>
                  <span className="font-mono text-[10px] font-bold">
                    {src.vector_score.toFixed(2)}
                  </span>
                </span>
              ))}
            </div>
          </div>
        )}

        {message.audioUrl && (
          <div
            className="mt-3 pt-2.5 border-t-2 border-[#e6dcc2]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-1.5 font-pixel text-[9px] uppercase text-[#1c6d8c] mb-1.5">
              <Volume2 className="w-3 h-3" /> Spoken Reply (edge-tts, redacted)
            </div>
            <div className="bg-[#e6dcc2] border-2 border-[#2d2219] p-1">
              <audio controls src={message.audioUrl} className="w-full h-8" />
            </div>
          </div>
        )}

        {message.ttsError && (
          <p className="mt-2 text-[11px] font-mono text-[#9e6b00]">TTS note: {message.ttsError}</p>
        )}
      </div>
    </div>
  );
}
