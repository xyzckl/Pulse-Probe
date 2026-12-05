export type TargetKind = 'http' | 'server';
export type TargetStatus = 'up' | 'degraded' | 'down' | 'unknown';
export type ProbeStatus = 'up' | 'degraded' | 'down';
export type AnnouncementLevel = 'info' | 'warning' | 'maintenance';

export type HttpWarningRuleType =
  | 'latency_gt'
  | 'status_code'
  | 'bot_challenge'
  | 'body_contains'
  | 'body_missing';

export type ServerWarningRuleType = 'cpu_gt' | 'mem_gt' | 'disk_gt' | 'load1_gt';

export type WarningRuleType = HttpWarningRuleType | ServerWarningRuleType;

export interface WarningRule {
  id: string;
  type: WarningRuleType;
  enabled: boolean;
  threshold?: number;
  value?: string;
  label?: string;
}
export type ColorSchemeVariant = 'tonal_spot' | 'expressive' | 'vibrant' | 'fidelity' | 'neutral';
export type ContrastLevel = 'standard' | 'medium' | 'high';
export type FontPreset = 'm3_expressive' | 'roboto_flex' | 'geometric_clean' | 'system_native';
export type BgPosition = 'center' | 'top' | 'bottom' | 'left' | 'right';
export type DynamicColorMode = 'client' | 'server';

export interface VisualSettings {
  // Material You Dynamic Color (HCT)
  dynamic_color_enabled: boolean;
  dynamic_color_mode: DynamicColorMode; // 'client' = user-side live fetch (random PHP wallpapers), 'server' = cached server proxy
  seed_color: string;
  color_strength: number; // 0 - 100
  color_scheme_variant: ColorSchemeVariant;
  contrast_level: ContrastLevel;

  // Background Image Visual Controls
  bg_blur_px: number; // 0 - 40
  bg_brightness: number; // 30 - 140 (%)
  bg_saturation: number; // 0 - 200 (%)
  bg_scrim_opacity: number; // 0 - 92 (%)
  bg_position: BgPosition;
  bg_parallax: boolean;

  // Material Surface & Glass Aesthetics
  card_opacity: number; // 40 - 100 (%)
  card_blur_px: number; // 0 - 36 (px)
  card_radius_scale: number; // 60 - 140 (%)
  elevation_intensity: number; // 0 - 150 (%)

  // Typography
  font_preset: FontPreset;

  // Interruptible Spring Motion & FPS Limiter
  motion_enabled: boolean;
  motion_intensity: number; // 0 - 150 (%)
  card_tilt_enabled: boolean;
  ripple_enabled: boolean;
  max_fps: number; // 0 = uncapped (native display Hz), or 15..144
  show_fps_monitor: boolean;
}

export const DEFAULT_VISUAL_SETTINGS: VisualSettings = {
  dynamic_color_enabled: true,
  dynamic_color_mode: 'client',
  seed_color: '#3B6BE6',
  color_strength: 78,
  color_scheme_variant: 'expressive',
  contrast_level: 'standard',
  bg_blur_px: 6,
  bg_brightness: 94,
  bg_saturation: 112,
  bg_scrim_opacity: 42,
  bg_position: 'center',
  bg_parallax: true,
  card_opacity: 84,
  card_blur_px: 20,
  card_radius_scale: 100,
  elevation_intensity: 100,
  font_preset: 'm3_expressive',
  motion_enabled: true,
  motion_intensity: 100,
  card_tilt_enabled: true,
  ripple_enabled: true,
  max_fps: 0,
  show_fps_monitor: false,
};

export interface NavLinkItem {
  id: string;
  label: string;
  url: string;
  newTab: boolean;
}

export interface SiteAnnouncement {
  enabled: boolean;
  title: string;
  content: string;
  level: AnnouncementLevel;
  dismissible: boolean;
}

export interface SiteSettings {
  site_name: string;
  logo_url: string;
  background_url: string;
  visual: VisualSettings;
  nav_links: NavLinkItem[];
  announcement: SiteAnnouncement;
  homepage_max_window_hours: number;
  data_retention_hours: number; // 0 = never delete
  refresh_interval_sec: number;
}

