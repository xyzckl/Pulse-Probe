import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Gauge,
  Image as ImageIcon,
  Palette,
  Plus,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  Type,
  Upload,
} from 'lucide-react';
import type { Lang } from '@client/i18n';
import { t } from '@client/i18n';
import { api } from '@client/lib/api';
import type { MaterialTokenSet, WallpaperPalette } from '@client/lib/materialColor';
import type {
  AnnouncementLevel,
  BgPosition,
  ColorSchemeVariant,
  ContrastLevel,
  DbStats,
  DynamicColorMode,
  FontPreset,
  NavLinkItem,
  SiteSettings,
  VisualSettings,
} from '@shared/types';
import { DEFAULT_SITE_SETTINGS, DEFAULT_VISUAL_SETTINGS } from '@shared/types';
import { BrandLogo, MdSegmentedControl, MdSlider, triggerMdRipple } from './PulsePrimitives';

interface AdminSettingsTabProps {
  lang: Lang;
  onToast: (msg: string) => void;
  onConfigUpdated: (settings: SiteSettings) => void;
  onConfigPreview: (settings: SiteSettings | null) => void;
  wallpaperPalette: WallpaperPalette | null;
  extractState: 'idle' | 'loading' | 'ready' | 'error';
  liveTokens: MaterialTokenSet;
  resolvedBgUrl: string;
}

const PRESET_SEED_COLORS = [
  '#3B6BE6', // Cobalt M3
  '#6750A4', // Google M3 Baseline Violet
  '#006A6A', // Ocean Teal
  '#386A20', // Forest Sage
  '#984061', // Berry Rose
  '#8B5000', // Warm Amber
  '#526070', // Precision Slate
];

const FPS_PRESETS = [0, 144, 120, 90, 60, 45, 30, 24, 15];

function resizeImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (file.type === 'image/svg+xml') {
      const reader = new FileReader();
      reader.onload = () => {
        const result = String(reader.result || '');
        if (result.length > 180_000) reject(new Error('SVG file too large (max ~150KB)'));
        else resolve(result);
      };
      reader.onerror = () => reject(new Error('Failed to read SVG'));
      reader.readAsDataURL(file);
      return;
    }

    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const maxDim = 128;
      const ratio = Math.min(1, maxDim / Math.max(img.width, img.height));
      const w = Math.max(16, Math.round(img.width * ratio));
      const h = Math.max(16, Math.round(img.height * ratio));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas unavailable'));
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      resolve(canvas.toDataURL('image/png'));
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Invalid image file'));
    };
    img.src = objectUrl;
  });
}

