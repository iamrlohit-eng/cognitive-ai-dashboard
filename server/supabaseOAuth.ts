import crypto from 'node:crypto';
import type { Request } from 'express';

const FLOW_TTL_MS = 10 * 60 * 1000;
const MAX_PENDING_FLOWS = 1000;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_SESSIONS = 5000;

export const FLOW_COOKIE_NAME = 'sb_oauth_flow';
export const SESSION_COOKIE_NAME = 'sb_app_session';

export interface AuthUserProfile {
  id: string;
  email: string;
  name: string;
  fullName?: string;
  avatarUrl?: string;
  updatedAt?: string;
  provider: 'google' | 'email';
}

interface PendingFlowEntry {
  nonceHash: string;
  pollTokenHash: string;
  codeVerifier: string;
  authorizeUrl?: string;
  expiresAt: number;
}

interface CompletedFlowEntry {
  pollTokenHash: string;
  ok: boolean;
  sessionId?: string;
  user?: AuthUserProfile;
  error?: string;
  expiresAt: number;
}

interface SessionEntry {
  accessToken: string;
  user: AuthUserProfile;
  expiresAt: number;
}

const globalStore = globalThis as typeof globalThis & {
  __supabasePendingFlows?: Map<string, PendingFlowEntry>;
  __supabaseCompletedFlows?: Map<string, CompletedFlowEntry>;
  __supabaseSessions?: Map<string, SessionEntry>;
};

const pendingFlows = (globalStore.__supabasePendingFlows ??= new Map());
const completedFlows = (globalStore.__supabaseCompletedFlows ??= new Map());
const sessions = (globalStore.__supabaseSessions ??= new Map());

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function isDisallowedHostname(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '0.0.0.0' ||
    host === '169.254.169.254' ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true;
  }
  if (/^10\./.test(host) || /^192\.168\./.test(host)) return true;
  const match172 = host.match(/^172\.(\d+)\./);
  if (match172) {
    const second = Number(match172[1]);
    if (second >= 16 && second <= 31) return true;
  }
  return false;
}

export function getSupabaseConfig(): {
  configured: boolean;
  url: string | null;
  apiKey: string | null;
  error?: string;
} {
  const rawUrl = process.env['SUPABASE_URL']?.trim();
  const jwksUrl = process.env['SUPABASE_JWKS_URL']?.trim();
  const apiKey =
    process.env['SUPABASE_PUBLISHABLE_KEY']?.trim() ||
    process.env['SUPABASE_ANON_KEY']?.trim();

  if (!apiKey || (!rawUrl && !jwksUrl)) {
    return {
      configured: false,
      url: null,
      apiKey: null,
      error:
        'SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY (or SUPABASE_ANON_KEY) are not configured in Settings > Secrets.',
    };
  }

  const validateSupabaseOrigin = (candidate: string | undefined): string | null => {
    if (!candidate) return null;
    try {
      const parsed = new URL(candidate);
      if (
        parsed.protocol === 'https:' &&
        !isDisallowedHostname(parsed.hostname) &&
        !isTrustedAppHost(parsed.hostname)
      ) {
        return parsed.origin;
      }
    } catch {
      return null;
    }
    return null;
  };

  const primaryOrigin = validateSupabaseOrigin(rawUrl);
  if (primaryOrigin) {
    return {
      configured: true,
      url: primaryOrigin,
      apiKey,
    };
  }

  // Recover Supabase project origin from SUPABASE_JWKS_URL if SUPABASE_URL was accidentally set to the app URL
  const jwksOrigin = validateSupabaseOrigin(jwksUrl);
  if (jwksOrigin) {
    return {
      configured: true,
      url: jwksOrigin,
      apiKey,
    };
  }

  let pointsToAppHost = false;
  if (rawUrl) {
    try {
      pointsToAppHost = isTrustedAppHost(new URL(rawUrl).hostname);
    } catch {
      pointsToAppHost = false;
    }
  }

  return {
    configured: false,
    url: null,
    apiKey: null,
    error: pointsToAppHost
      ? 'SUPABASE_URL is currently set to your app URL instead of your Supabase Project URL (e.g. https://<project-ref>.supabase.co). Please update SUPABASE_URL in Settings > Secrets.'
      : 'SUPABASE_URL must be a valid public HTTPS Supabase project URL (https://<project-ref>.supabase.co).',
  };
}

