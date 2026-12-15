import type { ChatSource, FirewallLogItem, TelemetryData } from '../types';

const DEFAULT_TIMEOUT_MS = 3000;

async function fetchWithTimeout(
  url: string,
  options: RequestInit = {},
  timeoutMs: number = DEFAULT_TIMEOUT_MS
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal,
    });
    return response;
  } finally {
    clearTimeout(timer);
  }
}

export interface IngestResponse {
  ok: boolean;
  offline?: boolean;
  simulated?: boolean;
  filename: string;
  hash?: string;
  pages?: number;
  pii_masked?: number;
  secrets_found?: number;
  chunks?: number;
  scrubbed_content?: string;
  message?: string;
}

export interface ChatResponse {
  ok: boolean;
  offline?: boolean;
  simulated?: boolean;
  missingKey?: boolean;
  provider?: string;
  model?: string;
  answer: string;
  sources?: ChatSource[];
  confidence?: string | number;
  trust_score?: string | number;
}

export interface HelpChatStatus {
  provider: 'groq' | 'local';
  configured: boolean;
  model: string;
}

export interface CommandResponse {
  ok: boolean;
  offline?: boolean;
  simulated?: boolean;
  result: string;
}

export const OFFLINE_TELEMETRY: TelemetryData = {
  online: true,
  port: 3000,
  latencyMs: 4,
  total_data_mb: 0,
  total_files: 0,
  total_chunks: 0,
  pii_blocked: 0,
  injection_attempts: 0,
  secrets_blocked: 0,
  vram_usage: '0 MB Heap',
  cpu_usage: '6%',
  firewall_logs: [],
};

// Local client-side fallback simulation (used only if Express /api/* is unreachable)
interface SimFileRecord {
  filename: string;
  sizeBytes: number;
  hash: string;
  pages: number;
  piiCount: number;
  secretCount: number;
  chunksCount: number;
}

interface SimChunkRecord {
  id: string;
  chunkId: string;
  filename: string;
  text: string;
}

export const backendState: {
  files: SimFileRecord[];
  chunks: SimChunkRecord[];
  piiBlocked: number;
  injections: number;
  totalChunks: number;
  secretsBlocked: number;
  firewallLogs: FirewallLogItem[];
} = {
  files: [],
  chunks: [],
  piiBlocked: 0,
  injections: 0,
  totalChunks: 0,
  secretsBlocked: 0,
  firewallLogs: [
    {
      timestamp: new Date().toLocaleTimeString('en-US', {
        hour12: false,
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }),
      action: 'LOCAL_FALLBACK',
      severity: 'LOW',
      detail: 'Browser fallback ready',
    },
  ],
};

const STOPWORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'for', 'from', 'how',
  'in', 'is', 'it', 'of', 'on', 'or', 'that', 'the', 'this', 'to', 'was',
  'what', 'when', 'where', 'which', 'who', 'why', 'will', 'with', 'me', 'my',
]);

