import type { ProbeStatus, TargetKind, WarningRule, WarningRuleType } from '../../shared/types';
import { getSiteSettings } from './settings';

export interface TargetRow {
  id: string;
  kind: 'http' | 'server';
  name: string;
  group_name: string;
  sort_order: number;
  visible: number;
  interval_sec: number;
  url: string | null;
  http_method: string;
  expected_status: string;
  timeout_ms: number;
  keyword: string | null;
  agent_token: string | null;
  is_container?: number | null;
  warning_rules?: string | null;
  server_meta: string | null;
  last_checked_at: number | null;
  last_status: string;
  last_warning_label?: string | null;
  last_latency_ms: number | null;
  last_status_code: number | null;
  last_error: string | null;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
}

export interface ProbeOutcome {
  target_id: string;
  recorded_at: number;
  status: ProbeStatus;
  warning_label: string | null;
  status_code: number | null;
  latency_ms: number;
  error: string | null;
}

const HTTP_RULE_TYPES = new Set<WarningRuleType>([
  'latency_gt',
  'status_code',
  'bot_challenge',
  'body_contains',
  'body_missing',
]);

const SERVER_RULE_TYPES = new Set<WarningRuleType>([
  'cpu_gt',
  'mem_gt',
  'disk_gt',
  'load1_gt',
]);

export function sanitizeWarningRules(raw: unknown, kind: TargetKind): WarningRule[] {
  if (!Array.isArray(raw)) return [];
  const allowed = kind === 'http' ? HTTP_RULE_TYPES : SERVER_RULE_TYPES;
  const out: WarningRule[] = [];
  for (let i = 0; i < raw.length && out.length < 20; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const type = obj.type as WarningRuleType;
    if (!allowed.has(type)) continue;

    const id =
      typeof obj.id === 'string' && obj.id.trim()
        ? obj.id.trim().slice(0, 48)
        : `rule-${i + 1}-${Math.random().toString(36).slice(2, 7)}`;
    const enabled = obj.enabled !== false;
    const rawLabel = typeof obj.label === 'string' ? obj.label.trim() : '';
    const label = rawLabel ? Array.from(rawLabel).slice(0, 5).join('') : undefined;

    if (type === 'latency_gt') {
      const n = Number(obj.threshold);
      const threshold = Number.isFinite(n) ? Math.max(50, Math.min(30000, Math.round(n))) : 800;
      out.push({ id, type, enabled, threshold, label });
    } else if (type === 'cpu_gt' || type === 'mem_gt' || type === 'disk_gt') {
      const n = Number(obj.threshold);
      const threshold = Number.isFinite(n) ? Math.max(1, Math.min(100, Math.round(n * 10) / 10)) : 85;
      out.push({ id, type, enabled, threshold, label });
    } else if (type === 'load1_gt') {
      const n = Number(obj.threshold);
      const threshold = Number.isFinite(n) ? Math.max(0.1, Math.min(1000, Math.round(n * 100) / 100)) : 4;
      out.push({ id, type, enabled, threshold, label });
    } else if (type === 'status_code') {
      const val = typeof obj.value === 'string' ? obj.value.trim().slice(0, 64) : '403,429,503';
      out.push({ id, type, enabled, value: val || '403,429,503', label });
    } else if (type === 'bot_challenge') {
      const val = typeof obj.value === 'string' ? obj.value.trim().slice(0, 160) : '';
      out.push({ id, type, enabled, value: val || undefined, label });
    } else if (type === 'body_contains' || type === 'body_missing') {
      const val = typeof obj.value === 'string' ? obj.value.trim().slice(0, 120) : '';
      if (!val) continue;
      out.push({ id, type, enabled, value: val, label });
    }
  }
  return out;
}

export function parseWarningRules(raw: string | null | undefined, kind: TargetKind): WarningRule[] {
  if (!raw) return [];
  try {
    return sanitizeWarningRules(JSON.parse(raw), kind);
  } catch {
    return [];
  }
}

