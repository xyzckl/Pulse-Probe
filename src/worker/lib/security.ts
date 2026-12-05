const SESSION_COOKIE_NAME = 'pulse_probe_session';
const SESSION_TTL_SEC = 7 * 24 * 60 * 60; // 7 days
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const RATE_LIMIT_MAX_ATTEMPTS = 12;

const encoder = new TextEncoder();

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(input: string): Uint8Array | null {
  try {
    const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
    const binary = atob(padded);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  } catch {
    return null;
  }
}

export function generateSecureToken(byteLength = 24): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return 'pp_' + toBase64Url(bytes);
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

async function hmacSha256(secret: string, message: string): Promise<Uint8Array> {
  const key = await importHmacKey(secret);
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(message));
  return new Uint8Array(sig);
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

/**
 * Constant-time secret string comparison using double-HMAC to prevent timing leaks
 * regardless of string length.
 */
export async function verifySecretConstantTime(candidate: string, expected: string): Promise<boolean> {
  if (!expected) return false;
  const nonceBytes = new Uint8Array(16);
  crypto.getRandomValues(nonceBytes);
  const nonce = toBase64Url(nonceBytes);
  const [h1, h2] = await Promise.all([
    hmacSha256(nonce, candidate),
    hmacSha256(nonce, expected),
  ]);
  return constantTimeEqual(h1, h2);
}

function getSigningSecret(env: Env): string {
  const extra = env.SESSION_SECRET ?? '';
  const pw = env.ADMIN_PASSWORD ?? '';
  return `${pw}::${extra}::pulse-probe-session-v1`;
}

export function isAdminPasswordConfigured(env: Env): boolean {
  const pw = env.ADMIN_PASSWORD;
  return typeof pw === 'string' && pw.trim().length > 0;
}

export function getAdminPassword(env: Env): string {
  return env.ADMIN_PASSWORD ?? '';
}

export async function createSessionCookie(request: Request, env: Env): Promise<string> {
  const nowSec = Math.floor(Date.now() / 1000);
  const expSec = nowSec + SESSION_TTL_SEC;
  const nonceBytes = new Uint8Array(12);
  crypto.getRandomValues(nonceBytes);
  const payload = JSON.stringify({
    v: 1,
    iat: nowSec,
    exp: expSec,
    n: toBase64Url(nonceBytes),
  });
  const payloadB64 = toBase64Url(encoder.encode(payload));
  const sig = await hmacSha256(getSigningSecret(env), payloadB64);
  const token = `${payloadB64}.${toBase64Url(sig)}`;

  const isHttps = new URL(request.url).protocol === 'https:';
  const parts = [
    `${SESSION_COOKIE_NAME}=${token}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${SESSION_TTL_SEC}`,
  ];
  if (isHttps) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

export function clearSessionCookie(request: Request): string {
  const isHttps = new URL(request.url).protocol === 'https:';
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
  ];
  if (isHttps) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

function parseCookies(cookieHeader: string | null): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!cookieHeader) return cookies;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    cookies[key] = val;
  }
  return cookies;
}

export async function isAuthenticatedAdmin(request: Request, env: Env): Promise<boolean> {
  if (!isAdminPasswordConfigured(env)) return false;
  const cookies = parseCookies(request.headers.get('Cookie'));
  const token = cookies[SESSION_COOKIE_NAME];
  if (!token) return false;

  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return false;
  const payloadB64 = token.slice(0, dotIdx);
  const sigB64 = token.slice(dotIdx + 1);
  if (!payloadB64 || !sigB64) return false;

  const expectedSig = await hmacSha256(getSigningSecret(env), payloadB64);
  const actualSig = fromBase64Url(sigB64);
  if (!actualSig || !constantTimeEqual(expectedSig, actualSig)) {
    return false;
  }

  const payloadBytes = fromBase64Url(payloadB64);
  if (!payloadBytes) return false;

  try {
    const parsed = JSON.parse(new TextDecoder().decode(payloadBytes)) as {
      v?: number;
      exp?: number;
    };
    if (parsed.v !== 1 || typeof parsed.exp !== 'number') return false;
    return parsed.exp > Math.floor(Date.now() / 1000);
  } catch {
    return false;
  }
}

export function getClientIp(request: Request): string {
  return (
    request.headers.get('CF-Connecting-IP') ||
    request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ||
    'local'
  );
}

export async function checkLoginRateLimit(db: D1Database, ip: string): Promise<{ allowed: boolean; retryAfterSec?: number }> {
  const now = Date.now();
  const row = await db
    .prepare('SELECT attempts, window_start FROM auth_rate_limits WHERE ip = ?')
    .bind(ip)
    .first<{ attempts: number; window_start: number }>();

  if (!row) return { allowed: true };
  if (now - row.window_start > RATE_LIMIT_WINDOW_MS) {
    await db.prepare('DELETE FROM auth_rate_limits WHERE ip = ?').bind(ip).run();
    return { allowed: true };
  }
  if (row.attempts >= RATE_LIMIT_MAX_ATTEMPTS) {
    const retryAfterSec = Math.max(1, Math.ceil((RATE_LIMIT_WINDOW_MS - (now - row.window_start)) / 1000));
    return { allowed: false, retryAfterSec };
  }
  return { allowed: true };
}

export async function recordLoginFailure(db: D1Database, ip: string): Promise<void> {
  const now = Date.now();
  const row = await db
    .prepare('SELECT attempts, window_start FROM auth_rate_limits WHERE ip = ?')
    .bind(ip)
    .first<{ attempts: number; window_start: number }>();

  if (!row || now - row.window_start > RATE_LIMIT_WINDOW_MS) {
    await db
      .prepare('INSERT OR REPLACE INTO auth_rate_limits (ip, attempts, window_start) VALUES (?, 1, ?)')
      .bind(ip, now)
      .run();
  } else {
    await db
      .prepare('UPDATE auth_rate_limits SET attempts = attempts + 1 WHERE ip = ?')
      .bind(ip)
      .run();
  }
}

export async function clearLoginFailures(db: D1Database, ip: string): Promise<void> {
  await db.prepare('DELETE FROM auth_rate_limits WHERE ip = ?').bind(ip).run();
}
