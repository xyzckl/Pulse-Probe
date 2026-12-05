import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Clock,
  Cpu,
  ExternalLink,
  Globe,
  Info,
  Search,
  Server,
  Wrench,
  X,
} from 'lucide-react';
import type { Lang } from '@client/i18n';
import { t } from '@client/i18n';
import { api } from '@client/lib/api';
import {
  formatBytes,
  formatDateTime,
  formatDuration,
  formatInterval,
  formatRelativeTime,
  formatSpeed,
  formatWindowHours,
  percentOf,
} from '@client/lib/format';
import type { PublicStatusResponse, PublicTargetCard, SiteSettings } from '@shared/types';
import {
  LatencySparkline,
  MdModal,
  MdSegmentedControl,
  MdSurfaceCard,
  PrecisionMeter,
  PulseBeacon,
  UptimePulseMatrix,
  triggerMdRipple,
} from './PulsePrimitives';

interface PublicDashboardProps {
  config: Omit<SiteSettings, 'data_retention_hours'>;
  lang: Lang;
  onPulseSweep: () => void;
  refreshSignal: number;
  onRefreshingChange: (val: boolean) => void;
}

const PRESET_WINDOWS = [1, 6, 24, 72, 168, 720];

export function PublicDashboard({
  config,
  lang,
  onPulseSweep,
  refreshSignal,
  onRefreshingChange,
}: PublicDashboardProps) {
  const [selectedHours, setSelectedHours] = useState<number>(config.homepage_max_window_hours);
  const [statusData, setStatusData] = useState<PublicStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [kindFilter, setKindFilter] = useState<'all' | 'http' | 'server'>('all');
  const [search, setSearch] = useState('');
  const [dismissedAnnouncement, setDismissedAnnouncement] = useState(false);

  const [detailTargetId, setDetailTargetId] = useState<string | null>(null);
  const [detailCard, setDetailCard] = useState<PublicTargetCard | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  useEffect(() => {
    setSelectedHours((prev) => Math.min(prev, config.homepage_max_window_hours));
  }, [config.homepage_max_window_hours]);

  const availableWindows = useMemo(() => {
    const max = config.homepage_max_window_hours;
    const set = new Set<number>();
    for (const w of PRESET_WINDOWS) {
      if (w <= max) set.add(w);
    }
    set.add(max);
    return Array.from(set).sort((a, b) => a - b);
  }, [config.homepage_max_window_hours]);

  const loadStatus = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      onRefreshingChange(true);
      try {
        const res = await api.getPublicStatus(selectedHours);
        setStatusData(res);
        setError(null);
        onPulseSweep();
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Failed to load status');
      } finally {
        setLoading(false);
        onRefreshingChange(false);
      }
    },
    [selectedHours, onPulseSweep, onRefreshingChange]
  );

  useEffect(() => {
    void loadStatus(false);
  }, [loadStatus, refreshSignal]);

  useEffect(() => {
    const ms = Math.max(10, config.refresh_interval_sec || 30) * 1000;
    const timer = window.setInterval(() => {
      void loadStatus(true);
    }, ms);
    return () => window.clearInterval(timer);
  }, [config.refresh_interval_sec, loadStatus]);

  useEffect(() => {
    if (!detailTargetId) {
      return;
    }
    let cancelled = false;
    setDetailLoading(true);
    api
      .getPublicTargetDetail(detailTargetId, selectedHours)
      .then((res) => {
        if (!cancelled) setDetailCard(res.card);
      })
      .catch(() => {
        if (!cancelled) setDetailCard(null);
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [detailTargetId, selectedHours]);

  const filteredTargets = useMemo(() => {
    if (!statusData) return [];
    const q = search.trim().toLowerCase();
    return statusData.targets.filter((item) => {
      if (kindFilter !== 'all' && item.kind !== kindFilter) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        (item.url && item.url.toLowerCase().includes(q)) ||
        item.group_name.toLowerCase().includes(q)
      );
    });
  }, [statusData, kindFilter, search]);

  const httpCards = filteredTargets.filter((x) => x.kind === 'http');
  const serverCards = filteredTargets.filter((x) => x.kind === 'server');

  const summary = statusData?.summary;
  const heroState = useMemo(() => {
    if (!summary || summary.total === 0) {
      return { beacon: 'unknown' as const, title: t(lang, 'statusEmpty') };
    }
    const degraded = summary.degraded ?? 0;
    const reachable = summary.online + degraded;
    if (reachable === 0 && summary.offline === 0) {
      return { beacon: 'unknown' as const, title: t(lang, 'statusPending') };
    }
    if (summary.offline === 0 && degraded === 0) {
      return { beacon: 'up' as const, title: t(lang, 'statusAllUp') };
    }
    if (summary.offline === 0 && degraded > 0) {
      return { beacon: 'degraded' as const, title: t(lang, 'statusPartialWarning') };
    }
    if (reachable === 0) {
      return { beacon: 'down' as const, title: t(lang, 'statusAllDown') };
    }
    return { beacon: 'down' as const, title: t(lang, 'statusPartial') };
  }, [summary, lang]);

  const filterOptions = useMemo(
    () => [
      {
        value: 'all' as const,
        label: (
          <>
            <span>{t(lang, 'filterAll')}</span>
            <span className="mono" style={{ opacity: 0.72 }}>
              {summary?.total ?? 0}
            </span>
          </>
        ),
      },
      {
        value: 'http' as const,
        label: (
          <>
            <Globe size={13} />
            <span>{t(lang, 'filterHttp')}</span>
            <span className="mono" style={{ opacity: 0.72 }}>
              {summary?.http_total ?? 0}
            </span>
          </>
        ),
      },
      {
        value: 'server' as const,
        label: (
          <>
            <Server size={13} />
            <span>{t(lang, 'filterServer')}</span>
            <span className="mono" style={{ opacity: 0.72 }}>
              {summary?.server_total ?? 0}
            </span>
          </>
        ),
      },
    ],
    [lang, summary]
  );

  const windowOptions = useMemo(
    () =>
      availableWindows.map((hrs) => ({
        value: hrs,
        label: <span className="mono">{formatWindowHours(hrs, lang)}</span>,
      })),
    [availableWindows, lang]
  );

  const ann = config.announcement;
  const showAnnouncement = ann.enabled && (ann.title || ann.content) && !dismissedAnnouncement;

  return (
    <div className="pp-main">
      {/* Announcement Banner (M3 Tonal Container) */}
      {showAnnouncement ? (
        <section className={`pp-announcement pp-announcement--${ann.level}`} role="status">
          <div style={{ display: 'flex', gap: 14, alignItems: 'flex-start', minWidth: 0 }}>
            <span style={{ marginTop: 2, flexShrink: 0 }}>
              {ann.level === 'warning' ? (
                <AlertTriangle size={20} />
              ) : ann.level === 'maintenance' ? (
                <Wrench size={20} />
              ) : (
                <Info size={20} />
              )}
            </span>
            <div style={{ minWidth: 0 }}>
              {ann.title ? (
                <div style={{ fontWeight: 700, fontSize: 15, marginBottom: ann.content ? 3 : 0 }}>
                  {ann.title}
                </div>
              ) : null}
              {ann.content ? (
                <div style={{ fontSize: 13.5, whiteSpace: 'pre-wrap', opacity: 0.9 }}>
                  {ann.content}
                </div>
              ) : null}
            </div>
          </div>
          {ann.dismissible ? (
            <button
              type="button"
              className="md-icon-btn"
              style={{ width: 32, height: 32, flexShrink: 0, background: 'transparent', color: 'inherit' }}
              onPointerDown={triggerMdRipple}
              onClick={() => setDismissedAnnouncement(true)}
              aria-label={t(lang, 'dismiss')}
            >
              <X size={16} />
            </button>
          ) : null}
        </section>
      ) : null}

      {/* Hero Expressive Telemetry Surface */}
      <MdSurfaceCard as="section" className="pp-hero" enterIndex={0}>
        <div className="pp-hero-left">
          <div className="pp-hero-status-row">
            <PulseBeacon status={heroState.beacon} />
            <h1 className="pp-hero-title">{heroState.title}</h1>
          </div>
          <p className="pp-hero-sub">
            {t(lang, 'appTagline')}
            {statusData ? (
              <>
                {' · '}
                <span className="mono">
                  {t(lang, 'lastCheck')}: {formatDateTime(statusData.generated_at, lang)}
                </span>
              </>
            ) : null}
          </p>
        </div>

        <div className="pp-kpi-grid">
          <div className="pp-kpi-tile">
            <span className="pp-kpi-label">{t(lang, 'kpiOnline')}</span>
            <span className="pp-kpi-value mono" style={{ color: 'var(--pp-up)', display: 'flex', alignItems: 'baseline', gap: 6, flexWrap: 'wrap' }}>
              <span>
                {summary ? summary.online + (summary.degraded ?? 0) : '--'}
                <span style={{ fontSize: 14, color: 'var(--md-sys-color-on-surface-variant)', fontWeight: 500 }}>
                  /{summary ? summary.total : 0}
                </span>
              </span>
              {summary && (summary.degraded ?? 0) > 0 ? (
                <span className="pp-badge pp-badge--degraded" style={{ padding: '2px 7px', fontSize: 10.5 }}>
                  {summary.degraded} {t(lang, 'kpiWarning')}
                </span>
              ) : null}
            </span>
          </div>
          <div className="pp-kpi-tile">
            <span className="pp-kpi-label">{t(lang, 'kpiOffline')}</span>
            <span
              className="pp-kpi-value mono"
              style={{ color: summary && summary.offline > 0 ? 'var(--pp-down)' : 'var(--md-sys-color-on-surface)' }}
            >
              {summary ? summary.offline : '--'}
            </span>
          </div>
          <div className="pp-kpi-tile">
            <span className="pp-kpi-label">{t(lang, 'kpiAvailability')}</span>
            <span className="pp-kpi-value mono">
              {summary?.overall_uptime_pct !== null && summary?.overall_uptime_pct !== undefined
                ? `${summary.overall_uptime_pct.toFixed(2)}%`
                : '--'}
            </span>
          </div>
          <div className="pp-kpi-tile">
            <span className="pp-kpi-label">{t(lang, 'kpiAvgLatency')}</span>
            <span className="pp-kpi-value mono">
              {summary?.avg_latency_ms !== null && summary?.avg_latency_ms !== undefined
                ? `${summary.avg_latency_ms}ms`
                : '--'}
            </span>
          </div>
        </div>
      </MdSurfaceCard>

      {/* Controls Toolbar (Spring-Gliding M3 Segmented Pills) */}
      <div className="pp-toolbar">
        <div className="pp-toolbar-left">
          <MdSegmentedControl
            options={filterOptions}
            value={kindFilter}
            onChange={setKindFilter}
            ariaLabel="Filter targets by kind"
          />

          <div className="md-search-wrap">
            <Search
              size={15}
              style={{
                position: 'absolute',
                left: 14,
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--md-sys-color-on-surface-variant)',
                pointerEvents: 'none',
              }}
            />
            <input
              type="search"
              className="md-search-input"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t(lang, 'searchPlaceholder')}
            />
          </div>
        </div>

        <div className="pp-toolbar-right">
          <span
            style={{
              fontSize: 12.5,
              fontWeight: 600,
              color: 'var(--md-sys-color-on-surface-variant)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <Clock size={14} />
            {t(lang, 'windowLabel')}
          </span>
          <MdSegmentedControl
            options={windowOptions}
            value={selectedHours}
            onChange={setSelectedHours}
            ariaLabel="Display time window"
          />
        </div>
      </div>

      {error ? (
        <div className="md-panel" style={{ borderColor: 'var(--pp-down)', color: 'var(--pp-down)', marginBottom: 16 }}>
          {error}
        </div>
      ) : null}

      {loading && !statusData ? (
        <div className="md-panel" style={{ textAlign: 'center', padding: 48, color: 'var(--md-sys-color-on-surface-variant)' }}>
          Loading telemetry...
        </div>
      ) : null}

      {!loading && statusData && statusData.targets.length === 0 ? (
        <div className="md-panel" style={{ textAlign: 'center', padding: 48 }}>
          <h3 style={{ margin: '0 0 8px' }}>{t(lang, 'statusEmpty')}</h3>
          <p style={{ margin: 0, color: 'var(--md-sys-color-on-surface-variant)' }}>
            {t(lang, 'emptyPublicHint')}
          </p>
        </div>
      ) : null}

      {/* HTTPS Web Probes Section */}
      {httpCards.length > 0 ? (
        <>
          <div className="pp-section-head">
            <h2 className="pp-section-title">
              <Globe size={16} />
              {t(lang, 'sectionWebsites')} · {httpCards.length}
            </h2>
          </div>
          <div className="pp-grid">
            {httpCards.map((card, idx) => (
              <TargetCard
                key={card.id}
                card={card}
                lang={lang}
                enterIndex={idx + 1}
                windowHours={statusData?.window_hours ?? selectedHours}
                onOpenDetail={() => setDetailTargetId(card.id)}
              />
            ))}
          </div>
        </>
      ) : null}

      {/* Server Nodes Section */}
      {serverCards.length > 0 ? (
        <>
          <div className="pp-section-head">
            <h2 className="pp-section-title">
              <Server size={16} />
              {t(lang, 'sectionServers')} · {serverCards.length}
            </h2>
          </div>
          <div className="pp-grid">
            {serverCards.map((card, idx) => (
              <TargetCard
                key={card.id}
                card={card}
                lang={lang}
                enterIndex={httpCards.length + idx + 1}
                windowHours={statusData?.window_hours ?? selectedHours}
                onOpenDetail={() => setDetailTargetId(card.id)}
              />
            ))}
          </div>
        </>
      ) : null}

      {/* Spring-Animated Target Detail Modal */}
      <MdModal open={Boolean(detailTargetId)} onClose={() => setDetailTargetId(null)} wide>
        <div className="md-modal-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            {detailCard ? <PulseBeacon status={detailCard.last_status} /> : null}
            <h3 className="md-modal-title" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {detailCard?.name || '...'}
            </h3>
            {detailCard?.group_name ? (
              <span className="pp-badge pp-badge--neutral">{detailCard.group_name}</span>
            ) : null}
          </div>
          <button
            type="button"
            className="md-icon-btn"
            onPointerDown={triggerMdRipple}
            onClick={() => setDetailTargetId(null)}
            aria-label={t(lang, 'close')}
          >
            <X size={17} />
          </button>
        </div>
        <div className="md-modal-body">
          {detailLoading || !detailCard ? (
            <div style={{ padding: 36, textAlign: 'center', color: 'var(--md-sys-color-on-surface-variant)' }}>
              Loading...
            </div>
          ) : (
            <>
              <div className="pp-card-metrics-strip">
                <div className="pp-metric-kv">
                  <span>{t(lang, 'uptime')}</span>
                  <strong>
                    {detailCard.uptime_pct !== null ? `${detailCard.uptime_pct.toFixed(2)}%` : '--'}
                  </strong>
                </div>
                {detailCard.kind === 'http' ? (
                  <>
                    <div className="pp-metric-kv">
                      <span>{t(lang, 'latency')}</span>
                      <strong>
                        {detailCard.last_latency_ms !== null ? `${detailCard.last_latency_ms}ms` : '--'}
                      </strong>
                    </div>
                    <div className="pp-metric-kv">
                      <span>{t(lang, 'kpiAvgLatency')}</span>
                      <strong>
                        {detailCard.avg_latency_ms !== null ? `${detailCard.avg_latency_ms}ms` : '--'}
                      </strong>
                    </div>
                  </>
                ) : null}
                <div className="pp-metric-kv">
                  <span>{t(lang, 'interval')}</span>
                  <strong>{formatInterval(detailCard.interval_sec, lang)}</strong>
                </div>
                <div className="pp-metric-kv">
                  <span>{t(lang, 'lastCheck')}</span>
                  <strong>{formatDateTime(detailCard.last_checked_at, lang)}</strong>
                </div>
              </div>

              {detailCard.url ? (
                <div style={{ fontSize: 13, color: 'var(--md-sys-color-primary)' }}>
                  <a
                    href={detailCard.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 500 }}
                  >
                    {detailCard.url}
                    <ExternalLink size={13} />
                  </a>
                </div>
              ) : null}

              {detailCard.last_error ? (
                <div
                  className={`pp-badge ${detailCard.last_status === 'degraded' ? 'pp-badge--degraded' : 'pp-badge--down'}`}
                  style={{ alignSelf: 'flex-start' }}
                >
                  {detailCard.last_error}
                </div>
              ) : null}

              <div>
                <div className="pp-matrix-meta" style={{ marginBottom: 6 }}>
                  <span>{formatWindowHours(selectedHours, lang)}</span>
                  <span className="mono">
                    {detailCard.total_checks} {t(lang, 'checks')}
                  </span>
                </div>
                <UptimePulseMatrix buckets={detailCard.buckets} lang={lang} large />
              </div>

              {detailCard.kind === 'http' && detailCard.sparkline.length >= 2 ? (
                <div className="md-panel" style={{ padding: 16 }}>
                  <div className="pp-meter-label" style={{ marginBottom: 10 }}>
                    {t(lang, 'latency')} (ms)
                  </div>
                  <LatencySparkline points={detailCard.sparkline} height={84} />
                </div>
              ) : null}

              {detailCard.kind === 'server' && detailCard.latest_metrics ? (
                <ServerDetailPanel card={detailCard} lang={lang} />
              ) : null}
            </>
          )}
        </div>
      </MdModal>
    </div>
  );
}

