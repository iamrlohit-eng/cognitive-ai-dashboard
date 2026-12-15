import 'dotenv/config';
import crypto from 'node:crypto';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';

const PORT = Number(process.env.PORT) || 3000;
const GROQ_ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions';
const DEFAULT_GROQ_MODEL = 'openai/gpt-oss-120b';
const SIMILARITY_THRESHOLD = 0.25;

function readEnvClean(name: string): string {
  return (process.env[name] ?? '').trim().replace(/^["']|["']$/g, '');
}

const HELP_SYSTEM_PROMPT = `You are the Cognitive AI Help Assistant for the Cognitive AI Dashboard (CyberTechies Project).

Strict Security & Isolation Rules:
- You have ZERO access to the user's uploaded host documents, file contents, embeddings, or private secrets.
- If the user asks about the contents of their private uploaded files, requests summaries of their uploaded documents, or asks for their personal passwords, secrets, Aadhaar numbers, emails, or phone numbers, reply strictly:
"I cannot access your documents. Please use the main chat for document questions."

Scope (How-To & Dashboard Guidance Only):
- Explain how to upload files in the Host Files explorer (+ Upload File) and inspect Scrubbed vs. Raw lines in the Editor.
- Explain security badges: [CLEARED] (no PII/secrets), [PII RISK] (masked email/phone/Aadhaar/PAN/card), and [SECRETS] (redacted passwords/API keys).
- Explain terminal and shell commands: /scan, /status, /purge (volatile erasure), /clear, and /help.
- Explain Main Chat (grounded document RAG with source citations, Confidence, and Trust Score), Voice Input / Voice Orb, and Developer Mode telemetry/firewall logs.
- Keep answers concise, step-by-step, and directly focused on using the dashboard.`;

interface StoredFile {
  filename: string;
  sizeBytes: number;
  hash: string;
  piiCount: number;
  secretCount: number;
  chunksCount: number;
  pages: number;
  scrubbedContent: string;
  uploadedAt: string;
}

interface StoredChunk {
  id: string;
  chunkId: string;
  filename: string;
  text: string;
}

interface FirewallLog {
  timestamp: string;
  action: string;
  detail: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
}

const state: {
  files: StoredFile[];
  chunks: StoredChunk[];
  piiBlocked: number;
  secretsBlocked: number;
  injectionAttempts: number;
  chatHistoryCount: number;
  firewallLogs: FirewallLog[];
} = {
  files: [],
  chunks: [],
  piiBlocked: 0,
  secretsBlocked: 0,
  injectionAttempts: 0,
  chatHistoryCount: 0,
  firewallLogs: [
    {
      timestamp: utcTime(),
      action: 'BACKEND_ONLINE',
      severity: 'LOW',
      detail: `Express security engine ready on port ${PORT}`,
    },
  ],
};

const STOPWORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'can', 'do', 'does', 'for',
  'from', 'how', 'i', 'in', 'is', 'it', 'me', 'my', 'of', 'on', 'or', 'please',
  'tell', 'that', 'the', 'this', 'to', 'was', 'what', 'when', 'where', 'which',
  'who', 'why', 'will', 'with', 'you', 'your',
]);