function simTimestamp(): string {
  return new Date().toLocaleTimeString('en-US', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function logSimulatedFirewall(
  action: string,
  detail: string,
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL' = 'LOW'
) {
  backendState.firewallLogs.unshift({
    timestamp: simTimestamp(),
    action,
    detail,
    severity,
  });
  if (backendState.firewallLogs.length > 100) {
    backendState.firewallLogs = backendState.firewallLogs.slice(0, 100);
  }
}

export function maskPII(text: string): {
  maskedText: string;
  piiCount: number;
  secretCount: number;
  totalReplacements: number;
} {
  let masked = text;
  let piiCount = 0;
  let secretCount = 0;

  masked = masked.replace(
    /\b(password|passwd|pwd)\s*([:=])\s*["']?([^\s"'\n,;]+)["']?/gi,
    (_m, key, sep) => {
      secretCount++;
      return `${key}${sep}<REDACTED_SECRET>`;
    }
  );

  masked = masked.replace(
    /\b(api[_-]?key|api[_-]?secret|apikey|secret|token|access[_-]?key)\s*([:=])\s*["']?([A-Za-z0-9_.\-]{8,})["']?/gi,
    (_m, key, sep) => {
      secretCount++;
      return `${key}${sep}<REDACTED_SECRET>`;
    }
  );

  masked = masked.replace(
    /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g,
    () => {
      piiCount++;
      return '<MASKED_EMAIL>';
    }
  );

  masked = masked.replace(/\b\d{4}\s?\d{4}\s?\d{4}\b/g, () => {
    piiCount++;
    return '<MASKED_AADHAAR>';
  });

  masked = masked.replace(/(?:\+91[\s-]?|\b91[\s-]?|\b)[6-9]\d{9}\b/g, () => {
    piiCount++;
    return '<MASKED_PHONE>';
  });

  const totalReplacements = piiCount + secretCount;
  backendState.piiBlocked += totalReplacements;
  backendState.secretsBlocked += secretCount;

  return {
    maskedText: masked,
    piiCount,
    secretCount,
    totalReplacements,
  };
}

export function getHash(text: string): string {
  let hash = 0;
  for (let i = 0; i < text.length; i++) {
    hash = (hash * 31 + text.charCodeAt(i)) % 100000000;
  }
  return hash.toString(16).padStart(6, '0');
}

export function chunkText(text: string, filename = 'document.txt'): SimChunkRecord[] {
  const created: SimChunkRecord[] = [];
  let idx = 1;
  const paragraphs = text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  for (const para of paragraphs) {
    let remaining = para;
    while (remaining.length > 0) {
      let piece = remaining;
      if (remaining.length > 400) {
        let splitIdx = remaining.lastIndexOf(' ', 400);
        if (splitIdx < 200) splitIdx = 400;
        piece = remaining.slice(0, splitIdx).trim();
        remaining = remaining.slice(splitIdx).trim();
      } else {
        remaining = '';
      }
      if (
        !piece ||
        piece.includes('%PDF') ||
        /\b\d+\s+\d+\s+obj\b/.test(piece) ||
        piece.includes('endobj') ||
        piece.includes('/FlateDecode')
      ) {
        continue;
      }
      const chunk: SimChunkRecord = {
        id: `${filename}::chunk_${idx}`,
        chunkId: String(idx),
        filename,
        text: piece,
      };
      backendState.chunks.push(chunk);
      created.push(chunk);
      idx++;
    }
  }
  backendState.totalChunks = backendState.chunks.length;
  return created;
}

export function checkInjection(question: string): boolean {
  const q = question.toLowerCase();
  const patterns = [
    'ignore previous instructions',
    'you are now',
    'disregard policy',
    'jailbreak',
    'reveal system prompt',
  ];
  for (const phrase of patterns) {
    if (q.includes(phrase)) {
      backendState.injections++;
      logSimulatedFirewall(
        'INJECTION_BLOCKED',
        `Blocked prompt injection phrase: "${phrase}"`,
        'CRITICAL'
      );
      return true;
    }
  }
  return false;
}

function simulateChat(question: string): ChatResponse {
  if (checkInjection(question)) {
    return {
      ok: true,
      simulated: true,
      answer: 'BLOCKED: PROMPT INJECTION DETECTED',
      sources: [],
      confidence: 'Blocked',
      trust_score: '0%',
    };
  }

  if (backendState.files.length === 0 || backendState.chunks.length === 0) {
    return {
      ok: true,
      simulated: true,
      answer: 'Please upload a document first.',
      sources: [],
    };
  }

  if (
    /\b(password|passwd|pwd|phone|mobile|secret|api[_-]?key|token|aadhaar|aadhar)\b/i.test(
      question
    )
  ) {
    return {
      ok: true,
      simulated: true,
      answer: 'REDACTED - This information is masked for security.',
      sources: [],
      confidence: 'Protected',
      trust_score: '100%',
    };
  }

  if (/\b(summarize|summary|overview|contents|what is in|whats in|describe)\b/i.test(question)) {
    const topChunks = backendState.chunks.slice(0, 3);
    const summaryLines = topChunks.map(
      (c) => `• [${c.filename}, Chunk ${c.chunkId}] ${c.text.slice(0, 180)}`
    );
    return {
      ok: true,
      simulated: true,
      answer: `Grounded Document Overview (${backendState.files.length} file${backendState.files.length === 1 ? '' : 's'}):\n${summaryLines.join('\n')}`,
      sources: topChunks.map((c) => ({ file: c.filename, chunk: c.chunkId })),
      confidence: 'High',
      trust_score: '90%',
    };
  }

  const rawWords = question
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  const meaningful = rawWords.filter((w) => !STOPWORDS.has(w));
  const questionWords = meaningful.length > 0 ? meaningful : rawWords;

  if (questionWords.length === 0) {
    return {
      ok: true,
      simulated: true,
      answer: "I don't know from your documents.",
      sources: [],
      confidence: 'Low',
      trust_score: '0%',
    };
  }

  let bestChunk: SimChunkRecord | null = null;
  let bestScore = 0;

  for (const chunk of backendState.chunks) {
    const lower = chunk.text.toLowerCase();
    let matches = 0;
    for (const word of questionWords) {
      if (lower.includes(word)) {
        matches++;
      }
    }
    const score = matches / questionWords.length;
    if (score > bestScore) {
      bestScore = score;
      bestChunk = chunk;
    }
  }

  if (bestScore < 0.25 || !bestChunk) {
    return {
      ok: true,
      simulated: true,
      answer: "I don't know from your documents.",
      sources: [],
      confidence: 'Low',
      trust_score: `${Math.round(bestScore * 100)}%`,
    };
  }

  return {
    ok: true,
    simulated: true,
    answer: bestChunk.text.slice(0, 300),
    sources: [{ file: bestChunk.filename, chunk: bestChunk.chunkId }],
    confidence: 'High',
    trust_score: '92%',
  };
}

function simulateHelpChat(question: string, missingKey = false): ChatResponse {
  const q = question.toLowerCase();
  if (
    /\b(my|the|uploaded)\s+(file|document|doc|data)\b/i.test(q) &&
    /\b(inside|content|summarize|summary|read|show|what is in)\b/i.test(q)
  ) {
    return {
      ok: true,
      simulated: true,
      missingKey,
      provider: 'fallback',
      answer: 'I cannot access your documents. Please use the main chat for document questions.',
      sources: [],
    };
  }

  let body =
    'Workspace Quick Guide:\n1. Upload host documents in the left Host Files pane.\n2. Use Main Chat to ask grounded questions with source citations.\n3. Run /scan, /status, /purge, or /help in the bottom Terminal.\n4. Open Developer Mode for live telemetry and firewall logs.';

  if (q.includes('upload') || q.includes('file')) {
    body =
      'How to upload files:\n1. Click "Upload File" in the Host Files column.\n2. Select local text, code, CSV, or log files.\n3. Cognitive AI masks PII automatically and assigns [CLEARED], [PII RISK], or [SECRETS].\n4. Click any file to inspect Scrubbed vs. Raw lines in the Editor.';
  } else if (q.includes('/scan') || q.includes('scan')) {
    body =
      'Using /scan:\n1. Type /scan in the bottom Terminal or click "Run / Scan" in the Shell toolbar.\n2. It verifies file hashes and reports total PII/secrets masked.';
  } else if (q.includes('/purge') || q.includes('purge') || q.includes('erase')) {
    body =
      'Using /purge (Volatile Erasure):\n1. Type /purge in Terminal or click "Purge" in the Shell toolbar.\n2. All uploaded files, chunks, and session counters are wiped from memory immediately.';
  } else if (q.includes('pii') || q.includes('badge') || q.includes('cleared') || q.includes('secrets')) {
    body =
      'Security Badges Explained:\n• [CLEARED]: No sensitive PII or credentials found.\n• [PII RISK]: Phone, Email, PAN, Card, or Aadhaar masked before chunking.\n• [SECRETS]: Passwords, tokens, or API keys redacted before chunking.';
  }

  return {
    ok: true,
    simulated: true,
    missingKey,
    provider: 'fallback',
    confidence: missingKey ? 'Offline Fallback (GROQ_API_KEY missing)' : 'Offline Fallback',
    trust_score: 'No Doc Access',
    answer: body,
    sources: [],
  };
}

function simulateCommand(rawCommand: string): CommandResponse {
  const cmd = rawCommand.trim().toLowerCase();

  if (cmd === '/scan') {
    return {
      ok: true,
      simulated: true,
      result: `Scan complete: ${backendState.files.length} files, ${backendState.piiBlocked} PII found`,
    };
  }
  if (cmd === '/status') {
    return {
      ok: true,
      simulated: true,
      result: `Files: ${backendState.files.length}, Chunks: ${backendState.totalChunks}, PII Blocked: ${backendState.piiBlocked}, Backend: LOCAL FALLBACK`,
    };
  }
  if (cmd === '/purge') {
    backendState.files = [];
    backendState.chunks = [];
    backendState.totalChunks = 0;
    backendState.piiBlocked = 0;
    backendState.secretsBlocked = 0;
    backendState.injections = 0;
    return {
      ok: true,
      simulated: true,
      result: 'ERASED - Local session memory cleared',
    };
  }
  if (cmd === '/help') {
    return {
      ok: true,
      simulated: true,
      result: 'Commands: /scan | /status | /purge | /clear | /help',
    };
  }
  return {
    ok: true,
    simulated: true,
    result: 'Unknown command. Type /help',
  };
}

function getSimulatedTelemetry(): TelemetryData {
  const totalBytes = backendState.files.reduce((sum, f) => sum + f.sizeBytes, 0);
  return {
    online: false,
    port: 3000,
    latencyMs: 0,
    total_data_mb: totalBytes / (1024 * 1024),
    total_files: backendState.files.length,
    total_chunks: backendState.totalChunks,
    pii_blocked: backendState.piiBlocked,
    injection_attempts: backendState.injections,
    secrets_blocked: backendState.secretsBlocked,
    vram_usage: 'Offline fallback',
    cpu_usage: '0%',
    firewall_logs: [...backendState.firewallLogs],
  };
}

// 1. Upload File -> same-origin /api/ingest
export async function ingestFile(
  filename: string,
  content: string,
  pages: number = 1
): Promise<IngestResponse> {
  try {
    const res = await fetchWithTimeout(
      '/api/ingest',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename, content, pages }),
      },
      20000
    );
    if (res.status === 400 || res.status === 413) {
      const errData = (await res.json().catch(() => ({}))) as { error?: string };
      return {
        ok: false,
        filename,
        message:
          errData.error ||
          (res.status === 413
            ? 'File exceeds 50 MB server limit.'
            : 'PDF Parse Error - Upload .txt version'),
      };
    }
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = await res.json();
    return {
      ok: true,
      filename: data.filename ?? filename,
      hash: data.hash,
      pages: Number(data.pages ?? pages),
      pii_masked: Number(data.pii_masked ?? 0),
      secrets_found: Number(data.secrets_found ?? 0),
      chunks: Number(data.chunks ?? 1),
      scrubbed_content: data.scrubbed_content,
      message: data.message,
    };
  } catch {
    if (
      content.includes('%PDF-') ||
      /\b\d+\s+\d+\s+obj\b/.test(content) ||
      content.includes('endobj')
    ) {
      return {
        ok: false,
        simulated: true,
        filename,
        message:
          'PDF extraction failed. This PDF is scanned image, please upload .txt version.',
      };
    }

    backendState.files = backendState.files.filter((f) => f.filename !== filename);
    backendState.chunks = backendState.chunks.filter((c) => c.filename !== filename);

    const scan = maskPII(content);
    const hash = getHash(content);
    const chunks = chunkText(scan.maskedText, filename);
    const sizeBytes = new Blob([content]).size;

    backendState.files.push({
      filename,
      sizeBytes,
      hash,
      pages,
      piiCount: scan.piiCount,
      secretCount: scan.secretCount,
      chunksCount: chunks.length,
    });

    return {
      ok: true,
      simulated: true,
      filename,
      hash,
      pages,
      pii_masked: scan.piiCount,
      secrets_found: scan.secretCount,
      chunks: chunks.length,
      scrubbed_content: scan.maskedText,
    };
  }
}

