-- PulseProbe D1 Initial Schema
-- Every website/server gets a permanent immutable UUID `id`.
-- Soft-deleted targets remain in `targets` with `deleted_at IS NOT NULL`,
-- and all their probe/metrics history stays intact until data retention expires.

CREATE TABLE IF NOT EXISTS targets (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK(kind IN ('http', 'server')),
  name TEXT NOT NULL,
  group_name TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  visible INTEGER NOT NULL DEFAULT 1,
  interval_sec INTEGER NOT NULL DEFAULT 60,

  -- HTTP webpage probe fields
  url TEXT,
  http_method TEXT NOT NULL DEFAULT 'GET',
  expected_status TEXT NOT NULL DEFAULT '200-399',
  timeout_ms INTEGER NOT NULL DEFAULT 10000,
  keyword TEXT,

  -- Server agent fields
  agent_token TEXT,
  server_meta TEXT,

  -- Latest cached status
  last_checked_at INTEGER,
  last_status TEXT NOT NULL DEFAULT 'unknown',
  last_latency_ms INTEGER,
  last_status_code INTEGER,
  last_error TEXT,

  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_targets_active_visible
  ON targets(deleted_at, visible, sort_order, created_at);

CREATE INDEX IF NOT EXISTS idx_targets_kind_active
  ON targets(kind, deleted_at);

CREATE UNIQUE INDEX IF NOT EXISTS idx_targets_agent_token
  ON targets(agent_token)
  WHERE agent_token IS NOT NULL;

CREATE TABLE IF NOT EXISTS probe_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  target_id TEXT NOT NULL,
  recorded_at INTEGER NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('up', 'down')),
  status_code INTEGER,
  latency_ms INTEGER,
  error TEXT
);

CREATE INDEX IF NOT EXISTS idx_probe_records_target_time
  ON probe_records(target_id, recorded_at DESC);

CREATE INDEX IF NOT EXISTS idx_probe_records_time
  ON probe_records(recorded_at DESC);

CREATE INDEX IF NOT EXISTS idx_probe_records_status_time
  ON probe_records(status, recorded_at DESC);

CREATE TABLE IF NOT EXISTS server_metrics (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  target_id TEXT NOT NULL,
  recorded_at INTEGER NOT NULL,
  cpu_percent REAL,
  mem_used_bytes INTEGER,
  mem_total_bytes INTEGER,
  disk_used_bytes INTEGER,
  disk_total_bytes INTEGER,
  load_1 REAL,
  load_5 REAL,
  load_15 REAL,
  net_rx_bps INTEGER,
  net_tx_bps INTEGER,
  net_rx_total INTEGER,
  net_tx_total INTEGER,
  uptime_sec INTEGER
);

CREATE INDEX IF NOT EXISTS idx_server_metrics_target_time
  ON server_metrics(target_id, recorded_at DESC);

CREATE INDEX IF NOT EXISTS idx_server_metrics_time
  ON server_metrics(recorded_at DESC);

CREATE TABLE IF NOT EXISTS site_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS auth_rate_limits (
  ip TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL DEFAULT 0,
  window_start INTEGER NOT NULL
);
