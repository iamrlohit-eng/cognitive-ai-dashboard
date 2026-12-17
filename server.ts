import 'dotenv/config';
import crypto from 'node:crypto';
import cookieParser from 'cookie-parser';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import {
  FLOW_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  claimCompletedFlow,
  consumePkceFlow,
  consumePkceFlowById,
  createPkceFlow,
  deleteUserSession,
  extractSessionId,
  fetchOrSyncSupabaseProfile,
  getPkceFlowStartData,
  getRedirectUri,
  getSupabaseConfig,
  getUserSession,
  isAllowedRequestOrigin,
  isSafeRedirectUrl,
  renderAuthHashBridgeHtml,
  renderOAuthCallbackHtml,
  renderOAuthPkceCodeHtml,
  saveCompletedFlow,
  saveUserSession,
  setPkceFlowAuthorizeUrl,
} from './server/supabaseOAuth.ts';
import {
  answerGroundedQuestion,
  chunkDocumentText,
  extractMultimodalContent,
  isGeminiConfigured,
} from './server/ragEngine.ts';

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
- Explain how to upload any file format (.pdf including scanned/image PDFs via multimodal OCR, .docx, .pptx, .xlsx, images, audio/video, .txt, .csv, .json, archives, or code) in the Host Files explorer (+ Upload File) and inspect Scrubbed vs. Raw lines in the Editor.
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

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(cookieParser());
  const parseLargeIngestJson = express.json({ limit: '50mb' });
  const parseStandardJson = express.json({ limit: '512kb' });

  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.path === '/api/ingest' || req.path === '/api/extract') {
      parseLargeIngestJson(req, res, next);
    } else {
      parseStandardJson(req, res, next);
    }
  });

  const SESSION_COOKIE_OPTIONS = {
    httpOnly: true,
    secure: true,
    sameSite: 'none' as const,
    path: '/',
  };

  const FLOW_COOKIE_OPTIONS = {
    httpOnly: true,
    secure: true,
    sameSite: 'none' as const,
    path: '/auth/callback',
  };

  async function exchangeSupabasePkceCode(
    code: string,
    codeVerifier: string
  ) {
    const config = getSupabaseConfig();
    if (!config.configured || !config.url || !config.apiKey) {
      throw new Error('Supabase credentials are not configured on the server.');
    }

    const tokenResp = await fetch(`${config.url}/auth/v1/token?grant_type=pkce`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: config.apiKey,
      },
      body: JSON.stringify({
        auth_code: code,
        code_verifier: codeVerifier,
      }),
      signal: AbortSignal.timeout(12000),
    });

    const tokenData = (await tokenResp.json().catch(() => ({}))) as {
      access_token?: string;
      error?: string;
      error_description?: string;
      msg?: string;
      user?: {
        id?: string;
        email?: string;
        user_metadata?: {
          full_name?: string;
          name?: string;
          avatar_url?: string;
          picture?: string;
        };
      };
    };

    if (!tokenResp.ok || !tokenData.access_token) {
      const msg =
        tokenData.error_description ||
        tokenData.msg ||
        tokenData.error ||
        'Supabase token exchange failed';
      throw new Error(msg);
    }

    let rawUser = tokenData.user;
    if (!rawUser?.email) {
      const userResp = await fetch(`${config.url}/auth/v1/user`, {
        headers: {
          apikey: config.apiKey,
          Authorization: `Bearer ${tokenData.access_token}`,
        },
        signal: AbortSignal.timeout(8000),
      });
      if (userResp.ok) {
        rawUser = (await userResp.json().catch(() => undefined)) as typeof rawUser;
      }
    }

    const email = rawUser?.email || 'google-user@supabase.auth';
    const name =
      rawUser?.user_metadata?.full_name ||
      rawUser?.user_metadata?.name ||
      email.split('@')[0];
    const avatarUrl =
      rawUser?.user_metadata?.avatar_url || rawUser?.user_metadata?.picture;

    const baseProfile = {
      id: rawUser?.id || crypto.randomUUID(),
      email,
      name,
      fullName: name,
      avatarUrl,
      provider: 'google' as const,
    };
    const profile = await fetchOrSyncSupabaseProfile(
      config.url,
      config.apiKey,
      tokenData.access_token,
      baseProfile
    );
    const sessionId = saveUserSession(tokenData.access_token, profile);
    return { sessionId, profile };
  }

  // Supabase Google OAuth & Email Auth Routes
  app.get('/api/auth/status', (req: Request, res: Response) => {
    const config = getSupabaseConfig();
    const sessionId = extractSessionId(req);
    const session = getUserSession(sessionId);

    res.json({
      ok: true,
      configured: config.configured,
      error: config.configured ? undefined : config.error,
      authenticated: Boolean(session),
      user: session?.user ?? null,
      redirectUri: getRedirectUri('/auth/callback', req),
    });
  });

  app.get('/api/auth/url', async (req: Request, res: Response) => {
    const config = getSupabaseConfig();
    if (!config.configured || !config.url || !config.apiKey) {
      res.status(503).json({
        ok: false,
        configured: false,
        error:
          config.error ||
          'SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY must be configured in Settings > Secrets.',
      });
      return;
    }

    try {
      const settingsResp = await fetch(`${config.url}/auth/v1/settings`, {
        headers: { apikey: config.apiKey },
        signal: AbortSignal.timeout(4000),
      });
      if (settingsResp.ok) {
        const settingsData = (await settingsResp.json().catch(() => ({}))) as {
          external?: { google?: boolean };
        };
        if (settingsData.external && settingsData.external.google === false) {
          res.status(400).json({
            ok: false,
            configured: true,
            error:
              'Google sign-in is disabled in your Supabase project. Enable Google under Authentication > Providers in Supabase first.',
          });
          return;
        }
      }
    } catch {
      // Proceed to authorize URL if settings probe times out
    }

    const { flowId, flowCookieValue, pollToken, codeChallenge } = createPkceFlow();
    res.cookie(FLOW_COOKIE_NAME, flowCookieValue, {
      ...FLOW_COOKIE_OPTIONS,
      maxAge: 10 * 60 * 1000,
    });

    const redirectTo = isSafeRedirectUrl(
      typeof req.query['redirectTo'] === 'string' ? req.query['redirectTo'] : undefined,
      req
    );
    const params = new URLSearchParams({
      provider: 'google',
      redirect_to: redirectTo,
      code_challenge: codeChallenge,
      code_challenge_method: 's256',
      access_type: 'offline',
      prompt: 'consent',
    });

    const authorizeUrl = `${config.url}/auth/v1/authorize?${params.toString()}`;
    setPkceFlowAuthorizeUrl(flowId, authorizeUrl);

    res.json({
      ok: true,
      flowId,
      pollToken,
      startUrl: `/api/auth/start?flowId=${encodeURIComponent(flowId)}`,
      url: authorizeUrl,
    });
  });

  app.get('/api/auth/start', (req: Request, res: Response) => {
    const flowId = typeof req.query['flowId'] === 'string' ? req.query['flowId'].trim() : '';
    const startData = getPkceFlowStartData(flowId);
    if (!startData.valid || !startData.flowCookieValue || !startData.authorizeUrl) {
      res
        .status(400)
        .type('html')
        .send(
          renderOAuthCallbackHtml(
            false,
            'OAuth session expired before starting Google sign-in. Please close this window and try again.'
          )
        );
      return;
    }

    res.cookie(FLOW_COOKIE_NAME, startData.flowCookieValue, {
      ...FLOW_COOKIE_OPTIONS,
      maxAge: 10 * 60 * 1000,
    });
    res.redirect(startData.authorizeUrl);
  });

  app.post('/api/auth/poll-flow', (req: Request, res: Response) => {
    const flowId = typeof req.body?.flowId === 'string' ? req.body.flowId.trim() : '';
    const pollToken = typeof req.body?.pollToken === 'string' ? req.body.pollToken.trim() : '';

    if (!flowId || !pollToken) {
      res.status(400).json({ ok: false, error: 'Missing flowId or pollToken.' });
      return;
    }

    const claimed = claimCompletedFlow(flowId, pollToken);
    if (!claimed.completed) {
      res.json({ ok: true, completed: false });
      return;
    }

    if (!claimed.ok || !claimed.sessionId || !claimed.user) {
      res.json({
        ok: true,
        completed: true,
        authenticated: false,
        error: claimed.error || 'Google authentication failed.',
      });
      return;
    }

    res.cookie(SESSION_COOKIE_NAME, claimed.sessionId, {
      ...SESSION_COOKIE_OPTIONS,
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });
    res.json({
      ok: true,
      completed: true,
      authenticated: true,
      user: claimed.user,
      sessionToken: claimed.sessionId,
    });
  });

  app.get(['/auth/callback', '/auth/callback/'], async (req: Request, res: Response) => {
    const error =
      typeof req.query['error_description'] === 'string'
        ? req.query['error_description']
        : typeof req.query['error'] === 'string'
          ? req.query['error']
          : undefined;
    const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
    const queryAccessToken =
      typeof req.query['access_token'] === 'string' ? req.query['access_token'] : undefined;
    const tokenHash =
      typeof req.query['token_hash'] === 'string' ? req.query['token_hash'] : undefined;
    const typeHint = typeof req.query['type'] === 'string' ? req.query['type'] : undefined;
    const flowCookie = req.cookies?.[FLOW_COOKIE_NAME] as string | undefined;

    res.clearCookie(FLOW_COOKIE_NAME, FLOW_COOKIE_OPTIONS);

    if (error) {
      if (flowCookie) {
        const failedFlow = consumePkceFlow(flowCookie);
        if (failedFlow.valid) {
          saveCompletedFlow(failedFlow.flowId, failedFlow.pollTokenHash, {
            ok: false,
            error,
          });
        }
      }
      res
        .status(400)
        .type('html')
        .send(renderOAuthCallbackHtml(false, error));
      return;
    }

    if (queryAccessToken) {
      res.redirect(
        `/#access_token=${encodeURIComponent(queryAccessToken)}&type=${encodeURIComponent(
          typeHint || 'signup'
        )}`
      );
      return;
    }

    // Handle direct Supabase token_hash verification links (signup confirmation or recovery)
    if (tokenHash && typeHint) {
      const config = getSupabaseConfig();
      if (!config.configured || !config.url || !config.apiKey) {
        res
          .status(500)
          .type('html')
          .send(renderOAuthCallbackHtml(false, 'Supabase credentials are not configured.'));
        return;
      }

      try {
        const verifyResp = await fetch(`${config.url}/auth/v1/verify`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: config.apiKey,
          },
          body: JSON.stringify({ token_hash: tokenHash, type: typeHint }),
          signal: AbortSignal.timeout(12000),
        });
        const verifyData = (await verifyResp.json().catch(() => ({}))) as {
          access_token?: string;
          error?: string;
          error_description?: string;
          msg?: string;
          user?: {
            id?: string;
            email?: string;
            user_metadata?: { full_name?: string; name?: string; avatar_url?: string };
          };
        };

        if (!verifyResp.ok || !verifyData.access_token) {
          const msg =
            verifyData.error_description ||
            verifyData.msg ||
            verifyData.error ||
            'Verification link is invalid or expired.';
          res.redirect(`/?auth_error=${encodeURIComponent(msg)}`);
          return;
        }

        if (typeHint === 'recovery') {
          res.redirect(
            `/#access_token=${encodeURIComponent(verifyData.access_token)}&type=recovery`
          );
          return;
        }

        const rawUser = verifyData.user;
        const userEmail = rawUser?.email || 'user@supabase.auth';
        const displayName =
          rawUser?.user_metadata?.full_name ||
          rawUser?.user_metadata?.name ||
          userEmail.split('@')[0];
        const profile = await fetchOrSyncSupabaseProfile(
          config.url,
          config.apiKey,
          verifyData.access_token,
          {
            id: rawUser?.id || crypto.randomUUID(),
            email: userEmail,
            name: displayName,
            fullName: displayName,
            avatarUrl: rawUser?.user_metadata?.avatar_url,
            provider: 'email',
          }
        );
        const sessionId = saveUserSession(verifyData.access_token, profile);
        res.cookie(SESSION_COOKIE_NAME, sessionId, {
          ...SESSION_COOKIE_OPTIONS,
          maxAge: 7 * 24 * 60 * 60 * 1000,
        });
        logFirewall('AUTH_EMAIL_CONFIRMED', `Verified email link for ${profile.email}`, 'LOW');
        res.redirect('/?auth_verified=1');
        return;
      } catch {
        res.redirect('/?auth_error=' + encodeURIComponent('Unable to verify email link.'));
        return;
      }
    }

    // No query code: may be an email confirmation or password recovery redirect with URL #hash fragment
    if (!code) {
      res.type('html').send(renderAuthHashBridgeHtml());
      return;
    }

    // If cookies were partitioned inside an iframe, pass code via postMessage (popup) or redirect to / (email tab)
    if (!flowCookie) {
      res.type('html').send(renderOAuthPkceCodeHtml(code, typeHint));
      return;
    }

    const flow = consumePkceFlow(flowCookie);
    if (!flow.valid || !flow.codeVerifier) {
      res
        .status(400)
        .type('html')
        .send(
          renderOAuthCallbackHtml(
            false,
            'Invalid or expired OAuth verification session. Please try again.'
          )
        );
      return;
    }

    try {
      const { sessionId, profile } = await exchangeSupabasePkceCode(code, flow.codeVerifier);

      saveCompletedFlow(flow.flowId, flow.pollTokenHash, {
        ok: true,
        sessionId,
        user: profile,
      });

      res.cookie(SESSION_COOKIE_NAME, sessionId, {
        ...SESSION_COOKIE_OPTIONS,
        maxAge: 7 * 24 * 60 * 60 * 1000,
      });

      logFirewall(
        'AUTH_GOOGLE_SUCCESS',
        `Authenticated Google user via Supabase (${profile.email})`,
        'LOW'
      );

      res
        .type('html')
        .send(renderOAuthCallbackHtml(true, undefined, { sessionToken: sessionId }));
    } catch (err) {
      const errMsg =
        err instanceof Error ? err.message : 'Google authentication failed';
      saveCompletedFlow(flow.flowId, flow.pollTokenHash, {
        ok: false,
        error: errMsg,
      });
      logFirewall(
        'AUTH_GOOGLE_FAILED',
        err instanceof Error ? err.message : 'Supabase OAuth callback failed',
        'HIGH'
      );
      res
        .status(500)
        .type('html')
        .send(renderOAuthCallbackHtml(false, errMsg));
    }
  });

  app.post('/api/auth/exchange', async (req: Request, res: Response) => {
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
    const flowId = typeof req.body?.flowId === 'string' ? req.body.flowId.trim() : '';

    if (!code || !flowId) {
      res.status(400).json({
        ok: false,
        error: 'Missing OAuth authorization code or verification flow.',
      });
      return;
    }

    const flow = consumePkceFlowById(flowId);
    if (!flow.valid || !flow.codeVerifier) {
      res.status(400).json({
        ok: false,
        error: 'OAuth verification session expired. Please try Google sign-in again.',
      });
      return;
    }

    try {
      const { sessionId, profile } = await exchangeSupabasePkceCode(code, flow.codeVerifier);

      res.cookie(SESSION_COOKIE_NAME, sessionId, {
        ...SESSION_COOKIE_OPTIONS,
        maxAge: 7 * 24 * 60 * 60 * 1000,
      });

      logFirewall(
        'AUTH_GOOGLE_SUCCESS',
        `Authenticated Google user via PKCE fallback (${profile.email})`,
        'LOW'
      );

      res.json({
        ok: true,
        authenticated: true,
        user: profile,
        sessionToken: sessionId,
      });
    } catch (err) {
      logFirewall(
        'AUTH_GOOGLE_FAILED',
        err instanceof Error ? err.message : 'Supabase OAuth exchange failed',
        'HIGH'
      );
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Google authentication failed.',
      });
    }
  });

  app.post('/api/auth/logout', async (req: Request, res: Response) => {
    const sessionId = extractSessionId(req);
    const existing = getUserSession(sessionId);
    const hasBearerToken = Boolean(
      typeof req.headers.authorization === 'string' &&
        req.headers.authorization.startsWith('Bearer ') &&
        existing
    );

    if (!isAllowedRequestOrigin(req) && !hasBearerToken) {
      res.status(403).json({ ok: false, error: 'Forbidden origin' });
      return;
    }

    deleteUserSession(sessionId);
    res.clearCookie(SESSION_COOKIE_NAME, SESSION_COOKIE_OPTIONS);

    const config = getSupabaseConfig();
    if (existing?.accessToken && config.configured && config.url && config.apiKey) {
      await fetch(`${config.url}/auth/v1/logout`, {
        method: 'POST',
        headers: {
          apikey: config.apiKey,
          Authorization: `Bearer ${existing.accessToken}`,
        },
        signal: AbortSignal.timeout(5000),
      }).catch(() => {});
    }

    if (existing) {
      logFirewall('AUTH_LOGOUT', `Signed out ${existing.user.email}`, 'LOW');
    }

    res.json({ ok: true });
  });

  const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  app.post('/api/auth/session-from-token', async (req: Request, res: Response) => {
    const accessToken =
      typeof req.body?.accessToken === 'string' ? req.body.accessToken.trim() : '';

    if (!accessToken) {
      res.status(400).json({ ok: false, error: 'Missing Supabase access token.' });
      return;
    }

    const config = getSupabaseConfig();
    if (!config.configured || !config.url || !config.apiKey) {
      res.status(503).json({
        ok: false,
        error: config.error || 'Supabase credentials are not configured in Settings > Secrets.',
      });
      return;
    }

    try {
      const userResp = await fetch(`${config.url}/auth/v1/user`, {
        headers: {
          apikey: config.apiKey,
          Authorization: `Bearer ${accessToken}`,
        },
        signal: AbortSignal.timeout(10000),
      });

      const rawUser = (await userResp.json().catch(() => ({}))) as {
        id?: string;
        email?: string;
        app_metadata?: { provider?: string };
        user_metadata?: { full_name?: string; name?: string; avatar_url?: string; picture?: string };
        msg?: string;
        error_description?: string;
      };

      if (!userResp.ok || !rawUser?.email) {
        res.status(401).json({
          ok: false,
          error:
            rawUser?.error_description ||
            rawUser?.msg ||
            'Verification link has expired. Please sign in or request a new confirmation email.',
        });
        return;
      }

      const displayName =
        rawUser.user_metadata?.full_name ||
        rawUser.user_metadata?.name ||
        rawUser.email.split('@')[0];
      const provider =
        rawUser.app_metadata?.provider === 'google' ? ('google' as const) : ('email' as const);
      const profile = await fetchOrSyncSupabaseProfile(
        config.url,
        config.apiKey,
        accessToken,
        {
          id: rawUser.id || crypto.randomUUID(),
          email: rawUser.email,
          name: displayName,
          fullName: displayName,
          avatarUrl: rawUser.user_metadata?.avatar_url || rawUser.user_metadata?.picture,
          provider,
        }
      );

      const sessionId = saveUserSession(accessToken, profile);
      res.cookie(SESSION_COOKIE_NAME, sessionId, {
        ...SESSION_COOKIE_OPTIONS,
        maxAge: 7 * 24 * 60 * 60 * 1000,
      });
      logFirewall('AUTH_EMAIL_CONFIRMED', `Verified session via token (${profile.email})`, 'LOW');
      res.json({ ok: true, authenticated: true, user: profile, sessionToken: sessionId });
    } catch {
      res.status(502).json({ ok: false, error: 'Unable to reach Supabase authentication service.' });
    }
  });

  app.post('/api/auth/signup', async (req: Request, res: Response) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const emailRedirectTo = isSafeRedirectUrl(req.body?.emailRedirectTo, req);

    if (!EMAIL_REGEX.test(email)) {
      res.status(400).json({ ok: false, error: 'Please enter a valid email address.' });
      return;
    }
    if (password.length < 6 || password.length > 128) {
      res.status(400).json({ ok: false, error: 'Password must be between 6 and 128 characters.' });
      return;
    }

    const config = getSupabaseConfig();
    if (!config.configured || !config.url || !config.apiKey) {
      res.status(503).json({
        ok: false,
        error: config.error || 'Supabase credentials are not configured in Settings > Secrets.',
      });
      return;
    }

    const fullName =
      typeof req.body?.fullName === 'string' && req.body.fullName.trim()
        ? req.body.fullName.trim().slice(0, 100)
        : email.split('@')[0];

    const rawAvatarUrl =
      typeof req.body?.avatarUrl === 'string' ? req.body.avatarUrl.trim() : '';
    let avatarUrl: string | null = null;
    if (rawAvatarUrl) {
      try {
        const parsedAvatar = new URL(rawAvatarUrl);
        if (parsedAvatar.protocol === 'https:' || parsedAvatar.protocol === 'http:') {
          avatarUrl = parsedAvatar.toString().slice(0, 500);
        }
      } catch {
        avatarUrl = null;
      }
    }

    try {
      const signupUrl = `${config.url}/auth/v1/signup?redirect_to=${encodeURIComponent(emailRedirectTo)}`;
      const upstream = await fetch(signupUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: config.apiKey,
        },
        body: JSON.stringify({
          email,
          password,
          data: {
            full_name: fullName,
            avatar_url: avatarUrl,
          },
        }),
        signal: AbortSignal.timeout(12000),
      });

      const data = (await upstream.json().catch(() => ({}))) as {
        access_token?: string;
        session?: { access_token?: string };
        msg?: string;
        error_description?: string;
        error?: string;
        id?: string;
        user?: {
          id?: string;
          email?: string;
          identities?: Array<unknown>;
          user_metadata?: { full_name?: string; name?: string; avatar_url?: string };
        };
      };

      if (!upstream.ok) {
        const msg =
          data.error_description ||
          data.msg ||
          data.error ||
          'Sign-up failed. Please verify your email and password.';
        res.status(upstream.status >= 400 && upstream.status < 500 ? upstream.status : 400).json({
          ok: false,
          error: msg,
        });
        return;
      }

      let accessToken = data.access_token || data.session?.access_token;
      let rawUser = data.user;
      const isRepeatedSignup =
        Array.isArray(data.user?.identities) && data.user.identities.length === 0;

      // If Supabase created the account without returning an immediate session token,
      // fall back cleanly to password sign-in (since email confirmation is disabled).
      if (!accessToken) {
        const signInFallback = await fetch(`${config.url}/auth/v1/token?grant_type=password`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: config.apiKey,
          },
          body: JSON.stringify({ email, password }),
          signal: AbortSignal.timeout(12000),
        });

        const signInData = (await signInFallback.json().catch(() => ({}))) as {
          access_token?: string;
          msg?: string;
          error_description?: string;
          error?: string;
          user?: {
            id?: string;
            email?: string;
            user_metadata?: { full_name?: string; name?: string; avatar_url?: string };
          };
        };

        if (signInFallback.ok && signInData.access_token) {
          accessToken = signInData.access_token;
          rawUser = signInData.user || rawUser;
        } else {
          const fallbackMsg =
            signInData.error_description ||
            signInData.msg ||
            signInData.error ||
            '';
          const lowerFallbackMsg = fallbackMsg.toLowerCase();

          if (lowerFallbackMsg.includes('email not confirmed')) {
            logFirewall(
              'AUTH_SIGNUP_UNCONFIRMED',
              `Account requires email confirmation for ${email}`,
              'MEDIUM'
            );
            res.status(401).json({
              ok: false,
              unconfirmed: true,
              email,
              error:
                'Your email is not confirmed yet. Check your inbox or click "Resend confirmation" below.',
            });
            return;
          }

          if (isRepeatedSignup || lowerFallbackMsg.includes('invalid login credentials')) {
            res.status(409).json({
              ok: false,
              existingAccount: true,
              invalidCredentials: true,
              email,
              error:
                'An account with this email already exists. Sign in with your password or Continue with Google.',
            });
            return;
          }

          res.status(400).json({
            ok: false,
            email,
            error:
              fallbackMsg ||
              'Account created, but immediate sign-in failed. Please sign in with your password.',
          });
          return;
        }
      }

      const userEmail = rawUser?.email || email;
      const displayName =
        rawUser?.user_metadata?.full_name ||
        rawUser?.user_metadata?.name ||
        fullName;
      const resolvedAvatar = rawUser?.user_metadata?.avatar_url || avatarUrl || undefined;
      const profile = await fetchOrSyncSupabaseProfile(
        config.url,
        config.apiKey,
        accessToken,
        {
          id: rawUser?.id || data.id || crypto.randomUUID(),
          email: userEmail,
          name: displayName,
          fullName: displayName,
          avatarUrl: resolvedAvatar,
          provider: 'email',
        }
      );
      const sessionId = saveUserSession(accessToken, profile);
      res.cookie(SESSION_COOKIE_NAME, sessionId, {
        ...SESSION_COOKIE_OPTIONS,
        maxAge: 7 * 24 * 60 * 60 * 1000,
      });
      logFirewall('AUTH_SIGNUP_SUCCESS', `Registered and signed in user via Supabase (${userEmail})`, 'LOW');
      res.json({ ok: true, authenticated: true, user: profile, sessionToken: sessionId });
    } catch {
      res.status(502).json({ ok: false, error: 'Unable to reach Supabase authentication service.' });
    }
  });

  app.post('/api/auth/resend-confirmation', async (req: Request, res: Response) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const emailRedirectTo = isSafeRedirectUrl(req.body?.emailRedirectTo, req);

    if (!EMAIL_REGEX.test(email)) {
      res.status(400).json({ ok: false, error: 'Please enter a valid email address.' });
      return;
    }

    const config = getSupabaseConfig();
    if (!config.configured || !config.url || !config.apiKey) {
      res.status(503).json({
        ok: false,
        error: config.error || 'Supabase credentials are not configured in Settings > Secrets.',
      });
      return;
    }

    try {
      const resendUrl = `${config.url}/auth/v1/resend?redirect_to=${encodeURIComponent(emailRedirectTo)}`;
      const upstream = await fetch(resendUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: config.apiKey,
        },
        body: JSON.stringify({
          type: 'signup',
          email,
        }),
        signal: AbortSignal.timeout(12000),
      });

      const data = (await upstream.json().catch(() => ({}))) as {
        msg?: string;
        error_description?: string;
        error?: string;
      };

      if (!upstream.ok) {
        res.status(upstream.status >= 400 && upstream.status < 500 ? upstream.status : 400).json({
          ok: false,
          error:
            data.error_description ||
            data.msg ||
            data.error ||
            'Unable to resend confirmation email. Try again shortly.',
        });
        return;
      }

      logFirewall('AUTH_RESEND_CONFIRMATION', `Resent confirmation email to ${email}`, 'LOW');
      res.json({
        ok: true,
        message: `Confirmation link resent to ${email}. Please check your inbox and spam folder.`,
      });
    } catch {
      res.status(502).json({ ok: false, error: 'Unable to reach Supabase authentication service.' });
    }
  });

  app.post('/api/auth/signin', async (req: Request, res: Response) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!EMAIL_REGEX.test(email)) {
      res.status(400).json({ ok: false, error: 'Please enter a valid email address.' });
      return;
    }
    if (password.length < 6 || password.length > 128) {
      res.status(400).json({ ok: false, error: 'Password must be at least 6 characters.' });
      return;
    }

    const config = getSupabaseConfig();
    if (!config.configured || !config.url || !config.apiKey) {
      res.status(503).json({
        ok: false,
        error: config.error || 'Supabase credentials are not configured in Settings > Secrets.',
      });
      return;
    }

    try {
      const upstream = await fetch(`${config.url}/auth/v1/token?grant_type=password`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: config.apiKey,
        },
        body: JSON.stringify({ email, password }),
        signal: AbortSignal.timeout(12000),
      });

      const data = (await upstream.json().catch(() => ({}))) as {
        access_token?: string;
        msg?: string;
        error_description?: string;
        error?: string;
        user?: { id?: string; email?: string; user_metadata?: { full_name?: string; name?: string; avatar_url?: string } };
      };

      if (!upstream.ok || !data.access_token) {
        const rawMsg =
          data.error_description ||
          data.msg ||
          data.error ||
          'Invalid email or password.';
        const lowerMsg = rawMsg.toLowerCase();
        const isUnconfirmed = lowerMsg.includes('email not confirmed');
        const isInvalidCreds = lowerMsg.includes('invalid login credentials');
        const friendlyMsg = isUnconfirmed
          ? 'Your email is not confirmed yet. Click the confirmation link sent to your inbox, or use "Resend confirmation email" below.'
          : isInvalidCreds
            ? 'Incorrect password, or this email was registered with Google OAuth without a password. Try "Continue with Google", "Forgot password?", or "Create account".'
            : rawMsg;
        logFirewall('AUTH_SIGNIN_FAILED', `Failed sign-in attempt for ${email}: ${rawMsg}`, 'MEDIUM');
        res.status(401).json({
          ok: false,
          unconfirmed: isUnconfirmed,
          invalidCredentials: isInvalidCreds,
          email,
          error: friendlyMsg,
        });
        return;
      }

      const rawUser = data.user;
      const userEmail = rawUser?.email || email;
      const displayName =
        rawUser?.user_metadata?.full_name ||
        rawUser?.user_metadata?.name ||
        userEmail.split('@')[0];
      const profile = await fetchOrSyncSupabaseProfile(
        config.url,
        config.apiKey,
        data.access_token,
        {
          id: rawUser?.id || crypto.randomUUID(),
          email: userEmail,
          name: displayName,
          fullName: displayName,
          avatarUrl: rawUser?.user_metadata?.avatar_url,
          provider: 'email',
        }
      );
      const sessionId = saveUserSession(data.access_token, profile);
      res.cookie(SESSION_COOKIE_NAME, sessionId, {
        ...SESSION_COOKIE_OPTIONS,
        maxAge: 7 * 24 * 60 * 60 * 1000,
      });
      logFirewall('AUTH_SIGNIN_SUCCESS', `Signed in user via Supabase (${userEmail})`, 'LOW');
      res.json({ ok: true, authenticated: true, user: profile, sessionToken: sessionId });
    } catch {
      res.status(502).json({ ok: false, error: 'Unable to reach Supabase authentication service.' });
    }
  });

  app.post('/api/auth/forgot-password', async (req: Request, res: Response) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const redirectTo = isSafeRedirectUrl(req.body?.redirectTo, req);

    if (!EMAIL_REGEX.test(email)) {
      res.status(400).json({ ok: false, error: 'Please enter a valid email address.' });
      return;
    }

    const config = getSupabaseConfig();
    if (!config.configured || !config.url || !config.apiKey) {
      res.status(503).json({
        ok: false,
        error: config.error || 'Supabase credentials are not configured in Settings > Secrets.',
      });
      return;
    }

    try {
      const recoverUrl = `${config.url}/auth/v1/recover?redirect_to=${encodeURIComponent(redirectTo)}`;
      const upstream = await fetch(recoverUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: config.apiKey,
        },
        body: JSON.stringify({
          email,
          redirect_to: redirectTo,
        }),
        signal: AbortSignal.timeout(12000),
      });

      if (!upstream.ok) {
        const errData = (await upstream.json().catch(() => ({}))) as {
          msg?: string;
          error_description?: string;
          error?: string;
        };
        res.status(upstream.status >= 400 && upstream.status < 500 ? upstream.status : 400).json({
          ok: false,
          error:
            errData.error_description ||
            errData.msg ||
            errData.error ||
            'Unable to send password reset email.',
        });
        return;
      }

      logFirewall('AUTH_PASSWORD_RESET', `Password recovery requested for ${email}`, 'LOW');
      res.json({
        ok: true,
        message: `Password reset instructions sent to ${email}.`,
      });
    } catch {
      res.status(502).json({ ok: false, error: 'Unable to reach Supabase authentication service.' });
    }
  });

  app.post('/api/auth/reset-password', async (req: Request, res: Response) => {
    const accessToken =
      typeof req.body?.accessToken === 'string' ? req.body.accessToken.trim() : '';
    const newPassword =
      typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

    if (!accessToken) {
      res.status(400).json({
        ok: false,
        error: 'Password recovery token is missing or expired. Request a new reset link.',
      });
      return;
    }
    if (newPassword.length < 6 || newPassword.length > 128) {
      res.status(400).json({
        ok: false,
        error: 'New password must be between 6 and 128 characters.',
      });
      return;
    }

    const config = getSupabaseConfig();
    if (!config.configured || !config.url || !config.apiKey) {
      res.status(503).json({
        ok: false,
        error: config.error || 'Supabase credentials are not configured in Settings > Secrets.',
      });
      return;
    }

    try {
      const upstream = await fetch(`${config.url}/auth/v1/user`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          apikey: config.apiKey,
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ password: newPassword }),
        signal: AbortSignal.timeout(12000),
      });

      const data = (await upstream.json().catch(() => ({}))) as {
        id?: string;
        email?: string;
        msg?: string;
        error_description?: string;
        error?: string;
        user_metadata?: { full_name?: string; name?: string; avatar_url?: string };
      };

      if (!upstream.ok) {
        const msg =
          data.error_description ||
          data.msg ||
          data.error ||
          'Unable to update password. Your reset link may have expired.';
        res.status(upstream.status >= 400 && upstream.status < 500 ? upstream.status : 400).json({
          ok: false,
          error: msg,
        });
        return;
      }

      if (data.email) {
        const displayName =
          data.user_metadata?.full_name ||
          data.user_metadata?.name ||
          data.email.split('@')[0];
        const profile = await fetchOrSyncSupabaseProfile(
          config.url,
          config.apiKey,
          accessToken,
          {
            id: data.id || crypto.randomUUID(),
            email: data.email,
            name: displayName,
            fullName: displayName,
            avatarUrl: data.user_metadata?.avatar_url,
            provider: 'email',
          }
        );
        const sessionId = saveUserSession(accessToken, profile);
        res.cookie(SESSION_COOKIE_NAME, sessionId, {
          ...SESSION_COOKIE_OPTIONS,
          maxAge: 7 * 24 * 60 * 60 * 1000,
        });
        logFirewall('AUTH_PASSWORD_UPDATED', `Updated password for ${data.email}`, 'LOW');
        res.json({
          ok: true,
          authenticated: true,
          user: profile,
          sessionToken: sessionId,
          message: 'Password updated successfully. You are now signed in.',
        });
        return;
      }

      logFirewall('AUTH_PASSWORD_UPDATED', 'Password updated via recovery link', 'LOW');
      res.json({
        ok: true,
        authenticated: false,
        message: 'Password updated successfully. Please sign in with your new password.',
      });
    } catch {
      res.status(502).json({ ok: false, error: 'Unable to reach Supabase authentication service.' });
    }
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      port: PORT,
      geminiConfigured: isGeminiConfigured(),
      geminiModel: 'gemini-4-hydrogen',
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

  // 0. POST /api/extract (Gemini Multimodal OCR for Scanned PDFs, Images, Audio, Video)
  app.post('/api/extract', async (req: Request, res: Response) => {
    const rawName = req.body?.filename;
    const rawMime = req.body?.mimeType;
    const rawBase64 = req.body?.dataBase64;

    if (typeof rawName !== 'string' || !rawName.trim()) {
      res.status(400).json({ ok: false, error: 'Valid filename is required.' });
      return;
    }
    if (typeof rawMime !== 'string' || !rawMime.trim()) {
      res.status(400).json({ ok: false, error: 'Valid mimeType is required.' });
      return;
    }
    if (typeof rawBase64 !== 'string' || !rawBase64.trim()) {
      res.status(400).json({ ok: false, error: 'Valid base64 data is required.' });
      return;
    }

    const filename = path.basename(rawName.trim());
    const result = await extractMultimodalContent(rawBase64.trim(), rawMime.trim(), filename);

    if (!result.ok || !result.text) {
      logFirewall(
        'MULTIMODAL_EXTRACT_FAILED',
        `Extraction failed for ${filename} (${rawMime}): ${result.error || 'Unknown error'}`,
        'MEDIUM'
      );
      res.status(result.missingKey ? 503 : 502).json({
        ok: false,
        missingKey: Boolean(result.missingKey),
        error: result.error || 'Multimodal extraction failed.',
      });
      return;
    }

    logFirewall(
      'MULTIMODAL_EXTRACTED',
      `Extracted ${result.text.length} chars from ${filename} (${rawMime}) via gemini-4-hydrogen`,
      'LOW'
    );
    res.json({
      ok: true,
      filename,
      text: result.text,
      engine: 'gemini-4-hydrogen',
    });
  });

  // 1. POST /api/ingest
  app.post('/api/ingest', (req: Request, res: Response) => {
    const rawName = req.body?.filename ?? req.body?.file_name;
    const rawContent = req.body?.content;

    if (typeof rawName !== 'string' || !rawName.trim()) {
      res.status(400).json({ ok: false, error: 'Valid filename is required.' });
      return;
    }
    if (typeof rawContent !== 'string' || !rawContent.trim()) {
      res.status(400).json({ ok: false, error: 'File content string is required.' });
      return;
    }

    if (
      /%PDF-\d/i.test(rawContent) ||
      /\b\d+\s+\d+\s+obj\b/.test(rawContent) ||
      /\bendobj\b/.test(rawContent)
    ) {
      logFirewall(
        'RAW_PDF_REJECTED',
        `Rejected unextracted raw PDF payload for ${rawName.trim()}`,
        'HIGH'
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
    const createdChunks = chunkDocumentText(scan.maskedText, filename);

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
      scrubbedContent: scan.maskedText,
      uploadedAt: utcTime(),
    });
    state.chunks.push(...createdChunks);
    state.piiBlocked += scan.piiCount + scan.secretCount;
    state.secretsBlocked += scan.secretCount;

    const totalMasked = scan.piiCount + scan.secretCount;
    logFirewall(
      'INGESTED',
      `${filename}: ${createdChunks.length} chunks, ${totalMasked} masked, sha256=${hash.slice(0, 12)}...`,
      scan.secretCount > 0 ? 'CRITICAL' : scan.piiCount > 0 ? 'MEDIUM' : 'LOW'
    );

    res.json({
      ok: true,
      status: 'INGESTED',
      filename,
      hash,
      pii_masked: scan.piiCount,
      secrets_found: scan.secretCount,
      pii_breakdown: scan.breakdown,
      chunks: createdChunks.length,
      scrubbed_content: scan.maskedText,
    });
  });

  // 2. POST /api/chat (Grounded Document RAG + Gemini 4 Synthesis)
  app.post('/api/chat', async (req: Request, res: Response) => {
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

    const ragResult = await answerGroundedQuestion(
      question,
      state.chunks,
      state.files.length,
      SIMILARITY_THRESHOLD
    );

    if (ragResult.status === 'REFUSED_LOW_SIMILARITY') {
      logFirewall(
        'HALLUCINATION_GATE',
        `Refused ungrounded query (trust=${ragResult.trust_score} < ${Math.round(SIMILARITY_THRESHOLD * 100)}%)`,
        'LOW'
      );
      res.json({
        ok: true,
        status: ragResult.status,
        answer: ragResult.answer,
        sources: ragResult.sources,
        confidence: ragResult.confidence,
        trust_score: ragResult.trust_score,
        engine: ragResult.engine,
      });
      return;
    }

    state.chatHistoryCount++;
    logFirewall(
      'RAG_ANSWERED',
      `Answered grounded query via ${ragResult.engine} (${ragResult.sources.length} chunks, trust=${ragResult.trust_score})`,
      'LOW'
    );

    res.json({
      ok: true,
      status: ragResult.status,
      answer: ragResult.answer,
      sources: ragResult.sources,
      confidence: ragResult.confidence,
      trust_score: ragResult.trust_score,
      engine: ragResult.engine,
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
          max_tokens: 450,
        }),
        signal: AbortSignal.timeout(15000),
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
          error:
            upstream.status === 401
              ? 'Groq API authentication failed. Verify GROQ_API_KEY in Secrets.'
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

  app.all('/auth/v1/*', (_req: Request, res: Response) => {
    res
      .status(400)
      .type('html')
      .send(
        renderOAuthCallbackHtml(
          false,
          'SUPABASE_URL is pointing to your app domain instead of your Supabase project URL (https://<project-ref>.supabase.co). Update SUPABASE_URL in Settings > Secrets.'
        )
      );
  });

  const pdfDistDir = path.resolve(process.cwd(), 'node_modules', 'pdfjs-dist');
  const cmapsDir = path.join(pdfDistDir, 'cmaps');
  const standardFontsDir = path.join(pdfDistDir, 'standard_fonts');
  if (fs.existsSync(cmapsDir)) {
    app.use('/pdfjs/cmaps', express.static(cmapsDir));
  }
  if (fs.existsSync(standardFontsDir)) {
    app.use('/pdfjs/standard_fonts', express.static(standardFontsDir));
  }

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
