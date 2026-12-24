import { useEffect, useRef, useState } from 'react';
import {
  ClipboardList,
  Database,
  ExternalLink,
  Loader2,
  ScrollText,
  Send,
  Shield,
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
    const audioUrl =
      res.audio_base64 ? base64AudioToUrl(res.audio_base64, res.audio_mime || 'audio/mpeg') : null;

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
    setStatusLabel('Running LangGraph guardrails & tools...');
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
    setStatusLabel('Transcribing speech (Groq Whisper) → Guardrails → edge-tts...');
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
    <div className="h-screen flex flex-col overflow-hidden">
      {/* Top Navbar */}
      <header className="h-14 border-b border-slate-800/90 bg-[#0b101d]/90 backdrop-blur px-4 flex items-center gap-3 shrink-0">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-emerald-500 to-sky-500 flex items-center justify-center shadow-lg shadow-emerald-500/20">
            <Shield className="w-4 h-4 text-slate-950 stroke-[2.5]" />
          </div>
          <div>
            <h1 className="text-sm font-bold tracking-tight text-white leading-none">
              Acme HR/IT Helpdesk Agent
            </h1>
            <p className="text-[11px] text-slate-400 mt-0.5 leading-none">
              LangGraph • pgvector Hybrid RAG • FastMCP • Presidio • Voice
            </p>
          </div>
        </div>

        {/* Live Health Pills */}
        <div className="hidden lg:flex items-center gap-2 ml-4 text-[11px]">
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border ${
              health?.postgres_pgvector
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : 'bg-slate-800 border-slate-700 text-slate-400'
            }`}
          >
            <Database className="w-3 h-3" />
            pgvector {health ? `(${health.policy_chunks} chunks)` : '...'}
          </span>
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border ${
              health?.mcp_server
                ? 'bg-sky-500/10 border-sky-500/30 text-sky-300'
                : 'bg-slate-800 border-slate-700 text-slate-400'
            }`}
          >
            FastMCP {health?.mcp_server ? `(${health.mcp_tools.length} tools)` : 'offline'}
          </span>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border bg-slate-800/80 border-slate-700 text-slate-300">
            LLM:{' '}
            {health?.llm_keys.groq
              ? health.llm_keys.gemini
                ? 'Groq + Gemini'
                : 'Groq'
              : health?.llm_keys.gemini
                ? 'Gemini'
                : 'No Key'}
          </span>
        </div>

        <div className="ml-auto flex items-center gap-2">
          <button
            type="button"
            onClick={() => void openDrawer('tickets')}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 transition"
          >
            <Ticket className="w-3.5 h-3.5 text-violet-400" />
            <span className="hidden sm:inline">Tickets</span>
          </button>
          <button
            type="button"
            onClick={() => void openDrawer('audit')}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 transition"
          >
            <ScrollText className="w-3.5 h-3.5 text-amber-400" />
            <span className="hidden sm:inline">Audit Log</span>
          </button>
        </div>
      </header>

      {/* Main Split Workspace */}
      <main className="flex-1 flex min-h-0 overflow-hidden">
        {/* Left: Chat + Voice */}
        <section className="flex-1 flex flex-col min-w-0">
          <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-4">
            {messages.length === 0 && (
              <div className="min-h-full flex flex-col items-center justify-center text-center gap-6 py-6">
                <div className="max-w-lg space-y-2">
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-300 mb-1">
                    <Shield className="w-3.5 h-3.5" /> Guardrails enforced identically on Text & Voice
                  </div>
                  <h2 className="text-2xl font-bold tracking-tight text-white">
                    Ask HR policies, employee records, or speak directly
                  </h2>
                  <p className="text-sm text-slate-400 leading-relaxed">
                    Try a quick demo below or click <strong className="text-sky-300">Speak</strong> to
                    test Whisper STT → LangGraph Guardrails → Presidio PII Redaction → edge-tts.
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
              <div className="flex items-center gap-2.5 text-xs text-slate-300 px-2">
                <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
                <span>{statusLabel || 'Processing...'}</span>
              </div>
            )}

            {error && (
              <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200 flex items-center justify-between gap-2">
                <span>{error}</span>
                <button type="button" onClick={() => setError(null)} className="text-rose-300 hover:text-white">
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            <div ref={bottomRef} />
          </div>

          {/* Composer */}
          <div className="border-t border-slate-800/90 bg-[#0b101d]/90 backdrop-blur px-4 sm:px-6 py-3 shrink-0">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSendText();
              }}
              className="flex items-center gap-2"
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
                placeholder='Ask a policy question, "How many leave days does E102 have left?", or request a ticket...'
                className="flex-1 h-11 rounded-xl bg-slate-900 border border-slate-700/90 focus:border-emerald-500/60 focus:outline-none px-4 text-sm text-slate-100 placeholder:text-slate-500 disabled:opacity-60"
              />

              <button
                type="button"
                onClick={() => setSpeakTextReplies((v) => !v)}
                title={speakTextReplies ? 'Voice playback ON for text replies' : 'Voice playback OFF for text replies'}
                className={`h-11 w-11 rounded-xl border flex items-center justify-center shrink-0 transition ${
                  speakTextReplies
                    ? 'bg-sky-500/20 border-sky-500/50 text-sky-300'
                    : 'bg-slate-800/80 border-slate-700 text-slate-400 hover:text-slate-200'
                }`}
              >
                {speakTextReplies ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
              </button>

              <button
                type="submit"
                disabled={loading || !input.trim()}
                className="h-11 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:bg-slate-700 disabled:text-slate-400 text-slate-950 font-semibold text-sm flex items-center gap-1.5 transition shrink-0"
              >
                <Send className="w-4 h-4" />
                <span className="hidden sm:inline">Send</span>
              </button>
            </form>
            <div className="flex items-center justify-between text-[10px] text-slate-500 mt-2 px-1">
              <span>Seeded employee IDs: E101–E108 (demo fake PII redacted automatically)</span>
              <span className="hidden sm:inline">TTS: edge-tts ({health?.models.tts_voice ?? 'en-US-AriaNeural'})</span>
            </div>
          </div>
        </section>

        {/* Right: Live Guardrail Inspector */}
        <aside className="hidden md:flex md:w-[360px] lg:w-[400px] border-l border-slate-800/90 bg-[#0b101d]/75 flex-col shrink-0">
          <TracePanel trace={selectedTrace} />
        </aside>
      </main>

      {/* Drawer Modal: Tickets / Audit Log */}
      {drawer !== 'none' && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex justify-end">
          <div className="w-full max-w-lg bg-[#0d1322] border-l border-slate-800 h-full flex flex-col">
            <div className="h-14 px-4 border-b border-slate-800 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                {drawer === 'tickets' ? (
                  <>
                    <ClipboardList className="w-4 h-4 text-violet-400" />
                    Support Tickets (monday.com + local_mock)
                  </>
                ) : (
                  <>
                    <ScrollText className="w-4 h-4 text-amber-400" />
                    Security & Guardrail Audit Log
                  </>
                )}
              </h2>
              <button
                type="button"
                onClick={() => setDrawer('none')}
                className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
              {drawerLoading ? (
                <div className="flex items-center justify-center py-12 text-slate-400 text-xs gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" /> Loading...
                </div>
              ) : drawer === 'tickets' ? (
                tickets.length === 0 ? (
                  <p className="text-xs text-slate-500 text-center py-10">No tickets yet.</p>
                ) : (
                  tickets.map((t) => (
                    <div
                      key={t.ticket_id}
                      className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-semibold text-violet-300">
                          {t.ticket_id}
                        </span>
                        <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                          {t.provider}
                        </span>
                      </div>
                      <p className="text-xs font-medium text-slate-100">{t.title}</p>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                        <span>{t.category}</span>
                        <span>•</span>
                        <span className="uppercase">{t.priority}</span>
                        {t.employee_id && (
                          <>
                            <span>•</span>
                            <span className="font-mono text-slate-300">{t.employee_id}</span>
                          </>
                        )}
                        <span className="ml-auto text-emerald-400">{t.status}</span>
                      </div>
                      {t.external_url && (
                        <a
                          href={t.external_url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] text-violet-300 hover:text-violet-200 underline"
                        >
                          View in monday.com <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  ))
                )
              ) : auditLogs.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-10">No audit entries yet.</p>
              ) : (
                auditLogs.map((log) => (
                  <div
                    key={log.id}
                    className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2 text-[10px] font-mono">
                      <span
                        className={`px-1.5 py-0.5 rounded uppercase font-semibold ${
                          log.guard_status === 'blocked'
                            ? 'bg-rose-500/20 text-rose-300'
                            : log.guard_status === 'refused'
                              ? 'bg-orange-500/20 text-orange-300'
                              : 'bg-emerald-500/15 text-emerald-300'
                        }`}
                      >
                        {log.guard_status}
                      </span>
                      <span className="text-slate-400">
                        {log.channel} • {log.route} • {log.latency_ms ?? 0}ms
                      </span>
                    </div>
                    <p className="text-xs text-slate-200">{log.user_query_redacted}</p>
                    {log.pii_entities_found.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {log.pii_entities_found.map((e) => (
                          <span
                            key={e}
                            className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-200"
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
