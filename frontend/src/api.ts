import type { AgentResponse, AuditEntry, HealthStatus, StoredTicket } from './types';

// Empty locally (Docker nginx proxies /api/*). Set VITE_API_BASE on Vercel to your Render backend URL.
const API_BASE = (import.meta.env.VITE_API_BASE || '').replace(/\/$/, '');

async function parseJsonOrThrow<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const err = (await res.json()) as { detail?: string };
      if (err.detail) detail = err.detail;
    } catch {
      const text = await res.text();
      if (text) detail = text.slice(0, 200);
    }
    throw new Error(detail);
  }
  return (await res.json()) as T;
}

export async function fetchHealth(): Promise<HealthStatus> {
  const res = await fetch(`${API_BASE}/api/health`);
  return parseJsonOrThrow<HealthStatus>(res);
}

export async function sendChat(
  message: string,
  sessionId: string,
  includeAudio: boolean
): Promise<AgentResponse> {
  const res = await fetch(`${API_BASE}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message,
      session_id: sessionId,
      channel: 'text',
      include_audio: includeAudio,
    }),
  });
  return parseJsonOrThrow<AgentResponse>(res);
}

export async function sendVoice(audioBlob: Blob, sessionId: string): Promise<AgentResponse> {
  const ext = audioBlob.type.includes('mp4')
    ? 'mp4'
    : audioBlob.type.includes('ogg')
      ? 'ogg'
      : 'webm';
  const form = new FormData();
  form.append('audio', audioBlob, `voice_query.${ext}`);
  form.append('session_id', sessionId);

  const res = await fetch(`${API_BASE}/api/voice`, {
    method: 'POST',
    body: form,
  });
  return parseJsonOrThrow<AgentResponse>(res);
}

export async function fetchTickets(): Promise<StoredTicket[]> {
  const res = await fetch(`${API_BASE}/api/tickets`);
  const data = await parseJsonOrThrow<{ tickets: StoredTicket[] }>(res);
  return data.tickets;
}

export async function fetchAuditLogs(limit = 25): Promise<AuditEntry[]> {
  const res = await fetch(`${API_BASE}/api/audit?limit=${limit}`);
  const data = await parseJsonOrThrow<{ logs: AuditEntry[] }>(res);
  return data.logs;
}

export function base64AudioToUrl(base64: string, mime = 'audio/mpeg'): string {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mime });
  return URL.createObjectURL(blob);
}
