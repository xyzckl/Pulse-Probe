import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Info, ShieldAlert, X } from 'lucide-react';
import type { Lang } from '@client/i18n';
import { t } from '@client/i18n';
import { formatShortTime } from '@client/lib/format';
import { M3_SPRINGS, SpringGroup, motionEngine, spawnMdRipple } from '@client/lib/motionEngine';
import type { LatencyPoint, TargetStatus, TimelineBucket } from '@shared/types';

export const DEFAULT_LOGO_SVG_DATA_URI =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='20' fill='%23335CA8'/%3E%3Cpath d='M12 34h10l5-16 8 30 6-18 4 4h7' fill='none' stroke='%23FFFFFF' stroke-width='4.5' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E";

/**
 * Reusable pointer-down handler to trigger an authentic FPS-paced M3 ink ripple on any control
 */
export function triggerMdRipple(
  e: React.PointerEvent<HTMLElement>,
  options?: { color?: string; maxOpacity?: number }
): void {
  const el = e.currentTarget;
  if (!el) return;
  const release = spawnMdRipple(el, e.clientX, e.clientY, options);
  const done = () => {
    release();
    window.removeEventListener('pointerup', done);
    window.removeEventListener('pointercancel', done);
  };
  window.addEventListener('pointerup', done, { once: true });
  window.addEventListener('pointercancel', done, { once: true });
}

export function PulseBeacon({ status }: { status: TargetStatus }) {
  return (
    <span className={`pp-beacon pp-beacon--${status}`} aria-hidden="true">
      <span className="pp-beacon-ring" />
      <span className="pp-beacon-core" />
    </span>
  );
}

export function BrandLogo({ logoUrl, name, size = 36 }: { logoUrl?: string; name: string; size?: number }) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [logoUrl]);

  if (logoUrl && !imgFailed) {
    return (
      <img
        src={logoUrl}
        alt={name}
        width={size}
        height={size}
        className="pp-brand-logo"
        style={{ width: size, height: size, background: 'var(--md-sys-color-surface-container-high)' }}
        onError={() => setImgFailed(true)}
      />
    );
  }

  return (
    <span className="pp-brand-logo" style={{ width: size, height: size }} aria-hidden="true">
      <svg width={Math.round(size * 0.68)} height={Math.round(size * 0.68)} viewBox="0 0 32 32">
        <path
          d="M3 17h6l3.5-10 5 18 3.5-11 2.5 3H29"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}

/**
 * Authentic Material Design 3 Interactive Expressive Surface Card
 * - Interruptible physics-driven hover lift, subtle 3D pointer tilt & press compression
 * - M3 Expressive corner radius morphing on press
 * - Soft dynamic tonal state layer tinted by Material You primary role
 * - Bounded Material 3 ink ripple driven by global FPS-paced motionEngine
 */
