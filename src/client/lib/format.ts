import type { Lang } from '@client/i18n';

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) return '--';
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(Math.abs(bytes)) / Math.log(1024)));
  const val = bytes / 1024 ** idx;
  return `${val >= 100 ? val.toFixed(0) : val >= 10 ? val.toFixed(1) : val.toFixed(2)} ${units[idx]}`;
}

export function formatSpeed(bps: number | null | undefined): string {
  if (bps === null || bps === undefined || !Number.isFinite(bps)) return '--';
  return `${formatBytes(bps)}/s`;
}

export function formatDuration(sec: number | null | undefined, lang: Lang): string {
  if (sec === null || sec === undefined || !Number.isFinite(sec)) return '--';
  const s = Math.max(0, Math.floor(sec));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (lang === 'zh') {
    if (d > 0) return `${d}天 ${h}时`;
    if (h > 0) return `${h}时 ${m}分`;
    if (m > 0) return `${m}分`;
    return `${s}秒`;
  }
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m`;
  return `${s}s`;
}

export function formatInterval(sec: number, lang: Lang): string {
  if (sec < 60) return lang === 'zh' ? `${sec}秒` : `${sec}s`;
  if (sec % 3600 === 0) {
    const h = sec / 3600;
    return lang === 'zh' ? `${h}小时` : `${h}h`;
  }
  if (sec % 60 === 0) {
    const m = sec / 60;
    return lang === 'zh' ? `${m}分钟` : `${m}m`;
  }
  return lang === 'zh' ? `${sec}秒` : `${sec}s`;
}

export function formatWindowHours(hours: number, lang: Lang): string {
  if (hours < 24) return lang === 'zh' ? `${hours} 小时` : `${hours}h`;
  if (hours % 24 === 0) {
    const d = hours / 24;
    return lang === 'zh' ? `${d} 天` : `${d}d`;
  }
  return lang === 'zh' ? `${hours} 小时` : `${hours}h`;
}

export function formatRelativeTime(ts: number | null | undefined, lang: Lang): string {
  if (!ts) return lang === 'zh' ? '从未' : 'Never';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 10) return lang === 'zh' ? '刚刚' : 'Just now';
  if (diffSec < 60) return lang === 'zh' ? `${diffSec} 秒前` : `${diffSec}s ago`;
  const min = Math.floor(diffSec / 60);
  if (min < 60) return lang === 'zh' ? `${min} 分钟前` : `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return lang === 'zh' ? `${hr} 小时前` : `${hr}h ago`;
  const days = Math.floor(hr / 24);
  return lang === 'zh' ? `${days} 天前` : `${days}d ago`;
}

export function formatDateTime(ts: number | null | undefined, lang: Lang): string {
  if (!ts) return '--';
  const d = new Date(ts);
  return d.toLocaleString(lang === 'zh' ? 'zh-CN' : 'en-US', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

export function formatShortTime(ts: number, lang: Lang): string {
  const d = new Date(ts);
  return d.toLocaleString(lang === 'zh' ? 'zh-CN' : 'en-US', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function percentOf(used: number | null | undefined, total: number | null | undefined): number {
  if (!used || !total || total <= 0) return 0;
  return Math.max(0, Math.min(100, (used / total) * 100));
}