function TargetCard({
  card,
  lang,
  enterIndex,
  windowHours,
  onOpenDetail,
}: {
  card: PublicTargetCard;
  lang: Lang;
  enterIndex: number;
  windowHours: number;
  onOpenDetail: () => void;
}) {
  const statusLabel =
    card.last_status === 'up'
      ? t(lang, 'statusUp')
      : card.last_status === 'degraded'
        ? card.last_warning_label || t(lang, 'statusDegraded')
        : card.last_status === 'down'
          ? t(lang, 'statusDown')
          : t(lang, 'statusUnknown');

  const m = card.latest_metrics;
  const memPct = percentOf(m?.mem_used_bytes, m?.mem_total_bytes);
  const diskPct = percentOf(m?.disk_used_bytes, m?.disk_total_bytes);

  return (
    <MdSurfaceCard
      as="article"
      enterIndex={enterIndex}
      className={`pp-card ${card.last_status === 'down' ? 'pp-card--down' : card.last_status === 'degraded' ? 'pp-card--degraded' : ''}`}
      style={{ cursor: 'pointer' }}
      onClick={onOpenDetail}
    >
      <div className="pp-card-head">
        <div className="pp-card-title-wrap">
          <div className="pp-card-title-row">
            <PulseBeacon status={card.last_status} />
            <h3 className="pp-card-title">{card.name}</h3>
          </div>
          <div className="pp-card-sub">
            {card.group_name ? (
              <span className="pp-badge pp-badge--neutral" style={{ padding: '2px 8px', fontSize: 10.5 }}>
                {card.group_name}
              </span>
            ) : null}
            {card.kind === 'http' && card.url ? (
              <span className="mono" style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {card.url.replace(/^https?:\/\//, '')}
              </span>
            ) : card.server_meta?.os ? (
              <span>
                {card.server_meta.os}
                {card.server_meta.cpu_cores ? ` · ${card.server_meta.cpu_cores}C` : ''}
                {card.server_meta.arch ? ` · ${card.server_meta.arch}` : ''}
              </span>
            ) : (
              <span>{t(lang, 'kindServer')}</span>
            )}
          </div>
        </div>
        <span className={`pp-badge pp-badge--${card.last_status}`}>{statusLabel}</span>
      </div>

      {/* Telemetry Strip */}
      <div className="pp-card-metrics-strip">
        <div className="pp-metric-kv">
          <span>{t(lang, 'uptime')}</span>
          <strong
            style={{
              color:
                card.uptime_pct === null
                  ? undefined
                  : card.uptime_pct >= 99
                    ? 'var(--pp-up)'
                    : card.uptime_pct >= 95
                      ? 'var(--pp-warn)'
                      : 'var(--pp-down)',
            }}
          >
            {card.uptime_pct !== null ? `${card.uptime_pct.toFixed(2)}%` : '--'}
          </strong>
        </div>

        {card.kind === 'http' ? (
          <div className="pp-metric-kv">
            <span>{t(lang, 'latency')}</span>
            <strong>{card.last_latency_ms !== null ? `${card.last_latency_ms}ms` : '--'}</strong>
          </div>
        ) : (
          <div className="pp-metric-kv">
            <span>{t(lang, 'hostUptime')}</span>
            <strong>{formatDuration(m?.uptime_sec, lang)}</strong>
          </div>
        )}

        <div className="pp-metric-kv" style={{ marginLeft: 'auto' }}>
          <span>{t(lang, 'interval')}</span>
          <strong>{formatInterval(card.interval_sec, lang)}</strong>
        </div>
      </div>

      {/* Server Hardware Resource Gauges */}
      {card.kind === 'server' && m ? (
        <div className="pp-server-meters">
          <PrecisionMeter
            label={t(lang, 'cpu')}
            percent={m.cpu_percent ?? 0}
            valueText={m.cpu_percent !== null ? `${m.cpu_percent.toFixed(1)}%` : '--'}
            subText={
              m.load_1 !== null
                ? `${t(lang, 'loadAvg')}: ${m.load_1.toFixed(2)} ${m.load_5?.toFixed(2) ?? '-'} ${m.load_15?.toFixed(2) ?? '-'}`
                : undefined
            }
          />
          <PrecisionMeter
            label={t(lang, 'memory')}
            percent={memPct}
            valueText={`${memPct.toFixed(1)}%`}
            subText={`${formatBytes(m.mem_used_bytes)} / ${formatBytes(m.mem_total_bytes)}`}
          />
          <PrecisionMeter
            label={t(lang, 'disk')}
            percent={diskPct}
            valueText={`${diskPct.toFixed(1)}%`}
            subText={`${formatBytes(m.disk_used_bytes)} / ${formatBytes(m.disk_total_bytes)}`}
          />
          <div className="pp-meter">
            <div className="pp-meter-top">
              <span className="pp-meter-label">{t(lang, 'network')}</span>
              <span className="pp-meter-val">I/O</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 11.5 }} className="mono">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--pp-up)' }}>
                <ArrowDown size={12} /> {formatSpeed(m.net_rx_bps)}
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--md-sys-color-primary)' }}>
                <ArrowUp size={12} /> {formatSpeed(m.net_tx_bps)}
              </span>
            </div>
          </div>
        </div>
      ) : null}

      {/* Smooth Cubic Bezier HTTP Sparkline */}
      {card.kind === 'http' && card.sparkline.length >= 2 ? (
        <LatencySparkline points={card.sparkline} height={38} />
      ) : null}

      {/* M3 Capsule Uptime Strip with Spring-Gliding Rich Tooltip */}
      <div>
        <UptimePulseMatrix buckets={card.buckets} lang={lang} />
        <div className="pp-matrix-meta" style={{ marginTop: 6 }}>
          <span>{formatWindowHours(windowHours, lang)}</span>
          <span className="mono">
            {card.last_error
              ? card.last_error
              : `${t(lang, 'lastCheck')}: ${formatRelativeTime(card.last_checked_at, lang)}`}
          </span>
        </div>
      </div>
    </MdSurfaceCard>
  );
}