export function getAppUrl(): string {
  const raw = process.env['APP_URL']?.trim();
  if (raw) return raw.replace(/\/+$/, '');
  const port = Number(process.env['PORT'] || 3000);
  return `http://localhost:${port}`;
}

function isTrustedAppHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (lower === 'localhost' || lower === '127.0.0.1') return true;
  if (lower.endsWith('.run.app')) return true;
  const appUrl = process.env['APP_URL']?.trim();
  if (appUrl) {
    try {
      return lower === new URL(appUrl).hostname.toLowerCase();
    } catch {
      return false;
    }
  }
  return false;
}

export function resolveRequestOrigin(req?: Request): string {
  if (!req) return getAppUrl();

  const originHeader = req.headers.origin;
  if (typeof originHeader === 'string' && originHeader) {
    try {
      const parsed = new URL(originHeader);
      if (
        (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
        isTrustedAppHost(parsed.hostname)
      ) {
        return parsed.origin;
      }
    } catch {
      // Ignore malformed origin header
    }
  }

  const forwardedHost =
    (typeof req.headers['x-forwarded-host'] === 'string'
      ? req.headers['x-forwarded-host'].split(',')[0]?.trim()
      : undefined) || req.get('host');
  const forwardedProto =
    (typeof req.headers['x-forwarded-proto'] === 'string'
      ? req.headers['x-forwarded-proto'].split(',')[0]?.trim()
      : undefined) || req.protocol;

  if (forwardedHost) {
    const proto = forwardedProto === 'http' ? 'http' : 'https';
    try {
      const parsed = new URL(`${proto}://${forwardedHost}`);
      if (isTrustedAppHost(parsed.hostname)) {
        return parsed.origin;
      }
    } catch {
      // Ignore malformed host header
    }
  }

  return getAppUrl();
}

export function getRedirectUri(callbackPath = '/auth/callback', req?: Request): string {
  return `${resolveRequestOrigin(req)}${callbackPath}`;
}

export function isSafeRedirectUrl(candidate: string | undefined, req?: Request): string {
  const fallback = getRedirectUri('/auth/callback', req);
  if (!candidate || typeof candidate !== 'string') return fallback;
  try {
    const parsed = new URL(candidate);
    if (
      (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
      isTrustedAppHost(parsed.hostname) &&
      parsed.pathname.startsWith('/auth/callback')
    ) {
      return `${parsed.origin}/auth/callback`;
    }
  } catch {
    // Ignore malformed candidate URL
  }
  return fallback;
}

export function isAllowedRequestOrigin(req: Request): boolean {
  const originHeader = req.headers.origin;
  if (!originHeader) return false;
  try {
    const parsed = new URL(originHeader);
    if (!isTrustedAppHost(parsed.hostname)) return false;

    const appUrl = process.env['APP_URL']?.trim();
    if (appUrl && originHeader === new URL(appUrl).origin) {
      return true;
    }

    const reqHost =
      (typeof req.headers['x-forwarded-host'] === 'string'
        ? req.headers['x-forwarded-host'].split(',')[0]?.trim()
        : undefined) || req.get('host');
    if (reqHost && parsed.host === reqHost) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

export function createPkceFlow(): {
  flowId: string;
  flowCookieValue: string;
  pollToken: string;
  codeChallenge: string;
} {
  const now = Date.now();
  for (const [key, entry] of pendingFlows.entries()) {
    if (entry.expiresAt <= now) pendingFlows.delete(key);
  }
  while (pendingFlows.size >= MAX_PENDING_FLOWS) {
    const oldestKey = pendingFlows.keys().next().value;
    if (!oldestKey) break;
    pendingFlows.delete(oldestKey);
  }

  const flowId = crypto.randomBytes(24).toString('hex');
  const nonce = crypto.randomBytes(24).toString('hex');
  const pollToken = crypto.randomBytes(24).toString('hex');
  const codeVerifier = crypto.randomBytes(32).toString('base64url');
  const codeChallenge = crypto
    .createHash('sha256')
    .update(codeVerifier, 'utf8')
    .digest('base64url');

  pendingFlows.set(flowId, {
    nonceHash: sha256Hex(nonce),
    pollTokenHash: sha256Hex(pollToken),
    codeVerifier,
    expiresAt: now + FLOW_TTL_MS,
  });

  return {
    flowId,
    flowCookieValue: `${flowId}.${nonce}`,
    pollToken,
    codeChallenge,
  };
}

export function setPkceFlowAuthorizeUrl(flowId: string, authorizeUrl: string): void {
  const entry = pendingFlows.get(flowId);
  if (entry) {
    entry.authorizeUrl = authorizeUrl;
  }
}

export function getPkceFlowStartData(flowId: string | undefined): {
  valid: boolean;
  flowCookieValue?: string;
  authorizeUrl?: string;
} {
  if (!flowId) return { valid: false };
  const entry = pendingFlows.get(flowId);
  if (!entry || !entry.authorizeUrl || entry.expiresAt <= Date.now()) {
    return { valid: false };
  }
  const freshNonce = crypto.randomBytes(24).toString('hex');
  entry.nonceHash = sha256Hex(freshNonce);
  return {
    valid: true,
    flowCookieValue: `${flowId}.${freshNonce}`,
    authorizeUrl: entry.authorizeUrl,
  };
}

export function consumePkceFlow(cookieValue: string | undefined): {
  valid: boolean;
  flowId?: string;
  pollTokenHash?: string;
  codeVerifier?: string;
} {
  if (!cookieValue || !cookieValue.includes('.')) {
    return { valid: false };
  }
  const [flowId, nonce] = cookieValue.split('.', 2);
  if (!flowId || !nonce) {
    return { valid: false };
  }

  const entry = pendingFlows.get(flowId);
  if (!entry) {
    return { valid: false };
  }
  pendingFlows.delete(flowId);

  if (entry.expiresAt <= Date.now()) {
    return { valid: false };
  }

  const expectedBuf = Buffer.from(entry.nonceHash, 'utf8');
  const actualBuf = Buffer.from(sha256Hex(nonce), 'utf8');
  if (
    expectedBuf.length !== actualBuf.length ||
    !crypto.timingSafeEqual(expectedBuf, actualBuf)
  ) {
    return { valid: false };
  }

  return {
    valid: true,
    flowId,
    pollTokenHash: entry.pollTokenHash,
    codeVerifier: entry.codeVerifier,
  };
}

export function consumePkceFlowById(flowId: string | undefined): {
  valid: boolean;
  flowId?: string;
  pollTokenHash?: string;
  codeVerifier?: string;
} {
  if (!flowId) return { valid: false };
  const entry = pendingFlows.get(flowId);
  if (!entry) return { valid: false };
  pendingFlows.delete(flowId);
  if (entry.expiresAt <= Date.now()) return { valid: false };
  return {
    valid: true,
    flowId,
    pollTokenHash: entry.pollTokenHash,
    codeVerifier: entry.codeVerifier,
  };
}

export function saveCompletedFlow(
  flowId: string | undefined,
  pollTokenHash: string | undefined,
  result: { ok: boolean; sessionId?: string; user?: AuthUserProfile; error?: string }
): void {
  if (!flowId || !pollTokenHash) return;
  const now = Date.now();
  for (const [key, entry] of completedFlows.entries()) {
    if (entry.expiresAt <= now) completedFlows.delete(key);
  }
  while (completedFlows.size >= MAX_PENDING_FLOWS) {
    const oldestKey = completedFlows.keys().next().value;
    if (!oldestKey) break;
    completedFlows.delete(oldestKey);
  }
  completedFlows.set(flowId, {
    pollTokenHash,
    ok: result.ok,
    sessionId: result.sessionId,
    user: result.user,
    error: result.error,
    expiresAt: now + 3 * 60 * 1000,
  });
}

export function claimCompletedFlow(
  flowId: string | undefined,
  pollToken: string | undefined
): {
  completed: boolean;
  ok?: boolean;
  sessionId?: string;
  user?: AuthUserProfile;
  error?: string;
} {
  if (!flowId || !pollToken) return { completed: false };
  const entry = completedFlows.get(flowId);
  if (!entry) return { completed: false };
  if (entry.expiresAt <= Date.now()) {
    completedFlows.delete(flowId);
    return { completed: false };
  }

  const expectedBuf = Buffer.from(entry.pollTokenHash, 'utf8');
  const actualBuf = Buffer.from(sha256Hex(pollToken), 'utf8');
  if (
    expectedBuf.length !== actualBuf.length ||
    !crypto.timingSafeEqual(expectedBuf, actualBuf)
  ) {
    return { completed: false };
  }

  completedFlows.delete(flowId);
  return {
    completed: true,
    ok: entry.ok,
    sessionId: entry.sessionId,
    user: entry.user,
    error: entry.error,
  };
}

export function extractSessionId(req: Request): string | undefined {
  const cookieSid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  if (cookieSid) return cookieSid;
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }
  return undefined;
}

export function saveUserSession(
  accessToken: string,
  user: AuthUserProfile
): string {
  const now = Date.now();
  for (const [key, entry] of sessions.entries()) {
    if (entry.expiresAt <= now) sessions.delete(key);
  }
  while (sessions.size >= MAX_SESSIONS) {
    const oldestKey = sessions.keys().next().value;
    if (!oldestKey) break;
    sessions.delete(oldestKey);
  }

  const sessionId = crypto.randomBytes(32).toString('hex');
  sessions.set(sessionId, {
    accessToken,
    user,
    expiresAt: now + SESSION_TTL_MS,
  });
  return sessionId;
}

export function getUserSession(sessionId: string | undefined): SessionEntry | null {
  if (!sessionId) return null;
  const entry = sessions.get(sessionId);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    sessions.delete(sessionId);
    return null;
  }
  return entry;
}

export function deleteUserSession(sessionId: string | undefined): void {
  if (sessionId) sessions.delete(sessionId);
}

interface SupabaseProfileRow {
  id?: string;
  email?: string | null;
  full_name?: string | null;
  avatar_url?: string | null;
  updated_at?: string | null;
}

export async function fetchOrSyncSupabaseProfile(
  supabaseUrl: string,
  apiKey: string,
  accessToken: string,
  baseProfile: AuthUserProfile
): Promise<AuthUserProfile> {
  try {
    const queryUrl = `${supabaseUrl}/rest/v1/profiles?id=eq.${encodeURIComponent(
      baseProfile.id
    )}&select=id,email,full_name,avatar_url,updated_at`;
    const getResp = await fetch(queryUrl, {
      headers: {
        apikey: apiKey,
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(4000),
    });

    if (getResp.ok) {
      const rows = (await getResp.json().catch(() => [])) as SupabaseProfileRow[];
      const row = Array.isArray(rows) ? rows[0] : undefined;
      if (row) {
        const resolvedFullName = row.full_name?.trim() || baseProfile.fullName || baseProfile.name;
        const resolvedAvatar = row.avatar_url?.trim() || baseProfile.avatarUrl;
        const resolvedEmail = row.email?.trim() || baseProfile.email;

        // If profile row was created empty by trigger without avatar/name, enrich cleanly under RLS
        if (
          (!row.full_name && baseProfile.name) ||
          (!row.avatar_url && baseProfile.avatarUrl)
        ) {
          void fetch(`${supabaseUrl}/rest/v1/profiles?id=eq.${encodeURIComponent(baseProfile.id)}`, {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              apikey: apiKey,
              Authorization: `Bearer ${accessToken}`,
            },
            body: JSON.stringify({
              email: resolvedEmail,
              full_name: resolvedFullName,
              avatar_url: resolvedAvatar ?? null,
              updated_at: new Date().toISOString(),
            }),
            signal: AbortSignal.timeout(3000),
          }).catch(() => {});
        }

        return {
          ...baseProfile,
          email: resolvedEmail,
          name: resolvedFullName,
          fullName: resolvedFullName,
          avatarUrl: resolvedAvatar,
          updatedAt: row.updated_at ?? undefined,
        };
      }

      // Row didn't exist yet — attempt RLS-scoped upsert for the signed-in user
      const upsertResp = await fetch(`${supabaseUrl}/rest/v1/profiles`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: apiKey,
          Authorization: `Bearer ${accessToken}`,
          Prefer: 'resolution=merge-duplicates,return=representation',
        },
        body: JSON.stringify({
          id: baseProfile.id,
          email: baseProfile.email,
          full_name: baseProfile.fullName || baseProfile.name,
          avatar_url: baseProfile.avatarUrl ?? null,
          updated_at: new Date().toISOString(),
        }),
        signal: AbortSignal.timeout(4000),
      });

      if (upsertResp.ok) {
        const inserted = (await upsertResp.json().catch(() => [])) as SupabaseProfileRow[];
        const created = Array.isArray(inserted) ? inserted[0] : undefined;
        if (created) {
          return {
            ...baseProfile,
            email: created.email?.trim() || baseProfile.email,
            name: created.full_name?.trim() || baseProfile.name,
            fullName: created.full_name?.trim() || baseProfile.fullName || baseProfile.name,
            avatarUrl: created.avatar_url?.trim() || baseProfile.avatarUrl,
            updatedAt: created.updated_at ?? undefined,
          };
        }
      }
    }
  } catch {
    // Non-fatal: continue with auth metadata profile if profiles table is temporarily unreachable
  }

  return baseProfile;
}

