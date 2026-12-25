import { useEffect, useRef, useState } from 'react';
import {
  ClipboardList,
  ExternalLink,
  Loader2,
  ScrollText,
  Send,
  Ticket,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  base64AudioToUrl,
  fetchAuditLogs,
  fetchHealth,
  fetchTickets,
  sendChat,
  sendVoice,
} from './api';
import { MessageBubble } from './components/MessageBubble';
import { HelpdeskShieldIcon, PixelDot } from './components/PixelIcons';
import { QuickPrompts } from './components/QuickPrompts';
import { TracePanel } from './components/TracePanel';
import { VoiceButton } from './components/VoiceButton';
import type { AuditEntry, ChatMessage, HealthStatus, StoredTicket } from './types';

function nowLabel(): string {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export default function App() {
  const [sessionId] = useState(() => `sess-${Math.random().toString(36).slice(2, 10)}`);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [selectedMsgId, setSelectedMsgId] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [statusLabel, setStatusLabel] = useState('');
  const [speakTextReplies, setSpeakTextReplies] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [health, setHealth] = useState<HealthStatus | null>(null);

  const [drawer, setDrawer] = useState<'none' | 'tickets' | 'audit'>('none');
  const [tickets, setTickets] = useState<StoredTicket[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditEntry[]>([]);
  const [drawerLoading, setDrawerLoading] = useState(false);

  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    void fetchHealth()
      .then(setHealth)
      .catch(() => setHealth(null));
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  const openDrawer = async (kind: 'tickets' | 'audit') => {
    setDrawer(kind);
    setDrawerLoading(true);
    try {
      if (kind === 'tickets') {
        setTickets(await fetchTickets());
      } else {
        setAuditLogs(await fetchAuditLogs(25));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load panel data.');
    } finally {
      setDrawerLoading(false);
    }
  };

  const playAudioAuto = (url: string) => {
    const audio = new Audio(url);
    void audio.play().catch(() => {
      // Browser autoplay policies may block programmatic playback; user still has controls.
    });
  };

  const appendExchange = (
    userText: string,
    channel: 'text' | 'voice',
    res: Awaited<ReturnType<typeof sendChat>>
  ) => {
    const userId = `u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const botId = `a-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const audioUrl = res.audio_base64
      ? base64AudioToUrl(res.audio_base64, res.audio_mime || 'audio/mpeg')
      : null;

    setMessages((prev) => [
      ...prev,
      {
        id: userId,
        role: 'user',
        content: userText,
        channel,
        timestamp: nowLabel(),
      },
      {
        id: botId,
        role: 'assistant',
        content: res.answer,
        channel,
        timestamp: nowLabel(),
        sources: res.sources,
        ticket: res.ticket,
        abstained: res.abstained,
        trace: res.trace,
        audioUrl,
        ttsError: res.tts_error,
      },
    ]);
    setSelectedMsgId(botId);

    if (audioUrl) {
      playAudioAuto(audioUrl);
    }
  };

  const handleSendText = async (override?: string) => {
    const text = (override ?? input).trim();
    if (!text || loading) return;
    setError(null);
    setInput('');
    setLoading(true);
    setStatusLabel('CRAFTING GUARDED ANSWER...');
    try {
      const res = await sendChat(text, sessionId, speakTextReplies);
      appendExchange(text, 'text', res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setLoading(false);
      setStatusLabel('');
    }
  };

  const handleVoiceBlob = async (blob: Blob) => {
    setError(null);
    setLoading(true);
    setStatusLabel('WHISPER STT → GUARDRAILS → EDGE-TTS...');
    try {
      const res = await sendVoice(blob, sessionId);
      appendExchange(res.transcript || '(voice input)', 'voice', res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Voice request failed.');
    } finally {
      setLoading(false);
      setStatusLabel('');
    }
  };

  const selectedTrace =
    messages.find((m) => m.id === selectedMsgId && m.role === 'assistant')?.trace ??
    [...messages].reverse().find((m) => m.role === 'assistant')?.trace ??
    null;

  return (
    <div className="h-[100dvh] flex flex-col overflow-hidden">
      {/* Oak Timber Top Header */}
      <header className="voxel-wood-bar sticky top-0 px-3 sm:px-4 py-2 sm:py-2.5 flex items-center gap-2 sm:gap-3 shrink-0 z-20">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <div className="border-[3px] border-[#2d2219] shadow-[2px_2px_0_0_#2d2219] bg-[#2d2219] shrink-0">
            <HelpdeskShieldIcon className="w-8 h-8 sm:w-9 sm:h-9" />
          </div>
          <div className="min-w-0">
            <h1 className="font-pixel text-xs sm:text-base font-bold text-[#ffe27a] leading-none tracking-tight truncate">
              ACME HELPDESK
            </h1>
            <p className="font-mono text-[10px] sm:text-[11px] text-[#f2ead3]/90 mt-1 leading-none truncate">
              <span className="sm:hidden">HR/IT • LangGraph • MCP • Voice</span>
              <span className="hidden sm:inline">
                HR/IT Agent • LangGraph • FastMCP • pgvector • Voice
              </span>
            </p>
          </div>
        </div>

        {/* Status Blocks */}
        <div className="hidden lg:flex items-center gap-2 ml-4 font-pixel text-[9px]">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-[#fffaf0] border-2 border-[#2d2219] shadow-[2px_2px_0_0_#2d2219] text-[#2d2219]">
            <PixelDot color={health?.postgres_pgvector ? '#4e9f3d' : '#a61e1e'} />
            PGVECTOR {health ? `(${health.policy_chunks})` : '...'}
          </span>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-[#fffaf0] border-2 border-[#2d2219] shadow-[2px_2px_0_0_#2d2219] text-[#2d2219]">
            <PixelDot color={health?.mcp_server ? '#2ea9c9' : '#a61e1e'} />
            MCP {health?.mcp_server ? `(${health.mcp_tools.length})` : 'OFF'}
          </span>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-[#ffe27a] border-2 border-[#2d2219] shadow-[2px_2px_0_0_#2d2219] text-[#2d2219]">
            {health?.llm_keys.groq
              ? health.llm_keys.gemini
                ? 'GROQ+GEMINI'
                : 'GROQ'
              : health?.llm_keys.gemini
                ? 'GEMINI'
                : 'NO KEY'}
          </span>
        </div>

        <div className="ml-auto flex items-center gap-2">
          <button
            type="button"
            onClick={() => void openDrawer('tickets')}
            className="voxel-btn bg-[#e8dbff] px-3 py-1.5 font-pixel text-[10px] font-bold text-[#351766] flex items-center gap-1.5"
          >
            <Ticket className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">TICKETS</span>
          </button>
          <button
            type="button"
            onClick={() => void openDrawer('audit')}
            className="voxel-btn bg-[#ffe27a] px-3 py-1.5 font-pixel text-[10px] font-bold text-[#4a3000] flex items-center gap-1.5"
          >
            <ScrollText className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">AUDIT</span>
          </button>
        </div>
      </header>

      {/* Main Split Workspace */}
      <main className="flex-1 flex min-h-0 overflow-hidden">
        {/* Left: Chat + Voice Desk */}
        <section className="flex-1 flex flex-col min-w-0 min-h-0">
          <div className="flex-1 overflow-y-auto px-3 sm:px-6 py-4 sm:py-5 space-y-4 sm:space-y-5">
            {messages.length === 0 && (
              <div className="min-h-full flex flex-col items-center justify-start sm:justify-center text-center gap-4 sm:gap-6 py-2 sm:py-4">
                <div className="voxel-card px-4 sm:px-6 py-4 sm:py-5 max-w-xl w-full bg-[#fffaf0]">
                  <div className="inline-flex items-center gap-2 px-2.5 py-1 bg-[#d4f5d0] border-2 border-[#2e6e22] font-pixel text-[10px] font-bold text-[#1e4d17] mb-3">
                    <PixelDot color="#4e9f3d" />
                    TEXT + VOICE GUARDRAILS ACTIVE
                  </div>
                  <h2 className="font-pixel text-lg sm:text-xl font-bold text-[#2d2219] leading-snug">
                    Craft your HR or IT query
                  </h2>
                  <p className="text-sm text-[#594838] mt-2 leading-relaxed">
                    Pick a crafting slot below or press{' '}
                    <span className="font-pixel text-[11px] px-1.5 py-0.5 bg-[#c7f0ff] border-2 border-[#1c6d8c] text-[#17546e]">
                      SPEAK
                    </span>{' '}
                    to talk directly through Whisper STT, LangGraph guardrails, Presidio PII
                    redaction, and <code className="font-mono text-xs">edge-tts</code>.
                  </p>
                </div>
                <QuickPrompts onSelect={(p) => void handleSendText(p)} disabled={loading} />
              </div>
            )}

            {messages.map((msg) => (
              <MessageBubble
                key={msg.id}
                message={msg}
                isSelected={msg.id === selectedMsgId}
                onSelect={() => {
                  if (msg.role === 'assistant') setSelectedMsgId(msg.id);
                }}
              />
            ))}

            {loading && (
              <div className="inline-flex items-center gap-2.5 px-3 py-2 bg-[#ffe27a] border-[3px] border-[#2d2219] shadow-voxel-sm font-pixel text-[10px] font-bold text-[#2d2219]">
                <Loader2 className="w-4 h-4 animate-spin text-[#5c3d28]" />
                <span>{statusLabel || 'WORKING...'}</span>
              </div>
            )}

            {error && (
              <div className="border-[3px] border-[#8c1d1d] bg-[#ffd6d6] shadow-[4px_4px_0_0_#8c1d1d] px-4 py-2.5 text-xs font-medium text-[#6e1111] flex items-center justify-between gap-2">
                <span>{error}</span>
                <button
                  type="button"
                  onClick={() => setError(null)}
                  className="voxel-btn bg-[#fffaf0] p-1 text-[#6e1111]"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <div ref={bottomRef} />
          </div>

          {/* Bottom Hotbar Composer */}
          <div className="border-t-4 border-[#2d2219] bg-[#e6dcc2] px-3 sm:px-6 pt-2.5 sm:pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shrink-0 shadow-[inset_0_3px_0_0_#f7f1e1]">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSendText();
              }}
              className="flex items-center gap-1.5 sm:gap-2.5"
            >
              <VoiceButton
                onRecordingComplete={(blob) => void handleVoiceBlob(blob)}
                disabled={loading}
                onError={(msg) => setError(msg)}
              />

              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                disabled={loading}
                placeholder='Ask a policy, "E102 leave", or open a ticket...'
                className="flex-1 min-w-0 h-10 sm:h-11 bg-[#fffaf0] border-[3px] border-[#2d2219] shadow-[inset_2px_2px_0_0_#d9ceb0] focus:outline-none focus:border-[#2e6e22] px-2.5 sm:px-3.5 text-sm text-[#2d2219] placeholder:text-[#8c7b65] disabled:opacity-60"
              />

              <button
                type="button"
                onClick={() => setSpeakTextReplies((v) => !v)}
                title={
                  speakTextReplies
                    ? 'Voice playback ON for text replies'
                    : 'Voice playback OFF for text replies'
                }
                className={`voxel-btn h-10 w-10 sm:h-11 sm:w-11 flex items-center justify-center shrink-0 ${
                  speakTextReplies
                    ? 'bg-[#ffe27a] text-[#4a3000]'
                    : 'bg-[#d9ceb0] text-[#4a3f30]'
                }`}
              >
                {speakTextReplies ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
              </button>

              <button
                type="submit"
                disabled={loading || !input.trim()}
                className="voxel-btn h-10 sm:h-11 px-3 sm:px-4 bg-[#4e9f3d] text-[#fffaf0] font-pixel text-[11px] font-bold flex items-center gap-1.5 shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">SEND</span>
              </button>
            </form>
            <div className="hidden sm:flex items-center justify-between font-mono text-[10px] text-[#594838] mt-2 px-0.5">
              <span>Demo IDs: E101–E108 (synthetic PII scrubbed automatically)</span>
              <span className="hidden sm:inline">
                TTS: edge-tts ({health?.models.tts_voice ?? 'en-US-AriaNeural'})
              </span>
            </div>
          </div>
        </section>

        {/* Right: Stone/Parchment Guardrail Inspector */}
        <aside className="hidden md:flex md:w-[360px] lg:w-[396px] border-l-4 border-[#2d2219] bg-[#ddd5c1] flex-col shrink-0">
          <TracePanel trace={selectedTrace} />
        </aside>
      </main>

      {/* Chest-style Drawer Modal: Tickets / Audit Log */}
      {drawer !== 'none' && (
        <div className="fixed inset-0 z-50 bg-[#2d2219]/60 flex justify-end">
          <div className="w-full max-w-lg bg-[#e6dcc2] border-l-4 border-[#2d2219] h-full flex flex-col">
            <div className="voxel-wood-bar px-4 py-3 flex items-center justify-between">
              <h2 className="font-pixel text-xs font-bold text-[#ffe27a] flex items-center gap-2">
                {drawer === 'tickets' ? (
                  <>
                    <ClipboardList className="w-4 h-4" />
                    SUPPORT TICKETS
                  </>
                ) : (
                  <>
                    <ScrollText className="w-4 h-4" />
                    SECURITY AUDIT LOG
                  </>
                )}
              </h2>
              <button
                type="button"
                onClick={() => setDrawer('none')}
                className="voxel-btn bg-[#d93838] p-1.5 text-[#fffaf0]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {drawerLoading ? (
                <div className="flex items-center justify-center py-12 font-pixel text-xs text-[#594838] gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" /> LOADING...
                </div>
              ) : drawer === 'tickets' ? (
                tickets.length === 0 ? (
                  <p className="font-mono text-xs text-[#594838] text-center py-10">
                    No tickets yet.
                  </p>
                ) : (
                  tickets.map((t) => (
                    <div key={t.ticket_id} className="voxel-card p-3 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-pixel text-[11px] font-bold text-[#4d288a]">
                          {t.ticket_id}
                        </span>
                        <span className="font-pixel text-[9px] uppercase px-1.5 py-0.5 bg-[#e8dbff] border-2 border-[#4d288a] text-[#351766]">
                          {t.provider}
                        </span>
                      </div>
                      <p className="text-xs font-semibold text-[#2d2219]">{t.title}</p>
                      <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-[#594838]">
                        <span>{t.category}</span>
                        <span>|</span>
                        <span className="uppercase font-bold">{t.priority}</span>
                        {t.employee_id && (
                          <>
                            <span>|</span>
                            <span className="font-bold text-[#2d2219]">{t.employee_id}</span>
                          </>
                        )}
                        <span className="ml-auto font-pixel text-[9px] px-1.5 py-0.5 bg-[#d4f5d0] border border-[#2e6e22] text-[#1e4d17]">
                          {t.status}
                        </span>
                      </div>
                      {t.external_url && (
                        <a
                          href={t.external_url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-[#4d288a] underline"
                        >
                          View in monday.com <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  ))
                )
              ) : auditLogs.length === 0 ? (
                <p className="font-mono text-xs text-[#594838] text-center py-10">
                  No audit entries yet.
                </p>
              ) : (
                auditLogs.map((log) => (
                  <div key={log.id} className="voxel-card p-3 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-[10px]">
                      <span
                        className={`font-pixel text-[9px] px-1.5 py-0.5 uppercase font-bold border-2 ${
                          log.guard_status === 'blocked'
                            ? 'bg-[#ffd6d6] border-[#8c1d1d] text-[#6e1111]'
                            : log.guard_status === 'refused'
                              ? 'bg-[#ffe4c4] border-[#9c4410] text-[#73320a]'
                              : 'bg-[#d4f5d0] border-[#2e6e22] text-[#1e4d17]'
                        }`}
                      >
                        {log.guard_status}
                      </span>
                      <span className="font-mono text-[#594838]">
                        {log.channel} | {log.route} | {log.latency_ms ?? 0}ms
                      </span>
                    </div>
                    <p className="text-xs text-[#2d2219]">{log.user_query_redacted}</p>
                    {log.pii_entities_found.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {log.pii_entities_found.map((e) => (
                          <span
                            key={e}
                            className="font-mono text-[10px] px-1.5 py-0.5 bg-[#ffe27a] border border-[#9e6b00] text-[#4a3000]"
                          >
                            {e}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
