import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Box,
  Check,
  Copy,
  Eye,
  EyeOff,
  Globe,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Server,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import type { Lang } from '@client/i18n';
import { t } from '@client/i18n';
import {
  buildContainerAgentScript,
  buildLinuxAgentScript,
  buildSingleShotCurl,
} from '@client/lib/agentScript';
import { api } from '@client/lib/api';
import { formatInterval, formatRelativeTime } from '@client/lib/format';
import type { AdminTarget, TargetKind, WarningRule, WarningRuleType } from '@shared/types';
import {
  ConfirmDialog,
  MdModal,
  MdSegmentedControl,
  MdSurfaceCard,
  PulseBeacon,
  triggerMdRipple,
} from './PulsePrimitives';

interface AdminTargetsTabProps {
  lang: Lang;
  onToast: (msg: string) => void;
}

interface TargetFormState {
  id?: string;
  kind: TargetKind;
  name: string;
  group_name: string;
  sort_order: number;
  visible: boolean;
  interval_sec: number;
  url: string;
  http_method: 'GET' | 'HEAD';
  expected_status: string;
  timeout_ms: number;
  keyword: string;
  is_container: boolean;
  warning_rules: WarningRule[];
}

const EMPTY_FORM: TargetFormState = {
  kind: 'http',
  name: '',
  group_name: '',
  sort_order: 0,
  visible: true,
  interval_sec: 60,
  url: 'https://',
  http_method: 'GET',
  expected_status: '200-399',
  timeout_ms: 10000,
  keyword: '',
  is_container: false,
  warning_rules: [],
};

function clampStatusWord(raw: string): string {
  return Array.from(raw).slice(0, 5).join('');
}