export function AdminSettingsTab({
  lang,
  onToast,
  onConfigUpdated,
  onConfigPreview,
  wallpaperPalette,
  extractState,
  liveTokens,
  resolvedBgUrl,
}: AdminSettingsTabProps) {
  const [settings, setSettings] = useState<SiteSettings>(DEFAULT_SITE_SETTINGS);
  const [stats, setStats] = useState<DbStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [cleaning, setCleaning] = useState(false);
  const [dirty, setDirty] = useState(false);
  const initializedRef = useRef(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getAdminSettings();
      const merged: SiteSettings = {
        ...DEFAULT_SITE_SETTINGS,
        ...res.settings,
        visual: { ...DEFAULT_VISUAL_SETTINGS, ...(res.settings.visual || {}) },
      };
      setSettings(merged);
      setStats(res.stats);
      setDirty(false);
      initializedRef.current = true;
    } catch (e) {
      onToast(e instanceof Error ? e.message : 'Failed to load settings');
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void load();
    return () => {
      onConfigPreview(null);
    };
  }, [load, onConfigPreview]);

  // Helper to update settings and immediately live-preview visuals across the entire app
  const updateDraft = useCallback(
    (updater: (prev: SiteSettings) => SiteSettings) => {
      setSettings((prev) => {
        const next = updater(prev);
        if (initializedRef.current) {
          setDirty(true);
          onConfigPreview(next);
        }
        return next;
      });
    },
    [onConfigPreview]
  );

  const updateVisual = useCallback(
    (patch: Partial<VisualSettings>) => {
      updateDraft((prev) => ({
        ...prev,
        visual: { ...prev.visual, ...patch },
      }));
    },
    [updateDraft]
  );

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await api.updateAdminSettings(settings);
      const merged: SiteSettings = {
        ...DEFAULT_SITE_SETTINGS,
        ...res.settings,
        visual: { ...DEFAULT_VISUAL_SETTINGS, ...(res.settings.visual || {}) },
      };
      setSettings(merged);
      setStats(res.stats);
      setDirty(false);
      onConfigUpdated(merged);
      onToast(t(lang, 'savedSuccess'));
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save settings');
    } finally {
      setSaving(false);
    }
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await resizeImageToDataUrl(file);
      updateDraft((s) => ({ ...s, logo_url: dataUrl }));
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Upload failed');
    }
  };

  const addNavLink = () => {
    const next: NavLinkItem = {
      id: crypto.randomUUID(),
      label: '',
      url: 'https://',
      newTab: true,
    };
    updateDraft((s) => ({ ...s, nav_links: [...s.nav_links, next] }));
  };

  const updateNavLink = (idx: number, patch: Partial<NavLinkItem>) => {
    updateDraft((s) => ({
      ...s,
      nav_links: s.nav_links.map((item, i) => (i === idx ? { ...item, ...patch } : item)),
    }));
  };

  const moveNavLink = (idx: number, dir: -1 | 1) => {
    updateDraft((s) => {
      const target = idx + dir;
      if (target < 0 || target >= s.nav_links.length) return s;
      const copy = [...s.nav_links];
      const [moved] = copy.splice(idx, 1);
      copy.splice(target, 0, moved);
      return { ...s, nav_links: copy };
    });
  };

  const removeNavLink = (idx: number) => {
    updateDraft((s) => ({
      ...s,
      nav_links: s.nav_links.filter((_, i) => i !== idx),
    }));
  };

  const handleCleanupNow = async () => {
    setCleaning(true);
    try {
      const res = await api.runCleanupNow();
      setStats(res.stats);
      onToast(t(lang, 'cleanupDone', { probes: res.probeDeleted, metrics: res.metricsDeleted }));
    } catch (e) {
      onToast(e instanceof Error ? e.message : 'Cleanup failed');
    } finally {
      setCleaning(false);
    }
  };

  if (loading) {
    return (
      <div className="md-panel" style={{ padding: 36, textAlign: 'center', color: 'var(--md-sys-color-on-surface-variant)' }}>
        Loading...
      </div>
    );
  }

  const v = settings.visual;
  const hasBg = Boolean(settings.background_url.trim());

  const variantOptions: Array<{ value: ColorSchemeVariant; label: string }> = [
    { value: 'expressive', label: t(lang, 'variantExpressive') },
    { value: 'tonal_spot', label: t(lang, 'variantTonalSpot') },
    { value: 'vibrant', label: t(lang, 'variantVibrant') },
    { value: 'fidelity', label: t(lang, 'variantFidelity') },
    { value: 'neutral', label: t(lang, 'variantNeutral') },
  ];

  const contrastOptions: Array<{ value: ContrastLevel; label: string }> = [
    { value: 'standard', label: t(lang, 'contrastStandard') },
    { value: 'medium', label: t(lang, 'contrastMedium') },
    { value: 'high', label: t(lang, 'contrastHigh') },
  ];

  return (
    <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {dirty ? (
        <div
          className="pp-announcement pp-announcement--info"
          style={{ marginBottom: 0, alignItems: 'center' }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 13.5, fontWeight: 500 }}>
            <Sparkles size={17} />
            <span>{t(lang, 'unsavedVisualPreview')}</span>
          </div>
          <button type="submit" className="md-btn md-btn--filled md-btn--sm" onPointerDown={triggerMdRipple} disabled={saving}>
            <Save size={14} />
            <span>{t(lang, 'save')}</span>
          </button>
        </div>
      ) : null}

      {/* =====================================================================
          SECTION 1: MATERIAL DESIGN 3 VISUAL & DYNAMIC COLOR STUDIO
          ===================================================================== */}
      <section className="md-panel" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span
              style={{
                width: 42,
                height: 42,
                borderRadius: 14,
                background: 'var(--md-sys-color-primary-container)',
                color: 'var(--md-sys-color-on-primary-container)',
                display: 'grid',
                placeItems: 'center',
                flexShrink: 0,
              }}
            >
              <Palette size={20} />
            </span>
            <div>
              <h3 style={{ margin: 0, fontSize: 17 }}>{t(lang, 'settingsVisualTitle')}</h3>
              <p className="md-help" style={{ margin: '3px 0 0' }}>
                {t(lang, 'settingsVisualDesc')}
              </p>
            </div>
          </div>

          <button
            type="button"
            className="md-btn md-btn--outlined md-btn--sm"
            onPointerDown={triggerMdRipple}
            onClick={() => updateVisual({ ...DEFAULT_VISUAL_SETTINGS })}
          >
            <RotateCcw size={13} />
            <span>{t(lang, 'resetVisualDefaults')}</span>
          </button>
        </div>

        {/* Custom Background Image URL + Extracted Material You Swatches */}
        <div className="md-field">
          <label className="md-label">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <ImageIcon size={14} /> {t(lang, 'bgUrlLabel')}
            </span>
          </label>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input
              className="md-input mono"
              style={{ flex: '1 1 200px', minWidth: 0 }}
              type="text"
              value={settings.background_url}
              onChange={(e) => updateDraft((s) => ({ ...s, background_url: e.target.value }))}
              placeholder={t(lang, 'bgUrlPlaceholder')}
            />
            {hasBg ? (
              <button
                type="button"
                className="md-btn md-btn--outlined md-btn--sm"
                style={{ height: 44 }}
                onPointerDown={triggerMdRipple}
                onClick={() => updateDraft((s) => ({ ...s, background_url: '' }))}
              >
                {t(lang, 'clearBg')}
              </button>
            ) : null}
          </div>
          <span className="md-help">{t(lang, 'bgUrlHint')}</span>

          {hasBg ? (
            <div
              style={{
                marginTop: 8,
                borderRadius: 'var(--md-shape-lg)',
                overflow: 'hidden',
                border: '1px solid color-mix(in srgb, var(--md-sys-color-outline-variant) 70%, transparent)',
                background: 'var(--md-sys-color-surface-container)',
              }}
            >
              <div
                style={{
                  height: 112,
                  backgroundImage: `url("${(resolvedBgUrl || settings.background_url).replace(/"/g, '%22')}")`,
                  backgroundSize: 'cover',
                  backgroundPosition: v.bg_position,
                  filter: `blur(${Math.min(12, v.bg_blur_px * 0.4)}px) brightness(${v.bg_brightness}%) saturate(${v.bg_saturation}%)`,
                }}
              />
              <div style={{ padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div className="md-label">
                  <span>{t(lang, 'extractedSwatchesLabel')}</span>
                  <span className="mono" style={{ fontSize: 11, opacity: 0.78 }}>
                    {extractState === 'loading'
                      ? t(lang, 'extractingColors')
                      : extractState === 'error'
                        ? t(lang, 'extractFailedHint')
                        : wallpaperPalette
                          ? `Primary ${wallpaperPalette.primarySeed.toUpperCase()}`
                          : ''}
                  </span>
                </div>
                {wallpaperPalette && wallpaperPalette.swatches.length > 0 ? (
                  <div className="md-swatch-row">
                    {wallpaperPalette.swatches.map((hex, i) => {
                      const active =
                        (i === 0 && v.dynamic_color_enabled) ||
                        (!v.dynamic_color_enabled && v.seed_color.toLowerCase() === hex.toLowerCase());
                      return (
                        <button
                          key={hex}
                          type="button"
                          className={`md-swatch-btn ${active ? 'md-swatch-btn--active' : ''}`}
                          style={{ background: hex }}
                          title={hex.toUpperCase()}
                          onClick={() => {
                            if (i === 0) {
                              updateVisual({ dynamic_color_enabled: true, seed_color: hex.toUpperCase() });
                            } else {
                              updateVisual({ dynamic_color_enabled: false, seed_color: hex.toUpperCase() });
                            }
                          }}
                        >
                          {active ? <Check size={16} color="#FFFFFF" strokeWidth={2.8} /> : null}
                        </button>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>

        {/* Material You Dynamic Color Engine Controls */}
        <label className="md-switch">
          <input
            type="checkbox"
            checked={v.dynamic_color_enabled}
            onChange={(e) => updateVisual({ dynamic_color_enabled: e.target.checked })}
          />
          <span className="md-switch-track">
            <span className="md-switch-thumb" />
          </span>
          <div>
            <div style={{ fontWeight: 600, fontSize: 14 }}>{t(lang, 'dynamicColorEnabled')}</div>
            <div className="md-help">{t(lang, 'dynamicColorHint')}</div>
          </div>
        </label>

        {v.dynamic_color_enabled ? (
          <div className="md-field">
            <label className="md-label">{t(lang, 'dynamicColorModeLabel')}</label>
            <MdSegmentedControl<DynamicColorMode>
              options={[
                { value: 'client', label: t(lang, 'dynamicColorModeClient') },
                { value: 'server', label: t(lang, 'dynamicColorModeServer') },
              ]}
              value={v.dynamic_color_mode || 'client'}
              onChange={(val) => updateVisual({ dynamic_color_mode: val })}
            />
            <span className="md-help">{t(lang, 'dynamicColorModeHint')}</span>
          </div>
        ) : null}

        <div className="pp-form-grid">
          <MdSlider
            label={t(lang, 'colorStrengthLabel')}
            value={v.color_strength}
            min={0}
            max={100}
            unit="%"
            hint={t(lang, 'colorStrengthHint')}
            onChange={(val) => updateVisual({ color_strength: val })}
          />

          <div className="md-field">
            <label className="md-label">
              <span>{t(lang, 'seedColorLabel')}</span>
              <span className="md-slider-val">{v.seed_color.toUpperCase()}</span>
            </label>
            <div className="md-swatch-row">
              {PRESET_SEED_COLORS.map((hex) => {
                const active = v.seed_color.toUpperCase() === hex.toUpperCase();
                return (
                  <button
                    key={hex}
                    type="button"
                    className={`md-swatch-btn ${active ? 'md-swatch-btn--active' : ''}`}
                    style={{ width: 34, height: 34, background: hex }}
                    onClick={() => updateVisual({ seed_color: hex, dynamic_color_enabled: hasBg ? false : v.dynamic_color_enabled })}
                    title={hex}
                  >
                    {active ? <Check size={14} color="#FFFFFF" strokeWidth={2.8} /> : null}
                  </button>
                );
              })}
              <input
                type="color"
                value={v.seed_color}
                onChange={(e) =>
                  updateVisual({
                    seed_color: e.target.value.toUpperCase(),
                    dynamic_color_enabled: hasBg ? false : v.dynamic_color_enabled,
                  })
                }
                aria-label="Custom seed color"
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: '50%',
                  border: '2px solid var(--md-sys-color-outline-variant)',
                  background: 'transparent',
                  padding: 2,
                  cursor: 'pointer',
                }}
              />
            </div>
          </div>
        </div>

        <div className="pp-form-grid">
          <div className="md-field">
            <label className="md-label">{t(lang, 'colorSchemeVariantLabel')}</label>
            <MdSegmentedControl
              options={variantOptions}
              value={v.color_scheme_variant}
              onChange={(val) => updateVisual({ color_scheme_variant: val })}
            />
          </div>

          <div className="md-field">
            <label className="md-label">{t(lang, 'contrastLevelLabel')}</label>
            <MdSegmentedControl
              options={contrastOptions}
              value={v.contrast_level}
              onChange={(val) => updateVisual({ contrast_level: val })}
            />
          </div>
        </div>

        {/* Live HCT Palette Preview Strip */}
        <div className="md-field">
          <span className="md-label">{t(lang, 'palettePreviewLabel')}</span>
          <div className="md-palette-strip">
            <div
              className="md-palette-chip"
              style={{ background: liveTokens.primary, color: liveTokens.onPrimary }}
            >
              <span>Primary</span>
              <span className="mono" style={{ opacity: 0.85, fontSize: 10.5 }}>{liveTokens.primary}</span>
            </div>
            <div
              className="md-palette-chip"
              style={{ background: liveTokens.secondaryContainer, color: liveTokens.onSecondaryContainer }}
            >
              <span>Secondary</span>
              <span className="mono" style={{ opacity: 0.85, fontSize: 10.5 }}>{liveTokens.secondaryContainer}</span>
            </div>
            <div
              className="md-palette-chip"
              style={{ background: liveTokens.tertiaryContainer, color: liveTokens.onTertiaryContainer }}
            >
              <span>Tertiary</span>
              <span className="mono" style={{ opacity: 0.85, fontSize: 10.5 }}>{liveTokens.tertiaryContainer}</span>
            </div>
            <div
              className="md-palette-chip"
              style={{
                background: liveTokens.surfaceContainerHigh,
                color: liveTokens.onSurface,
                border: '1px solid var(--md-sys-color-outline-variant)',
              }}
            >
              <span>Surface High</span>
              <span className="mono" style={{ opacity: 0.85, fontSize: 10.5 }}>{liveTokens.surfaceContainerHigh}</span>
            </div>
          </div>
        </div>

        {/* Divider: Background Image Parameters */}
        <div style={{ height: 1, background: 'color-mix(in srgb, var(--md-sys-color-outline-variant) 55%, transparent)' }} />
        <h4 style={{ margin: 0, fontSize: 14.5, display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          <ImageIcon size={15} /> {t(lang, 'bgControlsTitle')}
        </h4>

        <div className="pp-form-grid">
          <MdSlider
            label={t(lang, 'bgBlurLabel')}
            value={v.bg_blur_px}
            min={0}
            max={40}
            unit="px"
            onChange={(val) => updateVisual({ bg_blur_px: val })}
          />
          <MdSlider
            label={t(lang, 'bgScrimLabel')}
            value={v.bg_scrim_opacity}
            min={0}
            max={92}
            unit="%"
            onChange={(val) => updateVisual({ bg_scrim_opacity: val })}
          />
          <MdSlider
            label={t(lang, 'bgBrightnessLabel')}
            value={v.bg_brightness}
            min={30}
            max={140}
            unit="%"
            onChange={(val) => updateVisual({ bg_brightness: val })}
          />
          <MdSlider
            label={t(lang, 'bgSaturationLabel')}
            value={v.bg_saturation}
            min={0}
            max={200}
            unit="%"
            onChange={(val) => updateVisual({ bg_saturation: val })}
          />
        </div>

        <div className="pp-form-grid" style={{ alignItems: 'center' }}>
          <div className="md-field">
            <label className="md-label">{t(lang, 'bgPositionLabel')}</label>
            <select
              className="md-select"
              value={v.bg_position}
              onChange={(e) => updateVisual({ bg_position: e.target.value as BgPosition })}
            >
              <option value="center">{t(lang, 'bgPosCenter')}</option>
              <option value="top">{t(lang, 'bgPosTop')}</option>
              <option value="bottom">{t(lang, 'bgPosBottom')}</option>
              <option value="left">{t(lang, 'bgPosLeft')}</option>
              <option value="right">{t(lang, 'bgPosRight')}</option>
            </select>
          </div>

          <label className="md-switch" style={{ marginTop: 18 }}>
            <input
              type="checkbox"
              checked={v.bg_parallax}
              onChange={(e) => updateVisual({ bg_parallax: e.target.checked })}
            />
            <span className="md-switch-track">
              <span className="md-switch-thumb" />
            </span>
            <span style={{ fontWeight: 600, fontSize: 13.5 }}>{t(lang, 'bgParallaxLabel')}</span>
          </label>
        </div>

        {/* Divider: Material Surface & Elegant Typography */}
        <div style={{ height: 1, background: 'color-mix(in srgb, var(--md-sys-color-outline-variant) 55%, transparent)' }} />
        <h4 style={{ margin: 0, fontSize: 14.5, display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          <Type size={15} /> {t(lang, 'surfaceControlsTitle')}
        </h4>

        <div className="pp-form-grid">
          <MdSlider
            label={t(lang, 'cardOpacityLabel')}
            value={v.card_opacity}
            min={40}
            max={100}
            unit="%"
            onChange={(val) => updateVisual({ card_opacity: val })}
          />
          <MdSlider
            label={t(lang, 'cardBlurLabel')}
            value={v.card_blur_px}
            min={0}
            max={36}
            unit="px"
            onChange={(val) => updateVisual({ card_blur_px: val })}
          />
          <MdSlider
            label={t(lang, 'cardRadiusLabel')}
            value={v.card_radius_scale}
            min={60}
            max={140}
            unit="%"
            onChange={(val) => updateVisual({ card_radius_scale: val })}
          />
          <MdSlider
            label={t(lang, 'elevationIntensityLabel')}
            value={v.elevation_intensity}
            min={0}
            max={150}
            unit="%"
            onChange={(val) => updateVisual({ elevation_intensity: val })}
          />
        </div>

        <div className="md-field">
          <label className="md-label">{t(lang, 'fontPresetLabel')}</label>
          <select
            className="md-select"
            value={v.font_preset}
            onChange={(e) => updateVisual({ font_preset: e.target.value as FontPreset })}
          >
            <option value="m3_expressive">{t(lang, 'fontM3Expressive')}</option>
            <option value="roboto_flex">{t(lang, 'fontRobotoFlex')}</option>
            <option value="geometric_clean">{t(lang, 'fontGeometricClean')}</option>
            <option value="system_native">{t(lang, 'fontSystemNative')}</option>
          </select>
        </div>

        {/* Divider: Interruptible Spring Motion & Max FPS Limiter */}
        <div style={{ height: 1, background: 'color-mix(in srgb, var(--md-sys-color-outline-variant) 55%, transparent)' }} />
        <h4 style={{ margin: 0, fontSize: 14.5, display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          <Gauge size={15} /> {t(lang, 'motionControlsTitle')}
        </h4>

        <div className="pp-form-grid">
          <label className="md-switch">
            <input
              type="checkbox"
              checked={v.motion_enabled}
              onChange={(e) => updateVisual({ motion_enabled: e.target.checked })}
            />
            <span className="md-switch-track">
              <span className="md-switch-thumb" />
            </span>
            <span style={{ fontWeight: 600, fontSize: 13.5 }}>{t(lang, 'motionEnabledLabel')}</span>
          </label>

          <label className="md-switch">
            <input
              type="checkbox"
              checked={v.card_tilt_enabled}
              onChange={(e) => updateVisual({ card_tilt_enabled: e.target.checked })}
            />
            <span className="md-switch-track">
              <span className="md-switch-thumb" />
            </span>
            <span style={{ fontWeight: 600, fontSize: 13.5 }}>{t(lang, 'cardTiltLabel')}</span>
          </label>

          <label className="md-switch">
            <input
              type="checkbox"
              checked={v.ripple_enabled}
              onChange={(e) => updateVisual({ ripple_enabled: e.target.checked })}
            />
            <span className="md-switch-track">
              <span className="md-switch-thumb" />
            </span>
            <span style={{ fontWeight: 600, fontSize: 13.5 }}>{t(lang, 'rippleEnabledLabel')}</span>
          </label>

          <label className="md-switch">
            <input
              type="checkbox"
              checked={v.show_fps_monitor}
              onChange={(e) => updateVisual({ show_fps_monitor: e.target.checked })}
            />
            <span className="md-switch-track">
              <span className="md-switch-thumb" />
            </span>
            <span style={{ fontWeight: 600, fontSize: 13.5 }}>{t(lang, 'showFpsMonitorLabel')}</span>
          </label>
        </div>

        <div className="pp-form-grid">
          <MdSlider
            label={t(lang, 'motionIntensityLabel')}
            value={v.motion_intensity}
            min={0}
            max={150}
            unit="%"
            onChange={(val) => updateVisual({ motion_intensity: val })}
          />

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <MdSlider
              label={t(lang, 'maxFpsLabel')}
              value={v.max_fps}
              min={0}
              max={144}
              step={1}
              displayValue={v.max_fps <= 0 ? t(lang, 'maxFpsUnlimited') : `${v.max_fps} FPS`}
              hint={t(lang, 'maxFpsHint')}
              onChange={(val) => updateVisual({ max_fps: val > 0 && val < 15 ? 15 : val })}
            />
            <div className="md-chip-group">
              {FPS_PRESETS.map((fps) => (
                <button
                  key={fps}
                  type="button"
                  className={`md-chip mono ${v.max_fps === fps ? 'md-chip--active' : ''}`}
                  style={{ height: 30, padding: '0 11px', fontSize: 11.5 }}
                  onPointerDown={triggerMdRipple}
                  onClick={() => updateVisual({ max_fps: fps })}
                >
                  {fps === 0 ? t(lang, 'maxFpsUnlimited') : `${fps}`}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* =====================================================================
          SECTION 2: BRANDING & NAVIGATION BAR
          ===================================================================== */}
      <section className="md-panel" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <h3 style={{ margin: 0, fontSize: 17 }}>{t(lang, 'settingsBranding')}</h3>

        <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
          <BrandLogo logoUrl={settings.logo_url} name={settings.site_name} size={48} />
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 700, fontSize: 16 }}>{settings.site_name || 'PulseProbe'}</div>
            <div className="md-help">{t(lang, 'logoSyncHint')}</div>
          </div>
        </div>

        <div className="pp-form-grid">
          <div className="md-field">
            <label className="md-label">{t(lang, 'siteNameLabel')}</label>
            <input
              className="md-input"
              value={settings.site_name}
              onChange={(e) => updateDraft((s) => ({ ...s, site_name: e.target.value }))}
              placeholder="PulseProbe"
            />
          </div>

          <div className="md-field">
            <label className="md-label">{t(lang, 'logoUrlLabel')}</label>
            <input
              className="md-input mono"
              value={settings.logo_url}
              onChange={(e) => updateDraft((s) => ({ ...s, logo_url: e.target.value }))}
              placeholder={t(lang, 'logoUrlPlaceholder')}
            />
            <div style={{ display: 'flex', gap: 8, marginTop: 4, flexWrap: 'wrap' }}>
              <label className="md-btn md-btn--tonal md-btn--sm" style={{ cursor: 'pointer' }}>
                <Upload size={13} />
                <span>{t(lang, 'uploadLogo')}</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/svg+xml,image/x-icon"
                  style={{ display: 'none' }}
                  onChange={handleLogoUpload}
                />
              </label>
              {settings.logo_url ? (
                <button
                  type="button"
                  className="md-btn md-btn--outlined md-btn--sm"
                  onPointerDown={triggerMdRipple}
                  onClick={() => updateDraft((s) => ({ ...s, logo_url: '' }))}
                >
                  {t(lang, 'clearLogo')}
                </button>
              ) : null}
            </div>
          </div>
        </div>

        {/* Custom Navbar Links */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span className="md-label">{t(lang, 'navLinksTitle')}</span>
            <button type="button" className="md-btn md-btn--outlined md-btn--sm" onPointerDown={triggerMdRipple} onClick={addNavLink}>
              <Plus size={13} /> {t(lang, 'addNavLink')}
            </button>
          </div>

          {settings.nav_links.map((link, idx) => (
            <div key={link.id} className="pp-navlink-editor-row">
              <input
                className="md-input"
                placeholder={t(lang, 'navLinkLabel')}
                value={link.label}
                onChange={(e) => updateNavLink(idx, { label: e.target.value })}
              />
              <input
                className="md-input mono"
                placeholder={t(lang, 'navLinkUrl')}
                value={link.url}
                onChange={(e) => updateNavLink(idx, { url: e.target.value })}
              />
              <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                <label
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, marginRight: 4, cursor: 'pointer' }}
                >
                  <input
                    type="checkbox"
                    checked={link.newTab}
                    onChange={(e) => updateNavLink(idx, { newTab: e.target.checked })}
                  />
                  <span>{t(lang, 'navLinkNewTab')}</span>
                </label>
                <button
                  type="button"
                  className="md-icon-btn"
                  style={{ width: 32, height: 32 }}
                  onClick={() => moveNavLink(idx, -1)}
                  disabled={idx === 0}
                >
                  <ArrowUp size={13} />
                </button>
                <button
                  type="button"
                  className="md-icon-btn"
                  style={{ width: 32, height: 32 }}
                  onClick={() => moveNavLink(idx, 1)}
                  disabled={idx === settings.nav_links.length - 1}
                >
                  <ArrowDown size={13} />
                </button>
                <button
                  type="button"
                  className="md-icon-btn"
                  style={{ width: 32, height: 32, color: 'var(--pp-down)' }}
                  onClick={() => removeNavLink(idx)}
                >
                  <Trash2 size={13} />
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* =====================================================================
          SECTION 3: HOMEPAGE MAX TIME WINDOW & ANNOUNCEMENT
          ===================================================================== */}
      <section className="md-panel" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <h3 style={{ margin: 0, fontSize: 17 }}>{t(lang, 'settingsHomepage')}</h3>

        <div className="pp-form-grid">
          <div className="md-field">
            <label className="md-label">{t(lang, 'maxWindowLabel')}</label>
            <input
              type="number"
              min={1}
              max={8760}
              className="md-input mono"
              value={settings.homepage_max_window_hours}
              onChange={(e) =>
                updateDraft((s) => ({ ...s, homepage_max_window_hours: Math.max(1, Number(e.target.value) || 24) }))
              }
            />
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
              {[6, 24, 72, 168, 720].map((h) => (
                <button
                  key={h}
                  type="button"
                  className={`md-btn md-btn--sm ${
                    settings.homepage_max_window_hours === h ? 'md-btn--tonal' : 'md-btn--outlined'
                  }`}
                  onPointerDown={triggerMdRipple}
                  onClick={() => updateDraft((s) => ({ ...s, homepage_max_window_hours: h }))}
                >
                  {h < 24 ? `${h}h` : `${h / 24}d`}
                </button>
              ))}
            </div>
            <span className="md-help">{t(lang, 'maxWindowHint')}</span>
          </div>

          <div className="md-field">
            <label className="md-label">{t(lang, 'refreshIntervalLabel')}</label>
            <input
              type="number"
              min={10}
              max={3600}
              className="md-input mono"
              value={settings.refresh_interval_sec}
              onChange={(e) =>
                updateDraft((s) => ({ ...s, refresh_interval_sec: Math.max(10, Number(e.target.value) || 30) }))
              }
            />
          </div>
        </div>

        <label className="md-switch">
          <input
            type="checkbox"
            checked={settings.announcement.enabled}
            onChange={(e) =>
              updateDraft((s) => ({
                ...s,
                announcement: { ...s.announcement, enabled: e.target.checked },
              }))
            }
          />
          <span className="md-switch-track">
            <span className="md-switch-thumb" />
          </span>
          <span style={{ fontWeight: 600 }}>{t(lang, 'announcementEnabled')}</span>
        </label>

        {settings.announcement.enabled ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="pp-form-grid">
              <div className="md-field">
                <label className="md-label">{t(lang, 'announcementTitle')}</label>
                <input
                  className="md-input"
                  value={settings.announcement.title}
                  onChange={(e) =>
                    updateDraft((s) => ({
                      ...s,
                      announcement: { ...s.announcement, title: e.target.value },
                    }))
                  }
                />
              </div>
              <div className="md-field">
                <label className="md-label">{t(lang, 'announcementLevel')}</label>
                <select
                  className="md-select"
                  value={settings.announcement.level}
                  onChange={(e) =>
                    updateDraft((s) => ({
                      ...s,
                      announcement: { ...s.announcement, level: e.target.value as AnnouncementLevel },
                    }))
                  }
                >
                  <option value="info">{t(lang, 'levelInfo')}</option>
                  <option value="warning">{t(lang, 'levelWarning')}</option>
                  <option value="maintenance">{t(lang, 'levelMaintenance')}</option>
                </select>
              </div>
            </div>

            <div className="md-field">
              <label className="md-label">{t(lang, 'announcementContent')}</label>
              <textarea
                className="md-textarea"
                value={settings.announcement.content}
                onChange={(e) =>
                  updateDraft((s) => ({
                    ...s,
                    announcement: { ...s.announcement, content: e.target.value },
                  }))
                }
              />
            </div>

            <label className="md-switch">
              <input
                type="checkbox"
                checked={settings.announcement.dismissible}
                onChange={(e) =>
                  updateDraft((s) => ({
                    ...s,
                    announcement: { ...s.announcement, dismissible: e.target.checked },
                  }))
                }
              />
              <span className="md-switch-track">
                <span className="md-switch-thumb" />
              </span>
              <span style={{ fontSize: 13 }}>{t(lang, 'announcementDismissible')}</span>
            </label>
          </div>
        ) : null}
      </section>

      {/* =====================================================================
          SECTION 4: D1 DATA RETENTION & STATS
          ===================================================================== */}
      <section className="md-panel" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <h3 style={{ margin: 0, fontSize: 17 }}>{t(lang, 'settingsRetention')}</h3>
          <button
            type="button"
            className="md-btn md-btn--outlined md-btn--sm"
            onPointerDown={triggerMdRipple}
            onClick={handleCleanupNow}
            disabled={cleaning}
          >
            {t(lang, 'runCleanupNow')}
          </button>
        </div>

        <div className="md-field">
          <label className="md-label">{t(lang, 'retentionCustomHours')}</label>
          <input
            type="number"
            min={0}
            max={87600}
            className="md-input mono"
            style={{ maxWidth: 260 }}
            value={settings.data_retention_hours}
            onChange={(e) =>
              updateDraft((s) => ({ ...s, data_retention_hours: Math.max(0, Number(e.target.value) || 0) }))
            }
          />
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
            {[
              { h: 0, label: t(lang, 'retentionForever') },
              { h: 24, label: '24h' },
              { h: 168, label: '7d' },
              { h: 720, label: '30d' },
              { h: 2160, label: '90d' },
              { h: 8760, label: '365d' },
            ].map((p) => (
              <button
                key={p.h}
                type="button"
                className={`md-btn md-btn--sm ${
                  settings.data_retention_hours === p.h ? 'md-btn--tonal' : 'md-btn--outlined'
                }`}
                onPointerDown={triggerMdRipple}
                onClick={() => updateDraft((s) => ({ ...s, data_retention_hours: p.h }))}
              >
                {p.label}
              </button>
            ))}
          </div>
          <span className="md-help">{t(lang, 'retentionHint')}</span>
        </div>

        {stats ? (
          <div>
            <div className="md-label" style={{ marginBottom: 10 }}>
              {t(lang, 'dbStatsTitle')}
            </div>
            <div className="pp-kpi-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
              <div className="pp-kpi-tile">
                <span className="pp-kpi-label">{t(lang, 'statActiveTargets')}</span>
                <span className="pp-kpi-value mono">{stats.active_targets}</span>
              </div>
              <div className="pp-kpi-tile">
                <span className="pp-kpi-label">{t(lang, 'statDeletedTargets')}</span>
                <span className="pp-kpi-value mono">{stats.deleted_targets}</span>
              </div>
              <div className="pp-kpi-tile">
                <span className="pp-kpi-label">{t(lang, 'statProbeRows')}</span>
                <span className="pp-kpi-value mono">{stats.probe_records.toLocaleString()}</span>
              </div>
              <div className="pp-kpi-tile">
                <span className="pp-kpi-label">{t(lang, 'statMetricRows')}</span>
                <span className="pp-kpi-value mono">{stats.server_metrics.toLocaleString()}</span>
              </div>
            </div>
          </div>
        ) : null}
      </section>

      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <button type="submit" className="md-btn md-btn--filled" onPointerDown={triggerMdRipple} disabled={saving}>
          <Save size={16} />
          <span>{t(lang, 'save')}</span>
        </button>
      </div>
    </form>
  );
}