export function MdSurfaceCard({
  as = 'div',
  className = '',
  style,
  interactive = true,
  enterIndex,
  onClick,
  children,
}: {
  as?: 'div' | 'article' | 'section';
  className?: string;
  style?: React.CSSProperties;
  interactive?: boolean;
  enterIndex?: number;
  onClick?: React.MouseEventHandler<HTMLElement>;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLElement | null>(null);
  const springRef = useRef<SpringGroup<'y' | 'scale' | 'rx' | 'ry' | 'stateOpacity' | 'enterY' | 'enterOpacity'> | null>(
    null
  );
  const pressedRef = useRef(false);
  const hoveredRef = useRef(false);
  const rippleReleaseRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const shouldAnimateEnter = enterIndex !== undefined && motionEngine.isMotionAllowed;
    const initEnterY = shouldAnimateEnter ? 18 * motionEngine.config.motionIntensity : 0;
    const initEnterOpacity = shouldAnimateEnter ? 0 : 1;

    const group = new SpringGroup(
      {
        y: 0,
        scale: 1,
        rx: 0,
        ry: 0,
        stateOpacity: 0,
        enterY: initEnterY,
        enterOpacity: initEnterOpacity,
      },
      M3_SPRINGS.defaultSpatial,
      (v) => {
        const node = ref.current;
        if (!node) return;
        const totalY = v.y + v.enterY;
        const has3d = Math.abs(v.rx) > 0.01 || Math.abs(v.ry) > 0.01;
        const hasMove = Math.abs(totalY) > 0.02 || Math.abs(v.scale - 1) > 0.0005 || has3d;

        if (hasMove) {
          node.style.transform = has3d
            ? `perspective(960px) translate3d(0, ${totalY.toFixed(2)}px, 0) rotateX(${v.rx.toFixed(2)}deg) rotateY(${v.ry.toFixed(2)}deg) scale(${v.scale.toFixed(4)})`
            : `translate3d(0, ${totalY.toFixed(2)}px, 0) scale(${v.scale.toFixed(4)})`;
        } else {
          node.style.transform = '';
        }

        if (v.enterOpacity < 0.999) {
          node.style.opacity = v.enterOpacity.toFixed(3);
        } else if (node.style.opacity) {
          node.style.opacity = '';
        }

        node.style.setProperty('--md-state-opacity', v.stateOpacity.toFixed(3));
      },
      {
        stateOpacity: M3_SPRINGS.fastEffects,
        enterY: M3_SPRINGS.slowSpatial,
        enterOpacity: M3_SPRINGS.defaultEffects,
      }
    );

    springRef.current = group;

    let timer: number | undefined;
    if (shouldAnimateEnter) {
      group.setImmediate({ enterY: initEnterY, enterOpacity: 0 });
      const delay = Math.min((enterIndex ?? 0) * 42, 300);
      timer = window.setTimeout(() => {
        group.to({ enterY: 0, enterOpacity: 1 });
      }, delay);
    }

    return () => {
      if (timer !== undefined) window.clearTimeout(timer);
      group.destroy();
      springRef.current = null;
    };
  }, [enterIndex]);

  const updatePointerVars = useCallback((e: React.PointerEvent<HTMLElement>) => {
    const el = ref.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    el.style.setProperty('--md-px', `${x.toFixed(1)}px`);
    el.style.setProperty('--md-py', `${y.toFixed(1)}px`);
    const nx = rect.width > 0 ? (x / rect.width) * 2 - 1 : 0; // -1..1
    const ny = rect.height > 0 ? (y / rect.height) * 2 - 1 : 0; // -1..1
    return { nx, ny };
  }, []);

  const handleEnter = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (!interactive) return;
      hoveredRef.current = true;
      const el = ref.current;
      if (el) el.style.zIndex = '5';
      const norm = updatePointerVars(e);
      const intensity = motionEngine.config.motionIntensity;
      const tilt = motionEngine.config.cardTiltEnabled ? 1.8 * intensity : 0;
      springRef.current?.to(
        {
          y: -3.5 * intensity,
          scale: 1 + 0.008 * intensity,
          rx: norm ? -norm.ny * tilt : 0,
          ry: norm ? norm.nx * tilt : 0,
          stateOpacity: 1,
        },
        M3_SPRINGS.defaultSpatial
      );
    },
    [interactive, updatePointerVars]
  );

  const handleMove = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (!interactive || !hoveredRef.current) return;
      const norm = updatePointerVars(e);
      if (!norm || !motionEngine.config.cardTiltEnabled || pressedRef.current) return;
      const tilt = 1.8 * motionEngine.config.motionIntensity;
      springRef.current?.to({
        rx: -norm.ny * tilt,
        ry: norm.nx * tilt,
      });
    },
    [interactive, updatePointerVars]
  );

  const handleLeave = useCallback(() => {
    hoveredRef.current = false;
    pressedRef.current = false;
    rippleReleaseRef.current?.();
    rippleReleaseRef.current = null;
    const el = ref.current;
    if (el) {
      el.style.zIndex = '';
      el.style.borderRadius = '';
    }
    springRef.current?.to(
      {
        y: 0,
        scale: 1,
        rx: 0,
        ry: 0,
        stateOpacity: 0,
      },
      M3_SPRINGS.defaultSpatial
    );
  }, []);

  const handleDown = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (!interactive) return;
      // Ignore press morph if clicking a nested button/input inside card (e.g., timeline bar)
      const target = e.target as HTMLElement | null;
      if (target && target.closest('button, a, input, select, textarea')) return;

      pressedRef.current = true;
      updatePointerVars(e);
      const el = ref.current;
      if (el) {
        rippleReleaseRef.current?.();
        rippleReleaseRef.current = spawnMdRipple(el, e.clientX, e.clientY, { maxOpacity: 0.12 });
        if (motionEngine.isMotionAllowed) {
          el.style.borderRadius = 'var(--md-shape-lg)';
        }
      }
      const intensity = motionEngine.config.motionIntensity;
      springRef.current?.to(
        {
          y: -0.5 * intensity,
          scale: 1 - 0.014 * Math.min(1.2, intensity),
          rx: 0,
          ry: 0,
        },
        M3_SPRINGS.fastSpatial
      );
    },
    [interactive, updatePointerVars]
  );

  const handleUp = useCallback(() => {
    if (!interactive || !pressedRef.current) return;
    pressedRef.current = false;
    rippleReleaseRef.current?.();
    rippleReleaseRef.current = null;
    const el = ref.current;
    if (el) el.style.borderRadius = '';
    const intensity = motionEngine.config.motionIntensity;
    if (hoveredRef.current) {
      springRef.current?.to(
        {
          y: -3.5 * intensity,
          scale: 1 + 0.008 * intensity,
        },
        M3_SPRINGS.defaultSpatial
      );
    } else {
      springRef.current?.to({ y: 0, scale: 1, rx: 0, ry: 0, stateOpacity: 0 }, M3_SPRINGS.defaultSpatial);
    }
  }, [interactive]);

  const Tag = as;
  return (
    <Tag
      ref={ref as React.Ref<never>}
      className={`md-card ${className}`}
      data-interactive={interactive ? '1' : '0'}
      style={style}
      onClick={onClick}
      onPointerEnter={handleEnter}
      onPointerMove={handleMove}
      onPointerLeave={handleLeave}
      onPointerDown={handleDown}
      onPointerUp={handleUp}
      onPointerCancel={handleUp}
    >
      <div className="md-card-clip" aria-hidden="true">
        <div className="md-card-state-layer" />
      </div>
      {children}
    </Tag>
  );
}

