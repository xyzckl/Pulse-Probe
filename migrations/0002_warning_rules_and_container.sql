-- PulseProbe D1 Migration 0002:
-- 1. Add per-target custom warning_rules (JSON) and admin-only is_container flag
-- 2. Extend probe_records.status CHECK constraint to support 'degraded' (yellow status)

ALTER TABLE targets ADD COLUMN warning_rules TEXT NOT NULL DEFAULT '[]';
ALTER TABLE targets ADD COLUMN is_container INTEGER NOT NULL DEFAULT 0;
ALTER TABLE targets ADD COLUMN last_warning_label TEXT;

CREATE TABLE IF NOT EXISTS probe_records_v2 (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  target_id TEXT NOT NULL,
  recorded_at INTEGER NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('up', 'degraded', 'down')),
  status_code INTEGER,
  latency_ms INTEGER,
  error TEXT
);

INSERT INTO probe_records_v2 (id, target_id, recorded_at, status, status_code, latency_ms, error)
  SELECT id, target_id, recorded_at, status, status_code, latency_ms, error FROM probe_records;

DROP TABLE probe_records;
ALTER TABLE probe_records_v2 RENAME TO probe_records;

CREATE INDEX IF NOT EXISTS idx_probe_records_target_time
  ON probe_records(target_id, recorded_at DESC);

CREATE INDEX IF NOT EXISTS idx_probe_records_time
  ON probe_records(recorded_at DESC);

CREATE INDEX IF NOT EXISTS idx_probe_records_status_time
  ON probe_records(status, recorded_at DESC);
