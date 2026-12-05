import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AdminPanel } from '@client/components/AdminPanel';
import { PublicDashboard } from '@client/components/PublicDashboard';
import { FpsMonitorBadge } from '@client/components/PulsePrimitives';
import { TopBar, type ThemeMode } from '@client/components/TopBar';
import { detectInitialLang, saveLang, type Lang } from '@client/i18n';
import { api } from '@client/lib/api';
import {
  applyMaterialThemeToDocument,
  buildMaterialTheme,
  resolveWallpaperAndPalette,
  type MaterialTokenSet,
  type WallpaperPalette,
} from '@client/lib/materialColor';
import { M3_SPRINGS, SpringGroup, motionEngine } from '@client/lib/motionEngine';
import { DEFAULT_SITE_SETTINGS, DEFAULT_VISUAL_SETTINGS, type SiteSettings } from '@shared/types';

const THEME_STORAGE_KEY = 'pulse_probe_theme';

export type PublicConfigState = Omit<SiteSettings, 'data_retention_hours'>;

function loadInitialTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark' || saved === 'auto') return saved;
  } catch {
    // ignore
  }
  return 'auto';
}

function getRouteFromPath(): 'home' | 'admin' {
  return window.location.pathname.startsWith('/admin') ? 'admin' : 'home';
}

function resolveTheme(mode: ThemeMode): 'light' | 'dark' {
  if (mode === 'light' || mode === 'dark') return mode;
  if (typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches) {
    return 'dark';
  }
  return 'light';
}

