import type {
  AdminTarget,
  DbStats,
  LatencyPoint,
  PaginatedResponse,
  ProbeHistoryRow,
  PublicStatusResponse,
  PublicTargetCard,
  ServerMeta,
  ServerMetricsHistoryRow,
  ServerMetricsSnapshot,
  TimelineBucket,
} from '../../shared/types';
import { parseWarningRules, type TargetRow } from './prober';
import { getSiteSettings } from './settings';

function parseServerMeta(raw: string | null): ServerMeta | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as ServerMeta;
  } catch {
    return null;
  }
}

export function mapAdminTarget(row: TargetRow): AdminTarget {
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    group_name: row.group_name,
    sort_order: row.sort_order,
    visible: row.visible === 1,
    interval_sec: row.interval_sec,
    url: row.url,
    http_method: row.http_method === 'HEAD' ? 'HEAD' : 'GET',
    expected_status: row.expected_status,
    timeout_ms: row.timeout_ms,
    keyword: row.keyword,
    agent_token: row.agent_token,
    is_container: row.is_container === 1,
    warning_rules: parseWarningRules(row.warning_rules, row.kind),
    server_meta: parseServerMeta(row.server_meta),
    last_checked_at: row.last_checked_at,
    last_status: (row.last_status as AdminTarget['last_status']) || 'unknown',
    last_warning_label: row.last_warning_label ?? null,
    last_latency_ms: row.last_latency_ms,
    last_status_code: row.last_status_code,
    last_error: row.last_error,
    created_at: row.created_at,
    updated_at: row.updated_at,
    deleted_at: row.deleted_at,
  };
}

interface ProbeRowSlim {
  target_id: string;
  recorded_at: number;
  status: 'up' | 'degraded' | 'down';
  latency_ms: number | null;
}

function buildBuckets(
  records: ProbeRowSlim[],
  windowStart: number,
  windowEnd: number,
  bucketCount: number
): TimelineBucket[] {
  const span = Math.max(1, windowEnd - windowStart);
  const bucketMs = span / bucketCount;
  const buckets: Array<{
    start: number;
    end: number;
    total: number;
    up: number;
    degraded: number;
    down: number;
    latSum: number;
    latCount: number;
  }> = [];

  for (let i = 0; i < bucketCount; i++) {
    buckets.push({
      start: Math.round(windowStart + i * bucketMs),
      end: Math.round(windowStart + (i + 1) * bucketMs),
      total: 0,
      up: 0,
      degraded: 0,
      down: 0,
      latSum: 0,
      latCount: 0,
    });
  }

  for (const r of records) {
    if (r.recorded_at < windowStart || r.recorded_at > windowEnd) continue;
    let idx = Math.floor((r.recorded_at - windowStart) / bucketMs);
    if (idx < 0) idx = 0;
    if (idx >= bucketCount) idx = bucketCount - 1;
    const b = buckets[idx];
    b.total++;
    if (r.status === 'up') b.up++;
    else if (r.status === 'degraded') b.degraded++;
    else b.down++;
    if (typeof r.latency_ms === 'number' && r.latency_ms >= 0) {
      b.latSum += r.latency_ms;
      b.latCount++;
    }
  }

  return buckets.map((b) => {
    if (b.total === 0) {
      return {
        start: b.start,
        end: b.end,
        total: 0,
        up: 0,
        degraded: 0,
        down: 0,
        uptime_pct: null,
        avg_latency_ms: null,
        status: 'empty',
      };
    }
    const reachable = b.up + b.degraded;
    const pct = Math.round((reachable / b.total) * 10000) / 100;
    const status =
      b.down > 0 && reachable === 0
        ? 'down'
        : b.down > 0 || b.degraded > 0
          ? 'degraded'
          : 'up';
    return {
      start: b.start,
      end: b.end,
      total: b.total,
      up: b.up,
      degraded: b.degraded,
      down: b.down,
      uptime_pct: pct,
      avg_latency_ms: b.latCount > 0 ? Math.round(b.latSum / b.latCount) : null,
      status,
    };
  });
}

