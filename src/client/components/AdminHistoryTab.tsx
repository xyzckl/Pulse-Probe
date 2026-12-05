import React, { useCallback, useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Database,
  Filter,
  RotateCcw,
  Server,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import type { Lang } from '@client/i18n';
import { t } from '@client/i18n';
import { api } from '@client/lib/api';
import { formatBytes, formatDateTime, formatSpeed, percentOf } from '@client/lib/format';
import type {
  AdminTarget,
  PaginatedResponse,
  ProbeHistoryRow,
  ServerMetricsHistoryRow,
} from '@shared/types';
import { ConfirmDialog, MdModal, MdSegmentedControl, triggerMdRipple } from './PulsePrimitives';

interface AdminHistoryTabProps {
  lang: Lang;
  onToast: (msg: string) => void;
}

type TimePreset = 'all' | '1h' | '24h' | '7d' | '30d' | 'custom';

export function AdminHistoryTab({ lang, onToast }: AdminHistoryTabProps) {
  const [subTab, setSubTab] = useState<'probes' | 'metrics'>('probes');
  const [targets, setTargets] = useState<AdminTarget[]>([]);

  // Filters
  const [targetId, setTargetId] = useState<string>('all');
  const [kind, setKind] = useState<string>('all');
  const [status, setStatus] = useState<string>('all');
  const [includeDeleted, setIncludeDeleted] = useState<boolean>(true);
  const [timePreset, setTimePreset] = useState<TimePreset>('all');
  const [customFrom, setCustomFrom] = useState<string>('');
  const [customTo, setCustomTo] = useState<string>('');
  const [page, setPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(25);

  const [probeData, setProbeData] = useState<PaginatedResponse<ProbeHistoryRow> | null>(null);
  const [metricsData, setMetricsData] = useState<PaginatedResponse<ServerMetricsHistoryRow> | null>(null);
  const [loading, setLoading] = useState(false);

  // Selection & Custom Immediate Deletion States
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [pendingSingleDeleteId, setPendingSingleDeleteId] = useState<number | null>(null);
  const [confirmSelectedOpen, setConfirmSelectedOpen] = useState(false);
  const [purgeModalOpen, setPurgeModalOpen] = useState(false);
  const [purgeScope, setPurgeScope] = useState<'probes' | 'metrics' | 'both'>('probes');
  const [purgeTargetId, setPurgeTargetId] = useState<string>('all');
  const [purgeStatus, setPurgeStatus] = useState<string>('all');
  const [purgeTimePreset, setPurgeTimePreset] = useState<TimePreset>('all');
  const [purgeFrom, setPurgeFrom] = useState<string>('');
  const [purgeTo, setPurgeTo] = useState<string>('');
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    api
      .getAdminTargets(true)
      .then((res) => setTargets(res.targets))
      .catch(() => undefined);
  }, []);

  const computeBoundsFor = useCallback((preset: TimePreset, fromStr: string, toStr: string): { from?: number; to?: number } => {
    const now = Date.now();
    if (preset === '1h') return { from: now - 3600 * 1000 };
    if (preset === '24h') return { from: now - 24 * 3600 * 1000 };
    if (preset === '7d') return { from: now - 7 * 24 * 3600 * 1000 };
    if (preset === '30d') return { from: now - 30 * 24 * 3600 * 1000 };
    if (preset === 'custom') {
      const f = fromStr ? Date.parse(fromStr) : undefined;
      const to = toStr ? Date.parse(toStr) : undefined;
      return {
        from: f && Number.isFinite(f) ? f : undefined,
        to: to && Number.isFinite(to) ? to : undefined,
      };
    }
    return {};
  }, []);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    setSelectedIds([]);
    try {
      const { from, to } = computeBoundsFor(timePreset, customFrom, customTo);
      if (subTab === 'probes') {
        const res = await api.getProbeHistory({
          page,
          pageSize,
          targetId,
          kind,
          status,
          includeDeleted,
          from,
          to,
        });
        setProbeData(res);
      } else {
        const res = await api.getServerMetricsHistory({
          page,
          pageSize,
          targetId,
          includeDeleted,
          from,
          to,
        });
        setMetricsData(res);
      }
    } catch (e) {
      onToast(e instanceof Error ? e.message : 'Failed to query history');
    } finally {
      setLoading(false);
    }
  }, [subTab, page, pageSize, targetId, kind, status, includeDeleted, timePreset, customFrom, customTo, computeBoundsFor, onToast]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const handleReset = () => {
    setTargetId('all');
    setKind('all');
    setStatus('all');
    setIncludeDeleted(true);
    setTimePreset('all');
    setCustomFrom('');
    setCustomTo('');
    setPage(1);
  };

  const currentRowIds =
    subTab === 'probes'
      ? (probeData?.items ?? []).map((r) => r.id)
      : (metricsData?.items ?? []).map((r) => r.id);

  const allChecked = currentRowIds.length > 0 && currentRowIds.every((id) => selectedIds.includes(id));

  const toggleSelectAll = () => {
    if (allChecked) setSelectedIds([]);
    else setSelectedIds(currentRowIds);
  };

  const toggleSelectOne = (id: number) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const executeSingleDelete = async () => {
    if (pendingSingleDeleteId === null) return;
    setDeleting(true);
    try {
      const res = await api.deleteHistory({
        table: subTab,
        ids: [pendingSingleDeleteId],
      });
      setPendingSingleDeleteId(null);
      onToast(t(lang, 'deletedRecordsToast', { probes: res.probeDeleted, metrics: res.metricsDeleted }));
      await loadHistory();
    } catch (e) {
      onToast(e instanceof Error ? e.message : 'Delete failed');
    } finally {
      setDeleting(false);
    }
  };

  const executeSelectedDelete = async () => {
    if (selectedIds.length === 0) return;
    setDeleting(true);
    try {
      const res = await api.deleteHistory({
        table: subTab,
        ids: selectedIds,
      });
      setConfirmSelectedOpen(false);
      onToast(t(lang, 'deletedRecordsToast', { probes: res.probeDeleted, metrics: res.metricsDeleted }));
      await loadHistory();
    } catch (e) {
      onToast(e instanceof Error ? e.message : 'Delete failed');
    } finally {
      setDeleting(false);
    }
  };

  const openCustomPurge = () => {
    setPurgeScope(subTab);
    setPurgeTargetId(targetId);
    setPurgeStatus(status);
    setPurgeTimePreset(timePreset);
    setPurgeFrom(customFrom);
    setPurgeTo(customTo);
    setPurgeModalOpen(true);
  };

  const executeCustomPurge = async (e: React.FormEvent) => {
    e.preventDefault();
    setDeleting(true);
    try {
      const { from, to } = computeBoundsFor(purgeTimePreset, purgeFrom, purgeTo);
      const res = await api.deleteHistory({
        table: purgeScope,
        targetId: purgeTargetId,
        status: purgeScope === 'metrics' ? undefined : purgeStatus,
        includeDeleted: true,
        from,
        to,
      });
      setPurgeModalOpen(false);
      onToast(t(lang, 'deletedRecordsToast', { probes: res.probeDeleted, metrics: res.metricsDeleted }));
      setPage(1);
      await loadHistory();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Delete failed');
    } finally {
      setDeleting(false);
    }
  };

  const activeTotal = subTab === 'probes' ? probeData?.total ?? 0 : metricsData?.total ?? 0;
  const activeTotalPages = subTab === 'probes' ? probeData?.totalPages ?? 1 : metricsData?.totalPages ?? 1;

  const selectableTargets =
    subTab === 'metrics' ? targets.filter((item) => item.kind === 'server') : targets;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="md-panel" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 18 }}>{t(lang, 'historyTitle')}</h2>
            <p style={{ margin: '4px 0 0', fontSize: 12.5, color: 'var(--md-sys-color-on-surface-variant)' }}>
              {t(lang, 'historySub')}
            </p>
          </div>
          <MdSegmentedControl
            options={[
              {
                value: 'probes' as const,
                label: (
                  <>
                    <Database size={13} />
                    <span>{t(lang, 'historyTabProbes')}</span>
                  </>
                ),
              },
              {
                value: 'metrics' as const,
                label: (
                  <>
                    <Server size={13} />
                    <span>{t(lang, 'historyTabMetrics')}</span>
                  </>
                ),
              },
            ]}
            value={subTab}
            onChange={(next) => {
              setSubTab(next);
              if (next === 'metrics') setTargetId('all');
              setPage(1);
            }}
          />
        </div>

        {/* Filters */}
        <div className="pp-form-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
          <div className="md-field">
            <label className="md-label">{t(lang, 'filterTarget')}</label>
            <select
              className="md-select"
              value={targetId}
              onChange={(e) => {
                setTargetId(e.target.value);
                setPage(1);
              }}
            >
              <option value="all">{t(lang, 'allTargets')}</option>
              {selectableTargets.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                  {item.deleted_at ? ` [${t(lang, 'deletedBadge')}]` : ''}
                </option>
              ))}
            </select>
          </div>

          {subTab === 'probes' ? (
            <>
              <div className="md-field">
                <label className="md-label">{t(lang, 'kind')}</label>
                <select
                  className="md-select"
                  value={kind}
                  onChange={(e) => {
                    setKind(e.target.value);
                    setPage(1);
                  }}
                >
                  <option value="all">{t(lang, 'filterAll')}</option>
                  <option value="http">{t(lang, 'kindHttp')}</option>
                  <option value="server">{t(lang, 'kindServer')}</option>
                </select>
              </div>
              <div className="md-field">
                <label className="md-label">{t(lang, 'filterStatus')}</label>
                <select
                  className="md-select"
                  value={status}
                  onChange={(e) => {
                    setStatus(e.target.value);
                    setPage(1);
                  }}
                >
                  <option value="all">{t(lang, 'filterAll')}</option>
                  <option value="up">{t(lang, 'statusUp')}</option>
                  <option value="degraded">{t(lang, 'statusDegraded')}</option>
                  <option value="down">{t(lang, 'statusDown')}</option>
                </select>
              </div>
            </>
          ) : null}

          <div className="md-field">
            <label className="md-label">{t(lang, 'timeRange')}</label>
            <select
              className="md-select"
              value={timePreset}
              onChange={(e) => {
                setTimePreset(e.target.value as TimePreset);
                setPage(1);
              }}
            >
              <option value="all">{t(lang, 'timeAll')}</option>
              <option value="1h">{t(lang, 'time1h')}</option>
              <option value="24h">{t(lang, 'time24h')}</option>
              <option value="7d">{t(lang, 'time7d')}</option>
              <option value="30d">{t(lang, 'time30d')}</option>
              <option value="custom">{t(lang, 'timeCustom')}</option>
            </select>
          </div>
        </div>

        {timePreset === 'custom' ? (
          <div className="pp-form-grid">
            <div className="md-field">
              <label className="md-label">{t(lang, 'fromTime')}</label>
              <input
                type="datetime-local"
                className="md-input mono"
                value={customFrom}
                onChange={(e) => {
                  setCustomFrom(e.target.value);
                  setPage(1);
                }}
              />
            </div>
            <div className="md-field">
              <label className="md-label">{t(lang, 'toTime')}</label>
              <input
                type="datetime-local"
                className="md-input mono"
                value={customTo}
                onChange={(e) => {
                  setCustomTo(e.target.value);
                  setPage(1);
                }}
              />
            </div>
          </div>
        ) : null}

        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <label className="md-switch">
            <input
              type="checkbox"
              checked={includeDeleted}
              onChange={(e) => {
                setIncludeDeleted(e.target.checked);
                setPage(1);
              }}
            />
            <span className="md-switch-track">
              <span className="md-switch-thumb" />
            </span>
            <span style={{ fontSize: 13 }}>{t(lang, 'includeDeletedData')}</span>
          </label>

          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
            {selectedIds.length > 0 ? (
              <button
                type="button"
                className="md-btn md-btn--danger md-btn--sm"
                onClick={() => setConfirmSelectedOpen(true)}
              >
                <Trash2 size={13} />
                <span>{t(lang, 'deleteSelected', { count: selectedIds.length })}</span>
              </button>
            ) : null}

            <button
              type="button"
              className="md-btn md-btn--danger md-btn--sm"
              onClick={openCustomPurge}
            >
              <Trash2 size={13} />
              <span>{t(lang, 'customPurgeBtn')}</span>
            </button>

            <select
              className="md-select mono"
              style={{ width: 'auto', minHeight: 34, padding: '4px 10px' }}
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
            >
              <option value={20}>20 / page</option>
              <option value={25}>25 / page</option>
              <option value={50}>50 / page</option>
              <option value={100}>100 / page</option>
            </select>

            <button type="button" className="md-btn md-btn--outlined md-btn--sm" onClick={handleReset}>
              <RotateCcw size={13} /> {t(lang, 'resetFilter')}
            </button>
            <button type="button" className="md-btn md-btn--tonal md-btn--sm" onClick={() => void loadHistory()}>
              <Filter size={13} /> {t(lang, 'applyFilter')}
            </button>
          </div>
        </div>
      </div>

      {/* Results */}
      {loading ? (
        <div className="md-panel" style={{ padding: 36, textAlign: 'center', color: 'var(--md-sys-color-on-surface-variant)' }}>
          Loading...
        </div>
      ) : subTab === 'probes' ? (
        <>
          {/* Landscape / Desktop Table */}
          <div className="pp-table-wrap pp-table-desktop">
            <table className="pp-table">
              <thead>
                <tr>
                  <th style={{ width: 38 }}>
                    <input type="checkbox" checked={allChecked} onChange={toggleSelectAll} aria-label="Select all" />
                  </th>
                  <th>{t(lang, 'colTime')}</th>
                  <th>{t(lang, 'colTarget')}</th>
                  <th>{t(lang, 'kind')}</th>
                  <th>{t(lang, 'colStatus')}</th>
                  <th>{t(lang, 'colCode')}</th>
                  <th>{t(lang, 'colLatency')}</th>
                  <th>{t(lang, 'colNote')}</th>
                  <th style={{ width: 52 }} />
                </tr>
              </thead>
              <tbody>
                {probeData && probeData.items.length > 0 ? (
                  probeData.items.map((row) => (
                    <tr key={row.id}>
                      <td>
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(row.id)}
                          onChange={() => toggleSelectOne(row.id)}
                          aria-label={`Select row ${row.id}`}
                        />
                      </td>
                      <td className="mono" style={{ whiteSpace: 'nowrap' }}>
                        {formatDateTime(row.recorded_at, lang)}
                      </td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <strong>{row.target_name}</strong>
                          {row.target_deleted_at ? (
                            <span className="pp-badge pp-badge--down" style={{ fontSize: 10, padding: '1px 6px' }}>
                              {t(lang, 'deletedBadge')}
                            </span>
                          ) : null}
                        </div>
                        <div className="mono" style={{ fontSize: 11, color: 'var(--md-sys-color-on-surface-variant)' }}>
                          {row.target_id.slice(0, 8)}
                        </div>
                      </td>
                      <td>
                        <span className="pp-badge pp-badge--neutral">
                          {row.target_kind === 'http' ? 'HTTPS' : 'SERVER'}
                        </span>
                      </td>
                      <td>
                        <span className={`pp-badge pp-badge--${row.status}`}>
                          {row.status === 'up'
                            ? t(lang, 'statusUp')
                            : row.status === 'degraded'
                              ? t(lang, 'statusDegraded')
                              : t(lang, 'statusDown')}
                        </span>
                      </td>
                      <td className="mono">{row.status_code ?? '--'}</td>
                      <td className="mono">{row.latency_ms !== null ? `${row.latency_ms}ms` : '--'}</td>
                      <td style={{ color: 'var(--md-sys-color-on-surface-variant)', maxWidth: 240 }}>
                        {row.error || row.target_url || '--'}
                      </td>
                      <td>
                        <button
                          type="button"
                          className="md-icon-btn"
                          style={{ width: 30, height: 30, color: 'var(--pp-down)' }}
                          onClick={() => setPendingSingleDeleteId(row.id)}
                          title={t(lang, 'deleteSoft')}
                        >
                          <Trash2 size={13} />
                        </button>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={9} style={{ textAlign: 'center', padding: 32, color: 'var(--md-sys-color-on-surface-variant)' }}>
                      {t(lang, 'noDataWindow')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Portrait Mobile Stacked Cards */}
          <div className="pp-mobile-cards">
            {probeData && probeData.items.length > 0 ? (
              probeData.items.map((row) => (
                <div key={row.id} className="md-panel" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(row.id)}
                        onChange={() => toggleSelectOne(row.id)}
                      />
                      <strong>{row.target_name}</strong>
                      {row.target_deleted_at ? (
                        <span className="pp-badge pp-badge--down" style={{ fontSize: 10 }}>
                          {t(lang, 'deletedBadge')}
                        </span>
                      ) : null}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span className={`pp-badge pp-badge--${row.status}`}>
                        {row.status === 'up'
                          ? t(lang, 'statusUp')
                          : row.status === 'degraded'
                            ? t(lang, 'statusDegraded')
                            : t(lang, 'statusDown')}
                      </span>
                      <button
                        type="button"
                        className="md-icon-btn"
                        style={{ width: 28, height: 28, color: 'var(--pp-down)' }}
                        onClick={() => setPendingSingleDeleteId(row.id)}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                  <div className="mono" style={{ fontSize: 11.5, color: 'var(--md-sys-color-on-surface-variant)', display: 'flex', flexWrap: 'wrap', gap: '4px 12px' }}>
                    <span>{formatDateTime(row.recorded_at, lang)}</span>
                    <span>{row.target_kind.toUpperCase()}</span>
                    {row.status_code !== null ? <span>HTTP {row.status_code}</span> : null}
                    {row.latency_ms !== null ? <span>{row.latency_ms}ms</span> : null}
                  </div>
                  {row.error ? (
                    <div
                      style={{
                        fontSize: 12,
                        color: row.status === 'degraded' ? 'var(--pp-warn-strong)' : 'var(--pp-down)',
                      }}
                    >
                      {row.error}
                    </div>
                  ) : null}
                </div>
              ))
            ) : (
              <div className="md-panel" style={{ textAlign: 'center', padding: 28, color: 'var(--md-sys-color-on-surface-variant)' }}>
                {t(lang, 'noDataWindow')}
              </div>
            )}
          </div>
        </>
      ) : (
        <>
          {/* Server Metrics Table */}
          <div className="pp-table-wrap pp-table-desktop">
            <table className="pp-table">
              <thead>
                <tr>
                  <th style={{ width: 38 }}>
                    <input type="checkbox" checked={allChecked} onChange={toggleSelectAll} aria-label="Select all" />
                  </th>
                  <th>{t(lang, 'colTime')}</th>
                  <th>{t(lang, 'colTarget')}</th>
                  <th>{t(lang, 'cpu')}</th>
                  <th>{t(lang, 'memory')}</th>
                  <th>{t(lang, 'disk')}</th>
                  <th>{t(lang, 'loadAvg')}</th>
                  <th>{t(lang, 'network')}</th>
                  <th style={{ width: 52 }} />
                </tr>
              </thead>
              <tbody>
                {metricsData && metricsData.items.length > 0 ? (
                  metricsData.items.map((row) => (
                    <tr key={row.id}>
                      <td>
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(row.id)}
                          onChange={() => toggleSelectOne(row.id)}
                        />
                      </td>
                      <td className="mono" style={{ whiteSpace: 'nowrap' }}>
                        {formatDateTime(row.recorded_at, lang)}
                      </td>
                      <td>
                        <strong>{row.target_name}</strong>
                        {row.target_deleted_at ? (
                          <span className="pp-badge pp-badge--down" style={{ marginLeft: 6, fontSize: 10 }}>
                            {t(lang, 'deletedBadge')}
                          </span>
                        ) : null}
                      </td>
                      <td className="mono">
                        {row.cpu_percent !== null ? `${row.cpu_percent.toFixed(1)}%` : '--'}
                      </td>
                      <td className="mono">
                        {percentOf(row.mem_used_bytes, row.mem_total_bytes).toFixed(1)}% (
                        {formatBytes(row.mem_used_bytes)}/{formatBytes(row.mem_total_bytes)})
                      </td>
                      <td className="mono">
                        {percentOf(row.disk_used_bytes, row.disk_total_bytes).toFixed(1)}% (
                        {formatBytes(row.disk_used_bytes)}/{formatBytes(row.disk_total_bytes)})
                      </td>
                      <td className="mono">
                        {row.load_1 !== null
                          ? `${row.load_1.toFixed(2)} / ${row.load_5?.toFixed(2) ?? '-'} / ${row.load_15?.toFixed(2) ?? '-'}`
                          : '--'}
                      </td>
                      <td className="mono">
                        ↓{formatSpeed(row.net_rx_bps)} ↑{formatSpeed(row.net_tx_bps)}
                      </td>
                      <td>
                        <button
                          type="button"
                          className="md-icon-btn"
                          style={{ width: 30, height: 30, color: 'var(--pp-down)' }}
                          onClick={() => setPendingSingleDeleteId(row.id)}
                          title={t(lang, 'deleteSoft')}
                        >
                          <Trash2 size={13} />
                        </button>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={9} style={{ textAlign: 'center', padding: 32, color: 'var(--md-sys-color-on-surface-variant)' }}>
                      {t(lang, 'noDataWindow')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="pp-mobile-cards">
            {metricsData && metricsData.items.length > 0 ? (
              metricsData.items.map((row) => (
                <div key={row.id} className="md-panel" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(row.id)}
                        onChange={() => toggleSelectOne(row.id)}
                      />
                      <strong>{row.target_name}</strong>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span className="mono" style={{ fontSize: 11 }}>{formatDateTime(row.recorded_at, lang)}</span>
                      <button
                        type="button"
                        className="md-icon-btn"
                        style={{ width: 28, height: 28, color: 'var(--pp-down)' }}
                        onClick={() => setPendingSingleDeleteId(row.id)}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                  <div className="mono" style={{ fontSize: 12, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4 }}>
                    <span>CPU: {row.cpu_percent !== null ? `${row.cpu_percent.toFixed(1)}%` : '--'}</span>
                    <span>RAM: {percentOf(row.mem_used_bytes, row.mem_total_bytes).toFixed(1)}%</span>
                    <span>Disk: {percentOf(row.disk_used_bytes, row.disk_total_bytes).toFixed(1)}%</span>
                    <span>↓{formatSpeed(row.net_rx_bps)}</span>
                  </div>
                </div>
              ))
            ) : (
              <div className="md-panel" style={{ textAlign: 'center', padding: 28, color: 'var(--md-sys-color-on-surface-variant)' }}>
                {t(lang, 'noDataWindow')}
              </div>
            )}
          </div>
        </>
      )}

      {/* Automatic Pagination Bar */}
      <div
        className="md-panel"
        style={{
          padding: '12px 16px',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
        }}
      >
        <span className="mono" style={{ fontSize: 12.5, color: 'var(--md-sys-color-on-surface-variant)' }}>
          {activeTotal.toLocaleString()} {t(lang, 'recordsTotal')} ·{' '}
          {t(lang, 'pageOf', { page, total: activeTotalPages })}
        </span>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            type="button"
            className="md-btn md-btn--outlined md-btn--sm"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            <ChevronLeft size={14} /> {t(lang, 'prevPage')}
          </button>
          <button
            type="button"
            className="md-btn md-btn--outlined md-btn--sm"
            disabled={page >= activeTotalPages}
            onClick={() => setPage((p) => Math.min(activeTotalPages, p + 1))}
          >
            {t(lang, 'nextPage')} <ChevronRight size={14} />
          </button>
        </div>
      </div>

      {/* Single Row Immediate Delete Dialog Card */}
      <ConfirmDialog
        open={pendingSingleDeleteId !== null}
        title={t(lang, 'customPurgeTitle')}
        message={t(lang, 'deleteRowConfirm')}
        confirmLabel={t(lang, 'purgeExecuteBtn')}
        cancelLabel={t(lang, 'cancel')}
        tone="danger"
        busy={deleting}
        onConfirm={executeSingleDelete}
        onCancel={() => setPendingSingleDeleteId(null)}
      />

      {/* Multi-Select Immediate Delete Dialog Card */}
      <ConfirmDialog
        open={confirmSelectedOpen}
        title={t(lang, 'customPurgeTitle')}
        message={t(lang, 'deleteSelectedConfirm', { count: selectedIds.length })}
        confirmLabel={t(lang, 'purgeExecuteBtn')}
        cancelLabel={t(lang, 'cancel')}
        tone="danger"
        busy={deleting}
        onConfirm={executeSelectedDelete}
        onCancel={() => setConfirmSelectedOpen(false)}
      />

      {/* Custom Data Removal Modal Card (Spring-Animated M3 Dialog) */}
      <MdModal
        open={purgeModalOpen}
        onClose={() => (!deleting ? setPurgeModalOpen(false) : undefined)}
        maxWidth={540}
        asForm
        onSubmit={executeCustomPurge}
      >
        <div className="md-modal-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span
              style={{
                width: 38,
                height: 38,
                borderRadius: '50%',
                background: 'var(--pp-down-container)',
                color: 'var(--pp-on-down-container)',
                display: 'grid',
                placeItems: 'center',
              }}
            >
              <ShieldAlert size={19} />
            </span>
            <h3 className="md-modal-title">{t(lang, 'customPurgeTitle')}</h3>
          </div>
          <button
            type="button"
            className="md-icon-btn"
            onPointerDown={triggerMdRipple}
            onClick={() => setPurgeModalOpen(false)}
            disabled={deleting}
          >
            <X size={16} />
          </button>
        </div>

            <div className="md-modal-body">
              <p style={{ margin: 0, fontSize: 13, color: 'var(--pp-down)', fontWeight: 500 }}>
                {t(lang, 'customPurgeDesc')}
              </p>

              <div className="md-field">
                <label className="md-label">{t(lang, 'purgeScope')}</label>
                <select
                  className="md-select"
                  value={purgeScope}
                  onChange={(e) => setPurgeScope(e.target.value as 'probes' | 'metrics' | 'both')}
                >
                  <option value="probes">{t(lang, 'purgeScopeProbes')}</option>
                  <option value="metrics">{t(lang, 'purgeScopeMetrics')}</option>
                  <option value="both">{t(lang, 'purgeScopeBoth')}</option>
                </select>
              </div>

              <div className="pp-form-grid">
                <div className="md-field">
                  <label className="md-label">{t(lang, 'filterTarget')}</label>
                  <select
                    className="md-select"
                    value={purgeTargetId}
                    onChange={(e) => setPurgeTargetId(e.target.value)}
                  >
                    <option value="all">{t(lang, 'allTargets')}</option>
                    {targets.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                        {item.deleted_at ? ` [${t(lang, 'deletedBadge')}]` : ''}
                      </option>
                    ))}
                  </select>
                </div>

                {purgeScope !== 'metrics' ? (
                  <div className="md-field">
                    <label className="md-label">{t(lang, 'filterStatus')}</label>
                    <select
                      className="md-select"
                      value={purgeStatus}
                      onChange={(e) => setPurgeStatus(e.target.value)}
                    >
                      <option value="all">{t(lang, 'filterAll')}</option>
                      <option value="up">{t(lang, 'statusUp')}</option>
                      <option value="degraded">{t(lang, 'statusDegraded')}</option>
                      <option value="down">{t(lang, 'statusDown')}</option>
                    </select>
                  </div>
                ) : null}
              </div>

              <div className="md-field">
                <label className="md-label">{t(lang, 'timeRange')}</label>
                <select
                  className="md-select"
                  value={purgeTimePreset}
                  onChange={(e) => setPurgeTimePreset(e.target.value as TimePreset)}
                >
                  <option value="all">{t(lang, 'timeAll')}</option>
                  <option value="1h">{t(lang, 'time1h')}</option>
                  <option value="24h">{t(lang, 'time24h')}</option>
                  <option value="7d">{t(lang, 'time7d')}</option>
                  <option value="30d">{t(lang, 'time30d')}</option>
                  <option value="custom">{t(lang, 'timeCustom')}</option>
                </select>
              </div>

              {purgeTimePreset === 'custom' ? (
                <div className="pp-form-grid">
                  <div className="md-field">
                    <label className="md-label">{t(lang, 'fromTime')}</label>
                    <input
                      type="datetime-local"
                      className="md-input mono"
                      value={purgeFrom}
                      onChange={(e) => setPurgeFrom(e.target.value)}
                    />
                  </div>
                  <div className="md-field">
                    <label className="md-label">{t(lang, 'toTime')}</label>
                    <input
                      type="datetime-local"
                      className="md-input mono"
                      value={purgeTo}
                      onChange={(e) => setPurgeTo(e.target.value)}
                    />
                  </div>
                </div>
              ) : null}
            </div>

            <div className="md-modal-foot">
              <button
                type="button"
                className="md-btn md-btn--text"
                onPointerDown={triggerMdRipple}
                onClick={() => setPurgeModalOpen(false)}
                disabled={deleting}
              >
                {t(lang, 'cancel')}
              </button>
              <button type="submit" className="md-btn md-btn--danger" onPointerDown={triggerMdRipple} disabled={deleting}>
                <Trash2 size={14} />
                <span>{t(lang, 'purgeExecuteBtn')}</span>
              </button>
            </div>
      </MdModal>
    </div>
  );
}
