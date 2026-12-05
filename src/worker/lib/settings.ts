import {
  DEFAULT_SITE_SETTINGS,
  DEFAULT_VISUAL_SETTINGS,
  type AnnouncementLevel,
  type BgPosition,
  type ColorSchemeVariant,
  type ContrastLevel,
  type DynamicColorMode,
  type FontPreset,
  type NavLinkItem,
  type SiteAnnouncement,
  type SiteSettings,
  type VisualSettings,
} from '../../shared/types';

const VALID_LEVELS: AnnouncementLevel[] = ['info', 'warning', 'maintenance'];
const VALID_VARIANTS: ColorSchemeVariant[] = ['tonal_spot', 'expressive', 'vibrant', 'fidelity', 'neutral'];
const VALID_CONTRAST: ContrastLevel[] = ['standard', 'medium', 'high'];
const VALID_FONTS: FontPreset[] = ['m3_expressive', 'roboto_flex', 'geometric_clean', 'system_native'];
const VALID_BG_POS: BgPosition[] = ['center', 'top', 'bottom', 'left', 'right'];
const VALID_COLOR_MODES: DynamicColorMode[] = ['client', 'server'];

function isSafeHexColor(raw: unknown): string {
  if (typeof raw !== 'string') return DEFAULT_VISUAL_SETTINGS.seed_color;
  const trimmed = raw.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toUpperCase();
  return DEFAULT_VISUAL_SETTINGS.seed_color;
}

export function sanitizeVisualSettings(raw: unknown, base: VisualSettings = DEFAULT_VISUAL_SETTINGS): VisualSettings {
  if (!raw || typeof raw !== 'object') {
    return { ...base };
  }
  const obj = raw as Record<string, unknown>;
  const rawMaxFps = typeof obj.max_fps === 'number' && Number.isFinite(obj.max_fps) ? Math.round(obj.max_fps) : base.max_fps;
  const maxFps = rawMaxFps <= 0 ? 0 : clampInt(rawMaxFps, 15, 240);

  return {
    dynamic_color_enabled:
      obj.dynamic_color_enabled === undefined ? base.dynamic_color_enabled : Boolean(obj.dynamic_color_enabled),
    dynamic_color_mode: VALID_COLOR_MODES.includes(obj.dynamic_color_mode as DynamicColorMode)
      ? (obj.dynamic_color_mode as DynamicColorMode)
      : base.dynamic_color_mode,
    seed_color: obj.seed_color === undefined ? base.seed_color : isSafeHexColor(obj.seed_color),
    color_strength:
      typeof obj.color_strength === 'number' ? clampInt(obj.color_strength, 0, 100) : base.color_strength,
    color_scheme_variant: VALID_VARIANTS.includes(obj.color_scheme_variant as ColorSchemeVariant)
      ? (obj.color_scheme_variant as ColorSchemeVariant)
      : base.color_scheme_variant,
    contrast_level: VALID_CONTRAST.includes(obj.contrast_level as ContrastLevel)
      ? (obj.contrast_level as ContrastLevel)
      : base.contrast_level,

    bg_blur_px: typeof obj.bg_blur_px === 'number' ? clampInt(obj.bg_blur_px, 0, 40) : base.bg_blur_px,
    bg_brightness:
      typeof obj.bg_brightness === 'number' ? clampInt(obj.bg_brightness, 30, 140) : base.bg_brightness,
    bg_saturation:
      typeof obj.bg_saturation === 'number' ? clampInt(obj.bg_saturation, 0, 200) : base.bg_saturation,
    bg_scrim_opacity:
      typeof obj.bg_scrim_opacity === 'number' ? clampInt(obj.bg_scrim_opacity, 0, 92) : base.bg_scrim_opacity,
    bg_position: VALID_BG_POS.includes(obj.bg_position as BgPosition)
      ? (obj.bg_position as BgPosition)
      : base.bg_position,
    bg_parallax: obj.bg_parallax === undefined ? base.bg_parallax : Boolean(obj.bg_parallax),

    card_opacity: typeof obj.card_opacity === 'number' ? clampInt(obj.card_opacity, 40, 100) : base.card_opacity,
    card_blur_px: typeof obj.card_blur_px === 'number' ? clampInt(obj.card_blur_px, 0, 36) : base.card_blur_px,
    card_radius_scale:
      typeof obj.card_radius_scale === 'number' ? clampInt(obj.card_radius_scale, 60, 140) : base.card_radius_scale,
    elevation_intensity:
      typeof obj.elevation_intensity === 'number'
        ? clampInt(obj.elevation_intensity, 0, 150)
        : base.elevation_intensity,

    font_preset: VALID_FONTS.includes(obj.font_preset as FontPreset)
      ? (obj.font_preset as FontPreset)
      : base.font_preset,

    motion_enabled: obj.motion_enabled === undefined ? base.motion_enabled : Boolean(obj.motion_enabled),
    motion_intensity:
      typeof obj.motion_intensity === 'number' ? clampInt(obj.motion_intensity, 0, 150) : base.motion_intensity,
    card_tilt_enabled:
      obj.card_tilt_enabled === undefined ? base.card_tilt_enabled : Boolean(obj.card_tilt_enabled),
    ripple_enabled: obj.ripple_enabled === undefined ? base.ripple_enabled : Boolean(obj.ripple_enabled),
    max_fps: maxFps,
    show_fps_monitor:
      obj.show_fps_monitor === undefined ? base.show_fps_monitor : Boolean(obj.show_fps_monitor),
  };
}

function isSafeUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('/')) return true;
  if (trimmed.startsWith('data:image/')) return trimmed.length <= 200_000;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function sanitizeNavLinks(raw: unknown): NavLinkItem[] {
  if (!Array.isArray(raw)) return [];
  const out: NavLinkItem[] = [];
  for (const item of raw.slice(0, 20)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const label = typeof obj.label === 'string' ? obj.label.trim().slice(0, 48) : '';
    const url = typeof obj.url === 'string' ? obj.url.trim().slice(0, 500) : '';
    if (!label || !url || !isSafeUrl(url)) continue;
    out.push({
      id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim().slice(0, 64) : crypto.randomUUID(),
      label,
      url,
      newTab: Boolean(obj.newTab),
    });
  }
  return out;
}

export function sanitizeAnnouncement(raw: unknown): SiteAnnouncement {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_SITE_SETTINGS.announcement };
  }
  const obj = raw as Record<string, unknown>;
  const level = VALID_LEVELS.includes(obj.level as AnnouncementLevel)
    ? (obj.level as AnnouncementLevel)
    : 'info';
  return {
    enabled: Boolean(obj.enabled),
    title: typeof obj.title === 'string' ? obj.title.trim().slice(0, 120) : '',
    content: typeof obj.content === 'string' ? obj.content.trim().slice(0, 2000) : '',
    level,
    dismissible: obj.dismissible === undefined ? true : Boolean(obj.dismissible),
  };
}