const BOT_CHALLENGE_SIGNATURES: Array<{ pattern: RegExp; tag: string }> = [
  { pattern: /just a moment\.\.\./i, tag: 'Cloudflare Challenge' },
  { pattern: /\/cdn-cgi\/challenge-platform/i, tag: 'Cloudflare Challenge' },
  { pattern: /cf-turnstile|challenges\.cloudflare\.com\/turnstile/i, tag: 'Cloudflare Turnstile' },
  { pattern: /cf_chl_opt|cf-browser-verification/i, tag: 'Cloudflare IUAM' },
  { pattern: /attention required!\s*\|\s*cloudflare/i, tag: 'Cloudflare WAF' },
  { pattern: /checking if the site connection is secure/i, tag: 'Cloudflare Challenge' },
  { pattern: /hcaptcha\.com\/1\/api\.js|class=["'][^"']*h-captcha/i, tag: 'hCaptcha' },
  { pattern: /google\.com\/recaptcha|g-recaptcha/i, tag: 'reCAPTCHA' },
  { pattern: /awswaf|aws-waf-captcha/i, tag: 'AWS WAF Challenge' },
  { pattern: /ddos-guard/i, tag: 'DDoS-Guard' },
  { pattern: /verify you are human|human verification|bot verification|checking your browser/i, tag: 'Human Verification' },
  { pattern: /anubis|altcha-widget/i, tag: 'PoW Verification' },
];

export function detectBotChallenge(
  headers: Headers,
  bodyText: string,
  customKeywords?: string
): string | null {
  const cfMitigated = (headers.get('cf-mitigated') || '').toLowerCase();
  if (cfMitigated.includes('challenge')) return 'Cloudflare Challenge';

  const vercelMitigated = (headers.get('x-vercel-mitigated') || '').toLowerCase();
  if (vercelMitigated.includes('challenge')) return 'Vercel Challenge';

  const wafAction = (headers.get('x-amzn-waf-action') || '').toLowerCase();
  if (wafAction === 'captcha' || wafAction === 'challenge') return 'AWS WAF Challenge';

  if (customKeywords && customKeywords.trim()) {
    const lowerBody = bodyText.toLowerCase();
    for (const part of customKeywords.split(',')) {
      const kw = part.trim();
      if (kw && lowerBody.includes(kw.toLowerCase())) {
        return `Challenge (${kw})`;
      }
    }
  }

  for (const sig of BOT_CHALLENGE_SIGNATURES) {
    if (sig.pattern.test(bodyText)) {
      return sig.tag;
    }
  }

  return null;
}

export function evaluateServerWarningRules(
  rules: WarningRule[],
  metrics: {
    cpuPercent: number | null;
    memUsed: number | null;
    memTotal: number | null;
    diskUsed: number | null;
    diskTotal: number | null;
    load1: number | null;
  }
): { reasons: string[]; warningLabel: string | null } {
  const reasons: string[] = [];
  let warningLabel: string | null = null;
  const memPct =
    metrics.memUsed !== null && metrics.memTotal !== null && metrics.memTotal > 0
      ? (metrics.memUsed / metrics.memTotal) * 100
      : null;
  const diskPct =
    metrics.diskUsed !== null && metrics.diskTotal !== null && metrics.diskTotal > 0
      ? (metrics.diskUsed / metrics.diskTotal) * 100
      : null;

  for (const rule of rules) {
    if (!rule.enabled) continue;
    const threshold = rule.threshold ?? 0;
    let detail: string | null = null;
    if (rule.type === 'cpu_gt' && metrics.cpuPercent !== null && metrics.cpuPercent >= threshold) {
      detail = `CPU ${metrics.cpuPercent.toFixed(1)}% ≥ ${threshold}%`;
    } else if (rule.type === 'mem_gt' && memPct !== null && memPct >= threshold) {
      detail = `RAM ${memPct.toFixed(1)}% ≥ ${threshold}%`;
    } else if (rule.type === 'disk_gt' && diskPct !== null && diskPct >= threshold) {
      detail = `Disk ${diskPct.toFixed(1)}% ≥ ${threshold}%`;
    } else if (rule.type === 'load1_gt' && metrics.load1 !== null && metrics.load1 >= threshold) {
      detail = `Load ${metrics.load1.toFixed(2)} ≥ ${threshold}`;
    }
    if (detail) {
      if (!warningLabel && rule.label) warningLabel = rule.label;
      reasons.push(rule.label ? `${rule.label} (${detail})` : detail);
    }
  }
  return { reasons, warningLabel };
}

const MAX_KEYWORD_BODY_BYTES = 64 * 1024; // 64KB bounded read

export function matchExpectedStatus(statusCode: number, spec: string): boolean {
  const cleaned = (spec || '200-399').trim();
  if (!cleaned) return statusCode >= 200 && statusCode < 400;
  const parts = cleaned.split(',');
  for (const rawPart of parts) {
    const part = rawPart.trim();
    if (!part) continue;
    const rangeMatch = /^(\d{3})\s*-\s*(\d{3})$/.exec(part);
    if (rangeMatch) {
      const lo = Number(rangeMatch[1]);
      const hi = Number(rangeMatch[2]);
      if (statusCode >= lo && statusCode <= hi) return true;
      continue;
    }
    const exact = Number(part);
    if (Number.isInteger(exact) && statusCode === exact) return true;
  }
  return false;
}

async function readBoundedText(body: ReadableStream<Uint8Array> | null, maxBytes: number): Promise<string> {
  if (!body) return '';
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (total < maxBytes) {
      const { value, done } = await reader.read();
      if (done || !value) break;
      const remaining = maxBytes - total;
      if (value.byteLength > remaining) {
        chunks.push(value.subarray(0, remaining));
        total += remaining;
        await reader.cancel();
        break;
      }
      chunks.push(value);
      total += value.byteLength;
    }
  } finally {
    try {
      await reader.cancel();
    } catch {
      // ignore cancellation error
    }
  }

  const combined = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    combined.set(c, offset);
    offset += c.byteLength;
  }
  return new TextDecoder('utf-8').decode(combined);
}