export function renderOAuthCallbackHtml(
  success: boolean,
  errorMessage?: string,
  extraPayload?: Record<string, unknown>
): string {
  const payload = success
    ? { type: 'OAUTH_AUTH_SUCCESS', ...(extraPayload ?? {}) }
    : {
        type: 'OAUTH_AUTH_ERROR',
        error: errorMessage || 'Google authentication failed',
      };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const safeError = (errorMessage || 'Google authentication failed')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  const titleText = success ? 'Google Sign-In Complete' : 'Google Sign-In Issue';
  const statusText = success
    ? 'Authentication complete. Returning to Cognitive AI Dashboard...'
    : safeError;
  const accentColor = success ? '#047857' : '#B91C1C';
  const borderColor = success ? '#A7F3D0' : '#FECACA';
  const bgColor = success ? '#ECFDF5' : '#FEF2F2';

  return `<!doctype html>
<html>
  <head><meta charset="utf-8" /><title>${titleText}</title></head>
  <body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#FAFAFA;font-family:system-ui,-apple-system,sans-serif;padding:24px;color:#171717;">
    <div style="max-width:380px;width:100%;background:#FFFFFF;border:1px solid #EBEBEB;border-radius:16px;padding:24px;text-align:center;box-shadow:0 12px 32px rgba(0,0,0,0.06);">
      <div style="display:inline-block;padding:6px 12px;border-radius:999px;border:1px solid ${borderColor};background:${bgColor};color:${accentColor};font-size:12px;font-weight:600;margin-bottom:12px;">
        ${titleText}
      </div>
      <p style="font-size:14px;line-height:1.5;color:#262626;margin:0 0 18px;">${statusText}</p>
      <button type="button" onclick="window.close()" style="padding:10px 18px;border-radius:999px;border:none;background:#171717;color:#FFFFFF;font-size:13px;font-weight:600;cursor:pointer;">
        Close Window
      </button>
    </div>
    <script>
      (function () {
        var msg = ${safeJson};
        try {
          if (window.opener && !window.opener.closed) {
            window.opener.postMessage(msg, window.location.origin);
          }
        } catch (e) {}
        try {
          var bc = new BroadcastChannel('cognitive_ai_oauth');
          bc.postMessage(msg);
          bc.close();
        } catch (e) {}
        var isPopup =
          Boolean(window.opener) ||
          window.name === 'supabase_google_oauth' ||
          (window.outerWidth > 0 && window.outerWidth <= 760);
        if (isPopup) {
          try { window.close(); } catch (e) {}
          setTimeout(function () {
            try { window.close(); } catch (e) {}
          }, 250);
        } else {
          window.location.replace(${success ? "'/?auth_verified=1'" : "'/?auth_error=' + encodeURIComponent(msg.error || 'Authentication failed')"});
        }
      })();
    </script>
  </body>
</html>`;
}