export async function getSiteSettings(db: D1Database): Promise<SiteSettings> {
  const rows = await db
    .prepare('SELECT key, value FROM site_settings')
    .all<{ key: string; value: string }>();

  const map = new Map<string, string>();
  for (const row of rows.results) {
    map.set(row.key, row.value);
  }

  const parseJson = <T>(key: string, fallback: T): T => {
    const raw = map.get(key);
    if (!raw) return fallback;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  };

  const siteName = parseJson<string>('site_name', DEFAULT_SITE_SETTINGS.site_name);
  const logoUrl = parseJson<string>('logo_url', DEFAULT_SITE_SETTINGS.logo_url);
  const backgroundUrl = parseJson<string>('background_url', DEFAULT_SITE_SETTINGS.background_url);
  const visual = sanitizeVisualSettings(parseJson<unknown>('visual', DEFAULT_VISUAL_SETTINGS));
  const navLinks = sanitizeNavLinks(parseJson<unknown>('nav_links', DEFAULT_SITE_SETTINGS.nav_links));
  const announcement = sanitizeAnnouncement(
    parseJson<unknown>('announcement', DEFAULT_SITE_SETTINGS.announcement)
  );
  const maxWindowHours = clampInt(
    parseJson<number>('homepage_max_window_hours', DEFAULT_SITE_SETTINGS.homepage_max_window_hours),
    1,
    24 * 365
  );
  const retentionHours = clampInt(
    parseJson<number>('data_retention_hours', DEFAULT_SITE_SETTINGS.data_retention_hours),
    0,
    24 * 3650
  );
  const refreshSec = clampInt(
    parseJson<number>('refresh_interval_sec', DEFAULT_SITE_SETTINGS.refresh_interval_sec),
    10,
    3600
  );

  return {
    site_name: typeof siteName === 'string' && siteName.trim() ? siteName.trim().slice(0, 80) : DEFAULT_SITE_SETTINGS.site_name,
    logo_url: typeof logoUrl === 'string' && isSafeUrl(logoUrl) ? logoUrl.trim() : '',
    background_url: typeof backgroundUrl === 'string' && isSafeUrl(backgroundUrl) ? backgroundUrl.trim() : '',
    visual,
    nav_links: navLinks,
    announcement,
    homepage_max_window_hours: maxWindowHours,
    data_retention_hours: retentionHours,
    refresh_interval_sec: refreshSec,
  };
}

export async function updateSiteSettings(
  db: D1Database,
  patch: Partial<SiteSettings>
): Promise<SiteSettings> {
  const current = await getSiteSettings(db);
  const next: SiteSettings = { ...current };

  if (typeof patch.site_name === 'string') {
    const clean = patch.site_name.trim().slice(0, 80);
    next.site_name = clean || DEFAULT_SITE_SETTINGS.site_name;
  }
  if (typeof patch.logo_url === 'string') {
    const clean = patch.logo_url.trim();
    if (!isSafeUrl(clean)) {
      throw new Error('Invalid logo URL or image data too large (max 200KB)');
    }
    next.logo_url = clean;
  }
  if (typeof patch.background_url === 'string') {
    const clean = patch.background_url.trim().slice(0, 1000);
    if (!isSafeUrl(clean)) {
      throw new Error('Invalid background image URL (must be https:// or http://)');
    }
    next.background_url = clean;
  }
  if (patch.visual !== undefined) {
    next.visual = sanitizeVisualSettings(patch.visual, current.visual);
  }
  if (patch.nav_links !== undefined) {
    next.nav_links = sanitizeNavLinks(patch.nav_links);
  }
  if (patch.announcement !== undefined) {
    next.announcement = sanitizeAnnouncement(patch.announcement);
  }
  if (typeof patch.homepage_max_window_hours === 'number' && Number.isFinite(patch.homepage_max_window_hours)) {
    next.homepage_max_window_hours = clampInt(patch.homepage_max_window_hours, 1, 24 * 365);
  }
  if (typeof patch.data_retention_hours === 'number' && Number.isFinite(patch.data_retention_hours)) {
    next.data_retention_hours = clampInt(patch.data_retention_hours, 0, 24 * 3650);
  }
  if (typeof patch.refresh_interval_sec === 'number' && Number.isFinite(patch.refresh_interval_sec)) {
    next.refresh_interval_sec = clampInt(patch.refresh_interval_sec, 10, 3600);
  }

  const now = Date.now();
  const entries: Array<[keyof SiteSettings, unknown]> = [
    ['site_name', next.site_name],
    ['logo_url', next.logo_url],
    ['background_url', next.background_url],
    ['visual', next.visual],
    ['nav_links', next.nav_links],
    ['announcement', next.announcement],
    ['homepage_max_window_hours', next.homepage_max_window_hours],
    ['data_retention_hours', next.data_retention_hours],
    ['refresh_interval_sec', next.refresh_interval_sec],
  ];

  const stmts = entries.map(([key, value]) =>
    db
      .prepare(
        'INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
      )
      .bind(key, JSON.stringify(value), now)
  );

  await db.batch(stmts);
  return next;
}

function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, Math.round(value)));
}