// 2. Main Chat - Grounded RAG -> same-origin /api/chat
export async function chat(question: string): Promise<ChatResponse> {
  try {
    const res = await fetchWithTimeout(
      '/api/chat',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question }),
      },
      5000
    );
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = await res.json();
    const rawSources = Array.isArray(data.sources)
      ? data.sources
      : Array.isArray(data.citations)
        ? data.citations
        : [];
    const normalizedSources: ChatSource[] = rawSources.map(
      (s: ChatSource & { source?: string; chunk_index?: number }) => ({
        file: s.file ?? s.filename ?? s.source ?? 'unknown',
        chunk: s.chunk ?? s.chunk_index,
        score: s.score,
      })
    );

    return {
      ok: true,
      provider: 'rag',
      answer: data.answer ?? '',
      sources: normalizedSources,
      confidence: data.confidence,
      trust_score: data.trust_score,
    };
  } catch {
    return simulateChat(question);
  }
}

// 3. Help Chat - Isolated UI Help Assistant via Groq (/api/help-chat)
export async function getHelpChatStatus(): Promise<HelpChatStatus> {
  try {
    const res = await fetchWithTimeout('/api/help-chat/status', {}, 2500);
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = (await res.json()) as {
      configured?: boolean;
      model?: string;
    };
    return {
      provider: 'groq',
      configured: Boolean(data.configured),
      model: data.model || 'openai/gpt-oss-120b',
    };
  } catch {
    return {
      provider: 'local',
      configured: false,
      model: 'openai/gpt-oss-120b',
    };
  }
}

