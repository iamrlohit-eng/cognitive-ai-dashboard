import type { AuthStatus, ChatSource, FirewallLogItem, TelemetryData } from '../types';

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
  engine?: string;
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
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'can', 'could', 'did', 'do',
  'does', 'for', 'from', 'give', 'had', 'has', 'have', 'how', 'i', 'in', 'into',
  'is', 'it', 'its', 'me', 'more', 'my', 'of', 'on', 'or', 'our', 'please',
  'show', 'tell', 'that', 'the', 'their', 'them', 'there', 'these', 'they',
  'this', 'those', 'to', 'us', 'was', 'we', 'were', 'what', 'when', 'where',
  'which', 'who', 'whom', 'whose', 'why', 'will', 'with', 'would', 'you', 'your',
  'about', 'regarding', 'share', 'detail', 'details', 'info', 'information',
  'anything', 'something', 'everything', 'find', 'check', 'mention', 'mentioned',
  'say', 'says', 'said', 'document', 'documents', 'file', 'files', 'uploaded',
]);

function simNormalizeStem(word: string): string {
  if (word.length <= 3) return word;
  if (word.endsWith('ies') && word.length > 4) return word.slice(0, -3) + 'y';
  if (word.endsWith('ing') && word.length > 5) return word.slice(0, -3);
  if (word.endsWith('ed') && word.length > 4) return word.slice(0, -2);
  if (word.endsWith('es') && word.length > 4) return word.slice(0, -2);
  if (word.endsWith('s') && !word.endsWith('ss') && word.length > 3) return word.slice(0, -1);
  return word;
}