function downsampleSparkline(records: ProbeRowSlim[], maxPoints = 40): LatencyPoint[] {
  if (records.length === 0) return [];
  const sorted = [...records].sort((a, b) => a.recorded_at - b.recorded_at);
  if (sorted.length <= maxPoints) {
    return sorted.map((r) => ({ t: r.recorded_at, ms: r.latency_ms, status: r.status }));
  }
  const step = sorted.length / maxPoints;
  const out: LatencyPoint[] = [];
  for (let i = 0; i < maxPoints; i++) {
    const r = sorted[Math.min(sorted.length - 1, Math.floor(i * step))];
    out.push({ t: r.recorded_at, ms: r.latency_ms, status: r.status });
  }
  return out;
}

export async function getPublicStatus(
  db: D1Database,
  requestedHours?: number
): Promise<PublicStatusResponse> {
  const settings = await getSiteSettings(db);
  const maxWindowHours = settings.homepage_max_window_hours;
  const windowHours =
    requestedHours && Number.isFinite(requestedHours) && requestedHours > 0
      ? Math.min(Math.max(1, requestedHours), maxWindowHours)
      : maxWindowHours;

  const now = Date.now();
  const windowStart = now - windowHours * 3600 * 1000;

  const targetRows = await db
    .prepare(
      `SELECT * FROM targets
       WHERE deleted_at IS NULL AND visible = 1
       ORDER BY sort_order ASC, created_at ASC`
    )
    .all<TargetRow>();

  const targets = targetRows.results;
  if (targets.length === 0) {
    return {
      generated_at: now,
      window_hours: windowHours,
      max_window_hours: maxWindowHours,
      summary: {
        total: 0,
        online: 0,
        degraded: 0,
        offline: 0,
        unknown: 0,
        http_total: 0,
        server_total: 0,
        overall_uptime_pct: null,
        avg_latency_ms: null,
      },
      targets: [],
    };
  }

  const targetIds = targets.map((t) => t.id);
  const placeholders = targetIds.map(() => '?').join(',');

  // Fetch probe records for visible targets inside the window
  const probeRows = await db
    .prepare(
      `SELECT target_id, recorded_at, status, latency_ms
       FROM probe_records
       WHERE target_id IN (${placeholders}) AND recorded_at >= ?
       ORDER BY recorded_at ASC`
    )
    .bind(...targetIds, windowStart)
    .all<ProbeRowSlim>();

  const recordsByTarget = new Map<string, ProbeRowSlim[]>();
  for (const r of probeRows.results) {
    const list = recordsByTarget.get(r.target_id);
    if (list) list.push(r);
    else recordsByTarget.set(r.target_id, [r]);
  }

  // Fetch latest server metrics for each visible server target
  const serverTargets = targets.filter((t) => t.kind === 'server');
  const latestMetricsMap = new Map<string, ServerMetricsSnapshot>();

  if (serverTargets.length > 0) {
    const metricStmts = serverTargets.map((s) =>
      db
        .prepare(
          `SELECT recorded_at, cpu_percent, mem_used_bytes, mem_total_bytes,
                  disk_used_bytes, disk_total_bytes, load_1, load_5, load_15,
                  net_rx_bps, net_tx_bps, net_rx_total, net_tx_total, uptime_sec
           FROM server_metrics
           WHERE target_id = ?
           ORDER BY recorded_at DESC
           LIMIT 1`
        )
        .bind(s.id)
    );
    const metricResults = await db.batch<ServerMetricsSnapshot>(metricStmts);
    for (let i = 0; i < serverTargets.length; i++) {
      const row = metricResults[i]?.results?.[0];
      if (row) latestMetricsMap.set(serverTargets[i].id, row);
    }
  }

  let online = 0;
  let degraded = 0;
  let offline = 0;
  let unknown = 0;
  let httpTotal = 0;
  let serverTotal = 0;
  let totalChecksAll = 0;
  let upChecksAll = 0;
  let latSumAll = 0;
  let latCountAll = 0;

  const cards: PublicTargetCard[] = targets.map((t) => {
    if (t.kind === 'http') httpTotal++;
    else serverTotal++;

    // Real-time freshness check for server targets (even between cron runs)
    let effectiveStatus = (t.last_status as PublicTargetCard['last_status']) || 'unknown';
    let effectiveError = t.last_error;
    if (t.kind === 'server' && t.last_checked_at) {
      const graceMs = Math.max(t.interval_sec * 2000 + 15000, 90000);
      if (now - t.last_checked_at > graceMs) {
        effectiveStatus = 'down';
        effectiveError = 'Heartbeat timeout';
      }
    }

    if (effectiveStatus === 'up') online++;
    else if (effectiveStatus === 'degraded') degraded++;
    else if (effectiveStatus === 'down') offline++;
    else unknown++;

    const recs = recordsByTarget.get(t.id) ?? [];
    const totalChecks = recs.length;
    let upChecks = 0;
    let latSum = 0;
    let latCount = 0;

    for (const r of recs) {
      if (r.status === 'up' || r.status === 'degraded') upChecks++;
      if (typeof r.latency_ms === 'number' && r.latency_ms >= 0) {
        latSum += r.latency_ms;
        latCount++;
      }
    }

    totalChecksAll += totalChecks;
    upChecksAll += upChecks;
    if (t.kind === 'http') {
      latSumAll += latSum;
      latCountAll += latCount;
    }

    const uptimePct = totalChecks > 0 ? Math.round((upChecks / totalChecks) * 10000) / 100 : null;
    const avgLatency = latCount > 0 ? Math.round(latSum / latCount) : null;

    return {
      id: t.id,
      kind: t.kind,
      name: t.name,
      group_name: t.group_name,
      sort_order: t.sort_order,
      interval_sec: t.interval_sec,
      url: t.kind === 'http' ? t.url : null,
      last_checked_at: t.last_checked_at,
      last_status: effectiveStatus,
      last_warning_label: effectiveStatus === 'degraded' ? (t.last_warning_label ?? null) : null,
      last_latency_ms: t.last_latency_ms,
      last_status_code: t.last_status_code,
      last_error: effectiveError,
      uptime_pct: uptimePct,
      avg_latency_ms: avgLatency,
      total_checks: totalChecks,
      buckets: buildBuckets(recs, windowStart, now, 48),
      sparkline: downsampleSparkline(recs, 36),
      server_meta: parseServerMeta(t.server_meta),
      latest_metrics: latestMetricsMap.get(t.id) ?? null,
    };
  });

  return {
    generated_at: now,
    window_hours: windowHours,
    max_window_hours: maxWindowHours,
    summary: {
      total: targets.length,
      online,
      degraded,
      offline,
      unknown,
      http_total: httpTotal,
      server_total: serverTotal,
      overall_uptime_pct:
        totalChecksAll > 0 ? Math.round((upChecksAll / totalChecksAll) * 10000) / 100 : null,
      avg_latency_ms: latCountAll > 0 ? Math.round(latSumAll / latCountAll) : null,
    },
    targets: cards,
  };
}