/**
 * Authentic Material Design 3 Segmented Pill Control
 * Features an interruptible spring-gliding Secondary Container active pill indicator!
 */
export interface SegmentedOption<T extends string | number> {
  value: T;
  label: React.ReactNode;
  className?: string;
}

export function MdSegmentedControl<T extends string | number>({
  options,
  value,
  onChange,
  ariaLabel,
}: {
  options: SegmentedOption<T>[];
  value: T;
  onChange: (next: T) => void;
  ariaLabel?: string;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const indicatorRef = useRef<HTMLSpanElement | null>(null);
  const btnRefs = useRef<Map<T, HTMLButtonElement>>(new Map());
  const springRef = useRef<SpringGroup<'x' | 'y' | 'w' | 'h' | 'opacity'> | null>(null);
  const initializedRef = useRef(false);

  useEffect(() => {
    const group = new SpringGroup(
      { x: 0, y: 0, w: 0, h: 0, opacity: 0 },
      M3_SPRINGS.defaultSpatial,
      (v) => {
        const el = indicatorRef.current;
        if (!el) return;
        el.style.transform = `translate3d(${v.x.toFixed(2)}px, ${v.y.toFixed(2)}px, 0)`;
        el.style.width = `${Math.max(0, v.w).toFixed(2)}px`;
        el.style.height = `${Math.max(0, v.h).toFixed(2)}px`;
        el.style.opacity = v.opacity.toFixed(3);
      },
      { opacity: M3_SPRINGS.fastEffects }
    );
    springRef.current = group;
    return () => {
      group.destroy();
      springRef.current = null;
      initializedRef.current = false;
    };
  }, []);

  const syncIndicator = useCallback((immediate = false) => {
    const activeBtn = btnRefs.current.get(value);
    const group = springRef.current;
    if (!activeBtn || !group) return;

    const target = {
      x: activeBtn.offsetLeft,
      y: activeBtn.offsetTop,
      w: activeBtn.offsetWidth,
      h: activeBtn.offsetHeight,
      opacity: 1,
    };

    if (immediate || !initializedRef.current) {
      group.setImmediate(target);
      initializedRef.current = true;
    } else {
      group.to(target, M3_SPRINGS.defaultSpatial);
    }
  }, [value]);

  useLayoutEffect(() => {
    syncIndicator(false);
  }, [syncIndicator, options]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => syncIndicator(true));
    ro.observe(el);
    return () => ro.disconnect();
  }, [syncIndicator]);

  return (
    <div ref={containerRef} className="md-segmented" role="tablist" aria-label={ariaLabel}>
      <span ref={indicatorRef} className="md-segmented-indicator" aria-hidden="true" />
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={String(opt.value)}
            ref={(node) => {
              if (node) btnRefs.current.set(opt.value, node);
              else btnRefs.current.delete(opt.value);
            }}
            type="button"
            role="tab"
            aria-selected={active}
            className={`md-segmented-btn ${active ? 'md-segmented-btn--active' : ''} ${opt.className || ''}`}
            onPointerDown={(e) => triggerMdRipple(e, { maxOpacity: 0.14 })}
            onClick={() => onChange(opt.value)}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Material Design 3 Expressive Uptime Strip with Spring-Gliding Rich Tooltip
 * - Smooth magnetic wave elevation across capsule bars
 * - Always-mounted Rich Tooltip glides horizontally & fades via interruptible spring physics
 * - Zero layout shift, zero jarring pop/snap!
 */
export function UptimePulseMatrix({
  buckets,
  lang,
  large = false,
}: {
  buckets: TimelineBucket[];
  lang: Lang;
  large?: boolean;
}) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const tooltipRef = useRef<HTMLDivElement | null>(null);
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const [lastBucket, setLastBucket] = useState<TimelineBucket | null>(null);
  const hasPositionedRef = useRef(false);

  const springRef = useRef<SpringGroup<'x' | 'y' | 'scale' | 'opacity'> | null>(null);

  useEffect(() => {
    const group = new SpringGroup(
      { x: 0, y: 10, scale: 0.94, opacity: 0 },
      M3_SPRINGS.defaultSpatial,
      (v) => {
        const tip = tooltipRef.current;
        if (!tip) return;
        tip.style.transform = `translate3d(${v.x.toFixed(1)}px, ${v.y.toFixed(1)}px, 0) scale(${v.scale.toFixed(4)})`;
        tip.style.opacity = v.opacity.toFixed(3);
      },
      {
        opacity: M3_SPRINGS.fastEffects,
        scale: M3_SPRINGS.fastSpatial,
      }
    );
    springRef.current = group;
    return () => {
      group.destroy();
      springRef.current = null;
    };
  }, []);

  const computeTooltipX = useCallback(
    (idx: number) => {
      const wrap = wrapRef.current;
      const tip = tooltipRef.current;
      if (!wrap || !tip) return 0;
      const wrapWidth = wrap.clientWidth;
      const tipWidth = Math.max(196, tip.offsetWidth);
      const count = Math.max(1, buckets.length);
      const centerX = ((idx + 0.5) / count) * wrapWidth;
      return Math.max(0, Math.min(Math.max(0, wrapWidth - tipWidth), centerX - tipWidth / 2));
    },
    [buckets.length]
  );

  const moveTooltipToIndex = useCallback(
    (idx: number) => {
      const b = buckets[idx];
      if (!b) return;
      setActiveIdx(idx);
      setLastBucket(b);

      const group = springRef.current;
      if (!group) return;
      const clampedX = computeTooltipX(idx);

      if (!hasPositionedRef.current || group.get('opacity') < 0.05) {
        group.setImmediate({ x: clampedX, y: 10, scale: 0.94, opacity: 0 });
        hasPositionedRef.current = true;
      }
      group.to({ x: clampedX, y: 0, scale: 1, opacity: 1 });
    },
    [buckets, computeTooltipX]
  );

  // Re-clamp X accurately right after tooltip text renders so rightmost bars never overflow
  useLayoutEffect(() => {
    if (activeIdx === null || !springRef.current) return;
    const clampedX = computeTooltipX(activeIdx);
    springRef.current.to({ x: clampedX });
  }, [activeIdx, computeTooltipX]);

  const hideTooltip = useCallback(() => {
    setActiveIdx(null);
    springRef.current?.to({ y: 8, scale: 0.95, opacity: 0 });
  }, []);

  const shown = activeIdx !== null ? buckets[activeIdx] : lastBucket;
  const dotColor =
    shown?.status === 'up'
      ? 'var(--pp-up-strong)'
      : shown?.status === 'degraded'
        ? 'var(--pp-warn-strong)'
        : shown?.status === 'down'
          ? 'var(--pp-down-strong)'
          : 'var(--md-sys-color-outline)';

  return (
    <div ref={wrapRef} className="pp-matrix-wrap" onPointerLeave={hideTooltip}>
      {/* Always-mounted M3 Rich Tooltip — smoothly glides & fades without unmount snapping */}
      <div ref={tooltipRef} className="md-rich-tooltip" aria-hidden={activeIdx === null}>
        {shown ? (
          <>
            <div className="md-rich-tooltip-header mono">
              <span>
                {formatShortTime(shown.start, lang)} – {formatShortTime(shown.end, lang)}
              </span>
              {shown.avg_latency_ms !== null ? <span>{shown.avg_latency_ms}ms</span> : null}
            </div>
            <div className="md-rich-tooltip-body">
              <span className="md-rich-tooltip-dot" style={{ background: dotColor }} />
              <span className="mono">
                {shown.total === 0
                  ? t(lang, 'noDataWindow')
                  : `${shown.uptime_pct?.toFixed(1)}% · ${shown.up + (shown.degraded || 0)}/${shown.total} ${t(lang, 'checks')}${shown.degraded > 0 ? ` (${shown.degraded} ${t(lang, 'statusDegraded')})` : ''}`}
              </span>
            </div>
          </>
        ) : null}
      </div>

      <div className={`pp-matrix ${large ? 'pp-matrix--60' : ''}`} role="list">
        {buckets.map((b, idx) => {
          const dist = activeIdx !== null ? Math.abs(idx - activeIdx) : 99;
          const wave = dist === 0 ? '1' : dist === 1 ? '2' : dist === 2 ? '3' : undefined;
          return (
            <button
              key={b.start}
              type="button"
              className={`pp-bucket-bar pp-bucket-bar--${b.status}`}
              data-wave={wave}
              onPointerEnter={() => moveTooltipToIndex(idx)}
              onFocus={() => moveTooltipToIndex(idx)}
              onClick={(e) => {
                e.stopPropagation();
                if (activeIdx === idx) hideTooltip();
                else moveTooltipToIndex(idx);
              }}
              aria-label={`${formatShortTime(b.start, lang)} - ${b.uptime_pct ?? 0}%`}
            />
          );
        })}
      </div>
    </div>
  );
}