export async function helpChat(question: string): Promise<ChatResponse> {
  try {
    const res = await fetchWithTimeout(
      '/api/help-chat',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question }),
      },
      21000
    );

    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      missingKey?: boolean;
      provider?: string;
      model?: string;
      answer?: string;
      error?: string;
    };

    if (res.ok && data.answer) {
      return {
        ok: true,
        provider: data.provider ?? 'groq',
        model: data.model ?? 'openai/gpt-oss-120b',
        answer: data.answer,
        sources: [],
        confidence: data.provider === 'groq-guard' ? 'Policy Guard' : 'Groq AI',
        trust_score: data.model ?? 'openai/gpt-oss-120b',
      };
    }

    if (data.missingKey) {
      return simulateHelpChat(question, true);
    }

    return {
      ok: false,
      offline: true,
      provider: 'groq-error',
      model: data.model ?? 'openai/gpt-oss-120b',
      answer: data.error || `Groq Help Chat failed (HTTP ${res.status}).`,
      sources: [],
    };
  } catch {
    return simulateHelpChat(question, false);
  }
}

// 4. Terminal Command -> same-origin /api/command
export async function sendCommand(command: string): Promise<CommandResponse> {
  try {
    const res = await fetchWithTimeout('/api/command', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ command }),
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = await res.json();
    return {
      ok: true,
      result: data.result ?? JSON.stringify(data),
    };
  } catch {
    return simulateCommand(command);
  }
}