function simTokenize(text: string, keepStopwords = false): string[] {
  const raw = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (keepStopwords) return raw;
  const filtered = raw.filter((w) => !STOPWORDS.has(w));
  return filtered.length > 0 ? filtered : raw;
}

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
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  const blocks = normalized
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);

  const maxChunkChars = 720;
  const overlapChars = 120;
  const rawPieces: string[] = [];

  for (const block of blocks) {
    if (block.length <= maxChunkChars) {
      rawPieces.push(block);
      continue;
    }

    const sentences = block
      .split(/(?<=[.!?])\s+|\n+/)
      .map((s) => s.trim())
      .filter(Boolean);

    let current = '';
    for (const sentence of sentences) {
      if (sentence.length > maxChunkChars) {
        if (current) {
          rawPieces.push(current.trim());
          current = '';
        }
        let start = 0;
        while (start < sentence.length) {
          let end = Math.min(start + maxChunkChars, sentence.length);
          if (end < sentence.length) {
            const lastSpace = sentence.lastIndexOf(' ', end);
            if (lastSpace > start + 240) end = lastSpace;
          }
          const slice = sentence.slice(start, end).trim();
          if (slice) rawPieces.push(slice);
          if (end >= sentence.length) break;
          start = Math.max(start + 1, end - overlapChars);
        }
        continue;
      }

      const candidate = current ? `${current} ${sentence}` : sentence;
      if (candidate.length <= maxChunkChars) {
        current = candidate;
      } else {
        if (current) {
          rawPieces.push(current.trim());
          const overlapTail = current.slice(-overlapChars).trim();
          const tailBreak = overlapTail.indexOf(' ');
          const cleanTail =
            tailBreak > 0 && overlapTail.length > 40
              ? overlapTail.slice(tailBreak + 1)
              : '';
          current = cleanTail ? `${cleanTail} ${sentence}` : sentence;
        } else {
          current = sentence;
        }
      }
    }

    if (current.trim()) {
      rawPieces.push(current.trim());
    }
  }

  const created: SimChunkRecord[] = [];
  let idx = 1;
  for (const piece of rawPieces) {
    if (
      /%PDF-\d/i.test(piece) ||
      /\b\d+\s+\d+\s+obj\b/.test(piece) ||
      /\bendobj\b/.test(piece) ||
      /\/FlateDecode\b/.test(piece)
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
    /\b(password|passwd|pwd|phone|mobile|secret|api[_-]?key|token|aadhaar|aadhar|credit card|pan)\b/i.test(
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

  const isOverview =
    /\b(summarize|summary|overview|contents|what is in|whats in|describe|explain this|about this document|about the file|key points)\b/i.test(
      question
    );

  if (isOverview) {
    const step = Math.max(1, Math.floor(backendState.chunks.length / 4));
    const sampled: SimChunkRecord[] = [];
    for (let i = 0; i < backendState.chunks.length && sampled.length < 4; i += step) {
      sampled.push(backendState.chunks[i]);
    }
    return {
      ok: true,
      simulated: true,
      engine: 'hybrid-extractive',
      answer: sampled
        .map((c) => `• [${c.filename}, Chunk ${c.chunkId}] ${c.text.replace(/\s+/g, ' ').trim()}`)
        .join('\n'),
      sources: sampled.map((c) => ({ file: c.filename, chunk: c.chunkId, score: 0.92 })),
      confidence: 'High',
      trust_score: '92%',
    };
  }

  const questionWords = simTokenize(question, false);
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

  const qStems = questionWords.map(simNormalizeStem);
  const bigrams: string[] = [];
  for (let i = 0; i < questionWords.length - 1; i++) {
    bigrams.push(`${questionWords[i]} ${questionWords[i + 1]}`);
  }

  const scored = backendState.chunks
    .map((chunk) => {
      const lower = chunk.text.toLowerCase();
      const tokens = simTokenize(chunk.text, true);
      const stems = new Set(tokens.map(simNormalizeStem));
      let matches = 0;
      for (let i = 0; i < questionWords.length; i++) {
        if (lower.includes(questionWords[i]) || stems.has(qStems[i])) {
          matches++;
        }
      }
      let exactPhraseHit = false;
      let phraseBonus = 0;
      for (const bg of bigrams) {
        if (lower.includes(bg)) {
          exactPhraseHit = true;
          phraseBonus += 0.22;
        }
      }
      const coverage = matches / questionWords.length;
      const score = Math.min(1, coverage * 0.85 + Math.min(0.28, phraseBonus));
      return { chunk, score, exactPhraseHit };
    })
    .sort((a, b) => b.score - a.score);

  const best = scored[0];
  if (!best || best.score < 0.25) {
    return {
      ok: true,
      simulated: true,
      answer: "I don't know from your documents.",
      sources: [],
      confidence: 'Low',
      trust_score: `${Math.round((best?.score ?? 0) * 100)}%`,
    };
  }

  const topMatches = scored
    .filter((m) => m.score >= Math.max(0.25, best.score * 0.55))
    .slice(0, 3);
  const trustPct = Math.min(
    99,
    Math.max(76, Math.round(best.score * 100 + (best.exactPhraseHit ? 8 : 0)))
  );

  return {
    ok: true,
    simulated: true,
    engine: 'hybrid-extractive',
    answer: topMatches
      .map((m) => `[${m.chunk.filename}, Chunk ${m.chunk.chunkId}]\n${m.chunk.text}`)
      .join('\n\n'),
    sources: topMatches.map((m) => ({
      file: m.chunk.filename,
      chunk: m.chunk.chunkId,
      score: Number(m.score.toFixed(2)),
    })),
    confidence: best.score >= 0.45 || best.exactPhraseHit ? 'High' : 'Medium',
    trust_score: `${trustPct}%`,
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
      'How to upload files:\n1. Click "Upload File" in the Host Files column.\n2. Select any file (.pdf including scanned/image PDFs, .docx, .pptx, .xlsx, images, audio/video, .txt, .csv, .json, archives, or code).\n3. Cognitive AI extracts text, masks PII automatically, and assigns [CLEARED], [PII RISK], or [SECRETS].\n4. Click any file to inspect Scrubbed vs. Raw lines in the Editor.';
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
  content: string
): Promise<IngestResponse> {
  try {
    const res = await fetchWithTimeout(
      '/api/ingest',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename, content }),
      },
      20000
    );
    if (res.status === 413 || res.status === 400) {
      const errData = (await res.json().catch(() => ({}))) as { error?: string };
      return {
        ok: false,
        filename,
        message:
          errData.error ||
          (res.status === 413
            ? 'File exceeds 50 MB server limit.'
            : 'Invalid file content.'),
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
      pii_masked: Number(data.pii_masked ?? 0),
      secrets_found: Number(data.secrets_found ?? 0),
      chunks: Number(data.chunks ?? 1),
      scrubbed_content: data.scrubbed_content,
      message: data.message,
    };
  } catch {
    const scan = maskPII(content);
    const hash = getHash(content);
    const chunks = chunkText(scan.maskedText, filename);
    const sizeBytes = new Blob([content]).size;

    backendState.files.push({
      filename,
      sizeBytes,
      hash,
      piiCount: scan.piiCount,
      secretCount: scan.secretCount,
      chunksCount: chunks.length,
    });

    return {
      ok: true,
      simulated: true,
      filename,
      hash,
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
      25000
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
      engine: data.engine,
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
      model: data.model || 'llama-3.1-8b-instant',
    };
  } catch {
    return {
      provider: 'local',
      configured: false,
      model: 'llama-3.1-8b-instant',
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
      16000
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
        model: data.model ?? 'llama-3.1-8b-instant',
        answer: data.answer,
        sources: [],
        confidence: data.provider === 'groq-guard' ? 'Policy Guard' : 'Groq AI',
        trust_score: data.model ?? 'llama-3.1-8b-instant',
      };
    }

    if (data.missingKey) {
      return simulateHelpChat(question, true);
    }

    return {
      ok: false,
      offline: true,
      provider: 'groq',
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

// 6. Supabase Google OAuth & Email Auth -> same-origin /api/auth/*
// Kept strictly in JS memory (never localStorage/sessionStorage) as a fallback when iframe third-party cookies are partitioned.
let memorySessionToken: string | null = null;

export function setMemorySessionToken(token: string | null): void {
  memorySessionToken = token && token.trim() ? token.trim() : null;
}

function getAuthHeaders(extra: Record<string, string> = {}): Record<string, string> {
  if (!memorySessionToken) return extra;
  return {
    ...extra,
    Authorization: `Bearer ${memorySessionToken}`,
  };
}

export async function getAuthStatus(): Promise<AuthStatus> {
  try {
    const res = await fetchWithTimeout(
      '/api/auth/status',
      {
        credentials: 'include',
        headers: getAuthHeaders(),
      },
      3000
    );
    const data = (await res.json().catch(() => ({}))) as Partial<AuthStatus>;
    if (!data.authenticated && memorySessionToken) {
      // Clear stale in-memory token if server expired it
      memorySessionToken = null;
    }
    return {
      configured: Boolean(data.configured),
      authenticated: Boolean(data.authenticated),
      user: data.user ?? null,
      redirectUri: data.redirectUri,
      error: data.error,
    };
  } catch {
    return {
      configured: false,
      authenticated: false,
      user: null,
      error: 'Unable to check authentication status.',
    };
  }
}

export async function getGoogleAuthUrl(): Promise<{
  ok: boolean;
  flowId?: string;
  pollToken?: string;
  startUrl?: string;
  url?: string;
  error?: string;
}> {
  try {
    const query = `redirectTo=${encodeURIComponent(getClientCallbackUrl())}`;
    const res = await fetchWithTimeout(
      `/api/auth/url?${query}`,
      { credentials: 'include' },
      4000
    );
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      flowId?: string;
      pollToken?: string;
      startUrl?: string;
      url?: string;
      error?: string;
    };
    if (!res.ok || !data.url) {
      return {
        ok: false,
        error: data.error || 'Failed to generate Google sign-in URL.',
      };
    }
    return {
      ok: true,
      flowId: data.flowId,
      pollToken: data.pollToken,
      startUrl: data.startUrl,
      url: data.url,
    };
  } catch {
    return { ok: false, error: 'Unable to reach authentication server.' };
  }
}

export async function pollGoogleFlow(
  flowId: string,
  pollToken: string
): Promise<{
  ok: boolean;
  completed: boolean;
  authenticated?: boolean;
  user?: AuthStatus['user'];
  error?: string;
}> {
  try {
    const res = await fetchWithTimeout(
      '/api/auth/poll-flow',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ flowId, pollToken }),
      },
      4000
    );
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      completed?: boolean;
      authenticated?: boolean;
      user?: AuthStatus['user'];
      sessionToken?: string;
      error?: string;
    };
    if (!res.ok || !data.ok) {
      return { ok: false, completed: false, error: data.error };
    }
    if (typeof data.sessionToken === 'string') {
      setMemorySessionToken(data.sessionToken);
    }
    return {
      ok: true,
      completed: Boolean(data.completed),
      authenticated: Boolean(data.authenticated),
      user: data.user ?? null,
      error: data.error,
    };
  } catch {
    return { ok: false, completed: false };
  }
}

