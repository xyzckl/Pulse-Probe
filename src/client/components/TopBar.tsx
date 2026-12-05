import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  ExternalLink,
  Languages,
  Menu,
  Monitor,
  Moon,
  RefreshCw,
  Shield,
  Sun,
  X,
} from 'lucide-react';
import type { Lang } from '@client/i18n';
import { t } from '@client/i18n';
import { M3_SPRINGS, SpringGroup } from '@client/lib/motionEngine';
import type { SiteSettings } from '@shared/types';
import { BrandLogo, triggerMdRipple } from './PulsePrimitives';

export type ThemeMode = 'auto' | 'light' | 'dark';

interface TopBarProps {
  config: Omit<SiteSettings, 'data_retention_hours'>;
  lang: Lang;
  onToggleLang: () => void;
  themeMode: ThemeMode;
  onCycleTheme: () => void;
  route: 'home' | 'admin';
  onNavigate: (next: 'home' | 'admin') => void;
  sweepTick: number;
  onManualRefresh?: () => void;
  refreshing?: boolean;
}

export function TopBar({
  config,
  lang,
  onToggleLang,
  themeMode,
  onCycleTheme,
  route,
  onNavigate,
  sweepTick,
  onManualRefresh,
  refreshing,
}: TopBarProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  const drawerShellRef = useRef<HTMLDivElement | null>(null);
  const drawerInnerRef = useRef<HTMLDivElement | null>(null);
  const springRef = useRef<SpringGroup<'height' | 'opacity' | 'y'> | null>(null);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Auto-collapse mobile drawer if screen widens beyond portrait breakpoint
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 680px)');
    const onChange = () => {
      if (!mq.matches) setDrawerOpen(false);
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Interruptible M3 Spring height & opacity animation — pushes down all content below smoothly!
  useEffect(() => {
    const group = new SpringGroup(
      { height: 0, opacity: 0, y: -10 },
      M3_SPRINGS.defaultSpatial,
      (v) => {
        const shell = drawerShellRef.current;
        const inner = drawerInnerRef.current;
        if (!shell) return;
        const h = Math.max(0, v.height);
        shell.style.height = `${h.toFixed(2)}px`;
        shell.style.opacity = Math.max(0, Math.min(1, v.opacity)).toFixed(3);
        shell.style.visibility = h < 0.4 && v.opacity < 0.02 ? 'hidden' : 'visible';
        if (inner) {
          inner.style.transform = `translate3d(0, ${v.y.toFixed(2)}px, 0)`;
        }
      },
      {
        opacity: M3_SPRINGS.fastEffects,
      }
    );
    group.setImmediate({ height: 0, opacity: 0, y: -10 });
    springRef.current = group;
    return () => {
      group.destroy();
      springRef.current = null;
    };
  }, []);

  useEffect(() => {
    const group = springRef.current;
    const inner = drawerInnerRef.current;
    if (!group) return;
    if (drawerOpen) {
      const targetH = inner ? inner.offsetHeight : 0;
      group.to({ height: targetH, opacity: 1, y: 0 }, M3_SPRINGS.defaultSpatial);
    } else {
      group.to({ height: 0, opacity: 0, y: -10 }, M3_SPRINGS.fastSpatial);
    }
  }, [drawerOpen, config.nav_links.length, lang, route]);

  // Keep open drawer height synchronized if links wrap or viewport resizes
  useEffect(() => {
    const inner = drawerInnerRef.current;
    if (!inner || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      if (drawerOpen && springRef.current) {
        springRef.current.to({ height: inner.offsetHeight }, M3_SPRINGS.defaultSpatial);
      }
    });
    ro.observe(inner);
    return () => ro.disconnect();
  }, [drawerOpen]);

  const ThemeIcon = themeMode === 'dark' ? Moon : themeMode === 'light' ? Sun : Monitor;
  const themeLabel =
    themeMode === 'dark'
      ? t(lang, 'themeDark')
      : themeMode === 'light'
        ? t(lang, 'themeLight')
        : t(lang, 'themeAuto');

  return (
    <div className="pp-header-shell" data-scrolled={scrolled || drawerOpen ? '1' : '0'}>
      <header className="pp-topbar">
        <div className="pp-topbar-inner">
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, minWidth: 0, flex: '1 1 auto' }}>
            <a
              href="/"
              className="pp-brand"
              onPointerDown={triggerMdRipple}
              onClick={(e) => {
                e.preventDefault();
                onNavigate('home');
                setDrawerOpen(false);
              }}
            >
              <BrandLogo logoUrl={config.logo_url} name={config.site_name} size={36} />
              <span className="pp-brand-title">{config.site_name}</span>
            </a>

            {config.nav_links.length > 0 ? (
              <nav className="pp-nav-links" aria-label="Custom navigation">
                {config.nav_links.map((link) => (
                  <a
                    key={link.id}
                    href={link.url}
                    target={link.newTab ? '_blank' : undefined}
                    rel={link.newTab ? 'noopener noreferrer' : undefined}
                    className="pp-nav-link"
                    onPointerDown={triggerMdRipple}
                  >
                    <span>{link.label}</span>
                    {link.newTab ? <ExternalLink size={12} /> : null}
                  </a>
                ))}
              </nav>
            ) : null}
          </div>

          <div className="pp-topbar-actions">
            {route === 'home' && onManualRefresh ? (
              <button
                type="button"
                className="md-icon-btn"
                onPointerDown={triggerMdRipple}
                onClick={onManualRefresh}
                title={t(lang, 'refreshNow')}
                aria-label={t(lang, 'refreshNow')}
              >
                <RefreshCw
                  size={17}
                  style={refreshing ? { animation: 'spin 0.8s linear infinite' } : undefined}
                />
              </button>
            ) : null}

            {/* Desktop / Landscape inline controls (collapsed into mobile menu on portrait) */}
            <button
              type="button"
              className="md-icon-btn pp-topbar-desktop-only"
              onPointerDown={triggerMdRipple}
              onClick={onToggleLang}
              title={lang === 'en' ? '切换到中文' : 'Switch to English'}
              aria-label="Toggle language"
              style={{ width: 'auto', padding: '0 13px', gap: 6, fontSize: 12.5, fontWeight: 700 }}
            >
              <Languages size={15} />
              <span>{lang === 'en' ? 'EN' : '中'}</span>
            </button>

            <button
              type="button"
              className="md-icon-btn pp-topbar-desktop-only"
              onPointerDown={triggerMdRipple}
              onClick={onCycleTheme}
              title={themeLabel}
              aria-label={themeLabel}
            >
              <ThemeIcon size={17} />
            </button>

            {route === 'home' ? (
              <button
                type="button"
                className="md-btn md-btn--tonal md-btn--sm pp-topbar-desktop-only"
                onPointerDown={triggerMdRipple}
                onClick={() => {
                  onNavigate('admin');
                  setDrawerOpen(false);
                }}
              >
                <Shield size={14} />
                <span>{t(lang, 'adminPanel')}</span>
              </button>
            ) : (
              <button
                type="button"
                className="md-btn md-btn--tonal md-btn--sm pp-topbar-desktop-only"
                onPointerDown={triggerMdRipple}
                onClick={() => {
                  onNavigate('home');
                  setDrawerOpen(false);
                }}
              >
                <Activity size={14} />
                <span>{t(lang, 'publicStatus')}</span>
              </button>
            )}

            {/* Portrait mobile expandable menu trigger */}
            <button
              type="button"
              className="md-icon-btn pp-mobile-menu-btn"
              data-open={drawerOpen ? '1' : '0'}
              onPointerDown={triggerMdRipple}
              onClick={() => setDrawerOpen((v) => !v)}
              aria-label="Toggle navigation menu"
              aria-expanded={drawerOpen}
            >
              {drawerOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
          </div>
        </div>

        {/* Material Design 3 indeterminate linear refresh indicator */}
        <div
          key={sweepTick}
          className={`pp-sweep-track ${sweepTick > 0 ? 'pp-sweep-track--active' : ''}`}
          aria-hidden="true"
        >
          <div className="pp-sweep-runner" />
        </div>
      </header>

      {/* Portrait Mobile Spring-Animated Push-Down Drawer:
          Lives in normal document flow inside .pp-header-shell so expanding smoothly pushes
          all content below (.pp-main) downward with zero occlusion!
          Row 1: Collapsed controls (Language, Theme, Admin/Status)
          Row 2: Custom Navigation Links */}
      <div
        ref={drawerShellRef}
        className="pp-mobile-drawer-shell"
        data-open={drawerOpen ? '1' : '0'}
        aria-hidden={!drawerOpen}
      >
        <div ref={drawerInnerRef} className="pp-mobile-drawer-inner">
          <div className="pp-drawer-controls">
            <button
              type="button"
              className="md-btn md-btn--outlined md-btn--sm pp-drawer-ctrl-btn"
              onPointerDown={triggerMdRipple}
              onClick={onToggleLang}
            >
              <Languages size={14} />
              <span>{lang === 'en' ? 'EN / 中' : '中 / EN'}</span>
            </button>

            <button
              type="button"
              className="md-btn md-btn--outlined md-btn--sm pp-drawer-ctrl-btn"
              onPointerDown={triggerMdRipple}
              onClick={onCycleTheme}
            >
              <ThemeIcon size={14} />
              <span>{themeLabel}</span>
            </button>

            {route === 'home' ? (
              <button
                type="button"
                className="md-btn md-btn--tonal md-btn--sm pp-drawer-ctrl-btn"
                onPointerDown={triggerMdRipple}
                onClick={() => {
                  onNavigate('admin');
                  setDrawerOpen(false);
                }}
              >
                <Shield size={14} />
                <span>{t(lang, 'adminPanel')}</span>
              </button>
            ) : (
              <button
                type="button"
                className="md-btn md-btn--tonal md-btn--sm pp-drawer-ctrl-btn"
                onPointerDown={triggerMdRipple}
                onClick={() => {
                  onNavigate('home');
                  setDrawerOpen(false);
                }}
              >
                <Activity size={14} />
                <span>{t(lang, 'publicStatus')}</span>
              </button>
            )}
          </div>

          {config.nav_links.length > 0 ? (
            <>
              <div className="pp-drawer-divider" />
              <div className="pp-drawer-links">
                {config.nav_links.map((link) => (
                  <a
                    key={link.id}
                    href={link.url}
                    target={link.newTab ? '_blank' : undefined}
                    rel={link.newTab ? 'noopener noreferrer' : undefined}
                    className="pp-nav-link pp-drawer-link-pill"
                    onPointerDown={triggerMdRipple}
                    onClick={() => setDrawerOpen(false)}
                  >
                    <span>{link.label}</span>
                    {link.newTab ? <ExternalLink size={12} /> : null}
                  </a>
                ))}
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
