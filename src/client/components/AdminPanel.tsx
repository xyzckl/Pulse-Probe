import React, { useCallback, useEffect, useState } from 'react';
import { Activity, Database, Lock, LogOut, Radar, Settings } from 'lucide-react';
import type { Lang } from '@client/i18n';
import { t } from '@client/i18n';
import { api } from '@client/lib/api';
import type { MaterialTokenSet, WallpaperPalette } from '@client/lib/materialColor';
import type { SiteSettings } from '@shared/types';
import { AdminHistoryTab } from './AdminHistoryTab';
import { AdminSettingsTab } from './AdminSettingsTab';
import { AdminTargetsTab } from './AdminTargetsTab';
import { MdSurfaceCard, triggerMdRipple } from './PulsePrimitives';

interface AdminPanelProps {
  lang: Lang;
  onToast: (msg: string) => void;
  onConfigUpdated: (settings: SiteSettings) => void;
  onConfigPreview: (settings: SiteSettings | null) => void;
  onNavigateHome: () => void;
  wallpaperPalette: WallpaperPalette | null;
  extractState: 'idle' | 'loading' | 'ready' | 'error';
  liveTokens: MaterialTokenSet;
  resolvedBgUrl: string;
}

type AdminTab = 'targets' | 'history' | 'settings';