function ServerDetailPanel({ card, lang }: { card: PublicTargetCard; lang: Lang }) {
  const m = card.latest_metrics!;
  const memPct = percentOf(m.mem_used_bytes, m.mem_total_bytes);
  const diskPct = percentOf(m.disk_used_bytes, m.disk_total_bytes);
  const meta = card.server_meta;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="pp-server-meters">
        <PrecisionMeter
          label={t(lang, 'cpu')}
          percent={m.cpu_percent ?? 0}
          valueText={m.cpu_percent !== null ? `${m.cpu_percent.toFixed(1)}%` : '--'}
          subText={
            m.load_1 !== null
              ? `${t(lang, 'loadAvg')}: ${m.load_1.toFixed(2)} / ${m.load_5?.toFixed(2) ?? '-'} / ${m.load_15?.toFixed(2) ?? '-'}`
              : undefined
          }
        />
        <PrecisionMeter
          label={t(lang, 'memory')}
          percent={memPct}
          valueText={`${memPct.toFixed(1)}%`}
          subText={`${formatBytes(m.mem_used_bytes)} / ${formatBytes(m.mem_total_bytes)}`}
        />
        <PrecisionMeter
          label={t(lang, 'disk')}
          percent={diskPct}
          valueText={`${diskPct.toFixed(1)}%`}
          subText={`${formatBytes(m.disk_used_bytes)} / ${formatBytes(m.disk_total_bytes)}`}
        />
        <div className="pp-meter">
          <div className="pp-meter-top">
            <span className="pp-meter-label">{t(lang, 'network')}</span>
            <span className="pp-meter-val">{formatDuration(m.uptime_sec, lang)}</span>
          </div>
          <div className="mono" style={{ fontSize: 12, display: 'flex', flexDirection: 'column', gap: 3 }}>
            <span>↓ {formatSpeed(m.net_rx_bps)} ({formatBytes(m.net_rx_total)})</span>
            <span>↑ {formatSpeed(m.net_tx_bps)} ({formatBytes(m.net_tx_total)})</span>
          </div>
        </div>
      </div>

      {meta ? (
        <div className="md-panel" style={{ padding: 14, display: 'flex', flexWrap: 'wrap', gap: '8px 18px', fontSize: 12.5 }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Cpu size={14} /> <strong>{meta.cpu_model || `${meta.cpu_cores ?? '?'} Cores`}</strong>
          </span>
          {meta.hostname ? <span className="mono">Host: {meta.hostname}</span> : null}
          {meta.os ? <span>OS: {meta.os}</span> : null}
          {meta.kernel ? <span className="mono">Kernel: {meta.kernel}</span> : null}
          {meta.arch ? <span className="mono">Arch: {meta.arch}</span> : null}
        </div>
      ) : null}
    </div>
  );
}