export interface ServerMeta {
  hostname?: string;
  os?: string;
  kernel?: string;
  arch?: string;
  cpu_model?: string;
  cpu_cores?: number;
  region?: string;
  agent_version?: string;
}

export interface ServerMetricsSnapshot {
  recorded_at: number;
  cpu_percent: number | null;
  mem_used_bytes: number | null;
  mem_total_bytes: number | null;
  disk_used_bytes: number | null;
  disk_total_bytes: number | null;
  load_1: number | null;
  load_5: number | null;
  load_15: number | null;
  net_rx_bps: number | null;
  net_tx_bps: number | null;
  net_rx_total: number | null;
  net_tx_total: number | null;
  uptime_sec: number | null;
}

export interface TimelineBucket {
  start: number;
  end: number;
  total: number;
  up: number;
  degraded: number;
  down: number;
  uptime_pct: number | null;
  avg_latency_ms: number | null;
  status: 'up' | 'degraded' | 'down' | 'empty';
}

export interface LatencyPoint {
  t: number;
  ms: number | null;
  status: ProbeStatus;
}

export interface PublicTargetCard {
  id: string;
  kind: TargetKind;
  name: string;
  group_name: string;
  sort_order: number;
  interval_sec: number;
  url: string | null;
  last_checked_at: number | null;
  last_status: TargetStatus;
  last_warning_label: string | null;
  last_latency_ms: number | null;
  last_status_code: number | null;
  last_error: string | null;
  uptime_pct: number | null;
  avg_latency_ms: number | null;
  total_checks: number;
  buckets: TimelineBucket[];
  sparkline: LatencyPoint[];
  server_meta: ServerMeta | null;
  latest_metrics: ServerMetricsSnapshot | null;
  metrics_history?: ServerMetricsSnapshot[];
}

export interface PublicStatusResponse {
  generated_at: number;
  window_hours: number;
  max_window_hours: number;
  summary: {
    total: number;
    online: number;
    degraded: number;
    offline: number;
    unknown: number;
    http_total: number;
    server_total: number;
    overall_uptime_pct: number | null;
    avg_latency_ms: number | null;
  };
  targets: PublicTargetCard[];
}

export interface AdminTarget {
  id: string;
  kind: TargetKind;
  name: string;
  group_name: string;
  sort_order: number;
  visible: boolean;
  interval_sec: number;
  url: string | null;
  http_method: 'GET' | 'HEAD';
  expected_status: string;
  timeout_ms: number;
  keyword: string | null;
  agent_token: string | null;
  is_container: boolean;
  warning_rules: WarningRule[];
  server_meta: ServerMeta | null;
  last_checked_at: number | null;
  last_status: TargetStatus;
  last_warning_label: string | null;
  last_latency_ms: number | null;
  last_status_code: number | null;
  last_error: string | null;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
}

export interface ProbeHistoryRow {
  id: number;
  target_id: string;
  target_name: string;
  target_kind: TargetKind;
  target_url: string | null;
  target_deleted_at: number | null;
  recorded_at: number;
  status: ProbeStatus;
  status_code: number | null;
  latency_ms: number | null;
  error: string | null;
}

export interface ServerMetricsHistoryRow extends ServerMetricsSnapshot {
  id: number;
  target_id: string;
  target_name: string;
  target_deleted_at: number | null;
}

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface DbStats {
  active_targets: number;
  deleted_targets: number;
  probe_records: number;
  server_metrics: number;
  oldest_record_at: number | null;
}

export const DEFAULT_SITE_SETTINGS: SiteSettings = {
  site_name: 'PulseProbe',
  logo_url: '',
  background_url: '',
  visual: { ...DEFAULT_VISUAL_SETTINGS },
  nav_links: [],
  announcement: {
    enabled: false,
    title: '',
    content: '',
    level: 'info',
    dismissible: true,
  },
  homepage_max_window_hours: 24,
  data_retention_hours: 720, // 30 days default (0 = keep forever)
  refresh_interval_sec: 30,
};
