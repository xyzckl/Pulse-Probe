import type {
  AdminTarget,
  DbStats,
  PaginatedResponse,
  ProbeHistoryRow,
  PublicStatusResponse,
  PublicTargetCard,
  ServerMetricsHistoryRow,
  SiteSettings,
} from '@shared/types';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'same-origin',
    ...init,
    headers: {
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers ?? {}),
    },
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new ApiError(
      typeof data.error === 'string' ? data.error : `Request failed (${res.status})`,
      res.status
    );
  }
  return data as T;
}

export const api = {
  // Public
  getPublicConfig: () => apiFetch<Omit<SiteSettings, 'data_retention_hours'>>('/api/public/config'),
  getPublicStatus: (hours?: number) =>
    apiFetch<PublicStatusResponse>(
      hours ? `/api/public/status?hours=${encodeURIComponent(hours)}` : '/api/public/status'
    ),
  getPublicTargetDetail: (id: string, hours?: number) =>
    apiFetch<{ card: PublicTargetCard; window_hours: number; max_window_hours: number }>(
      `/api/public/target/${encodeURIComponent(id)}${hours ? `?hours=${encodeURIComponent(hours)}` : ''}`
    ),

  // Admin Auth
  getAuthStatus: () => apiFetch<{ authenticated: boolean; configured: boolean }>('/api/admin/auth/me'),
  login: (password: string) =>
    apiFetch<{ authenticated: boolean }>('/api/admin/auth/login', {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),
  logout: () => apiFetch<{ authenticated: boolean }>('/api/admin/auth/logout', { method: 'POST' }),

  // Admin Targets
  getAdminTargets: (includeDeleted = true) =>
    apiFetch<{ targets: AdminTarget[] }>(
      `/api/admin/targets?includeDeleted=${includeDeleted ? '1' : '0'}`
    ),
  createTarget: (payload: Record<string, unknown>) =>
    apiFetch<{ target: AdminTarget }>('/api/admin/targets', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateTarget: (id: string, payload: Record<string, unknown>) =>
    apiFetch<{ target: AdminTarget }>(`/api/admin/targets/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteTarget: (id: string) =>
    apiFetch<{ deleted: boolean; id: string }>(`/api/admin/targets/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  restoreTarget: (id: string) =>
    apiFetch<{ target: AdminTarget }>(`/api/admin/targets/${encodeURIComponent(id)}/restore`, {
      method: 'POST',
    }),
  probeTargetNow: (id: string) =>
    apiFetch<{ outcome: { status: string; latency_ms: number; status_code: number | null; error: string | null } }>(
      `/api/admin/targets/${encodeURIComponent(id)}/probe`,
      { method: 'POST' }
    ),
  rotateServerToken: (id: string) =>
    apiFetch<{ agent_token: string }>(`/api/admin/targets/${encodeURIComponent(id)}/rotate-token`, {
      method: 'POST',
    }),

  // Admin History
  getProbeHistory: (params: {
    page: number;
    pageSize: number;
    targetId?: string;
    kind?: string;
    status?: string;
    includeDeleted?: boolean;
    from?: number;
    to?: number;
  }) => {
    const q = new URLSearchParams();
    q.set('page', String(params.page));
    q.set('pageSize', String(params.pageSize));
    if (params.targetId && params.targetId !== 'all') q.set('targetId', params.targetId);
    if (params.kind && params.kind !== 'all') q.set('kind', params.kind);
    if (params.status && params.status !== 'all') q.set('status', params.status);
    q.set('includeDeleted', params.includeDeleted === false ? '0' : '1');
    if (params.from) q.set('from', String(params.from));
    if (params.to) q.set('to', String(params.to));
    return apiFetch<PaginatedResponse<ProbeHistoryRow>>(`/api/admin/history?${q.toString()}`);
  },

  getServerMetricsHistory: (params: {
    page: number;
    pageSize: number;
    targetId?: string;
    includeDeleted?: boolean;
    from?: number;
    to?: number;
  }) => {
    const q = new URLSearchParams();
    q.set('page', String(params.page));
    q.set('pageSize', String(params.pageSize));
    if (params.targetId && params.targetId !== 'all') q.set('targetId', params.targetId);
    q.set('includeDeleted', params.includeDeleted === false ? '0' : '1');
    if (params.from) q.set('from', String(params.from));
    if (params.to) q.set('to', String(params.to));
    return apiFetch<PaginatedResponse<ServerMetricsHistoryRow>>(
      `/api/admin/server-metrics?${q.toString()}`
    );
  },

  deleteHistory: (payload: {
    table: 'probes' | 'metrics' | 'both';
    ids?: number[];
    targetId?: string;
    kind?: string;
    status?: string;
    includeDeleted?: boolean;
    from?: number;
    to?: number;
  }) =>
    apiFetch<{ probeDeleted: number; metricsDeleted: number }>('/api/admin/history/delete', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Admin Settings & Maintenance
  getAdminSettings: () => apiFetch<{ settings: SiteSettings; stats: DbStats }>('/api/admin/settings'),
  updateAdminSettings: (patch: Partial<SiteSettings>) =>
    apiFetch<{ settings: SiteSettings; stats: DbStats }>('/api/admin/settings', {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),
  runCleanupNow: () =>
    apiFetch<{ probeDeleted: number; metricsDeleted: number; retentionHours: number; stats: DbStats }>(
      '/api/admin/maintenance/cleanup',
      { method: 'POST' }
    ),
  runSweepNow: () =>
    apiFetch<{ httpProbed: number; serversMarkedDown: number }>('/api/admin/maintenance/sweep', {
      method: 'POST',
    }),
};