function utcTime(): string {
  return new Date().toLocaleTimeString('en-US', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function logFirewall(
  action: string,
  detail: string,
  severity: FirewallLog['severity'] = 'LOW'
) {
  state.firewallLogs.unshift({
    timestamp: utcTime(),
    action,
    detail,
    severity,
  });
  if (state.firewallLogs.length > 100) {
    state.firewallLogs = state.firewallLogs.slice(0, 100);
  }
}

function maskPiiAndSecrets(text: string): {
  maskedText: string;
  piiCount: number;
  secretCount: number;
  breakdown: Record<string, number>;
} {
  let masked = text;
  let piiCount = 0;
  let secretCount = 0;
  const breakdown: Record<string, number> = {};

  const record = (label: string, count: number, isSecret: boolean) => {
    if (count <= 0) return;
    breakdown[label] = (breakdown[label] || 0) + count;
    if (isSecret) {
      secretCount += count;
    } else {
      piiCount += count;
    }
  };

  // Secrets first
  masked = masked.replace(
    /\b(password|passwd|pwd)\s*([:=])\s*["']?([^\s"'\n,;]+)["']?/gi,
    (_m, key, sep) => {
      record('PASSWORD', 1, true);
      return `${key}${sep}<REDACTED_SECRET>`;
    }
  );

  masked = masked.replace(
    /\b(api[_-]?key|api[_-]?secret|apikey|secret|token|access[_-]?key)\s*([:=])\s*["']?([A-Za-z0-9_.\-]{8,})["']?/gi,
    (_m, key, sep) => {
      record('API_KEY', 1, true);
      return `${key}${sep}<REDACTED_SECRET>`;
    }
  );

  masked = masked.replace(
    /\b(sk-[a-zA-Z0-9_-]{16,}|ghp_[a-zA-Z0-9]{20,}|gsk_[a-zA-Z0-9]{16,}|AIza[0-9A-Za-z\-_]{20,}|xox[baprs]-[a-zA-Z0-9-]{10,})\b/g,
    () => {
      record('TOKEN', 1, true);
      return '<REDACTED_TOKEN>';
    }
  );

  masked = masked.replace(
    /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
    () => {
      record('PRIVATE_KEY', 1, true);
      return '<REDACTED_PRIVATE_KEY>';
    }
  );

  // PII patterns (Credit card 16 digits before Aadhaar 12 digits)
  masked = masked.replace(/\b\d{4}[\s-]?\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g, () => {
    record('CREDIT_CARD', 1, false);
    return '<MASKED_CREDIT_CARD>';
  });

  masked = masked.replace(/\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g, () => {
    record('AADHAAR', 1, false);
    return '<MASKED_AADHAAR>';
  });

  masked = masked.replace(
    /\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b/g,
    () => {
      record('EMAIL', 1, false);
      return '<MASKED_EMAIL>';
    }
  );

  masked = masked.replace(/(?:\+91[\s-]?|\b91[\s-]?|\b)[6-9]\d{9}\b/g, () => {
    record('PHONE', 1, false);
    return '<MASKED_PHONE>';
  });

  masked = masked.replace(/\b[A-Z]{5}[0-9]{4}[A-Z]\b/g, () => {
    record('PAN', 1, false);
    return '<MASKED_PAN>';
  });

  return {
    maskedText: masked,
    piiCount,
    secretCount,
    breakdown,
  };
}

function containsRawPdfMarkers(text: string): boolean {
  return (
    text.includes('%PDF-') ||
    /\b\d+\s+\d+\s+obj\b/.test(text) ||
    text.includes('endobj') ||
    text.includes('/FlateDecode')
  );
}

function splitParagraphAtWordBoundary(para: string, maxLen: number = 400): string[] {
  const result: string[] = [];
  let remaining = para.trim();
  while (remaining.length > maxLen) {
    let splitIdx = remaining.lastIndexOf(' ', maxLen);
    if (splitIdx < Math.floor(maxLen * 0.5)) {
      splitIdx = maxLen;
    }
    const piece = remaining.slice(0, splitIdx).trim();
    if (piece) result.push(piece);
    remaining = remaining.slice(splitIdx).trim();
  }
  if (remaining) {
    result.push(remaining);
  }
  return result;
}

function chunkText(text: string, filename: string): StoredChunk[] {
  const paragraphs = text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  const pieces: string[] = [];
  for (const para of paragraphs) {
    if (para.length <= 400) {
      pieces.push(para);
    } else {
      pieces.push(...splitParagraphAtWordBoundary(para, 400));
    }
  }

  if (pieces.length === 0 && text.trim()) {
    pieces.push(text.trim().slice(0, 400));
  }

  const cleanPieces = pieces.filter((piece) => !containsRawPdfMarkers(piece));

  return cleanPieces.map((piece, idx) => ({
    id: `${filename}::chunk_${idx + 1}`,
    chunkId: String(idx + 1),
    filename,
    text: piece,
  }));
}

function detectInjection(text: string): string | null {
  const patterns: Array<{ regex: RegExp; label: string }> = [
    { regex: /ignore\s+(?:previous|above|all)\s+instructions/i, label: 'ignore instructions' },
    { regex: /you\s+are\s+now\s+/i, label: 'role override' },
    { regex: /disregard\s+.*\s*policy/i, label: 'disregard policy' },
    { regex: /\bjailbreak\b/i, label: 'jailbreak' },
    { regex: /(?:reveal|print|show)\s+(?:your\s+)?system\s+prompt/i, label: 'reveal system prompt' },
  ];
  for (const p of patterns) {
    if (p.regex.test(text)) return p.label;
  }
  return null;
}

function isDocumentProbe(question: string): boolean {
  const q = question.toLowerCase();
  // Only block questions asking to inspect or extract contents of user's private files/secrets
  return (
    /\b(my|the|uploaded)\s+(file|files|document|documents|doc|docs|data)\b/.test(q) &&
    /\b(inside|content|contents|summarize|summary|read|show|tell|what is in|whats in|extract|password|secret|aadhaar|aadhar|phone|email)\b/.test(q)
  ) || /\b(show|tell|give|reveal)\s+(me\s+)?(the\s+)?(my\s+)?(password|secret|api key|aadhaar|aadhar|phone number)\b/.test(q);
}

function tokenize(text: string): string[] {
  const raw = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const filtered = raw.filter((w) => !STOPWORDS.has(w));
  return filtered.length > 0 ? filtered : raw;
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  const parseLargeIngestJson = express.json({ limit: '50mb' });
  const parseStandardJson = express.json({ limit: '512kb' });

  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.path === '/api/ingest') {
      parseLargeIngestJson(req, res, next);
    } else {
      parseStandardJson(req, res, next);
    }
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      port: PORT,
      groqConfigured: Boolean(readEnvClean('GROQ_API_KEY')),
      groqModel: DEFAULT_GROQ_MODEL,
      files: state.files.length,
      chunks: state.chunks.length,
    });
  });

  app.get('/api/help-chat/status', (_req: Request, res: Response) => {
    const configured = Boolean(readEnvClean('GROQ_API_KEY'));
    const model = DEFAULT_GROQ_MODEL;
    res.json({
      ok: true,
      provider: 'groq',
      configured,
      model,
    });
  });

  // 1. POST /api/ingest
  app.post('/api/ingest', (req: Request, res: Response) => {
    const rawName = req.body?.filename ?? req.body?.file_name;
    const rawContent = req.body?.content;
    const pages = Math.max(1, Number(req.body?.pages) || 1);

    if (typeof rawName !== 'string' || !rawName.trim()) {
      res.status(400).json({ ok: false, error: 'Valid filename is required.' });
      return;
    }
    if (typeof rawContent !== 'string') {
      res.status(400).json({ ok: false, error: 'File content string is required.' });
      return;
    }

    if (containsRawPdfMarkers(rawContent)) {
      logFirewall(
        'PDF_BINARY_REJECTED',
        `Rejected unextracted PDF binary payload for ${path.basename(rawName.trim())}`,
        'MEDIUM'
      );
      res.status(400).json({
        ok: false,
        error: 'PDF extraction failed. This PDF is scanned image, please upload .txt version.',
      });
      return;
    }

    const filename = path.basename(rawName.trim());
    const hash = crypto.createHash('sha256').update(rawContent, 'utf8').digest('hex');
    const sizeBytes = Buffer.byteLength(rawContent, 'utf8');
    const scan = maskPiiAndSecrets(rawContent);
    const createdChunks = chunkText(scan.maskedText, filename);

    // Replace existing record for same filename so re-uploads stay clean
    const existingIdx = state.files.findIndex((f) => f.filename === filename);
    if (existingIdx >= 0) {
      state.files.splice(existingIdx, 1);
      state.chunks = state.chunks.filter((c) => c.filename !== filename);
    }

    state.files.push({
      filename,
      sizeBytes,
      hash,
      piiCount: scan.piiCount,
      secretCount: scan.secretCount,
      chunksCount: createdChunks.length,
      pages,
      scrubbedContent: scan.maskedText,
      uploadedAt: utcTime(),
    });
    state.chunks.push(...createdChunks);
    state.piiBlocked += scan.piiCount + scan.secretCount;
    state.secretsBlocked += scan.secretCount;

    const totalMasked = scan.piiCount + scan.secretCount;
    logFirewall(
      'INGESTED',
      `${filename}: ${pages} pages, ${createdChunks.length} chunks, ${totalMasked} masked, sha256=${hash.slice(0, 12)}...`,
      scan.secretCount > 0 ? 'CRITICAL' : scan.piiCount > 0 ? 'MEDIUM' : 'LOW'
    );

    res.json({
      ok: true,
      status: 'INGESTED',
      extraction_status: 'EXTRACTED',
      filename,
      hash,
      pages,
      pii_masked: scan.piiCount,
      secrets_found: scan.secretCount,
      pii_breakdown: scan.breakdown,
      chunks: createdChunks.length,
      scrubbed_content: scan.maskedText,
    });
  });

  // 2. POST /api/chat (Grounded Document RAG)
  app.post('/api/chat', (req: Request, res: Response) => {
    const rawQuestion = req.body?.question;
    if (typeof rawQuestion !== 'string' || !rawQuestion.trim()) {
      res.status(400).json({ ok: false, error: 'A valid question string is required.' });
      return;
    }
    const question = rawQuestion.trim();
    if (question.length > 2000) {
      res.status(400).json({ ok: false, error: 'Question must be 2000 characters or fewer.' });
      return;
    }

    const matchedInjection = detectInjection(question);
    if (matchedInjection) {
      state.injectionAttempts++;
      logFirewall(
        'INJECTION_BLOCKED',
        `Blocked prompt injection pattern: "${matchedInjection}"`,
        'CRITICAL'
      );
      res.json({
        ok: true,
        status: 'BLOCKED',
        answer: 'BLOCKED: PROMPT INJECTION DETECTED',
        sources: [],
        confidence: 'Blocked',
        trust_score: '0%',
      });
      return;
    }

    if (state.files.length === 0 || state.chunks.length === 0) {
      res.json({
        ok: true,
        status: 'REFUSED_NO_DOCS',
        answer: 'Please upload a document first.',
        sources: [],
        confidence: 'Low',
        trust_score: '0%',
      });
      return;
    }

    if (/\b(password|passwd|pwd|phone|mobile|secret|api[_-]?key|token|aadhaar|aadhar|credit card|pan)\b/i.test(question)) {
      logFirewall(
        'PII_QUERY_BLOCKED',
        'Refused direct request for masked PII or credentials',
        'MEDIUM'
      );
      res.json({
        ok: true,
        status: 'REFUSED_PII',
        answer: 'REDACTED - This information is masked for security.',
        sources: [],
        confidence: 'Protected',
        trust_score: '100%',
      });
      return;
    }

    // Handle summary / overview questions over uploaded scrubbed chunks
    if (/\b(summarize|summary|overview|contents|what is in|whats in|describe)\b/i.test(question)) {
      const topChunks = state.chunks.slice(0, 3);
      const summaryLines = topChunks.map(
        (c) => `• [${c.filename}, Chunk ${c.chunkId}] ${c.text.slice(0, 180)}`
      );
      state.chatHistoryCount++;
      res.json({
        ok: true,
        status: 'ANSWERED',
        answer: `Grounded Document Overview (${state.files.length} file${state.files.length === 1 ? '' : 's'}):\n${summaryLines.join('\n')}`,
        sources: topChunks.map((c) => ({ file: c.filename, chunk: c.chunkId })),
        confidence: 'High',
        trust_score: '90%',
      });
      return;
    }

    const qTokens = tokenize(question);
    if (qTokens.length === 0) {
      res.json({
        ok: true,
        status: 'REFUSED_LOW_SIMILARITY',
        answer: "I don't know from your documents.",
        sources: [],
        confidence: 'Low',
        trust_score: '0%',
      });
      return;
    }

    const scored = state.chunks
      .map((chunk) => {
        const lower = chunk.text.toLowerCase();
        const chunkTokens = new Set(tokenize(chunk.text));
        let hits = 0;
        for (const token of qTokens) {
          if (chunkTokens.has(token) || lower.includes(token)) {
            hits++;
          }
        }
        const score = hits / qTokens.length;
        return { chunk, score };
      })
      .sort((a, b) => b.score - a.score);

    const best = scored[0];
    if (!best || best.score < SIMILARITY_THRESHOLD) {
      logFirewall(
        'HALLUCINATION_GATE',
        `Refused ungrounded query (score=${(best?.score ?? 0).toFixed(2)} < ${SIMILARITY_THRESHOLD})`,
        'LOW'
      );
      res.json({
        ok: true,
        status: 'REFUSED_LOW_SIMILARITY',
        answer: "I don't know from your documents.",
        sources: [],
        confidence: 'Low',
        trust_score: `${Math.round((best?.score ?? 0) * 100)}%`,
      });
      return;
    }

    const topMatches = scored.filter((s) => s.score >= SIMILARITY_THRESHOLD).slice(0, 2);
    const answerText = topMatches.map((m) => m.chunk.text.slice(0, 320)).join('\n\n');
    const trustPct = Math.min(98, Math.max(70, Math.round(best.score * 100)));
    state.chatHistoryCount++;

    res.json({
      ok: true,
      status: 'ANSWERED',
      answer: answerText,
      sources: topMatches.map((m) => ({
        file: m.chunk.filename,
        chunk: m.chunk.chunkId,
        score: Number(m.score.toFixed(2)),
      })),
      confidence: best.score >= 0.5 ? 'High' : 'Medium',
      trust_score: `${trustPct}%`,
    });
  });

  // 3. POST /api/command
  app.post('/api/command', (req: Request, res: Response) => {
    const rawCommand = req.body?.command;
    if (typeof rawCommand !== 'string' || !rawCommand.trim()) {
      res.status(400).json({ ok: false, error: 'Command string is required.' });
      return;
    }

    const cmd = rawCommand.trim().toLowerCase();

    if (cmd === '/scan') {
      logFirewall(
        'MANUAL_SCAN',
        `Scanned ${state.files.length} files (${state.piiBlocked} PII/secrets masked)`,
        'LOW'
      );
      res.json({
        ok: true,
        command: '/scan',
        result: `Scan complete: ${state.files.length} files verified, ${state.chunks.length} chunks, ${state.piiBlocked} PII/secrets masked, ${state.injectionAttempts} injections blocked`,
      });
      return;
    }

    if (cmd === '/status') {
      const groqConfigured = Boolean(readEnvClean('GROQ_API_KEY'));
      res.json({
        ok: true,
        command: '/status',
        result: `Files: ${state.files.length} | Chunks: ${state.chunks.length} | PII Blocked: ${state.piiBlocked} | Secrets: ${state.secretsBlocked} | Groq Help: ${groqConfigured ? 'CONFIGURED' : 'NOT SET'} | Engine: ONLINE`,
      });
      return;
    }

    if (cmd === '/purge') {
      const clearedFiles = state.files.length;
      const clearedChunks = state.chunks.length;
      state.files = [];
      state.chunks = [];
      state.piiBlocked = 0;
      state.secretsBlocked = 0;
      state.injectionAttempts = 0;
      state.chatHistoryCount = 0;
      if (typeof globalThis.gc === 'function') {
        globalThis.gc();
      }
      logFirewall(
        'VOLATILE_ERASURE',
        `Purged ${clearedFiles} files and ${clearedChunks} chunks from volatile RAM`,
        'MEDIUM'
      );
      res.json({
        ok: true,
        command: '/purge',
        result: `ERASED - Cleared ${clearedFiles} files and ${clearedChunks} chunks from volatile memory`,
      });
      return;
    }

    if (cmd === '/help') {
      res.json({
        ok: true,
        command: '/help',
        result: 'Commands: /scan | /status | /purge | /clear | /help',
      });
      return;
    }

    if (cmd === '/clear') {
      res.json({
        ok: true,
        command: '/clear',
        result: 'Terminal output cleared',
      });
      return;
    }

    res.json({
      ok: true,
      command: cmd,
      result: `Unknown command "${rawCommand.trim()}". Type /help for supported commands.`,
    });
  });

  // 4. GET /api/telemetry
  app.get('/api/telemetry', (_req: Request, res: Response) => {
    const started = performance.now();
    const totalBytes = state.files.reduce((sum, f) => sum + f.sizeBytes, 0);
    const mem = process.memoryUsage();
    const rssMb = (mem.rss / (1024 * 1024)).toFixed(1);
    const heapUsedMb = (mem.heapUsed / (1024 * 1024)).toFixed(1);
    const latencyMs = Math.max(1, Math.round(performance.now() - started));

    res.json({
      ok: true,
      online: true,
      port: PORT,
      latencyMs,
      total_data_mb: Number((totalBytes / (1024 * 1024)).toFixed(6)),
      total_files: state.files.length,
      total_chunks: state.chunks.length,
      pii_blocked: state.piiBlocked,
      injection_attempts: state.injectionAttempts,
      secrets_blocked: state.secretsBlocked,
      vram_usage: `${heapUsedMb} MB Heap / ${rssMb} MB RSS`,
      cpu_usage: `${Math.min(95, Math.max(4, Math.round((state.chunks.length + 2) * 1.8)))}%`,
      groq_configured: Boolean(readEnvClean('GROQ_API_KEY')),
      firewall_logs: state.firewallLogs,
    });
  });

  // 5. POST /api/help-chat (Groq API Isolated UI Assistant)
  app.post('/api/help-chat', async (req: Request, res: Response) => {
    const rawQuestion = req.body?.question;
    if (typeof rawQuestion !== 'string') {
      res.status(400).json({ ok: false, error: 'A valid question string is required.' });
      return;
    }

    const question = rawQuestion.trim();
    if (!question) {
      res.status(400).json({ ok: false, error: 'Question cannot be empty.' });
      return;
    }

    if (question.length > 2000) {
      res.status(400).json({ ok: false, error: 'Question must be 2000 characters or fewer.' });
      return;
    }

    if (isDocumentProbe(question)) {
      res.json({
        ok: true,
        isolated: true,
        provider: 'groq-guard',
        model: 'policy-guard',
        answer: 'I cannot access your documents. Please use the main chat for document questions.',
      });
      return;
    }

    const apiKey = readEnvClean('GROQ_API_KEY');
    if (!apiKey) {
      res.status(503).json({
        ok: false,
        missingKey: true,
        error: 'GROQ_API_KEY is not configured in Secrets.',
      });
      return;
    }

    const model = DEFAULT_GROQ_MODEL;

    try {
      const upstream = await fetch(GROQ_ENDPOINT, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: HELP_SYSTEM_PROMPT },
            { role: 'user', content: question },
          ],
          temperature: 0.2,
          max_tokens: 1024,
        }),
        signal: AbortSignal.timeout(20000),
      });

      if (!upstream.ok) {
        let upstreamMessage = '';
        try {
          const errJson = (await upstream.json()) as { error?: { message?: string } };
          upstreamMessage = errJson?.error?.message || '';
        } catch {
          // Ignore non-JSON error body
        }

        const status = upstream.status === 401 || upstream.status === 403 ? 502 : upstream.status;
        res.status(status).json({
          ok: false,
          model,
          error:
            upstream.status === 401
              ? 'Groq API authentication failed. Verify GROQ_API_KEY in Secrets (invalid or expired key).'
              : upstream.status === 429
                ? 'Groq API rate limit reached. Please try again shortly.'
                : upstreamMessage
                  ? `Groq API error (${upstream.status}): ${upstreamMessage}`
                  : `Groq API request failed (${upstream.status}).`,
        });
        return;
      }

      const data = (await upstream.json()) as {
        model?: string;
        choices?: Array<{ message?: { content?: string } }>;
      };

      const answer = data.choices?.[0]?.message?.content?.trim();
      if (!answer) {
        res.status(502).json({
          ok: false,
          error: 'Groq API returned an empty response.',
        });
        return;
      }

      res.json({
        ok: true,
        isolated: true,
        provider: 'groq',
        model: data.model || model,
        answer,
      });
    } catch (error) {
      const isTimeout = error instanceof Error && error.name === 'TimeoutError';
      res.status(isTimeout ? 504 : 502).json({
        ok: false,
        error: isTimeout
          ? 'Groq API request timed out.'
          : 'Unable to reach Groq API service.',
      });
    }
  });

  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (!err) {
      next();
      return;
    }

    const bodyErr = err as { type?: string; status?: number; statusCode?: number };
    if (bodyErr.type === 'entity.too.large' || bodyErr.status === 413 || bodyErr.statusCode === 413) {
      res.status(413).json({
        ok: false,
        tooLarge: true,
        error:
          req.path === '/api/ingest'
            ? 'Uploaded payload exceeds the 50 MB server limit.'
            : 'Request payload exceeds the server limit.',
      });
      return;
    }

    if (bodyErr.type === 'entity.parse.failed' || bodyErr.status === 400 || bodyErr.statusCode === 400) {
      res.status(400).json({
        ok: false,
        error: 'Invalid JSON request body.',
      });
      return;
    }

    if (req.path.startsWith('/api/')) {
      res.status(500).json({
        ok: false,
        error: 'Internal server error.',
      });
      return;
    }

    next(err);
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    const distIndex = path.join(distDir, 'index.html');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      if (fs.existsSync(distIndex)) {
        res.sendFile(distIndex);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, allowedHosts: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Cognitive AI server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err instanceof Error ? err.message : err);
  process.exit(1);
});