function makeDefaultRule(type: WarningRuleType, lang: Lang): WarningRule {
  const id = `r-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  switch (type) {
    case 'latency_gt':
      return { id, type, enabled: true, threshold: 800, label: lang === 'zh' ? '拥挤' : 'Slow' };
    case 'status_code':
      return { id, type, enabled: true, value: '403,429,503', label: lang === 'zh' ? '受限' : 'Limit' };
    case 'bot_challenge':
      return { id, type, enabled: true, value: '', label: lang === 'zh' ? '人机验证' : 'WAF' };
    case 'body_contains':
      return { id, type, enabled: true, value: '', label: lang === 'zh' ? '维护中' : 'Maint' };
    case 'body_missing':
      return { id, type, enabled: true, value: '', label: lang === 'zh' ? '内容异常' : 'Warn' };
    case 'cpu_gt':
      return { id, type, enabled: true, threshold: 80, label: lang === 'zh' ? '高负载' : 'CPU' };
    case 'mem_gt':
      return { id, type, enabled: true, threshold: 85, label: lang === 'zh' ? '内存紧' : 'RAM' };
    case 'disk_gt':
      return { id, type, enabled: true, threshold: 90, label: lang === 'zh' ? '磁盘满' : 'Disk' };
    case 'load1_gt':
      return { id, type, enabled: true, threshold: 4, label: lang === 'zh' ? '拥挤' : 'Load' };
  }
}

export function AdminTargetsTab({ lang, onToast }: AdminTargetsTabProps) {
  const [targets, setTargets] = useState<AdminTarget[]>([]);
  const [loading, setLoading] = useState(true);
  const [showDeleted, setShowDeleted] = useState(false);
  const [probingId, setProbingId] = useState<string | null>(null);
  const [sweeping, setSweeping] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<TargetFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [agentTarget, setAgentTarget] = useState<AdminTarget | null>(null);
  const [agentScriptMode, setAgentScriptMode] = useState<'standard' | 'container'>('standard');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const openAgentModal = (target: AdminTarget) => {
    setAgentTarget(target);
    setAgentScriptMode(target.is_container ? 'container' : 'standard');
  };
  const [confirmDelete, setConfirmDelete] = useState<AdminTarget | null>(null);
  const [confirmRotate, setConfirmRotate] = useState<AdminTarget | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const loadTargets = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getAdminTargets(true);
      setTargets(res.targets);
    } catch (e) {
      onToast(e instanceof Error ? e.message : 'Failed to load targets');
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void loadTargets();
  }, [loadTargets]);

  const visibleList = targets.filter((item) => (showDeleted ? true : item.deleted_at === null));

  const openCreate = (kind: TargetKind) => {
    setForm({
      ...EMPTY_FORM,
      kind,
      url: kind === 'http' ? 'https://' : '',
      interval_sec: 60,
      is_container: false,
      warning_rules: [],
    });
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (item: AdminTarget) => {
    setForm({
      id: item.id,
      kind: item.kind,
      name: item.name,
      group_name: item.group_name,
      sort_order: item.sort_order,
      visible: item.visible,
      interval_sec: item.interval_sec,
      url: item.url || '',
      http_method: item.http_method,
      expected_status: item.expected_status,
      timeout_ms: item.timeout_ms,
      keyword: item.keyword || '',
      is_container: Boolean(item.is_container),
      warning_rules: Array.isArray(item.warning_rules) ? item.warning_rules.map((r) => ({ ...r })) : [],
    });
    setFormError(null);
    setModalOpen(true);
  };

  const addRule = (type: WarningRuleType) => {
    setForm((f) => ({
      ...f,
      warning_rules: [...f.warning_rules, makeDefaultRule(type, lang)],
    }));
  };

  const updateRule = (id: string, patch: Partial<WarningRule>) => {
    setForm((f) => ({
      ...f,
      warning_rules: f.warning_rules.map((r) => {
        if (r.id !== id) return r;
        const next = { ...r, ...patch };
        if (patch.type && patch.type !== r.type) {
          const def = makeDefaultRule(patch.type, lang);
          next.threshold = def.threshold;
          next.value = def.value;
          if (!r.label) next.label = def.label;
        }
        if (typeof next.label === 'string') {
          next.label = clampStatusWord(next.label);
        }
        return next;
      }),
    }));
  };

  const removeRule = (id: string) => {
    setForm((f) => ({
      ...f,
      warning_rules: f.warning_rules.filter((r) => r.id !== id),
    }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    try {
      const payload = {
        kind: form.kind,
        name: form.name.trim(),
        group_name: form.group_name.trim(),
        sort_order: Number(form.sort_order) || 0,
        visible: form.visible,
        interval_sec: Number(form.interval_sec) || 60,
        url: form.kind === 'http' ? form.url.trim() : null,
        http_method: form.http_method,
        expected_status: form.expected_status.trim() || '200-399',
        timeout_ms: Number(form.timeout_ms) || 10000,
        keyword: form.keyword.trim() || null,
        is_container: form.kind === 'server' ? form.is_container : false,
        warning_rules: form.warning_rules,
      };
      if (form.id) {
        await api.updateTarget(form.id, payload);
      } else {
        const created = await api.createTarget(payload);
        if (created.target && created.target.kind === 'server') {
          openAgentModal(created.target);
        }
      }
      setModalOpen(false);
      onToast(t(lang, 'targetSaved'));
      await loadTargets();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleVisibility = async (item: AdminTarget) => {
    try {
      await api.updateTarget(item.id, { visible: !item.visible });
      await loadTargets();
    } catch (e) {
      onToast(e instanceof Error ? e.message : 'Update failed');
    }
  };

  const executeSoftDelete = async () => {
    if (!confirmDelete) return;
    setConfirmBusy(true);
    try {
      await api.deleteTarget(confirmDelete.id);
      setConfirmDelete(null);
      onToast(t(lang, 'targetDeleted'));
      await loadTargets();
    } catch (e) {
      onToast(e instanceof Error ? e.message : 'Delete failed');
    } finally {
      setConfirmBusy(false);
    }
  };

  const handleRestore = async (item: AdminTarget) => {
    try {
      await api.restoreTarget(item.id);
      onToast(t(lang, 'targetRestored'));
      await loadTargets();
    } catch (e) {
      onToast(e instanceof Error ? e.message : 'Restore failed');
    }
  };

  const handleProbeNow = async (item: AdminTarget) => {
    setProbingId(item.id);
    try {
      const res = await api.probeTargetNow(item.id);
      onToast(
        `${t(lang, 'probeComplete')}: ${res.outcome.status.toUpperCase()} (${res.outcome.latency_ms}ms)`
      );
      await loadTargets();
    } catch (e) {
      onToast(e instanceof Error ? e.message : 'Probe failed');
    } finally {
      setProbingId(null);
    }
  };

  const handleSweepNow = async () => {
    setSweeping(true);
    try {
      const res = await api.runSweepNow();
      onToast(`HTTP: ${res.httpProbed}, Offline: ${res.serversMarkedDown}`);
      await loadTargets();
    } catch (e) {
      onToast(e instanceof Error ? e.message : 'Sweep failed');
    } finally {
      setSweeping(false);
    }
  };

  const executeRotateToken = async () => {
    if (!confirmRotate) return;
    setConfirmBusy(true);
    try {
      const res = await api.rotateServerToken(confirmRotate.id);
      setAgentTarget((prev) =>
        prev && prev.id === confirmRotate.id ? { ...prev, agent_token: res.agent_token } : prev
      );
      setConfirmRotate(null);
      onToast(t(lang, 'savedSuccess'));
      await loadTargets();
    } catch (e) {
      onToast(e instanceof Error ? e.message : 'Rotate failed');
    } finally {
      setConfirmBusy(false);
    }
  };

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      onToast(t(lang, 'copied'));
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      onToast('Clipboard unavailable');
    }
  };

  const reportEndpoint = `${window.location.origin}/api/agent/report`;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="pp-toolbar" style={{ marginBottom: 0 }}>
        <div className="pp-toolbar-left">
          <button type="button" className="md-btn md-btn--filled" onPointerDown={triggerMdRipple} onClick={() => openCreate('http')}>
            <Plus size={16} />
            <span>{t(lang, 'addWebsite')}</span>
          </button>
          <button type="button" className="md-btn md-btn--tonal" onPointerDown={triggerMdRipple} onClick={() => openCreate('server')}>
            <Server size={15} />
            <span>{t(lang, 'addServer')}</span>
          </button>
          <button
            type="button"
            className="md-btn md-btn--outlined"
            onPointerDown={triggerMdRipple}
            onClick={handleSweepNow}
            disabled={sweeping}
          >
            <RefreshCw size={14} />
            <span>{t(lang, 'sweepNow')}</span>
          </button>
        </div>

        <label className="md-switch">
          <input
            type="checkbox"
            checked={showDeleted}
            onChange={(e) => setShowDeleted(e.target.checked)}
          />
          <span className="md-switch-track">
            <span className="md-switch-thumb" />
          </span>
          <span style={{ fontSize: 13, fontWeight: 500 }}>{t(lang, 'showDeletedTargets')}</span>
        </label>
      </div>

      {loading ? (
        <div className="md-panel" style={{ padding: 36, textAlign: 'center', color: 'var(--md-sys-color-on-surface-variant)' }}>
          Loading...
        </div>
      ) : visibleList.length === 0 ? (
        <div className="md-panel" style={{ padding: 40, textAlign: 'center', color: 'var(--md-sys-color-on-surface-variant)' }}>
          {t(lang, 'statusEmpty')}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {visibleList.map((item, idx) => {
            const isDeleted = item.deleted_at !== null;
            return (
              <MdSurfaceCard
                key={item.id}
                enterIndex={idx}
                className="md-panel"
                style={{
                  padding: 18,
                  opacity: isDeleted ? 0.72 : 1,
                  borderStyle: isDeleted ? 'dashed' : 'solid',
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 14,
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: 5, minWidth: 0, flex: '1 1 200px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    {!isDeleted ? <PulseBeacon status={item.last_status} /> : null}
                    <strong style={{ fontSize: 15 }}>{item.name}</strong>
                    <span className="pp-badge pp-badge--neutral">
                      {item.kind === 'http' ? <Globe size={11} /> : <Server size={11} />}
                      {item.kind === 'http' ? 'HTTPS' : 'SERVER'}
                    </span>
                    {item.kind === 'server' && item.is_container ? (
                      <span className="pp-badge pp-badge--neutral" title={t(lang, 'serverEnvContainer')}>
                        <Box size={11} />
                        {t(lang, 'containerBadgeAdmin')}
                      </span>
                    ) : null}
                    {item.warning_rules && item.warning_rules.length > 0 ? (
                      <span className="pp-badge pp-badge--degraded" style={{ padding: '3px 9px' }}>
                        <AlertTriangle size={11} />
                        {item.last_status === 'degraded' && item.last_warning_label
                          ? item.last_warning_label
                          : `${item.warning_rules.length}`}
                      </span>
                    ) : null}
                    {item.group_name ? <span className="pp-badge pp-badge--neutral">{item.group_name}</span> : null}
                    {!item.visible && !isDeleted ? (
                      <span className="pp-badge pp-badge--warn">{t(lang, 'hiddenBadge')}</span>
                    ) : null}
                    {isDeleted ? <span className="pp-badge pp-badge--down">{t(lang, 'deletedBadge')}</span> : null}
                  </div>

                  <div
                    className="mono"
                    style={{
                      fontSize: 12,
                      color: 'var(--md-sys-color-on-surface-variant)',
                      display: 'flex',
                      flexWrap: 'wrap',
                      gap: '4px 14px',
                    }}
                  >
                    <span>ID: {item.id.slice(0, 8)}</span>
                    {item.url ? <span style={{ wordBreak: 'break-all' }}>{item.url}</span> : null}
                    <span>
                      {t(lang, 'interval')}: {formatInterval(item.interval_sec, lang)}
                    </span>
                    <span>
                      {t(lang, 'lastCheck')}: {formatRelativeTime(item.last_checked_at, lang)}
                    </span>
                    {item.last_latency_ms !== null ? <span>{item.last_latency_ms}ms</span> : null}
                  </div>
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                  {!isDeleted ? (
                    <>
                      <button
                        type="button"
                        className="md-btn md-btn--outlined md-btn--sm"
                        onClick={() => handleToggleVisibility(item)}
                        title={t(lang, 'visibleOnHome')}
                      >
                        {item.visible ? <Eye size={14} /> : <EyeOff size={14} />}
                      </button>

                      {item.kind === 'http' ? (
                        <button
                          type="button"
                          className="md-btn md-btn--outlined md-btn--sm"
                          onClick={() => handleProbeNow(item)}
                          disabled={probingId === item.id}
                        >
                          <Play size={13} />
                          <span>{t(lang, 'probeNow')}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="md-btn md-btn--tonal md-btn--sm"
                          onClick={() => openAgentModal(item)}
                        >
                          <Terminal size={13} />
                          <span>{t(lang, 'agentSetup')}</span>
                        </button>
                      )}

                      <button
                        type="button"
                        className="md-btn md-btn--outlined md-btn--sm"
                        onClick={() => openEdit(item)}
                      >
                        <Pencil size={13} />
                      </button>

                      <button
                        type="button"
                        className="md-btn md-btn--danger md-btn--sm"
                        onClick={() => setConfirmDelete(item)}
                      >
                        <Trash2 size={13} />
                        <span>{t(lang, 'deleteSoft')}</span>
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="md-btn md-btn--tonal md-btn--sm"
                      onClick={() => handleRestore(item)}
                    >
                      <RotateCcw size={13} />
                      <span>{t(lang, 'restore')}</span>
                    </button>
                  )}
                </div>
              </MdSurfaceCard>
            );
          })}
        </div>
      )}

      {/* Create / Edit Target Modal (Spring-Animated M3 Dialog) */}
      <MdModal open={modalOpen} onClose={() => setModalOpen(false)} asForm onSubmit={handleSave}>
        <div className="md-modal-head">
          <h3 className="md-modal-title">
            {form.id ? t(lang, 'editTarget') : form.kind === 'http' ? t(lang, 'addWebsite') : t(lang, 'addServer')}
          </h3>
          <button type="button" className="md-icon-btn" onPointerDown={triggerMdRipple} onClick={() => setModalOpen(false)}>
            <X size={16} />
          </button>
        </div>

            <div className="md-modal-body">
              {form.id ? (
                <div className="md-field">
                  <span className="md-label">{t(lang, 'targetId')}</span>
                  <input className="md-input mono" value={form.id} readOnly style={{ opacity: 0.78 }} />
                  <span className="md-help">{t(lang, 'targetIdHint')}</span>
                </div>
              ) : (
                <div className="md-chip-group" style={{ alignSelf: 'flex-start' }}>
                  <button
                    type="button"
                    className={`md-chip ${form.kind === 'http' ? 'md-chip--active' : ''}`}
                    onClick={() =>
                      setForm((f) => ({
                        ...f,
                        kind: 'http',
                        url: f.url || 'https://',
                        is_container: false,
                        warning_rules: [],
                      }))
                    }
                  >
                    <Globe size={13} /> {t(lang, 'kindHttp')}
                  </button>
                  <button
                    type="button"
                    className={`md-chip ${form.kind === 'server' ? 'md-chip--active' : ''}`}
                    onClick={() =>
                      setForm((f) => ({
                        ...f,
                        kind: 'server',
                        warning_rules: [],
                      }))
                    }
                  >
                    <Server size={13} /> {t(lang, 'kindServer')}
                  </button>
                </div>
              )}

              <div className="pp-form-grid">
                <div className="md-field">
                  <label className="md-label">{t(lang, 'name')} *</label>
                  <input
                    className="md-input"
                    required
                    value={form.name}
                    onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                    placeholder={form.kind === 'http' ? 'Main Website' : 'Tokyo Edge Node'}
                  />
                </div>
                <div className="md-field">
                  <label className="md-label">{t(lang, 'groupName')}</label>
                  <input
                    className="md-input"
                    value={form.group_name}
                    onChange={(e) => setForm((f) => ({ ...f, group_name: e.target.value }))}
                    placeholder="Production / API / Asia"
                  />
                </div>
              </div>

              {form.kind === 'http' ? (
                <>
                  <div className="md-field">
                    <label className="md-label">{t(lang, 'url')} *</label>
                    <input
                      className="md-input mono"
                      type="url"
                      required
                      value={form.url}
                      onChange={(e) => setForm((f) => ({ ...f, url: e.target.value }))}
                      placeholder="https://example.com"
                    />
                  </div>

                  <div className="pp-form-grid">
                    <div className="md-field">
                      <label className="md-label">{t(lang, 'httpMethod')}</label>
                      <select
                        className="md-select"
                        value={form.http_method}
                        onChange={(e) =>
                          setForm((f) => ({ ...f, http_method: e.target.value === 'HEAD' ? 'HEAD' : 'GET' }))
                        }
                      >
                        <option value="GET">GET</option>
                        <option value="HEAD">HEAD</option>
                      </select>
                    </div>
                    <div className="md-field">
                      <label className="md-label">{t(lang, 'expectedStatus')}</label>
                      <input
                        className="md-input mono"
                        value={form.expected_status}
                        onChange={(e) => setForm((f) => ({ ...f, expected_status: e.target.value }))}
                        placeholder="200-399"
                      />
                      <span className="md-help">{t(lang, 'expectedStatusHint')}</span>
                    </div>
                  </div>

                  <div className="pp-form-grid">
                    <div className="md-field">
                      <label className="md-label">{t(lang, 'timeoutMs')}</label>
                      <input
                        className="md-input mono"
                        type="number"
                        min={1000}
                        max={30000}
                        step={500}
                        value={form.timeout_ms}
                        onChange={(e) => setForm((f) => ({ ...f, timeout_ms: Number(e.target.value) }))}
                      />
                    </div>
                    <div className="md-field">
                      <label className="md-label">{t(lang, 'keywordOptional')}</label>
                      <input
                        className="md-input"
                        value={form.keyword}
                        onChange={(e) => setForm((f) => ({ ...f, keyword: e.target.value }))}
                        placeholder="Optional text in HTML/JSON"
                      />
                      <span className="md-help">{t(lang, 'keywordHint')}</span>
                    </div>
                  </div>
                </>
              ) : (
                <div className="md-field">
                  <label className="md-label">{t(lang, 'serverEnvLabel')}</label>
                  <MdSegmentedControl
                    options={[
                      {
                        value: 'standard' as const,
                        label: (
                          <>
                            <Server size={13} />
                            <span>{t(lang, 'serverEnvStandard')}</span>
                          </>
                        ),
                      },
                      {
                        value: 'container' as const,
                        label: (
                          <>
                            <Box size={13} />
                            <span>{t(lang, 'serverEnvContainer')}</span>
                          </>
                        ),
                      },
                    ]}
                    value={form.is_container ? 'container' : 'standard'}
                    onChange={(next) => setForm((f) => ({ ...f, is_container: next === 'container' }))}
                    ariaLabel={t(lang, 'serverEnvLabel')}
                  />
                  <span className="md-help">{t(lang, 'serverEnvHint')}</span>
                </div>
              )}

              {/* Custom Composable Yellow (Degraded) Warning Rules */}
              <div className="pp-rules-box">
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <AlertTriangle size={16} style={{ color: 'var(--pp-warn-strong)', flexShrink: 0 }} />
                    <strong style={{ fontSize: 13.5 }}>{t(lang, 'warningRulesTitle')}</strong>
                    <span className="pp-badge pp-badge--degraded" style={{ padding: '2px 8px', fontSize: 11 }}>
                      {form.warning_rules.length}
                    </span>
                  </div>
                </div>
                <span className="md-help" style={{ marginTop: -4 }}>
                  {t(lang, 'warningRulesHint')}
                </span>

                {form.warning_rules.length === 0 ? (
                  <div style={{ fontSize: 12.5, color: 'var(--md-sys-color-on-surface-variant)', padding: '4px 0' }}>
                    {t(lang, 'noWarningRulesYet')}
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {form.warning_rules.map((rule) => {
                      const isNumeric =
                        rule.type === 'latency_gt' ||
                        rule.type === 'cpu_gt' ||
                        rule.type === 'mem_gt' ||
                        rule.type === 'disk_gt' ||
                        rule.type === 'load1_gt';
                      return (
                        <div key={rule.id} className="pp-rule-item">
                          <div className="pp-rule-grid">
                            <select
                              className="md-select"
                              style={{ minHeight: 38, padding: '6px 10px', fontSize: 13 }}
                              value={rule.type}
                              onChange={(e) => updateRule(rule.id, { type: e.target.value as WarningRuleType })}
                              aria-label={t(lang, 'ruleTypeLabel')}
                            >
                              {form.kind === 'http' ? (
                                <>
                                  <option value="latency_gt">{t(lang, 'ruleLatencyGt')}</option>
                                  <option value="status_code">{t(lang, 'ruleStatusCode')}</option>
                                  <option value="bot_challenge">{t(lang, 'ruleBotChallenge')}</option>
                                  <option value="body_contains">{t(lang, 'ruleBodyContains')}</option>
                                  <option value="body_missing">{t(lang, 'ruleBodyMissing')}</option>
                                </>
                              ) : (
                                <>
                                  <option value="cpu_gt">{t(lang, 'ruleCpuGt')}</option>
                                  <option value="mem_gt">{t(lang, 'ruleMemGt')}</option>
                                  <option value="disk_gt">{t(lang, 'ruleDiskGt')}</option>
                                  <option value="load1_gt">{t(lang, 'ruleLoad1Gt')}</option>
                                </>
                              )}
                            </select>

                            {isNumeric ? (
                              <input
                                className="md-input mono"
                                style={{ minHeight: 38, padding: '6px 10px', fontSize: 13 }}
                                type="number"
                                step={rule.type === 'load1_gt' ? '0.1' : '1'}
                                min={rule.type === 'latency_gt' ? 50 : rule.type === 'load1_gt' ? 0.1 : 1}
                                max={rule.type === 'latency_gt' ? 30000 : rule.type === 'load1_gt' ? 1000 : 100}
                                value={rule.threshold ?? ''}
                                onChange={(e) => updateRule(rule.id, { threshold: Number(e.target.value) })}
                                placeholder={t(lang, 'ruleThresholdLabel')}
                                aria-label={t(lang, 'ruleThresholdLabel')}
                              />
                            ) : (
                              <input
                                className="md-input mono"
                                style={{ minHeight: 38, padding: '6px 10px', fontSize: 13 }}
                                value={rule.value ?? ''}
                                onChange={(e) => updateRule(rule.id, { value: e.target.value })}
                                placeholder={
                                  rule.type === 'status_code'
                                    ? t(lang, 'ruleStatusCodePlaceholder')
                                    : rule.type === 'bot_challenge'
                                      ? t(lang, 'ruleBotChallengePlaceholder')
                                      : t(lang, 'ruleBodyTextPlaceholder')
                                }
                                aria-label={t(lang, 'ruleValueLabel')}
                              />
                            )}

                            <input
                              className="md-input"
                              style={{ minHeight: 38, padding: '6px 10px', fontSize: 13 }}
                              maxLength={5}
                              value={rule.label ?? ''}
                              onChange={(e) => updateRule(rule.id, { label: clampStatusWord(e.target.value) })}
                              placeholder={t(lang, 'ruleStatusWordPlaceholder')}
                              title={t(lang, 'ruleStatusWordLabel')}
                              aria-label={t(lang, 'ruleStatusWordLabel')}
                            />

                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, justifyContent: 'flex-end' }}>
                              <input
                                type="checkbox"
                                checked={rule.enabled !== false}
                                onChange={(e) => updateRule(rule.id, { enabled: e.target.checked })}
                                title="Enabled"
                                style={{ width: 16, height: 16, accentColor: 'var(--pp-warn-strong)' }}
                              />
                              <button
                                type="button"
                                className="md-icon-btn"
                                style={{ width: 32, height: 32, color: 'var(--pp-down)' }}
                                onClick={() => removeRule(rule.id)}
                                aria-label={t(lang, 'deleteSoft')}
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="md-chip-group">
                  {form.kind === 'http' ? (
                    <>
                      <button type="button" className="md-chip" onClick={() => addRule('latency_gt')}>
                        <Plus size={12} /> {t(lang, 'ruleLatencyGt')}
                      </button>
                      <button type="button" className="md-chip" onClick={() => addRule('status_code')}>
                        <Plus size={12} /> {t(lang, 'ruleStatusCode')}
                      </button>
                      <button type="button" className="md-chip" onClick={() => addRule('bot_challenge')}>
                        <Plus size={12} /> {t(lang, 'ruleBotChallenge')}
                      </button>
                      <button type="button" className="md-chip" onClick={() => addRule('body_contains')}>
                        <Plus size={12} /> {t(lang, 'ruleBodyContains')}
                      </button>
                    </>
                  ) : (
                    <>
                      <button type="button" className="md-chip" onClick={() => addRule('cpu_gt')}>
                        <Plus size={12} /> {t(lang, 'ruleCpuGt')}
                      </button>
                      <button type="button" className="md-chip" onClick={() => addRule('mem_gt')}>
                        <Plus size={12} /> {t(lang, 'ruleMemGt')}
                      </button>
                      <button type="button" className="md-chip" onClick={() => addRule('disk_gt')}>
                        <Plus size={12} /> {t(lang, 'ruleDiskGt')}
                      </button>
                      <button type="button" className="md-chip" onClick={() => addRule('load1_gt')}>
                        <Plus size={12} /> {t(lang, 'ruleLoad1Gt')}
                      </button>
                    </>
                  )}
                </div>
              </div>

              <div className="pp-form-grid">
                <div className="md-field">
                  <label className="md-label">{t(lang, 'probeIntervalSec')}</label>
                  <input
                    className="md-input mono"
                    type="number"
                    min={form.kind === 'http' ? 60 : 15}
                    max={86400}
                    value={form.interval_sec}
                    onChange={(e) => setForm((f) => ({ ...f, interval_sec: Number(e.target.value) }))}
                  />
                  <span className="md-help">
                    {form.kind === 'http' ? t(lang, 'probeIntervalHttpHint') : t(lang, 'probeIntervalServerHint')}
                  </span>
                </div>
                <div className="md-field">
                  <label className="md-label">{t(lang, 'sortOrder')}</label>
                  <input
                    className="md-input mono"
                    type="number"
                    value={form.sort_order}
                    onChange={(e) => setForm((f) => ({ ...f, sort_order: Number(e.target.value) }))}
                  />
                </div>
              </div>

              <label className="md-switch">
                <input
                  type="checkbox"
                  checked={form.visible}
                  onChange={(e) => setForm((f) => ({ ...f, visible: e.target.checked }))}
                />
                <span className="md-switch-track">
                  <span className="md-switch-thumb" />
                </span>
                <span style={{ fontSize: 13.5, fontWeight: 600 }}>{t(lang, 'visibleOnHome')}</span>
              </label>

              {formError ? (
                <div className="pp-badge pp-badge--down" style={{ alignSelf: 'flex-start' }}>
                  {formError}
                </div>
              ) : null}
            </div>

            <div className="md-modal-foot">
              <button type="button" className="md-btn md-btn--text" onPointerDown={triggerMdRipple} onClick={() => setModalOpen(false)}>
                {t(lang, 'cancel')}
              </button>
              <button type="submit" className="md-btn md-btn--filled" onPointerDown={triggerMdRipple} disabled={saving}>
                {form.id ? t(lang, 'save') : t(lang, 'create')}
              </button>
            </div>
      </MdModal>

      {/* Server Agent Setup Modal */}
      <MdModal open={Boolean(agentTarget)} onClose={() => setAgentTarget(null)} wide>
        {agentTarget ? (
          <>
            <div className="md-modal-head">
              <h3 className="md-modal-title">
                {t(lang, 'agentModalTitle')} — {agentTarget.name}
              </h3>
              <button type="button" className="md-icon-btn" onPointerDown={triggerMdRipple} onClick={() => setAgentTarget(null)}>
                <X size={16} />
              </button>
            </div>

            <div className="md-modal-body">
              <p style={{ margin: 0, fontSize: 13, color: 'var(--md-sys-color-on-surface-variant)' }}>
                {t(lang, 'agentModalDesc')}
              </p>

              <div className="pp-form-grid">
                <div className="md-field">
                  <span className="md-label">{t(lang, 'agentEndpointLabel')}</span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <input className="md-input mono" value={reportEndpoint} readOnly />
                    <button
                      type="button"
                      className="md-btn md-btn--outlined md-btn--sm"
                      style={{ height: 40 }}
                      onClick={() => copyText('ep', reportEndpoint)}
                    >
                      {copiedKey === 'ep' ? <Check size={14} /> : <Copy size={14} />}
                    </button>
                  </div>
                </div>

                <div className="md-field">
                  <span className="md-label">{t(lang, 'agentTokenLabel')}</span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <input className="md-input mono" value={agentTarget.agent_token || ''} readOnly />
                    <button
                      type="button"
                      className="md-btn md-btn--outlined md-btn--sm"
                      style={{ height: 40 }}
                      onClick={() => copyText('tok', agentTarget.agent_token || '')}
                    >
                      {copiedKey === 'tok' ? <Check size={14} /> : <Copy size={14} />}
                    </button>
                    <button
                      type="button"
                      className="md-btn md-btn--danger md-btn--sm"
                      style={{ height: 40 }}
                      onClick={() => setConfirmRotate(agentTarget)}
                      title={t(lang, 'rotateToken')}
                    >
                      <RefreshCw size={14} />
                    </button>
                  </div>
                </div>
              </div>

              <div className="md-field">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                  <MdSegmentedControl
                    options={[
                      {
                        value: 'standard' as const,
                        label: (
                          <>
                            <Server size={13} />
                            <span>{t(lang, 'agentModeStandard')}</span>
                          </>
                        ),
                      },
                      {
                        value: 'container' as const,
                        label: (
                          <>
                            <Box size={13} />
                            <span>{t(lang, 'agentModeContainer')}</span>
                          </>
                        ),
                      },
                    ]}
                    value={agentScriptMode}
                    onChange={setAgentScriptMode}
                    ariaLabel="Agent script type"
                  />
                  <button
                    type="button"
                    className="md-btn md-btn--tonal md-btn--sm"
                    onClick={() =>
                      copyText(
                        'script',
                        agentScriptMode === 'container'
                          ? buildContainerAgentScript(
                              reportEndpoint,
                              agentTarget.agent_token || '',
                              agentTarget.interval_sec
                            )
                          : buildLinuxAgentScript(
                              reportEndpoint,
                              agentTarget.agent_token || '',
                              agentTarget.interval_sec
                            )
                      )
                    }
                  >
                    {copiedKey === 'script' ? <Check size={13} /> : <Copy size={13} />}
                    <span>{t(lang, 'copy')}</span>
                  </button>
                </div>
                <pre className="pp-code" style={{ maxHeight: 260 }}>
                  {agentScriptMode === 'container'
                    ? buildContainerAgentScript(
                        reportEndpoint,
                        agentTarget.agent_token || '',
                        agentTarget.interval_sec
                      )
                    : buildLinuxAgentScript(
                        reportEndpoint,
                        agentTarget.agent_token || '',
                        agentTarget.interval_sec
                      )}
                </pre>
              </div>

              <div className="md-field">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span className="md-label">Quick Test Payload (curl)</span>
                  <button
                    type="button"
                    className="md-btn md-btn--outlined md-btn--sm"
                    onClick={() =>
                      copyText('curl', buildSingleShotCurl(reportEndpoint, agentTarget.agent_token || ''))
                    }
                  >
                    {copiedKey === 'curl' ? <Check size={13} /> : <Copy size={13} />}
                    <span>{t(lang, 'copy')}</span>
                  </button>
                </div>
                <pre className="pp-code">
                  {buildSingleShotCurl(reportEndpoint, agentTarget.agent_token || '')}
                </pre>
              </div>
            </div>

            <div className="md-modal-foot">
              <button type="button" className="md-btn md-btn--filled" onPointerDown={triggerMdRipple} onClick={() => setAgentTarget(null)}>
                {t(lang, 'close')}
              </button>
            </div>
          </>
        ) : null}
      </MdModal>

      {/* In-Page MD3 Confirmation Dialogs (no browser native confirm/alert) */}
      <ConfirmDialog
        open={Boolean(confirmDelete)}
        title={t(lang, 'confirmDeleteTargetTitle')}
        message={confirmDelete ? t(lang, 'softDeleteConfirm', { name: confirmDelete.name }) : ''}
        confirmLabel={t(lang, 'deleteSoft')}
        cancelLabel={t(lang, 'cancel')}
        tone="danger"
        busy={confirmBusy}
        onConfirm={executeSoftDelete}
        onCancel={() => setConfirmDelete(null)}
      />

      <ConfirmDialog
        open={Boolean(confirmRotate)}
        title={t(lang, 'rotateTokenConfirmTitle')}
        message={confirmRotate ? t(lang, 'rotateTokenConfirmDesc', { name: confirmRotate.name }) : ''}
        confirmLabel={t(lang, 'rotateToken')}
        cancelLabel={t(lang, 'cancel')}
        tone="warning"
        busy={confirmBusy}
        onConfirm={executeRotateToken}
        onCancel={() => setConfirmRotate(null)}
      />
    </div>
  );
}