export function renderOAuthPkceCodeHtml(code: string, typeHint?: string): string {
  const payload = { type: 'OAUTH_PKCE_CODE', code };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const safeCode = JSON.stringify(code).replace(/</g, '\\u003c');
  const safeType = JSON.stringify(typeHint || '').replace(/</g, '\\u003c');

  return `<!doctype html>
<html>
  <head><meta charset="utf-8" /><title>Completing Authentication</title></head>
  <body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#FAFAFA;font-family:system-ui,-apple-system,sans-serif;padding:24px;color:#171717;">
    <div style="max-width:380px;width:100%;background:#FFFFFF;border:1px solid #EBEBEB;border-radius:16px;padding:24px;text-align:center;box-shadow:0 12px 32px rgba(0,0,0,0.06);">
      <p style="font-size:14px;line-height:1.5;color:#262626;margin:0 0 18px;">
        Completing Google authentication. You can close this window if it stays open.
      </p>
      <button type="button" onclick="window.close()" style="padding:10px 18px;border-radius:999px;border:none;background:#171717;color:#FFFFFF;font-size:13px;font-weight:600;cursor:pointer;">
        Close Window
      </button>
    </div>
    <script>
      (function () {
        var msg = ${safeJson};
        try {
          if (window.opener && !window.opener.closed) {
            window.opener.postMessage(msg, window.location.origin);
          }
        } catch (e) {}
        try {
          var bc = new BroadcastChannel('cognitive_ai_oauth');
          bc.postMessage(msg);
          bc.close();
        } catch (e) {}
        var isPopup =
          Boolean(window.opener) ||
          window.name === 'supabase_google_oauth' ||
          (window.outerWidth > 0 && window.outerWidth <= 760);
        if (isPopup) {
          try { window.close(); } catch (e) {}
          setTimeout(function () {
            try { window.close(); } catch (e) {}
          }, 250);
        } else {
          var nextUrl = '/?auth_code=' + encodeURIComponent(${safeCode});
          if (${safeType}) {
            nextUrl += '&auth_type=' + encodeURIComponent(${safeType});
          }
          if (window.location.hash) {
            nextUrl += window.location.hash;
          }
          window.location.replace(nextUrl);
        }
      })();
    </script>
  </body>
</html>`;
}

export function renderAuthHashBridgeHtml(): string {
  return `<!doctype html>
<html>
  <head><meta charset="utf-8" /><title>Redirecting</title></head>
  <body style="font-family: system-ui, sans-serif; padding: 24px; color: #171717;">
    <script>
      (function () {
        if (window.location.hash) {
          window.location.replace('/' + window.location.hash);
        } else if (window.location.search) {
          window.location.replace('/' + window.location.search);
        } else {
          window.location.replace('/?auth_verified=1');
        }
      })();
    </script>
    <p>Completing authentication redirect...</p>
  </body>
</html>`;
}