export async function probeHttpTarget(target: TargetRow): Promise<ProbeOutcome> {
  const startedAt = Date.now();
  const url = target.url?.trim() || '';
  if (!url) {
    return {
      target_id: target.id,
      recorded_at: startedAt,
      status: 'down',
      warning_label: null,
      status_code: null,
      latency_ms: 0,
      error: 'Missing URL',
    };
  }

  const rules = parseWarningRules(target.warning_rules, 'http').filter((r) => r.enabled);
  const needsBody =
    Boolean(target.keyword && target.keyword.trim().length > 0) ||
    rules.some(
      (r) => r.type === 'bot_challenge' || r.type === 'body_contains' || r.type === 'body_missing'
    );

  const method = target.http_method === 'HEAD' && !needsBody ? 'HEAD' : 'GET';
  const timeoutMs = Math.max(1000, Math.min(30000, target.timeout_ms || 10000));

  try {
    const response = await fetch(url, {
      method,
      redirect: 'follow',
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        'User-Agent': 'PulseProbe/1.0 (+https://cloudflare.com)',
        'Cache-Control': 'no-cache',
      },
    });

    const latencyMs = Math.max(1, Date.now() - startedAt);
    const code = response.status;
    const statusOk = matchExpectedStatus(code, target.expected_status);

    let snippet = '';
    if (needsBody) {
      snippet = await readBoundedText(response.body, MAX_KEYWORD_BODY_BYTES);
    } else if (response.body) {
      // Immediately cancel unread body to prevent memory buildup and free socket
      await response.body.cancel().catch(() => undefined);
    }

    let keywordOk = true;
    let errorMsg: string | null = null;
    if (target.keyword && target.keyword.trim().length > 0 && !snippet.includes(target.keyword.trim())) {
      keywordOk = false;
      errorMsg = 'Keyword mismatch';
    }
    if (!statusOk) {
      errorMsg = `HTTP ${code}`;
    }

    // Evaluate custom composable Yellow (degraded) rules
    const warningReasons: string[] = [];
    let warningLabel: string | null = null;
    let softOverrideFromDown = false;
    const lowerSnippet = snippet ? snippet.toLowerCase() : '';

    for (const rule of rules) {
      let detail: string | null = null;
      if (rule.type === 'status_code' && rule.value && matchExpectedStatus(code, rule.value)) {
        softOverrideFromDown = true;
        detail = `HTTP ${code}`;
      } else if (rule.type === 'bot_challenge') {
        const hit = detectBotChallenge(response.headers, snippet, rule.value);
        if (hit) {
          softOverrideFromDown = true;
          detail = hit;
        }
      } else if (rule.type === 'latency_gt' && typeof rule.threshold === 'number' && latencyMs > rule.threshold) {
        detail = `${latencyMs}ms > ${rule.threshold}ms`;
      } else if (
        rule.type === 'body_contains' &&
        rule.value &&
        lowerSnippet.includes(rule.value.toLowerCase())
      ) {
        detail = `Matched "${rule.value}"`;
      } else if (
        rule.type === 'body_missing' &&
        rule.value &&
        !lowerSnippet.includes(rule.value.toLowerCase())
      ) {
        detail = `Missing "${rule.value}"`;
      }
      if (detail) {
        if (!warningLabel && rule.label) warningLabel = rule.label;
        warningReasons.push(rule.label ? `${rule.label} (${detail})` : detail);
      }
    }

    let finalStatus: ProbeStatus;
    let finalError: string | null;
    let finalWarningLabel: string | null = null;

    if ((!statusOk || !keywordOk) && !softOverrideFromDown) {
      finalStatus = 'down';
      finalError = errorMsg;
    } else if (warningReasons.length > 0) {
      finalStatus = 'degraded';
      finalError = warningReasons.join(' · ').slice(0, 180);
      finalWarningLabel = warningLabel;
    } else {
      finalStatus = 'up';
      finalError = null;
    }

    return {
      target_id: target.id,
      recorded_at: Date.now(),
      status: finalStatus,
      warning_label: finalWarningLabel,
      status_code: code,
      latency_ms: latencyMs,
      error: finalError,
    };
  } catch (err) {
    const latencyMs = Math.max(1, Date.now() - startedAt);
    let message = 'Request failed';
    if (err instanceof Error) {
      if (err.name === 'TimeoutError' || err.name === 'AbortError') {
        message = `Timeout (${timeoutMs}ms)`;
      } else {
        message = err.message.slice(0, 140) || 'Network error';
      }
    }
    return {
      target_id: target.id,
      recorded_at: Date.now(),
      status: 'down',
      warning_label: null,
      status_code: null,
      latency_ms: latencyMs,
      error: message,
    };
  }
}

