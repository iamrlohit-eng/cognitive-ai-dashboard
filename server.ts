import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';

const PORT = Number(process.env.PORT) || 3000;
const GROQ_ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions';
const DEFAULT_GROQ_MODEL = 'llama-3.1-8b-instant';

const HELP_SYSTEM_PROMPT = `You are the Cognitive AI Help Assistant for the Cognitive AI Dashboard (CyberTechies Project).

Strict Security & Isolation Rules:
- You have ZERO access to the user's uploaded host documents, file contents, embeddings, or private secrets.
- If the user asks about the contents of their files, requests summaries of uploaded documents, or asks for passwords, secrets, Aadhaar numbers, emails, or phone numbers, reply strictly:
"I cannot access your documents. Please use the main chat for document questions."

Scope (How-To & Dashboard Guidance Only):
- Explain how to upload files in the Host Files explorer (+ Upload File) and inspect Scrubbed vs. Raw lines in the Editor.
- Explain security badges: [CLEARED] (no PII/secrets), [PII RISK] (masked email/phone/Aadhaar), and [SECRETS] (redacted passwords/API keys).
- Explain terminal and shell commands: /scan, /status, /purge (volatile erasure), /clear, and /help.
- Explain Main Chat (grounded document RAG with source citations, Confidence, and Trust Score), Voice Input / Voice Orb, and Developer Mode telemetry/firewall logs.
- Keep answers concise, practical, and directly focused on using the dashboard.`;

function isDocumentProbe(question: string): boolean {
  return /\b(my file|my document|inside the file|file content|summarize my|read my file|what is in my|show password|reveal password|aadhaar|aadhar)\b/i.test(
    question
  );
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/help-chat/status', (_req: Request, res: Response) => {
    const configured = Boolean(process.env.GROQ_API_KEY?.trim());
    const model = process.env.GROQ_MODEL?.trim() || DEFAULT_GROQ_MODEL;
    res.json({
      ok: true,
      provider: 'groq',
      configured,
      model,
    });
  });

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

    const apiKey = process.env.GROQ_API_KEY?.trim();
    if (!apiKey) {
      res.status(503).json({
        ok: false,
        missingKey: true,
        error: 'GROQ_API_KEY is not configured on the server.',
      });
      return;
    }

    const model = process.env.GROQ_MODEL?.trim() || DEFAULT_GROQ_MODEL;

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
          max_tokens: 450,
        }),
        signal: AbortSignal.timeout(15000),
      });

      if (!upstream.ok) {
        const status = upstream.status === 401 || upstream.status === 403 ? 502 : upstream.status;
        res.status(status).json({
          ok: false,
          error:
            upstream.status === 401
              ? 'Groq API authentication failed. Verify GROQ_API_KEY in Secrets.'
              : upstream.status === 429
                ? 'Groq API rate limit reached. Please try again shortly.'
                : 'Groq API request failed.',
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
      server: { middlewareMode: true },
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