export async function exchangeGoogleCode(
  code: string,
  flowId: string
): Promise<{
  ok: boolean;
  authenticated?: boolean;
  user?: AuthStatus['user'];
  error?: string;
}> {
  try {
    const res = await fetchWithTimeout(
      '/api/auth/exchange',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ code, flowId }),
      },
      12000
    );
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      authenticated?: boolean;
      user?: AuthStatus['user'];
      sessionToken?: string;
      error?: string;
    };
    if (!res.ok || !data.ok) {
      return { ok: false, error: data.error || 'Google authentication failed.' };
    }
    if (typeof data.sessionToken === 'string') {
      setMemorySessionToken(data.sessionToken);
    }
    return {
      ok: true,
      authenticated: Boolean(data.authenticated),
      user: data.user ?? null,
    };
  } catch {
    return { ok: false, error: 'Unable to complete Google authentication.' };
  }
}

export async function logoutAuth(): Promise<boolean> {
  try {
    const res = await fetchWithTimeout(
      '/api/auth/logout',
      {
        method: 'POST',
        credentials: 'include',
        headers: getAuthHeaders(),
      },
      4000
    );
    memorySessionToken = null;
    return res.ok;
  } catch {
    memorySessionToken = null;
    return false;
  }
}

function getClientCallbackUrl(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    return `${window.location.origin}/auth/callback`;
  }
  return '/auth/callback';
}