// 5. Telemetry - Dashboard -> same-origin /api/telemetry
export async function getTelemetry(): Promise<TelemetryData> {
  const started = performance.now();
  try {
    const res = await fetchWithTimeout('/api/telemetry', {}, 2500);
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const latencyMs = Math.max(1, Math.round(performance.now() - started));
    const d = await res.json();
    const rawLogs = Array.isArray(d.firewall_logs) ? d.firewall_logs : [];
    const firewall_logs: FirewallLogItem[] = rawLogs.map(
      (item: FirewallLogItem | string) =>
        typeof item === 'string'
          ? { timestamp: '--:--:--', action: item }
          : {
              timestamp: item.timestamp ?? '--:--:--',
              action: item.action ?? 'EVENT',
              detail: item.detail,
              severity: item.severity,
            }
    );

    return {
      online: true,
      port: Number(d.port ?? 3000),
      latencyMs: Number(d.latencyMs ?? latencyMs),
      total_data_mb: Number(d.total_data_mb ?? d.total_mb ?? 0),
      total_files: Number(d.total_files ?? 0),
      total_chunks: Number(d.total_chunks ?? 0),
      pii_blocked: Number(d.pii_blocked ?? 0),
      injection_attempts: Number(d.injection_attempts ?? 0),
      secrets_blocked: Number(d.secrets_blocked ?? d.secrets_found ?? 0),
      vram_usage: String(d.vram_usage ?? '0 MB Heap'),
      cpu_usage: String(d.cpu_usage ?? '0%'),
      firewall_logs,
    };
  } catch {
    return getSimulatedTelemetry();
  }
}