export async function getPublicTargetDetail(
  db: D1Database,
  targetId: string,
  requestedHours?: number
): Promise<{ card: PublicTargetCard; window_hours: number; max_window_hours: number } | null> {
  const settings = await getSiteSettings(db);
  const maxWindowHours = settings.homepage_max_window_hours;
  const windowHours =
    requestedHours && Number.isFinite(requestedHours) && requestedHours > 0
      ? Math.min(Math.max(1, requestedHours), maxWindowHours)
      : maxWindowHours;

  const target = await db
    .prepare('SELECT * FROM targets WHERE id = ? AND deleted_at IS NULL AND visible = 1')
    .bind(targetId)
    .first<TargetRow>();

  if (!target) return null;

  const now = Date.now();
  const windowStart = now - windowHours * 3600 * 1000;

  const probeRows = await db
    .prepare(
      `SELECT target_id, recorded_at, status, latency_ms
       FROM probe_records
       WHERE target_id = ? AND recorded_at >= ?
       ORDER BY recorded_at ASC`
    )
    .bind(target.id, windowStart)
    .all<ProbeRowSlim>();

  const recs = probeRows.results;
  let upChecks = 0;
  let latSum = 0;
  let latCount = 0;
  for (const r of recs) {
    if (r.status === 'up' || r.status === 'degraded') upChecks++;
    if (typeof r.latency_ms === 'number' && r.latency_ms >= 0) {
      latSum += r.latency_ms;
      latCount++;
    }
  }

  let latestMetrics: ServerMetricsSnapshot | null = null;
  let metricsHistory: ServerMetricsSnapshot[] | undefined;

  if (target.kind === 'server') {
    const mRows = await db
      .prepare(
        `SELECT recorded_at, cpu_percent, mem_used_bytes, mem_total_bytes,
                disk_used_bytes, disk_total_bytes, load_1, load_5, load_15,
                net_rx_bps, net_tx_bps, net_rx_total, net_tx_total, uptime_sec
         FROM server_metrics
         WHERE target_id = ? AND recorded_at >= ?
         ORDER BY recorded_at ASC`
      )
      .bind(target.id, windowStart)
      .all<ServerMetricsSnapshot>();

    const allM = mRows.results;
    if (allM.length > 0) {
      latestMetrics = allM[allM.length - 1];
      if (allM.length <= 60) {
        metricsHistory = allM;
      } else {
        const step = allM.length / 60;
        metricsHistory = [];
        for (let i = 0; i < 60; i++) {
          metricsHistory.push(allM[Math.min(allM.length - 1, Math.floor(i * step))]);
        }
      }
    } else {
      const latest = await db
        .prepare(
          `SELECT recorded_at, cpu_percent, mem_used_bytes, mem_total_bytes,
                  disk_used_bytes, disk_total_bytes, load_1, load_5, load_15,
                  net_rx_bps, net_tx_bps, net_rx_total, net_tx_total, uptime_sec
           FROM server_metrics
           WHERE target_id = ?
           ORDER BY recorded_at DESC LIMIT 1`
        )
        .bind(target.id)
        .first<ServerMetricsSnapshot>();
      latestMetrics = latest ?? null;
      metricsHistory = latest ? [latest] : [];
    }
  }

  let effectiveStatus = (target.last_status as PublicTargetCard['last_status']) || 'unknown';
  let effectiveError = target.last_error;
  if (target.kind === 'server' && target.last_checked_at) {
    const graceMs = Math.max(target.interval_sec * 2000 + 15000, 90000);
    if (now - target.last_checked_at > graceMs) {
      effectiveStatus = 'down';
      effectiveError = 'Heartbeat timeout';
    }
  }

  return {
    window_hours: windowHours,
    max_window_hours: maxWindowHours,
    card: {
      id: target.id,
      kind: target.kind,
      name: target.name,
      group_name: target.group_name,
      sort_order: target.sort_order,
      interval_sec: target.interval_sec,
      url: target.kind === 'http' ? target.url : null,
      last_checked_at: target.last_checked_at,
      last_status: effectiveStatus,
      last_warning_label: effectiveStatus === 'degraded' ? (target.last_warning_label ?? null) : null,
      last_latency_ms: target.last_latency_ms,
      last_status_code: target.last_status_code,
      last_error: effectiveError,
      uptime_pct: recs.length > 0 ? Math.round((upChecks / recs.length) * 10000) / 100 : null,
      avg_latency_ms: latCount > 0 ? Math.round(latSum / latCount) : null,
      total_checks: recs.length,
      buckets: buildBuckets(recs, windowStart, now, 60),
      sparkline: downsampleSparkline(recs, 60),
      server_meta: parseServerMeta(target.server_meta),
      latest_metrics: latestMetrics,
      metrics_history: metricsHistory,
    },
  };
}