export async function signInWithEmail(
  email: string,
  password: string
): Promise<{
  ok: boolean;
  authenticated?: boolean;
  unconfirmed?: boolean;
  invalidCredentials?: boolean;
  user?: AuthStatus['user'];
  error?: string;
}> {
  try {
    const res = await fetchWithTimeout(
      '/api/auth/signin',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email, password }),
      },
      12000
    );
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      authenticated?: boolean;
      unconfirmed?: boolean;
      invalidCredentials?: boolean;
      user?: AuthStatus['user'];
      sessionToken?: string;
      error?: string;
    };
    if (!res.ok || !data.ok) {
      return {
        ok: false,
        unconfirmed: Boolean(data.unconfirmed),
        invalidCredentials: Boolean(data.invalidCredentials),
        error: data.error || 'Sign-in failed.',
      };
    }
    if (typeof data.sessionToken === 'string') {
      setMemorySessionToken(data.sessionToken);
    }
    return {
      ok: true,
      authenticated: Boolean(data.authenticated),
      user: data.user ?? null,
    };
  } catch {
    return { ok: false, error: 'Unable to reach authentication server.' };
  }
}

export async function signUpWithEmail(
  email: string,
  password: string,
  fullName?: string,
  avatarUrl?: string
): Promise<{
  ok: boolean;
  authenticated?: boolean;
  unconfirmed?: boolean;
  invalidCredentials?: boolean;
  existingAccount?: boolean;
  message?: string;
  user?: AuthStatus['user'];
  error?: string;
}> {
  try {
    const res = await fetchWithTimeout(
      '/api/auth/signup',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          email,
          password,
          fullName: fullName?.trim() || undefined,
          avatarUrl: avatarUrl?.trim() || undefined,
          emailRedirectTo: getClientCallbackUrl(),
        }),
      },
      15000
    );
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      authenticated?: boolean;
      unconfirmed?: boolean;
      invalidCredentials?: boolean;
      existingAccount?: boolean;
      message?: string;
      user?: AuthStatus['user'];
      sessionToken?: string;
      error?: string;
    };
    if (!res.ok || !data.ok) {
      return {
        ok: false,
        unconfirmed: Boolean(data.unconfirmed),
        invalidCredentials: Boolean(data.invalidCredentials),
        existingAccount: Boolean(data.existingAccount),
        error: data.error || 'Sign-up failed.',
      };
    }
    if (typeof data.sessionToken === 'string') {
      setMemorySessionToken(data.sessionToken);
    }
    if (!data.user && !data.unconfirmed) {
      return signInWithEmail(email, password);
    }
    return {
      ok: true,
      authenticated: Boolean(data.authenticated),
      message: data.message,
      user: data.user ?? null,
    };
  } catch {
    return { ok: false, error: 'Unable to reach authentication server.' };
  }
}