export function AdminPanel({
  lang,
  onToast,
  onConfigUpdated,
  onConfigPreview,
  onNavigateHome,
  wallpaperPalette,
  extractState,
  liveTokens,
  resolvedBgUrl,
}: AdminPanelProps) {
  const [authState, setAuthState] = useState<'loading' | 'unauthenticated' | 'authenticated'>('loading');
  const [configured, setConfigured] = useState(true);
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [activeTab, setActiveTab] = useState<AdminTab>('targets');

  const checkAuth = useCallback(async () => {
    try {
      const res = await api.getAuthStatus();
      setConfigured(res.configured);
      setAuthState(res.authenticated ? 'authenticated' : 'unauthenticated');
    } catch {
      setAuthState('unauthenticated');
    }
  }, []);

  useEffect(() => {
    void checkAuth();
  }, [checkAuth]);

  const handleSelectTab = (tab: AdminTab) => {
    if (activeTab === 'settings' && tab !== 'settings') {
      onConfigPreview(null);
    }
    setActiveTab(tab);
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setLoginError(null);
    try {
      await api.login(password);
      setPassword('');
      setAuthState('authenticated');
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogout = async () => {
    onConfigPreview(null);
    await api.logout().catch(() => undefined);
    setAuthState('unauthenticated');
  };

  if (authState === 'loading') {
    return (
      <div className="pp-main" style={{ display: 'grid', placeItems: 'center', minHeight: '55vh' }}>
        <div className="md-panel" style={{ padding: 32 }}>Loading...</div>
      </div>
    );
  }

  if (authState !== 'authenticated') {
    return (
      <div className="pp-main" style={{ display: 'grid', placeItems: 'center', minHeight: '64vh' }}>
        <MdSurfaceCard
          interactive={false}
          enterIndex={0}
          style={{ width: '100%', maxWidth: 440, padding: 28 }}
        >
          <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <span
                style={{
                  width: 46,
                  height: 46,
                  borderRadius: 16,
                  background: 'var(--md-sys-color-primary-container)',
                  color: 'var(--md-sys-color-on-primary-container)',
                  display: 'grid',
                  placeItems: 'center',
                  flexShrink: 0,
                }}
              >
                <Lock size={21} />
              </span>
              <div>
                <h2 style={{ margin: 0, fontSize: 19 }}>{t(lang, 'adminLoginTitle')}</h2>
                <p style={{ margin: '3px 0 0', fontSize: 13, color: 'var(--md-sys-color-on-surface-variant)' }}>
                  {t(lang, 'adminLoginDesc')}
                </p>
              </div>
            </div>

            {!configured ? (
              <div className="pp-badge pp-badge--warn" style={{ padding: 12, borderRadius: 'var(--md-shape-md)' }}>
                {t(lang, 'authNotConfigured')}
              </div>
            ) : null}

            <div className="md-field">
              <label className="md-label">{t(lang, 'passwordLabel')}</label>
              <input
                type="password"
                className="md-input"
                required
                autoFocus
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={t(lang, 'passwordPlaceholder')}
              />
            </div>

            {loginError ? (
              <div className="pp-badge pp-badge--down" style={{ padding: '8px 12px' }}>
                {loginError}
              </div>
            ) : null}

            <button
              type="submit"
              className="md-btn md-btn--filled"
              onPointerDown={triggerMdRipple}
              disabled={submitting || !configured}
            >
              {t(lang, 'signIn')}
            </button>
          </form>
        </MdSurfaceCard>
      </div>
    );
  }

  return (
    <div className="pp-main">
      <div className="pp-admin-shell">
        {/* MD3 Navigation Rail (Landscape / Desktop) */}
        <aside className="pp-admin-rail" aria-label="Admin navigation">
          <button
            type="button"
            className={`pp-rail-btn ${activeTab === 'targets' ? 'pp-rail-btn--active' : ''}`}
            onPointerDown={triggerMdRipple}
            onClick={() => handleSelectTab('targets')}
          >
            <Radar size={18} />
            <span>{t(lang, 'tabTargets')}</span>
          </button>
          <button
            type="button"
            className={`pp-rail-btn ${activeTab === 'history' ? 'pp-rail-btn--active' : ''}`}
            onPointerDown={triggerMdRipple}
            onClick={() => handleSelectTab('history')}
          >
            <Database size={18} />
            <span>{t(lang, 'tabHistory')}</span>
          </button>
          <button
            type="button"
            className={`pp-rail-btn ${activeTab === 'settings' ? 'pp-rail-btn--active' : ''}`}
            onPointerDown={triggerMdRipple}
            onClick={() => handleSelectTab('settings')}
          >
            <Settings size={18} />
            <span>{t(lang, 'tabSettings')}</span>
          </button>

          <div
            style={{
              height: 1,
              background: 'color-mix(in srgb, var(--md-sys-color-outline-variant) 55%, transparent)',
              margin: '6px 10px',
            }}
          />

          <button
            type="button"
            className="pp-rail-btn"
            onPointerDown={triggerMdRipple}
            onClick={handleLogout}
            style={{ color: 'var(--pp-down)' }}
          >
            <LogOut size={18} />
            <span>{t(lang, 'signOut')}</span>
          </button>
        </aside>

        {/* Active Admin Workspace */}
        <main style={{ minWidth: 0 }}>
          {activeTab === 'targets' ? <AdminTargetsTab lang={lang} onToast={onToast} /> : null}
          {activeTab === 'history' ? <AdminHistoryTab lang={lang} onToast={onToast} /> : null}
          {activeTab === 'settings' ? (
            <AdminSettingsTab
              lang={lang}
              onToast={onToast}
              onConfigUpdated={onConfigUpdated}
              onConfigPreview={onConfigPreview}
              wallpaperPalette={wallpaperPalette}
              extractState={extractState}
              liveTokens={liveTokens}
              resolvedBgUrl={resolvedBgUrl}
            />
          ) : null}
        </main>
      </div>

      {/* MD3 Bottom Navigation Bar (Portrait Mobile) */}
      <nav className="pp-admin-bottomnav" aria-label="Mobile admin navigation">
        <button
          type="button"
          className={`pp-bottomnav-btn ${activeTab === 'targets' ? 'pp-bottomnav-btn--active' : ''}`}
          onClick={() => handleSelectTab('targets')}
        >
          <span className="pp-bottomnav-pill">
            <Radar size={18} />
          </span>
          <span>{t(lang, 'tabTargets')}</span>
        </button>
        <button
          type="button"
          className={`pp-bottomnav-btn ${activeTab === 'history' ? 'pp-bottomnav-btn--active' : ''}`}
          onClick={() => handleSelectTab('history')}
        >
          <span className="pp-bottomnav-pill">
            <Database size={18} />
          </span>
          <span>{t(lang, 'tabHistory')}</span>
        </button>
        <button
          type="button"
          className={`pp-bottomnav-btn ${activeTab === 'settings' ? 'pp-bottomnav-btn--active' : ''}`}
          onClick={() => handleSelectTab('settings')}
        >
          <span className="pp-bottomnav-pill">
            <Settings size={18} />
          </span>
          <span>{t(lang, 'tabSettings')}</span>
        </button>
        <button type="button" className="pp-bottomnav-btn" onClick={onNavigateHome}>
          <span className="pp-bottomnav-pill">
            <Activity size={18} />
          </span>
          <span>{t(lang, 'tabHome')}</span>
        </button>
      </nav>
    </div>
  );
}