export async function persistProbeOutcome(db: D1Database, outcome: ProbeOutcome): Promise<void> {
  await db.batch([
    db
      .prepare(
        `INSERT INTO probe_records (target_id, recorded_at, status, status_code, latency_ms, error)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .bind(
        outcome.target_id,
        outcome.recorded_at,
        outcome.status,
        outcome.status_code,
        outcome.latency_ms,
        outcome.error
      ),
    db
      .prepare(
        `UPDATE targets
         SET last_checked_at = ?, last_status = ?, last_warning_label = ?, last_latency_ms = ?, last_status_code = ?, last_error = ?, updated_at = ?
         WHERE id = ?`
      )
      .bind(
        outcome.recorded_at,
        outcome.status,
        outcome.warning_label,
        outcome.latency_ms,
        outcome.status_code,
        outcome.error,
        outcome.recorded_at,
        outcome.target_id
      ),
  ]);
}

export async function runRetentionCleanup(
  db: D1Database,
  retentionHoursOverride?: number
): Promise<{ probeDeleted: number; metricsDeleted: number; retentionHours: number }> {
  const retentionHours =
    retentionHoursOverride !== undefined
      ? retentionHoursOverride
      : (await getSiteSettings(db)).data_retention_hours;

  if (!retentionHours || retentionHours <= 0) {
    return { probeDeleted: 0, metricsDeleted: 0, retentionHours: 0 };
  }

  const cutoff = Date.now() - retentionHours * 3600 * 1000;
  const [probeRes, metricsRes] = await db.batch([
    db.prepare('DELETE FROM probe_records WHERE recorded_at < ?').bind(cutoff),
    db.prepare('DELETE FROM server_metrics WHERE recorded_at < ?').bind(cutoff),
  ]);

  return {
    probeDeleted: probeRes.meta?.changes ?? 0,
    metricsDeleted: metricsRes.meta?.changes ?? 0,
    retentionHours,
  };
}

export async function runScheduledSweep(db: D1Database): Promise<{
  httpProbed: number;
  serversMarkedDown: number;
  retention: { probeDeleted: number; metricsDeleted: number; retentionHours: number };
}> {
  const now = Date.now();

  // 1. Find due active HTTP targets (5s grace window so 60s targets fire every cron tick)
  const httpRows = await db
    .prepare(
      `SELECT * FROM targets
       WHERE kind = 'http' AND deleted_at IS NULL
       ORDER BY COALESCE(last_checked_at, 0) ASC`
    )
    .all<TargetRow>();

  const dueHttp = httpRows.results
    .filter((t) => {
      if (!t.last_checked_at) return true;
      const intervalMs = Math.max(60, t.interval_sec) * 1000;
      return now - t.last_checked_at >= intervalMs - 5000;
    })
    // Safety cap per single cron invocation (stays within Cloudflare Workers subrequest limits)
    .slice(0, 40);

  const outcomes: ProbeOutcome[] = [];
  const batchSize = 8;
  for (let i = 0; i < dueHttp.length; i += batchSize) {
    const slice = dueHttp.slice(i, i + batchSize);
    const results = await Promise.all(slice.map((t) => probeHttpTarget(t)));
    outcomes.push(...results);
  }

  if (outcomes.length > 0) {
    const stmts: D1PreparedStatement[] = [];
    for (const o of outcomes) {
      stmts.push(
        db
          .prepare(
            `INSERT INTO probe_records (target_id, recorded_at, status, status_code, latency_ms, error)
             VALUES (?, ?, ?, ?, ?, ?)`
          )
          .bind(o.target_id, o.recorded_at, o.status, o.status_code, o.latency_ms, o.error),
        db
          .prepare(
            `UPDATE targets
             SET last_checked_at = ?, last_status = ?, last_warning_label = ?, last_latency_ms = ?, last_status_code = ?, last_error = ?, updated_at = ?
             WHERE id = ?`
          )
          .bind(
            o.recorded_at,
            o.status,
            o.warning_label,
            o.latency_ms,
            o.status_code,
            o.error,
            o.recorded_at,
            o.target_id
          )
      );
    }
    await db.batch(stmts);
  }

  // 2. Check active Server targets for missed heartbeats
  const serverRows = await db
    .prepare(`SELECT * FROM targets WHERE kind = 'server' AND deleted_at IS NULL`)
    .all<TargetRow>();

  let serversMarkedDown = 0;
  const serverStmts: D1PreparedStatement[] = [];
  for (const s of serverRows.results) {
    if (!s.last_checked_at) continue;
    const graceMs = Math.max(s.interval_sec * 2000 + 15000, 90000);
    if (now - s.last_checked_at > graceMs) {
      // Avoid spamming duplicate down rows faster than the server's configured interval
      const lastDown = await db
        .prepare(
          `SELECT recorded_at FROM probe_records
           WHERE target_id = ? ORDER BY recorded_at DESC LIMIT 1`
        )
        .bind(s.id)
        .first<{ recorded_at: number }>();

      const shouldInsertDown =
        !lastDown || now - lastDown.recorded_at >= Math.max(60, s.interval_sec) * 1000 - 5000;

      if (shouldInsertDown) {
        serverStmts.push(
          db
            .prepare(
              `INSERT INTO probe_records (target_id, recorded_at, status, status_code, latency_ms, error)
               VALUES (?, ?, 'down', NULL, NULL, 'Heartbeat timeout')`
            )
            .bind(s.id, now)
        );
      }

      if (s.last_status !== 'down') {
        serversMarkedDown++;
        serverStmts.push(
          db
            .prepare(
              `UPDATE targets
               SET last_status = 'down', last_warning_label = NULL, last_error = 'Heartbeat timeout', updated_at = ?
               WHERE id = ?`
            )
            .bind(now, s.id)
        );
      }
    }
  }
  if (serverStmts.length > 0) {
    await db.batch(serverStmts);
  }

  // 3. Enforce data retention policy
  const retention = await runRetentionCleanup(db);

  // 4. Clean expired rate limit entries periodically
  await db
    .prepare('DELETE FROM auth_rate_limits WHERE window_start < ?')
    .bind(now - 30 * 60 * 1000)
    .run();

  return {
    httpProbed: outcomes.length,
    serversMarkedDown,
    retention,
  };
}
