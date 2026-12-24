export interface SourceChunk {
  source_file: string;
  doc_title: string;
  section_title: string;
  vector_score: number;
  fts_score: number;
  rrf_score: number;
  sanitized?: boolean;
}

export interface ToolCallTrace {
  tool: string;
  arguments: Record<string, unknown>;
  ok: boolean;
  pii_scrubbed?: number;
  error?: string;
}

export interface GuardrailTrace {
  channel: 'text' | 'voice' | 'eval';
  route: string;
  node_path: string[];
  guardrail_input: {
    blocked: boolean;
    score: number;
    method: string;
    reason: string;
    matched_rules: string[];
    indirect_chunks_sanitized: number;
  };
  scope_check: {
    in_scope: boolean;
    intent: string;
    employee_id: string | null;
    method: string;
    reason: string;
  };
  rag: {
    chunks_retrieved: number;
    max_vector_score: number;
    low_confidence: boolean;
    abstained: boolean;
  };
  tools_called: ToolCallTrace[];
  pii_redaction: {
    total_redactions: number;
    entity_types: string[];
    details: Array<{ entity_type: string; source: string; score?: number }>;
  };
  llm_provider: string;
  latency_ms: number;
}

export interface TicketInfo {
  created: boolean;
  ticket_id?: string;
  provider?: 'monday.com' | 'local_mock';
  external_id?: string | null;
  external_url?: string | null;
  category?: string;
  priority?: string;
  employee_id?: string | null;
  title?: string;
  status?: string;
  note?: string;
  fallback_reason?: string;
  error?: string;
}

export interface AgentResponse {
  answer: string;
  transcript: string;
  sources: SourceChunk[];
  ticket: TicketInfo | null;
  abstained: boolean;
  trace: GuardrailTrace;
  audio_base64: string | null;
  audio_mime: string | null;
  tts_error: string | null;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  channel: 'text' | 'voice';
  timestamp: string;
  sources?: SourceChunk[];
  ticket?: TicketInfo | null;
  abstained?: boolean;
  trace?: GuardrailTrace;
  audioUrl?: string | null;
  ttsError?: string | null;
}

export interface HealthStatus {
  status: string;
  postgres_pgvector: boolean;
  policy_chunks: number;
  mcp_server: boolean;
  mcp_tools: string[];
  llm_keys: { groq: boolean; gemini: boolean };
  models: {
    groq_primary: string;
    groq_guard: string;
    groq_whisper: string;
    gemini_fallback: string;
    embeddings: string;
    tts_voice: string;
  };
}

export interface StoredTicket {
  ticket_id: string;
  provider: string;
  external_id: string | null;
  external_url: string | null;
  employee_id: string | null;
  category: string;
  priority: string;
  title: string;
  status: string;
  created_at: string | null;
}

export interface AuditEntry {
  id: number;
  session_id: string | null;
  channel: string;
  employee_id: string | null;
  user_query_redacted: string;
  route: string;
  guard_status: string;
  guard_score: number | null;
  pii_entities_found: string[];
  sources_used: string[];
  tools_called: string[];
  latency_ms: number | null;
  created_at: string | null;
}