/**
 * Smooth Cubic Bezier M3 Latency Sparkline with Interactive Pointer Scrubbing
 */
export function LatencySparkline({
  points,
  height = 46,
}: {
  points: LatencyPoint[];
  height?: number;
}) {
  const valid = useMemo(
    () => points.filter((p) => typeof p.ms === 'number' && p.ms >= 0),
    [points]
  );
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const gradId = useMemo(() => `md-spark-${Math.random().toString(36).slice(2, 9)}`, []);

  if (valid.length < 2) return null;

  const w = 280;
  const h = height;
  const padY = 6;
  const maxMs = Math.max(10, ...valid.map((p) => p.ms ?? 0));
  const minMs = Math.min(...valid.map((p) => p.ms ?? 0));
  const span = Math.max(1, maxMs - minMs);

  const pts = valid.map((p, i) => ({
    x: (i / (valid.length - 1)) * w,
    y: h - padY - (((p.ms ?? 0) - minMs) / span) * (h - padY * 2),
    ms: p.ms ?? 0,
  }));

  // Smooth Catmull-Rom -> Cubic Bezier spline
  let linePath = `M ${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = Math.max(2, Math.min(h - 2, p1.y + (p2.y - p0.y) / 6));
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = Math.max(2, Math.min(h - 2, p2.y - (p3.y - p1.y) / 6));
    linePath += ` C ${cp1x.toFixed(1)},${cp1y.toFixed(1)} ${cp2x.toFixed(1)},${cp2y.toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`;
  }

  const areaPath = `${linePath} L ${w},${h} L 0,${h} Z`;
  const activePt = hoverIdx !== null ? pts[hoverIdx] : null;

  return (
    <div
      className="pp-sparkline-wrap"
      onPointerMove={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
        setHoverIdx(Math.round(ratio * (pts.length - 1)));
      }}
      onPointerLeave={() => setHoverIdx(null)}
    >
      <svg
        viewBox={`0 0 ${w} ${h}`}
        preserveAspectRatio="none"
        style={{ width: '100%', height, display: 'block', overflow: 'visible' }}
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--md-sys-color-primary)" stopOpacity="0.24" />
            <stop offset="100%" stopColor="var(--md-sys-color-primary)" stopOpacity="0.01" />
          </linearGradient>
        </defs>
        <path d={areaPath} fill={`url(#${gradId})`} />
        <path
          d={linePath}
          fill="none"
          stroke="var(--md-sys-color-primary)"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {activePt ? (
          <>
            <line
              x1={activePt.x}
              y1={0}
              x2={activePt.x}
              y2={h}
              stroke="var(--md-sys-color-primary)"
              strokeOpacity="0.35"
              strokeWidth="1"
              strokeDasharray="2 2"
            />
            <circle
              cx={activePt.x}
              cy={activePt.y}
              r="3.8"
              fill="var(--md-sys-color-primary)"
              stroke="var(--md-sys-color-surface-container-low)"
              strokeWidth="1.8"
            />
          </>
        ) : null}
      </svg>
      {activePt ? (
        <span
          className="mono"
          style={{
            position: 'absolute',
            top: 4,
            right: 8,
            fontSize: 10.5,
            fontWeight: 600,
            padding: '1px 7px',
            borderRadius: 9999,
            background: 'var(--md-sys-color-secondary-container)',
            color: 'var(--md-sys-color-on-secondary-container)',
            pointerEvents: 'none',
          }}
        >
          {activePt.ms}ms
        </span>
      ) : null}
    </div>
  );
}

/**
 * Material Design 3 Linear Progress Indicator for Server Hardware Telemetry
 */
export function PrecisionMeter({
  label,
  percent,
  valueText,
  subText,
}: {
  label: string;
  percent: number;
  valueText: string;
  subText?: string;
}) {
  const clamped = Math.max(0, Math.min(100, percent));
  const fillClass =
    clamped >= 90
      ? 'pp-meter-fill pp-meter-fill--danger'
      : clamped >= 75
        ? 'pp-meter-fill pp-meter-fill--warn'
        : 'pp-meter-fill';

  return (
    <div className="pp-meter">
      <div className="pp-meter-top">
        <span className="pp-meter-label">{label}</span>
        <span className="pp-meter-val">{valueText}</span>
      </div>
      <div className="pp-meter-track">
        <div className={fillClass} style={{ width: `${clamped.toFixed(1)}%` }} />
      </div>
      {subText ? <div className="pp-meter-sub mono">{subText}</div> : null}
    </div>
  );
}

/**
 * Interruptible Spring-Animated Material Design 3 Modal Container
 * Smoothly springs in and out; re-opening mid-exit seamlessly interrupts!
 */
export function MdModal({
  open,
  onClose,
  wide = false,
  maxWidth,
  role = 'dialog',
  ariaLabelledBy,
  asForm = false,
  onSubmit,
  children,
}: {
  open: boolean;
  onClose: () => void;
  wide?: boolean;
  maxWidth?: number;
  role?: 'dialog' | 'alertdialog';
  ariaLabelledBy?: string;
  asForm?: boolean;
  onSubmit?: React.FormEventHandler<HTMLFormElement>;
  children: React.ReactNode;
}) {
  const [rendered, setRendered] = useState(open);
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const dialogRef = useRef<HTMLElement | null>(null);
  const springRef = useRef<SpringGroup<'opacity' | 'scale' | 'y'> | null>(null);

  useEffect(() => {
    if (open) setRendered(true);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!rendered) return;
    const group = new SpringGroup(
      { opacity: 0, scale: 0.92, y: 20 },
      M3_SPRINGS.slowSpatial,
      (v) => {
        if (backdropRef.current) {
          backdropRef.current.style.opacity = Math.max(0, Math.min(1, v.opacity)).toFixed(3);
        }
        if (dialogRef.current) {
          dialogRef.current.style.transform = `translate3d(0, ${v.y.toFixed(2)}px, 0) scale(${v.scale.toFixed(4)})`;
          dialogRef.current.style.opacity = Math.max(0, Math.min(1, v.opacity)).toFixed(3);
        }
      },
      { opacity: M3_SPRINGS.fastEffects }
    );
    springRef.current = group;
    return () => {
      group.destroy();
      springRef.current = null;
    };
  }, [rendered]);

  useEffect(() => {
    if (!rendered || !springRef.current) return;
    if (open) {
      springRef.current.to({ opacity: 1, scale: 1, y: 0 });
    } else {
      springRef.current.to({ opacity: 0, scale: 0.94, y: 12 }, M3_SPRINGS.fastSpatial);
      const timer = window.setTimeout(() => {
        setRendered(false);
      }, 240);
      return () => window.clearTimeout(timer);
    }
  }, [open, rendered]);

  if (!rendered) return null;

  const modalClass = `md-modal ${wide ? 'md-modal--wide' : ''}`;
  const modalStyle: React.CSSProperties | undefined = maxWidth ? { maxWidth } : undefined;

  return (
    <div ref={backdropRef} className="md-modal-backdrop" onClick={onClose}>
      {asForm ? (
        <form
          ref={dialogRef as React.Ref<HTMLFormElement>}
          className={modalClass}
          style={modalStyle}
          role={role}
          aria-modal="true"
          aria-labelledby={ariaLabelledBy}
          onClick={(e) => e.stopPropagation()}
          onSubmit={onSubmit}
        >
          {children}
        </form>
      ) : (
        <div
          ref={dialogRef as React.Ref<HTMLDivElement>}
          className={modalClass}
          style={modalStyle}
          role={role}
          aria-modal="true"
          aria-labelledby={ariaLabelledBy}
          onClick={(e) => e.stopPropagation()}
        >
          {children}
        </div>
      )}
    </div>
  );
}