export async function queryProbeHistory(
  db: D1Database,
  params: {
    page: number;
    pageSize: number;
    targetId?: string;
    kind?: string;
    status?: string;
    includeDeleted: boolean;
    fromMs?: number;
    toMs?: number;
  }
): Promise<PaginatedResponse<ProbeHistoryRow>> {
  const page = Math.max(1, params.page);
  const pageSize = Math.max(5, Math.min(100, params.pageSize));
  const offset = (page - 1) * pageSize;

  const where: string[] = [];
  const binds: unknown[] = [];

  if (params.targetId && params.targetId !== 'all') {
    where.push('p.target_id = ?');
    binds.push(params.targetId);
  }
  if (params.kind === 'http' || params.kind === 'server') {
    where.push('t.kind = ?');
    binds.push(params.kind);
  }
  if (params.status === 'up' || params.status === 'degraded' || params.status === 'down') {
    where.push('p.status = ?');
    binds.push(params.status);
  }
  if (!params.includeDeleted) {
    where.push('t.deleted_at IS NULL');
  }
  if (params.fromMs !== undefined && Number.isFinite(params.fromMs)) {
    where.push('p.recorded_at >= ?');
    binds.push(params.fromMs);
  }
  if (params.toMs !== undefined && Number.isFinite(params.toMs)) {
    where.push('p.recorded_at <= ?');
    binds.push(params.toMs);
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

  const countRow = await db
    .prepare(
      `SELECT COUNT(*) AS cnt
       FROM probe_records p
       LEFT JOIN targets t ON t.id = p.target_id
       ${whereSql}`
    )
    .bind(...binds)
    .first<{ cnt: number }>();

  const total = countRow?.cnt ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const rows = await db
    .prepare(
      `SELECT
         p.id,
         p.target_id,
         COALESCE(t.name, '[Unknown]') AS target_name,
         COALESCE(t.kind, 'http') AS target_kind,
         t.url AS target_url,
         t.deleted_at AS target_deleted_at,
         p.recorded_at,
         p.status,
         p.status_code,
         p.latency_ms,
         p.error
       FROM probe_records p
       LEFT JOIN targets t ON t.id = p.target_id
       ${whereSql}
       ORDER BY p.recorded_at DESC, p.id DESC
       LIMIT ? OFFSET ?`
    )
    .bind(...binds, pageSize, offset)
    .all<ProbeHistoryRow>();

  return {
    items: rows.results,
    total,
    page,
    pageSize,
    totalPages,
  };
}

export async function queryServerMetricsHistory(
  db: D1Database,
  params: {
    page: number;
    pageSize: number;
    targetId?: string;
    includeDeleted: boolean;
    fromMs?: number;
    toMs?: number;
  }
): Promise<PaginatedResponse<ServerMetricsHistoryRow>> {
  const page = Math.max(1, params.page);
  const pageSize = Math.max(5, Math.min(100, params.pageSize));
  const offset = (page - 1) * pageSize;

  const where: string[] = [];
  const binds: unknown[] = [];

  if (params.targetId && params.targetId !== 'all') {
    where.push('m.target_id = ?');
    binds.push(params.targetId);
  }
  if (!params.includeDeleted) {
    where.push('t.deleted_at IS NULL');
  }
  if (params.fromMs !== undefined && Number.isFinite(params.fromMs)) {
    where.push('m.recorded_at >= ?');
    binds.push(params.fromMs);
  }
  if (params.toMs !== undefined && Number.isFinite(params.toMs)) {
    where.push('m.recorded_at <= ?');
    binds.push(params.toMs);
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

  const countRow = await db
    .prepare(
      `SELECT COUNT(*) AS cnt
       FROM server_metrics m
       LEFT JOIN targets t ON t.id = m.target_id
       ${whereSql}`
    )
    .bind(...binds)
    .first<{ cnt: number }>();

  const total = countRow?.cnt ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const rows = await db
    .prepare(
      `SELECT
         m.id,
         m.target_id,
         COALESCE(t.name, '[Unknown]') AS target_name,
         t.deleted_at AS target_deleted_at,
         m.recorded_at,
         m.cpu_percent,
         m.mem_used_bytes,
         m.mem_total_bytes,
         m.disk_used_bytes,
         m.disk_total_bytes,
         m.load_1,
         m.load_5,
         m.load_15,
         m.net_rx_bps,
         m.net_tx_bps,
         m.net_rx_total,
         m.net_tx_total,
         m.uptime_sec
       FROM server_metrics m
       LEFT JOIN targets t ON t.id = m.target_id
       ${whereSql}
       ORDER BY m.recorded_at DESC, m.id DESC
       LIMIT ? OFFSET ?`
    )
    .bind(...binds, pageSize, offset)
    .all<ServerMetricsHistoryRow>();

  return {
    items: rows.results,
    total,
    page,
    pageSize,
    totalPages,
  };
}

export async function getDbStats(db: D1Database): Promise<DbStats> {
  const [activeRes, deletedRes, probeRes, metricsRes, oldestRes] = await db.batch<{ val: number | null }>([
    db.prepare('SELECT COUNT(*) AS val FROM targets WHERE deleted_at IS NULL'),
    db.prepare('SELECT COUNT(*) AS val FROM targets WHERE deleted_at IS NOT NULL'),
    db.prepare('SELECT COUNT(*) AS val FROM probe_records'),
    db.prepare('SELECT COUNT(*) AS val FROM server_metrics'),
    db.prepare('SELECT MIN(recorded_at) AS val FROM probe_records'),
  ]);

  return {
    active_targets: activeRes.results[0]?.val ?? 0,
    deleted_targets: deletedRes.results[0]?.val ?? 0,
    probe_records: probeRes.results[0]?.val ?? 0,
    server_metrics: metricsRes.results[0]?.val ?? 0,
    oldest_record_at: oldestRes.results[0]?.val ?? null,
  };
}

export async function deleteHistoryData(
  db: D1Database,
  params: {
    table: 'probes' | 'metrics' | 'both';
    ids?: number[];
    targetId?: string;
    kind?: string;
    status?: string;
    includeDeleted?: boolean;
    fromMs?: number;
    toMs?: number;
  }
): Promise<{ probeDeleted: number; metricsDeleted: number }> {
  let probeDeleted = 0;
  let metricsDeleted = 0;

  // Delete by explicit row IDs (single or multi-select)
  if (Array.isArray(params.ids) && params.ids.length > 0) {
    const cleanIds = params.ids
      .filter((n) => typeof n === 'number' && Number.isInteger(n) && n > 0)
      .slice(0, 500);
    if (cleanIds.length === 0) return { probeDeleted: 0, metricsDeleted: 0 };
    const placeholders = cleanIds.map(() => '?').join(',');

    if (params.table === 'probes' || params.table === 'both') {
      const res = await db
        .prepare(`DELETE FROM probe_records WHERE id IN (${placeholders})`)
        .bind(...cleanIds)
        .run();
      probeDeleted += res.meta?.changes ?? 0;
    }
    if (params.table === 'metrics' || params.table === 'both') {
      const res = await db
        .prepare(`DELETE FROM server_metrics WHERE id IN (${placeholders})`)
        .bind(...cleanIds)
        .run();
      metricsDeleted += res.meta?.changes ?? 0;
    }
    return { probeDeleted, metricsDeleted };
  }

  // Delete by custom filters (target / kind / status / time range)
  if (params.table === 'probes' || params.table === 'both') {
    const where: string[] = [];
    const binds: unknown[] = [];

    if (params.targetId && params.targetId !== 'all') {
      where.push('target_id = ?');
      binds.push(params.targetId);
    }
    if (params.kind === 'http' || params.kind === 'server') {
      where.push('target_id IN (SELECT id FROM targets WHERE kind = ?)');
      binds.push(params.kind);
    }
    if (params.includeDeleted === false) {
      where.push('target_id IN (SELECT id FROM targets WHERE deleted_at IS NULL)');
    }
    if (params.status === 'up' || params.status === 'degraded' || params.status === 'down') {
      where.push('status = ?');
      binds.push(params.status);
    }
    if (params.fromMs !== undefined && Number.isFinite(params.fromMs)) {
      where.push('recorded_at >= ?');
      binds.push(params.fromMs);
    }
    if (params.toMs !== undefined && Number.isFinite(params.toMs)) {
      where.push('recorded_at <= ?');
      binds.push(params.toMs);
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const res = await db
      .prepare(`DELETE FROM probe_records ${whereSql}`)
      .bind(...binds)
      .run();
    probeDeleted += res.meta?.changes ?? 0;
  }

  if (params.table === 'metrics' || params.table === 'both') {
    const where: string[] = [];
    const binds: unknown[] = [];

    if (params.targetId && params.targetId !== 'all') {
      where.push('target_id = ?');
      binds.push(params.targetId);
    }
    if (params.includeDeleted === false) {
      where.push('target_id IN (SELECT id FROM targets WHERE deleted_at IS NULL)');
    }
    if (params.fromMs !== undefined && Number.isFinite(params.fromMs)) {
      where.push('recorded_at >= ?');
      binds.push(params.fromMs);
    }
    if (params.toMs !== undefined && Number.isFinite(params.toMs)) {
      where.push('recorded_at <= ?');
      binds.push(params.toMs);
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const res = await db
      .prepare(`DELETE FROM server_metrics ${whereSql}`)
      .bind(...binds)
      .run();
    metricsDeleted += res.meta?.changes ?? 0;
  }

  return { probeDeleted, metricsDeleted };
}