export function App() {
  const [route, setRoute] = useState<'home' | 'admin'>(getRouteFromPath);
  const [lang, setLang] = useState<Lang>(detectInitialLang);
  const [themeMode, setThemeMode] = useState<ThemeMode>(loadInitialTheme);
  const [resolvedTheme, setResolvedTheme] = useState<'light' | 'dark'>(() => resolveTheme(loadInitialTheme()));

  const [savedConfig, setSavedConfig] = useState<PublicConfigState>({
    site_name: DEFAULT_SITE_SETTINGS.site_name,
    logo_url: DEFAULT_SITE_SETTINGS.logo_url,
    background_url: DEFAULT_SITE_SETTINGS.background_url,
    visual: { ...DEFAULT_VISUAL_SETTINGS },
    nav_links: DEFAULT_SITE_SETTINGS.nav_links,
    announcement: DEFAULT_SITE_SETTINGS.announcement,
    homepage_max_window_hours: DEFAULT_SITE_SETTINGS.homepage_max_window_hours,
    refresh_interval_sec: DEFAULT_SITE_SETTINGS.refresh_interval_sec,
  });
  const [previewOverride, setPreviewOverride] = useState<PublicConfigState | null>(null);

  const config = previewOverride ?? savedConfig;
  const visual = config.visual ?? DEFAULT_VISUAL_SETTINGS;

  // Dynamic Color Extraction State from Wallpaper
  const [wallpaperPalette, setWallpaperPalette] = useState<WallpaperPalette | null>(null);
  const [resolvedBgUrl, setResolvedBgUrl] = useState<string>('');
  const [extractState, setExtractState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');

  const [sweepTick, setSweepTick] = useState(0);
  const [refreshSignal, setRefreshSignal] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const bgLayerRef = useRef<HTMLDivElement | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 2800);
    return () => window.clearTimeout(id);
  }, [toast]);

  // Sync language attribute
  useEffect(() => {
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
  }, [lang]);

  // Auto-detect OS dark mode & respond live to changes
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const next = themeMode === 'auto' ? (mq.matches ? 'dark' : 'light') : themeMode;
      setResolvedTheme(next);
      document.documentElement.setAttribute('data-theme', next);
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [themeMode]);

  // Sync global Motion Engine (spring amplitude, tilt, ripples, Max FPS limiter)
  useEffect(() => {
    motionEngine.applyVisualConfig(visual);
  }, [visual]);

  // Extract Material You dynamic color palette whenever background_url or mode changes
  const bgUrl = (config.background_url || '').trim();
  const hasCustomBg = Boolean(bgUrl);
  const colorMode = visual.dynamic_color_mode || 'client';

  useEffect(() => {
    if (!bgUrl) {
      setWallpaperPalette(null);
      setResolvedBgUrl('');
      setExtractState('idle');
      return;
    }

    // If dynamic color extraction is disabled, display raw URL directly without extra fetch
    if (!visual.dynamic_color_enabled) {
      setWallpaperPalette(null);
      setResolvedBgUrl(bgUrl);
      setExtractState('idle');
      return;
    }

    let cancelled = false;
    let revokeCurrent: (() => void) | null = null;
    setExtractState('loading');

    // Use public saved-bg proxy when matching saved URL, or admin preview proxy when unsaved preview
    const isSavedBg = bgUrl === (savedConfig.background_url || '').trim();
    const serverProxyUrl = isSavedBg
      ? `/api/public/bg-image?v=${encodeURIComponent(bgUrl.slice(-32))}`
      : `/api/admin/bg-preview?url=${encodeURIComponent(bgUrl)}`;
    const nocacheProxyUrl = isSavedBg
      ? `/api/public/bg-image?nocache=${Date.now()}`
      : `/api/admin/bg-preview?url=${encodeURIComponent(bgUrl)}&nocache=${Date.now()}`;

    const timer = window.setTimeout(() => {
      resolveWallpaperAndPalette(bgUrl, {
        mode: colorMode,
        serverProxyUrl,
        nocacheProxyUrl,
      })
        .then((res) => {
          if (cancelled) {
            res.revoke();
            return;
          }
          revokeCurrent = res.revoke;
          setWallpaperPalette(res.palette);
          setResolvedBgUrl(res.displayUrl || bgUrl);
          setExtractState('ready');
        })
        .catch(() => {
          if (!cancelled) {
            setWallpaperPalette(null);
            setResolvedBgUrl(bgUrl);
            setExtractState('error');
          }
        });
    }, 160);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (revokeCurrent) revokeCurrent();
    };
  }, [bgUrl, colorMode, visual.dynamic_color_enabled, savedConfig.background_url]);

  // Compute active seed color (dynamic wallpaper seed when enabled & extracted, else manual/fallback seed)
  const effectiveSeedHex = useMemo(() => {
    if (hasCustomBg && visual.dynamic_color_enabled && wallpaperPalette?.primarySeed) {
      return wallpaperPalette.primarySeed;
    }
    return visual.seed_color || DEFAULT_VISUAL_SETTINGS.seed_color;
  }, [hasCustomBg, visual.dynamic_color_enabled, visual.seed_color, wallpaperPalette]);

  // Build & apply full 32+ Material Design 3 HCT token system
  const liveTokens: MaterialTokenSet = useMemo(() => {
    return buildMaterialTheme(effectiveSeedHex, resolvedTheme, visual);
  }, [effectiveSeedHex, resolvedTheme, visual]);

  useEffect(() => {
    applyMaterialThemeToDocument(liveTokens, resolvedTheme, visual, hasCustomBg);
  }, [liveTokens, resolvedTheme, visual, hasCustomBg]);

  // Subtle spring-driven pointer parallax on wallpaper (respects Max FPS & motion_enabled)
  useEffect(() => {
    if (!hasCustomBg || !visual.bg_parallax || !visual.motion_enabled) {
      if (bgLayerRef.current) {
        bgLayerRef.current.style.setProperty('--bg-px', '0px');
        bgLayerRef.current.style.setProperty('--bg-py', '0px');
      }
      return;
    }

    const spring = new SpringGroup(
      { px: 0, py: 0 },
      { stiffness: 65, damping: 18, mass: 1, precision: 0.05 },
      (v) => {
        if (!bgLayerRef.current) return;
        bgLayerRef.current.style.setProperty('--bg-px', `${v.px.toFixed(2)}px`);
        bgLayerRef.current.style.setProperty('--bg-py', `${v.py.toFixed(2)}px`);
      }
    );

    const onMove = (e: PointerEvent) => {
      const nx = e.clientX / Math.max(1, window.innerWidth) - 0.5;
      const ny = e.clientY / Math.max(1, window.innerHeight) - 0.5;
      const amp = 16 * Math.min(1.3, visual.motion_intensity / 100);
      spring.to({ px: -nx * amp, py: -ny * amp });
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    return () => {
      window.removeEventListener('pointermove', onMove);
      spring.destroy();
    };
  }, [hasCustomBg, visual.bg_parallax, visual.motion_enabled, visual.motion_intensity]);

  // Sync Site Name & Logo directly to browser tab title & dynamic-tinted favicon
  useEffect(() => {
    document.title = config.site_name || 'PulseProbe';
    let link = document.getElementById('dynamic-favicon') as HTMLLinkElement | null;
    if (!link) {
      link = document.createElement('link');
      link.id = 'dynamic-favicon';
      link.rel = 'icon';
      document.head.appendChild(link);
    }
    if (config.logo_url?.trim()) {
      link.href = config.logo_url.trim();
    } else {
      const bgHex = encodeURIComponent(liveTokens.primary);
      const fgHex = encodeURIComponent(liveTokens.onPrimary);
      link.href = `data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='20' fill='${bgHex}'/%3E%3Cpath d='M12 34h10l5-16 8 30 6-18 4 4h7' fill='none' stroke='${fgHex}' stroke-width='4.5' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E`;
    }
  }, [config.site_name, config.logo_url, liveTokens.primary, liveTokens.onPrimary]);

  // Fetch public site config on load
  const fetchConfig = useCallback(async () => {
    try {
      const data = await api.getPublicConfig();
      setSavedConfig({
        ...data,
        visual: { ...DEFAULT_VISUAL_SETTINGS, ...(data.visual || {}) },
      });
    } catch {
      // keep defaults if DB not migrated yet
    }
  }, []);

  useEffect(() => {
    void fetchConfig();
  }, [fetchConfig]);

  // Browser back/forward sync
  useEffect(() => {
    const onPop = () => {
      const next = getRouteFromPath();
      setRoute(next);
      if (next === 'home') setPreviewOverride(null);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navigate = useCallback((next: 'home' | 'admin') => {
    const targetPath = next === 'admin' ? '/admin' : '/';
    if (window.location.pathname !== targetPath) {
      window.history.pushState({}, '', targetPath);
    }
    if (next === 'home') setPreviewOverride(null);
    setRoute(next);
  }, []);

  const toggleLang = () => {
    setLang((prev) => {
      const next: Lang = prev === 'en' ? 'zh' : 'en';
      saveLang(next);
      return next;
    });
  };

  const cycleTheme = () => {
    setThemeMode((prev) => {
      const next: ThemeMode = prev === 'auto' ? 'dark' : prev === 'dark' ? 'light' : 'auto';
      try {
        localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch {
        // ignore
      }
      return next;
    });
  };

  const triggerSweep = useCallback(() => {
    setSweepTick((n) => n + 1);
  }, []);

  const handleConfigUpdated = useCallback((s: SiteSettings) => {
    const nextPublic: PublicConfigState = {
      site_name: s.site_name,
      logo_url: s.logo_url,
      background_url: s.background_url,
      visual: { ...DEFAULT_VISUAL_SETTINGS, ...(s.visual || {}) },
      nav_links: s.nav_links,
      announcement: s.announcement,
      homepage_max_window_hours: s.homepage_max_window_hours,
      refresh_interval_sec: s.refresh_interval_sec,
    };
    setSavedConfig(nextPublic);
    setPreviewOverride(null);
  }, []);

  const handleConfigPreview = useCallback((draft: SiteSettings | null) => {
    if (!draft) {
      setPreviewOverride(null);
      return;
    }
    setPreviewOverride({
      site_name: draft.site_name,
      logo_url: draft.logo_url,
      background_url: draft.background_url,
      visual: { ...DEFAULT_VISUAL_SETTINGS, ...(draft.visual || {}) },
      nav_links: draft.nav_links,
      announcement: draft.announcement,
      homepage_max_window_hours: draft.homepage_max_window_hours,
      refresh_interval_sec: draft.refresh_interval_sec,
    });
  }, []);

  const activeBgDisplayUrl = resolvedBgUrl || (colorMode === 'server' || !visual.dynamic_color_enabled ? bgUrl : '');

  return (
    <div className="pp-app" data-has-bg={hasCustomBg ? '1' : '0'}>
      {hasCustomBg ? (
        <div className="pp-bg-stage" aria-hidden="true">
          <div
            ref={bgLayerRef}
            className="pp-bg-layer"
            style={
              activeBgDisplayUrl
                ? { backgroundImage: `url("${activeBgDisplayUrl.replace(/"/g, '%22')}")` }
                : undefined
            }
          />
          <div className="pp-bg-scrim" />
        </div>
      ) : null}

      <TopBar
        config={config}
        lang={lang}
        onToggleLang={toggleLang}
        themeMode={themeMode}
        onCycleTheme={cycleTheme}
        route={route}
        onNavigate={navigate}
        sweepTick={sweepTick}
        onManualRefresh={route === 'home' ? () => setRefreshSignal((n) => n + 1) : undefined}
        refreshing={refreshing}
      />

      {route === 'home' ? (
        <PublicDashboard
          config={config}
          lang={lang}
          onPulseSweep={triggerSweep}
          refreshSignal={refreshSignal}
          onRefreshingChange={setRefreshing}
        />
      ) : (
        <AdminPanel
          lang={lang}
          onToast={showToast}
          onConfigUpdated={handleConfigUpdated}
          onConfigPreview={handleConfigPreview}
          onNavigateHome={() => navigate('home')}
          wallpaperPalette={wallpaperPalette}
          extractState={extractState}
          liveTokens={liveTokens}
          resolvedBgUrl={activeBgDisplayUrl || bgUrl}
        />
      )}

      {visual.show_fps_monitor ? <FpsMonitorBadge maxFps={visual.max_fps} /> : null}

      {toast ? <MdSnackbar message={toast} /> : null}
    </div>
  );
}

/**
 * Spring-Animated M3 Snackbar Toast
 */
function MdSnackbar({ message }: { message: string }) {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const spring = new SpringGroup(
      { y: 20, opacity: 0, scale: 0.96 },
      M3_SPRINGS.fastSpatial,
      (v) => {
        if (!ref.current) return;
        ref.current.style.transform = `translate3d(0, ${v.y.toFixed(1)}px, 0) scale(${v.scale.toFixed(4)})`;
        ref.current.style.opacity = Math.max(0, Math.min(1, v.opacity)).toFixed(3);
      },
      { opacity: M3_SPRINGS.fastEffects }
    );
    spring.to({ y: 0, opacity: 1, scale: 1 });
    return () => spring.destroy();
  }, [message]);

  return (
    <div ref={ref} className="pp-toast" role="status" aria-live="polite">
      {message}
    </div>
  );
}