export async function resendConfirmationEmail(email: string): Promise<{
  ok: boolean;
  message?: string;
  error?: string;
}> {
  try {
    const res = await fetchWithTimeout(
      '/api/auth/resend-confirmation',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          email,
          emailRedirectTo: getClientCallbackUrl(),
        }),
      },
      12000
    );
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      message?: string;
      error?: string;
    };
    if (!res.ok || !data.ok) {
      return { ok: false, error: data.error || 'Unable to resend confirmation email.' };
    }
    return { ok: true, message: data.message };
  } catch {
    return { ok: false, error: 'Unable to reach authentication server.' };
  }
}

export async function completeSessionFromToken(accessToken: string): Promise<{
  ok: boolean;
  authenticated?: boolean;
  user?: AuthStatus['user'];
  error?: string;
}> {
  try {
    const res = await fetchWithTimeout(
      '/api/auth/session-from-token',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ accessToken }),
      },
      12000
    );
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      authenticated?: boolean;
      user?: AuthStatus['user'];
      sessionToken?: string;
      error?: string;
    };
    if (!res.ok || !data.ok) {
      return { ok: false, error: data.error || 'Unable to verify confirmation token.' };
    }
    if (typeof data.sessionToken === 'string') {
      setMemorySessionToken(data.sessionToken);
    }
    return {
      ok: true,
      authenticated: Boolean(data.authenticated),
      user: data.user ?? null,
    };
  } catch {
    return { ok: false, error: 'Unable to reach authentication server.' };
  }
}

export async function requestPasswordReset(email: string): Promise<{
  ok: boolean;
  message?: string;
  error?: string;
}> {
  try {
    const res = await fetchWithTimeout(
      '/api/auth/forgot-password',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          email,
          redirectTo: getClientCallbackUrl(),
        }),
      },
      12000
    );
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      message?: string;
      error?: string;
    };
    if (!res.ok || !data.ok) {
      return { ok: false, error: data.error || 'Unable to send reset email.' };
    }
    return { ok: true, message: data.message };
  } catch {
    return { ok: false, error: 'Unable to reach authentication server.' };
  }
}

export async function resetPasswordWithToken(
  accessToken: string,
  newPassword: string
): Promise<{
  ok: boolean;
  authenticated?: boolean;
  user?: AuthStatus['user'];
  message?: string;
  error?: string;
}> {
  try {
    const res = await fetchWithTimeout(
      '/api/auth/reset-password',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ accessToken, newPassword }),
      },
      12000
    );
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      authenticated?: boolean;
      user?: AuthStatus['user'];
      sessionToken?: string;
      message?: string;
      error?: string;
    };
    if (!res.ok || !data.ok) {
      return { ok: false, error: data.error || 'Unable to update password.' };
    }
    if (typeof data.sessionToken === 'string') {
      setMemorySessionToken(data.sessionToken);
    }
    return {
      ok: true,
      authenticated: Boolean(data.authenticated),
      user: data.user ?? null,
      message: data.message,
    };
  } catch {
    return { ok: false, error: 'Unable to reach authentication server.' };
  }
}



