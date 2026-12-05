import type { ServerMeta, SiteSettings } from '../shared/types';
import {
  evaluateServerWarningRules,
  parseWarningRules,
  persistProbeOutcome,
  probeHttpTarget,
  runRetentionCleanup,
  runScheduledSweep,
  sanitizeWarningRules,
  type TargetRow,
} from './lib/prober';
import {
  deleteHistoryData,
  getDbStats,
  getPublicStatus,
  getPublicTargetDetail,
  mapAdminTarget,
  queryProbeHistory,
  queryServerMetricsHistory,
} from './lib/queries';
import {
  checkLoginRateLimit,
  clearLoginFailures,
  clearSessionCookie,
  createSessionCookie,
  generateSecureToken,
  getAdminPassword,
  getClientIp,
  isAdminPasswordConfigured,
  isAuthenticatedAdmin,
  recordLoginFailure,
  verifySecretConstantTime,
} from './lib/security';
import { getSiteSettings, updateSiteSettings } from './lib/settings';

function jsonResponse(data: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

function errorResponse(message: string, status = 400): Response {
  return jsonResponse({ error: message }, status);
}

async function parseJsonBody<T>(request: Request): Promise<T | null> {
  try {
    return (await request.json()) as T;
  } catch {
    return null;
  }
}

function isValidHttpUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

function isSafeExternalImageUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    const host = u.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '0.0.0.0' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host.startsWith('127.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      host.includes(':')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function proxyRemoteImage(imageUrl: string, cacheControl: string, bypassCache = false): Promise<Response> {
  if (!isSafeExternalImageUrl(imageUrl)) {
    return errorResponse('Unsupported image URL', 400);
  }
  try {
    const fetchUrl = bypassCache
      ? `${imageUrl}${imageUrl.includes('?') ? '&' : '?'}_pp_t=${Date.now()}`
      : imageUrl;
    const upstream = await fetch(fetchUrl, {
      method: 'GET',
      redirect: 'follow',
      signal: AbortSignal.timeout(10_000),
      headers: {
        Accept: 'image/avif,image/webp,image/png,image/jpeg,image/*,*/*;q=0.8',
        'User-Agent': 'PulseProbe/2.0 (MaterialDynamicColor)',
        ...(bypassCache ? { 'Cache-Control': 'no-cache' } : {}),
      },
    });
    if (!upstream.ok || !upstream.body) {
      return errorResponse(`Upstream image fetch failed (${upstream.status})`, 502);
    }
    const contentType = upstream.headers.get('content-type') || '';
    if (!contentType.toLowerCase().startsWith('image/')) {
      return errorResponse('Upstream resource is not an image', 415);
    }
    const len = Number(upstream.headers.get('content-length') || '0');
    if (Number.isFinite(len) && len > 12 * 1024 * 1024) {
      return errorResponse('Image exceeds 12MB limit', 413);
    }
    return new Response(upstream.body, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': cacheControl,
        'Access-Control-Allow-Origin': '*',
        'Cross-Origin-Resource-Policy': 'cross-origin',
      },
    });
  } catch {
    return errorResponse('Failed to fetch remote image', 502);
  }
}