/**
 * In-Page Material Design 3 Alert Dialog Card (replaces all browser confirm/alert)
 */
export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel,
  cancelLabel,
  tone = 'danger',
  busy = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  tone?: 'danger' | 'warning' | 'info';
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const iconBg =
    tone === 'danger'
      ? 'var(--pp-down-container)'
      : tone === 'warning'
        ? 'var(--pp-warn-container)'
        : 'var(--md-sys-color-primary-container)';
  const iconColor =
    tone === 'danger'
      ? 'var(--pp-on-down-container)'
      : tone === 'warning'
        ? 'var(--pp-on-warn-container)'
        : 'var(--md-sys-color-on-primary-container)';

  return (
    <MdModal
      open={open}
      onClose={() => (!busy ? onCancel() : undefined)}
      maxWidth={440}
      role="alertdialog"
      ariaLabelledBy="pp-confirm-title"
    >
      <div className="md-modal-head" style={{ borderBottom: 'none', paddingBottom: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span
            style={{
              width: 40,
              height: 40,
              borderRadius: '50%',
              background: iconBg,
              color: iconColor,
              display: 'grid',
              placeItems: 'center',
              flexShrink: 0,
            }}
          >
            {tone === 'danger' ? (
              <ShieldAlert size={20} />
            ) : tone === 'warning' ? (
              <AlertTriangle size={20} />
            ) : (
              <Info size={20} />
            )}
          </span>
          <h3 id="pp-confirm-title" className="md-modal-title">
            {title}
          </h3>
        </div>
        <button
          type="button"
          className="md-icon-btn"
          style={{ width: 34, height: 34 }}
          onPointerDown={triggerMdRipple}
          onClick={onCancel}
          disabled={busy}
        >
          <X size={16} />
        </button>
      </div>

      <div className="md-modal-body" style={{ paddingTop: 6, paddingBottom: 18 }}>
        <p style={{ margin: 0, fontSize: 14, lineHeight: 1.65, color: 'var(--md-sys-color-on-surface-variant)' }}>
          {message}
        </p>
      </div>

      <div className="md-modal-foot" style={{ borderTop: 'none', paddingTop: 4 }}>
        <button
          type="button"
          className="md-btn md-btn--text"
          onPointerDown={triggerMdRipple}
          onClick={onCancel}
          disabled={busy}
        >
          {cancelLabel}
        </button>
        <button
          type="button"
          className={`md-btn ${tone === 'danger' ? 'md-btn--danger' : 'md-btn--filled'}`}
          onPointerDown={triggerMdRipple}
          onClick={onConfirm}
          disabled={busy}
        >
          {confirmLabel}
        </button>
      </div>
    </MdModal>
  );
}

/**
 * Optional Live FPS & Spring Motion Monitor Pill (controlled from Admin Visual Studio)
 */
export function FpsMonitorBadge({ maxFps }: { maxFps: number }) {
  const [info, setInfo] = useState({ fps: 0, active: 0 });

  useEffect(() => {
    let lastUiUpdate = 0;
    return motionEngine.subscribeFps((fps, active) => {
      const now = performance.now();
      if (now - lastUiUpdate >= 160) {
        lastUiUpdate = now;
        setInfo({ fps, active });
      }
    });
  }, []);

  return (
    <div className="pp-fps-badge" aria-live="off">
      <span
        style={{
          width: 7,
          height: 7,
          borderRadius: '50%',
          background: info.active > 0 ? 'var(--pp-up-strong)' : 'var(--md-sys-color-inverse-primary)',
        }}
      />
      <span>{info.fps} FPS</span>
      <span style={{ opacity: 0.65 }}>·</span>
      <span>{maxFps > 0 ? `CAP ${maxFps}` : 'MAX'}</span>
    </div>
  );
}

/**
 * Material 3 Slider Helper Component for Admin Visual Studio
 */
export function MdSlider({
  label,
  value,
  min,
  max,
  step = 1,
  unit = '',
  displayValue,
  hint,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  displayValue?: string;
  hint?: string;
  onChange: (next: number) => void;
}) {
  const pct = Math.max(0, Math.min(100, ((value - min) / Math.max(1, max - min)) * 100));
  return (
    <div className="md-slider-row">
      <div className="md-label">
        <span>{label}</span>
        <span className="md-slider-val">{displayValue ?? `${value}${unit}`}</span>
      </div>
      <input
        type="range"
        className="md-slider"
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ '--slider-pct': `${pct.toFixed(1)}%` } as React.CSSProperties}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      {hint ? <span className="md-help">{hint}</span> : null}
    </div>
  );
}