function parseOptionalTimestamp(raw: string | null): number | undefined {
  if (!raw) return undefined;
  const num = Number(raw);
  if (Number.isFinite(num) && num > 0) return num;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function toFiniteOrNull(v: unknown, min?: number, max?: number): number | null {
  if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  let out = v;
  if (min !== undefined && out < min) out = min;
  if (max !== undefined && out > max) out = max;
  return out;
}

async function handleApi(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;

  // ---------------------------------------------------------------------------
  // PUBLIC ENDPOINTS (No Login Required)
  // ---------------------------------------------------------------------------
  if (method === 'GET' && path === '/api/public/config') {
    const settings = await getSiteSettings(env.DB);
    return jsonResponse({
      site_name: settings.site_name,
      logo_url: settings.logo_url,
      background_url: settings.background_url,
      visual: settings.visual,
      nav_links: settings.nav_links,
      announcement: settings.announcement,
      homepage_max_window_hours: settings.homepage_max_window_hours,
      refresh_interval_sec: settings.refresh_interval_sec,
    });
  }

  // CORS-safe proxy strictly for the saved background_url in D1 (enables canvas dynamic color extraction on any image host)
  if (method === 'GET' && path === '/api/public/bg-image') {
    const settings = await getSiteSettings(env.DB);
    if (!settings.background_url) {
      return errorResponse('No background image configured', 404);
    }
    const nocache = url.searchParams.has('nocache');
    return proxyRemoteImage(
      settings.background_url,
      nocache ? 'no-store' : 'public, max-age=3600',
      nocache
    );
  }

  if (method === 'GET' && path === '/api/public/status') {
    const hoursParam = url.searchParams.get('hours');
    const requestedHours = hoursParam ? Number(hoursParam) : undefined;
    const status = await getPublicStatus(env.DB, requestedHours);
    return jsonResponse(status);
  }

  const publicTargetMatch = /^\/api\/public\/target\/([^/]+)$/.exec(path);
  if (method === 'GET' && publicTargetMatch) {
    const targetId = decodeURIComponent(publicTargetMatch[1]);
    const hoursParam = url.searchParams.get('hours');
    const requestedHours = hoursParam ? Number(hoursParam) : undefined;
    const detail = await getPublicTargetDetail(env.DB, targetId, requestedHours);
    if (!detail) return errorResponse('Target not found', 404);
    return jsonResponse(detail);
  }

  // ---------------------------------------------------------------------------
  // SERVER AGENT PUSH ENDPOINT
  // ---------------------------------------------------------------------------
  if (method === 'POST' && path === '/api/agent/report') {
    const authHeader = request.headers.get('Authorization');
    const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const token = bearerToken || request.headers.get('X-Agent-Token')?.trim() || '';

    if (!token) {
      return errorResponse('Missing agent token', 401);
    }

    const target = await env.DB.prepare(
      `SELECT * FROM targets
       WHERE agent_token = ? AND kind = 'server' AND deleted_at IS NULL`
    )
      .bind(token)
      .first<TargetRow>();

    if (!target) {
      return errorResponse('Invalid or revoked agent token', 401);
    }

    const body = await parseJsonBody<Record<string, unknown>>(request);
    if (!body) {
      return errorResponse('Invalid JSON payload', 400);
    }

    const now = Date.now();
    const cpuPercent = toFiniteOrNull(body.cpu_percent, 0, 100);
    const memUsed = toFiniteOrNull(body.mem_used_bytes, 0);
    const memTotal = toFiniteOrNull(body.mem_total_bytes, 0);
    const diskUsed = toFiniteOrNull(body.disk_used_bytes, 0);
    const diskTotal = toFiniteOrNull(body.disk_total_bytes, 0);
    const load1 = toFiniteOrNull(body.load_1, 0);
    const load5 = toFiniteOrNull(body.load_5, 0);
    const load15 = toFiniteOrNull(body.load_15, 0);
    const netRxBps = toFiniteOrNull(body.net_rx_bps, 0);
    const netTxBps = toFiniteOrNull(body.net_tx_bps, 0);
    const netRxTotal = toFiniteOrNull(body.net_rx_total, 0);
    const netTxTotal = toFiniteOrNull(body.net_tx_total, 0);
    const uptimeSec = toFiniteOrNull(body.uptime_sec, 0);
    const latencyMs = toFiniteOrNull(body.latency_ms, 0, 60000);

    let metaJson = target.server_meta;
    if (body.meta && typeof body.meta === 'object') {
      const m = body.meta as Record<string, unknown>;
      const cleanMeta: ServerMeta = {
        hostname: typeof m.hostname === 'string' ? m.hostname.slice(0, 80) : undefined,
        os: typeof m.os === 'string' ? m.os.slice(0, 80) : undefined,
        kernel: typeof m.kernel === 'string' ? m.kernel.slice(0, 80) : undefined,
        arch: typeof m.arch === 'string' ? m.arch.slice(0, 32) : undefined,
        cpu_model: typeof m.cpu_model === 'string' ? m.cpu_model.slice(0, 100) : undefined,
        cpu_cores: toFiniteOrNull(m.cpu_cores, 0.1, 2048) ?? undefined,
        region: typeof m.region === 'string' ? m.region.slice(0, 64) : undefined,
        agent_version: typeof m.agent_version === 'string' ? m.agent_version.slice(0, 32) : undefined,
      };
      metaJson = JSON.stringify(cleanMeta);
    }

    const serverRules = parseWarningRules(target.warning_rules, 'server');
    const { reasons: warningReasons, warningLabel } = evaluateServerWarningRules(serverRules, {
      cpuPercent,
      memUsed,
      memTotal,
      diskUsed,
      diskTotal,
      load1,
    });
    const nextStatus = warningReasons.length > 0 ? 'degraded' : 'up';
    const nextError = warningReasons.length > 0 ? warningReasons.join(' · ').slice(0, 180) : null;
    const nextWarningLabel = warningReasons.length > 0 ? warningLabel : null;

    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO server_metrics (
           target_id, recorded_at, cpu_percent,
           mem_used_bytes, mem_total_bytes, disk_used_bytes, disk_total_bytes,
           load_1, load_5, load_15, net_rx_bps, net_tx_bps, net_rx_total, net_tx_total, uptime_sec
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        target.id,
        now,
        cpuPercent,
        memUsed,
        memTotal,
        diskUsed,
        diskTotal,
        load1,
        load5,
        load15,
        netRxBps,
        netTxBps,
        netRxTotal,
        netTxTotal,
        uptimeSec
      ),
      env.DB.prepare(
        `INSERT INTO probe_records (target_id, recorded_at, status, status_code, latency_ms, error)
         VALUES (?, ?, ?, 200, ?, ?)`
      ).bind(target.id, now, nextStatus, latencyMs, nextError),
      env.DB.prepare(
        `UPDATE targets
         SET last_checked_at = ?, last_status = ?, last_warning_label = ?, last_latency_ms = ?, last_status_code = 200,
             last_error = ?, server_meta = ?, updated_at = ?
         WHERE id = ?`
      ).bind(now, nextStatus, nextWarningLabel, latencyMs, nextError, metaJson, now, target.id),
    ]);

    return jsonResponse({
      ok: true,
      target_id: target.id,
      recorded_at: now,
      interval_sec: target.interval_sec,
      status: nextStatus,
    });
  }

  // ---------------------------------------------------------------------------
  // ADMIN AUTH ENDPOINTS
  // ---------------------------------------------------------------------------
  if (method === 'GET' && path === '/api/admin/auth/me') {
    const configured = isAdminPasswordConfigured(env);
    const authenticated = configured ? await isAuthenticatedAdmin(request, env) : false;
    return jsonResponse({ authenticated, configured });
  }

  if (method === 'POST' && path === '/api/admin/auth/login') {
    if (!isAdminPasswordConfigured(env)) {
      return errorResponse(
        'ADMIN_PASSWORD secret is not configured. Run `wrangler secret put ADMIN_PASSWORD` or set it in `.dev.vars`.',
        503
      );
    }

    const ip = getClientIp(request);
    const rate = await checkLoginRateLimit(env.DB, ip);
    if (!rate.allowed) {
      return errorResponse(`Too many failed attempts. Retry in ${rate.retryAfterSec}s.`, 429);
    }

    const body = await parseJsonBody<{ password?: string }>(request);
    const candidate = typeof body?.password === 'string' ? body.password : '';
    const valid = await verifySecretConstantTime(candidate, getAdminPassword(env));

    if (!valid) {
      await recordLoginFailure(env.DB, ip);
      console.log(JSON.stringify({ event: 'admin_login_failed', ip }));
      return errorResponse('Invalid password', 401);
    }

    await clearLoginFailures(env.DB, ip);
    const cookie = await createSessionCookie(request, env);
    console.log(JSON.stringify({ event: 'admin_login_success', ip }));
    return jsonResponse({ authenticated: true }, 200, { 'Set-Cookie': cookie });
  }

  if (method === 'POST' && path === '/api/admin/auth/logout') {
    return jsonResponse({ authenticated: false }, 200, {
      'Set-Cookie': clearSessionCookie(request),
    });
  }

  // ---------------------------------------------------------------------------
  // ADMIN PROTECTED ENDPOINTS
  // ---------------------------------------------------------------------------
  if (path.startsWith('/api/admin/')) {
    const authed = await isAuthenticatedAdmin(request, env);
    if (!authed) {
      return errorResponse('Unauthorized', 401);
    }

    // Authenticated admin preview proxy for dynamic color extraction before saving a new background URL
    if (method === 'GET' && path === '/api/admin/bg-preview') {
      const targetUrl = url.searchParams.get('url')?.trim() || '';
      if (!targetUrl) return errorResponse('Missing url parameter', 400);
      const nocache = url.searchParams.has('nocache');
      return proxyRemoteImage(targetUrl, nocache ? 'no-store' : 'private, max-age=300', nocache);
    }

    // List all targets (active + optionally soft-deleted)
    if (method === 'GET' && path === '/api/admin/targets') {
      const includeDeleted = url.searchParams.get('includeDeleted') !== '0';
      const sql = includeDeleted
        ? 'SELECT * FROM targets ORDER BY (deleted_at IS NOT NULL) ASC, sort_order ASC, created_at DESC'
        : 'SELECT * FROM targets WHERE deleted_at IS NULL ORDER BY sort_order ASC, created_at DESC';
      const rows = await env.DB.prepare(sql).all<TargetRow>();
      return jsonResponse({ targets: rows.results.map(mapAdminTarget) });
    }

    // Create target (unique immutable UUID)
    if (method === 'POST' && path === '/api/admin/targets') {
      const body = await parseJsonBody<Record<string, unknown>>(request);
      if (!body) return errorResponse('Invalid JSON payload');

      const kind = body.kind === 'server' ? 'server' : body.kind === 'http' ? 'http' : null;
      if (!kind) return errorResponse('kind must be "http" or "server"');

      const name = typeof body.name === 'string' ? body.name.trim().slice(0, 80) : '';
      if (!name) return errorResponse('name is required');

      let targetUrl: string | null = null;
      if (kind === 'http') {
        const rawUrl = typeof body.url === 'string' ? body.url.trim() : '';
        if (!rawUrl || !isValidHttpUrl(rawUrl)) {
          return errorResponse('Valid https:// or http:// URL is required');
        }
        targetUrl = rawUrl.slice(0, 500);
      }

      const groupName = typeof body.group_name === 'string' ? body.group_name.trim().slice(0, 48) : '';
      const sortOrder = typeof body.sort_order === 'number' && Number.isFinite(body.sort_order) ? Math.round(body.sort_order) : 0;
      const visible = body.visible === undefined ? 1 : body.visible ? 1 : 0;
      const minInterval = kind === 'http' ? 60 : 15;
      const intervalSec =
        typeof body.interval_sec === 'number' && Number.isFinite(body.interval_sec)
          ? Math.max(minInterval, Math.min(86400, Math.round(body.interval_sec)))
          : 60;
      const httpMethod = body.http_method === 'HEAD' ? 'HEAD' : 'GET';
      const expectedStatus =
        typeof body.expected_status === 'string' && body.expected_status.trim()
          ? body.expected_status.trim().slice(0, 64)
          : '200-399';
      const timeoutMs =
        typeof body.timeout_ms === 'number' && Number.isFinite(body.timeout_ms)
          ? Math.max(1000, Math.min(30000, Math.round(body.timeout_ms)))
          : 10000;
      const keyword =
        typeof body.keyword === 'string' && body.keyword.trim() ? body.keyword.trim().slice(0, 120) : null;
      const isContainer = kind === 'server' && body.is_container ? 1 : 0;
      const warningRulesJson = JSON.stringify(sanitizeWarningRules(body.warning_rules, kind));

      const id = crypto.randomUUID();
      const agentToken = kind === 'server' ? generateSecureToken(24) : null;
      const now = Date.now();

      await env.DB.prepare(
        `INSERT INTO targets (
           id, kind, name, group_name, sort_order, visible, interval_sec,
           url, http_method, expected_status, timeout_ms, keyword,
           agent_token, is_container, warning_rules, last_status, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'unknown', ?, ?)`
      )
        .bind(
          id,
          kind,
          name,
          groupName,
          sortOrder,
          visible,
          intervalSec,
          targetUrl,
          httpMethod,
          expectedStatus,
          timeoutMs,
          keyword,
          agentToken,
          isContainer,
          warningRulesJson,
          now,
          now
        )
        .run();

      const created = await env.DB.prepare('SELECT * FROM targets WHERE id = ?')
        .bind(id)
        .first<TargetRow>();

      // Kick off an immediate probe in the background for newly added HTTP targets
      if (created && created.kind === 'http') {
        ctx.waitUntil(
          probeHttpTarget(created)
            .then((o) => persistProbeOutcome(env.DB, o))
            .catch((e) =>
              console.error(JSON.stringify({ event: 'initial_probe_error', id, error: String(e) }))
            )
        );
      }

      return jsonResponse({ target: created ? mapAdminTarget(created) : null }, 201);
    }

    // Target by ID operations
    const targetMatch = /^\/api\/admin\/targets\/([^/]+)(?:\/(probe|rotate-token|restore))?$/.exec(path);
    if (targetMatch) {
      const targetId = decodeURIComponent(targetMatch[1]);
      const action = targetMatch[2];

      const existing = await env.DB.prepare('SELECT * FROM targets WHERE id = ?')
        .bind(targetId)
        .first<TargetRow>();

      if (!existing) {
        return errorResponse('Target not found', 404);
      }

      // Update target (preserves immutable ID & all history!)
      if (method === 'PUT' && !action) {
        const body = await parseJsonBody<Record<string, unknown>>(request);
        if (!body) return errorResponse('Invalid JSON payload');

        const name =
          typeof body.name === 'string' && body.name.trim()
            ? body.name.trim().slice(0, 80)
            : existing.name;
        const groupName =
          typeof body.group_name === 'string' ? body.group_name.trim().slice(0, 48) : existing.group_name;
        const sortOrder =
          typeof body.sort_order === 'number' && Number.isFinite(body.sort_order)
            ? Math.round(body.sort_order)
            : existing.sort_order;
        const visible = body.visible === undefined ? existing.visible : body.visible ? 1 : 0;
        const minInterval = existing.kind === 'http' ? 60 : 15;
        const intervalSec =
          typeof body.interval_sec === 'number' && Number.isFinite(body.interval_sec)
            ? Math.max(minInterval, Math.min(86400, Math.round(body.interval_sec)))
            : existing.interval_sec;

        let targetUrl = existing.url;
        if (existing.kind === 'http' && typeof body.url === 'string') {
          const clean = body.url.trim();
          if (!isValidHttpUrl(clean)) {
            return errorResponse('Valid https:// or http:// URL is required');
          }
          targetUrl = clean.slice(0, 500);
        }

        const httpMethod =
          body.http_method === 'HEAD' ? 'HEAD' : body.http_method === 'GET' ? 'GET' : existing.http_method;
        const expectedStatus =
          typeof body.expected_status === 'string' && body.expected_status.trim()
            ? body.expected_status.trim().slice(0, 64)
            : existing.expected_status;
        const timeoutMs =
          typeof body.timeout_ms === 'number' && Number.isFinite(body.timeout_ms)
            ? Math.max(1000, Math.min(30000, Math.round(body.timeout_ms)))
            : existing.timeout_ms;
        const keyword =
          body.keyword === undefined
            ? existing.keyword
            : typeof body.keyword === 'string' && body.keyword.trim()
              ? body.keyword.trim().slice(0, 120)
              : null;
        const isContainer =
          existing.kind === 'server'
            ? body.is_container === undefined
              ? existing.is_container ?? 0
              : body.is_container
                ? 1
                : 0
            : 0;
        const warningRulesJson =
          body.warning_rules === undefined
            ? existing.warning_rules ?? '[]'
            : JSON.stringify(sanitizeWarningRules(body.warning_rules, existing.kind));

        const now = Date.now();
        await env.DB.prepare(
          `UPDATE targets
           SET name = ?, group_name = ?, sort_order = ?, visible = ?, interval_sec = ?,
               url = ?, http_method = ?, expected_status = ?, timeout_ms = ?, keyword = ?,
               is_container = ?, warning_rules = ?, updated_at = ?
           WHERE id = ?`
        )
          .bind(
            name,
            groupName,
            sortOrder,
            visible,
            intervalSec,
            targetUrl,
            httpMethod,
            expectedStatus,
            timeoutMs,
            keyword,
            isContainer,
            warningRulesJson,
            now,
            targetId
          )
          .run();

        const updated = await env.DB.prepare('SELECT * FROM targets WHERE id = ?')
          .bind(targetId)
          .first<TargetRow>();
        return jsonResponse({ target: updated ? mapAdminTarget(updated) : null });
      }

      // Soft-delete target (NEVER deletes stored probe_records or server_metrics!)
      if (method === 'DELETE' && !action) {
        const now = Date.now();
        await env.DB.prepare(
          'UPDATE targets SET deleted_at = ?, visible = 0, updated_at = ? WHERE id = ?'
        )
          .bind(now, now, targetId)
          .run();
        return jsonResponse({ deleted: true, id: targetId, deleted_at: now });
      }

      // Restore soft-deleted target
      if (method === 'POST' && action === 'restore') {
        const now = Date.now();
        await env.DB.prepare('UPDATE targets SET deleted_at = NULL, updated_at = ? WHERE id = ?')
          .bind(now, targetId)
          .run();
        const restored = await env.DB.prepare('SELECT * FROM targets WHERE id = ?')
          .bind(targetId)
          .first<TargetRow>();
        return jsonResponse({ target: restored ? mapAdminTarget(restored) : null });
      }

      // Immediate on-demand HTTP probe
      if (method === 'POST' && action === 'probe') {
        if (existing.kind !== 'http' || existing.deleted_at !== null) {
          return errorResponse('On-demand probe is only available for active HTTP targets', 400);
        }
        const outcome = await probeHttpTarget(existing);
        await persistProbeOutcome(env.DB, outcome);
        return jsonResponse({ outcome });
      }

      // Rotate server agent token
      if (method === 'POST' && action === 'rotate-token') {
        if (existing.kind !== 'server') {
          return errorResponse('Token rotation is only available for server targets', 400);
        }
        const nextToken = generateSecureToken(24);
        const now = Date.now();
        await env.DB.prepare('UPDATE targets SET agent_token = ?, updated_at = ? WHERE id = ?')
          .bind(nextToken, now, targetId)
          .run();
        return jsonResponse({ agent_token: nextToken });
      }
    }

    // Admin paginated online probe history (includes soft-deleted targets!)
    if (method === 'GET' && path === '/api/admin/history') {
      const page = Number(url.searchParams.get('page') || '1');
      const pageSize = Number(url.searchParams.get('pageSize') || '25');
      const targetId = url.searchParams.get('targetId') || undefined;
      const kind = url.searchParams.get('kind') || undefined;
      const status = url.searchParams.get('status') || undefined;
      const includeDeleted = url.searchParams.get('includeDeleted') !== '0';
      const fromMs = parseOptionalTimestamp(url.searchParams.get('from'));
      const toMs = parseOptionalTimestamp(url.searchParams.get('to'));

      const result = await queryProbeHistory(env.DB, {
        page: Number.isFinite(page) ? page : 1,
        pageSize: Number.isFinite(pageSize) ? pageSize : 25,
        targetId,
        kind,
        status,
        includeDeleted,
        fromMs,
        toMs,
      });
      return jsonResponse(result);
    }

    // Admin paginated server resource telemetry history
    if (method === 'GET' && path === '/api/admin/server-metrics') {
      const page = Number(url.searchParams.get('page') || '1');
      const pageSize = Number(url.searchParams.get('pageSize') || '25');
      const targetId = url.searchParams.get('targetId') || undefined;
      const includeDeleted = url.searchParams.get('includeDeleted') !== '0';
      const fromMs = parseOptionalTimestamp(url.searchParams.get('from'));
      const toMs = parseOptionalTimestamp(url.searchParams.get('to'));

      const result = await queryServerMetricsHistory(env.DB, {
        page: Number.isFinite(page) ? page : 1,
        pageSize: Number.isFinite(pageSize) ? pageSize : 25,
        targetId,
        includeDeleted,
        fromMs,
        toMs,
      });
      return jsonResponse(result);
    }

    // Immediate custom data removal (by selected IDs or custom filter criteria)
    if (method === 'POST' && path === '/api/admin/history/delete') {
      const body = await parseJsonBody<{
        table?: 'probes' | 'metrics' | 'both';
        ids?: number[];
        targetId?: string;
        kind?: string;
        status?: string;
        includeDeleted?: boolean;
        from?: number;
        to?: number;
      }>(request);
      if (!body) return errorResponse('Invalid JSON payload');

      const table =
        body.table === 'probes' || body.table === 'metrics' || body.table === 'both'
          ? body.table
          : 'probes';

      const result = await deleteHistoryData(env.DB, {
        table,
        ids: Array.isArray(body.ids) ? body.ids : undefined,
        targetId: typeof body.targetId === 'string' ? body.targetId : undefined,
        kind: typeof body.kind === 'string' ? body.kind : undefined,
        status: typeof body.status === 'string' ? body.status : undefined,
        includeDeleted: body.includeDeleted,
        fromMs: typeof body.from === 'number' && Number.isFinite(body.from) ? body.from : undefined,
        toMs: typeof body.to === 'number' && Number.isFinite(body.to) ? body.to : undefined,
      });

      return jsonResponse(result);
    }

    // Admin site settings + DB storage stats
    if (method === 'GET' && path === '/api/admin/settings') {
      const [settings, stats] = await Promise.all([
        getSiteSettings(env.DB),
        getDbStats(env.DB),
      ]);
      return jsonResponse({ settings, stats });
    }

    if (method === 'PUT' && path === '/api/admin/settings') {
      const body = await parseJsonBody<Partial<SiteSettings>>(request);
      if (!body) return errorResponse('Invalid JSON payload');
      try {
        const settings = await updateSiteSettings(env.DB, body);
        const stats = await getDbStats(env.DB);
        return jsonResponse({ settings, stats });
      } catch (e) {
        return errorResponse(e instanceof Error ? e.message : 'Failed to save settings', 400);
      }
    }

    // Trigger retention cleanup manually
    if (method === 'POST' && path === '/api/admin/maintenance/cleanup') {
      const result = await runRetentionCleanup(env.DB);
      const stats = await getDbStats(env.DB);
      return jsonResponse({ ...result, stats });
    }

    // Trigger a manual sweep of due HTTP probes + offline check (handy for testing)
    if (method === 'POST' && path === '/api/admin/maintenance/sweep') {
      const result = await runScheduledSweep(env.DB);
      return jsonResponse(result);
    }
  }

  return errorResponse('API endpoint not found', 404);
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      try {
        return await handleApi(request, env, ctx);
      } catch (err) {
        console.error(
          JSON.stringify({
            event: 'api_unhandled_error',
            path: url.pathname,
            method: request.method,
            error: err instanceof Error ? err.message : String(err),
          })
        );
        return errorResponse('Internal server error', 500);
      }
    }
    return env.ASSETS.fetch(request);
  },

  async scheduled(controller: ScheduledController, env: Env, _ctx: ExecutionContext): Promise<void> {
    const started = Date.now();
    try {
      const summary = await runScheduledSweep(env.DB);
      console.log(
        JSON.stringify({
          event: 'scheduled_sweep_complete',
          cron: controller.cron,
          duration_ms: Date.now() - started,
          ...summary,
        })
      );
    } catch (err) {
      console.error(
        JSON.stringify({
          event: 'scheduled_sweep_error',
          cron: controller.cron,
          error: err instanceof Error ? err.message : String(err),
        })
      );
    }
  },
} satisfies ExportedHandler<Env>;
