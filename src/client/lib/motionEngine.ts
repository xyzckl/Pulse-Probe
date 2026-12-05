import type { VisualSettings } from '@shared/types';

// ============================================================================
// Material Design 3 Expressive Motion Engine
// - True frame-rate-independent interruptible spring physics (240Hz sub-steps)
// - Configurable global Max FPS limiter (0 = native refresh rate, 15..240 FPS)
// - Zero React re-renders during motion (direct DOM style flush)
// - Zero idle CPU (auto-sleeps rAF loop when all animations settle)
// ============================================================================

export interface SpringSpec {
  stiffness: number;
  damping: number;
  mass?: number;
  precision?: number;
}

/**
 * Official Material Design 3 Expressive Spring Tokens
 */
export const M3_SPRINGS = {
  // Spatial springs (slight expressive bounce, tactile and alive)
  fastSpatial: { stiffness: 820, damping: 38, mass: 1, precision: 0.002 } as SpringSpec,
  defaultSpatial: { stiffness: 400, damping: 29, mass: 1, precision: 0.002 } as SpringSpec,
  slowSpatial: { stiffness: 230, damping: 23, mass: 1, precision: 0.002 } as SpringSpec,
  // Effects springs (critically damped, zero overshoot for opacity/elevation/color)
  fastEffects: { stiffness: 2600, damping: 102, mass: 1, precision: 0.002 } as SpringSpec,
  defaultEffects: { stiffness: 1200, damping: 70, mass: 1, precision: 0.002 } as SpringSpec,
} as const;

export interface MotionConfig {
  motionEnabled: boolean;
  motionIntensity: number; // 0.0 .. 1.5
  cardTiltEnabled: boolean;
  rippleEnabled: boolean;
  maxFps: number; // 0 = unlimited
}

interface MotionTask {
  /** Advance simulation by dt seconds; return true if still active, false when settled */
  tick: (dtSec: number, nowMs: number) => boolean;
}

const SUBSTEP_DT = 1 / 240;

class MotionScheduler {
  private tasks = new Set<MotionTask>();
  private rafId: number | null = null;
  private lastTickTime = 0;
  private lastRenderTime = 0;
  private frameTimestamps: number[] = [];
  private fpsListeners = new Set<(fps: number, activeCount: number) => void>();
  private configListeners = new Set<(cfg: MotionConfig) => void>();
  private prefersReduced = false;

  public config: MotionConfig = {
    motionEnabled: true,
    motionIntensity: 1.0,
    cardTiltEnabled: true,
    rippleEnabled: true,
    maxFps: 0,
  };

  constructor() {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
      this.prefersReduced = mq.matches;
      mq.addEventListener('change', (e) => {
        this.prefersReduced = e.matches;
        this.notifyConfig();
      });
    }
  }

  public get isMotionAllowed(): boolean {
    return this.config.motionEnabled && !this.prefersReduced && this.config.motionIntensity > 0.02;
  }

  public applyVisualConfig(visual: VisualSettings): void {
    this.config = {
      motionEnabled: visual.motion_enabled,
      motionIntensity: Math.max(0, Math.min(1.5, visual.motion_intensity / 100)),
      cardTiltEnabled: visual.card_tilt_enabled,
      rippleEnabled: visual.ripple_enabled,
      maxFps: visual.max_fps <= 0 ? 0 : Math.max(15, Math.min(240, Math.round(visual.max_fps))),
    };
    this.notifyConfig();
  }

  public subscribeConfig(fn: (cfg: MotionConfig) => void): () => void {
    this.configListeners.add(fn);
    fn(this.config);
    return () => {
      this.configListeners.delete(fn);
    };
  }

  private notifyConfig(): void {
    for (const fn of this.configListeners) fn(this.config);
  }

  public subscribeFps(fn: (fps: number, activeCount: number) => void): () => void {
    this.fpsListeners.add(fn);
    if (this.fpsListeners.size === 1) {
      this.ensureRunning();
    }
    return () => {
      this.fpsListeners.delete(fn);
    };
  }

  public add(task: MotionTask): void {
    this.tasks.add(task);
    this.ensureRunning();
  }

  public remove(task: MotionTask): void {
    this.tasks.delete(task);
  }

  private ensureRunning(): void {
    if (this.rafId !== null || typeof window === 'undefined') return;
    this.lastTickTime = performance.now();
    this.lastRenderTime = 0;
    this.rafId = window.requestAnimationFrame(this.loop);
  }

  private loop = (now: number): void => {
    this.rafId = null;
    const hasWork = this.tasks.size > 0 || this.fpsListeners.size > 0;
    if (!hasWork) {
      this.frameTimestamps.length = 0;
      return;
    }

    const maxFps = this.config.maxFps;
    const minInterval = maxFps > 0 ? 1000 / maxFps : 0;

    if (minInterval === 0 || this.lastRenderTime === 0 || now - this.lastRenderTime >= minInterval - 0.5) {
      const rawDtMs = this.lastTickTime > 0 ? now - this.lastTickTime : 16.67;
      // Clamp dt to 64ms so backgrounded tabs never cause huge jumps
      const dtSec = Math.min(0.064, Math.max(0.001, rawDtMs / 1000));
      this.lastTickTime = now;
      this.lastRenderTime = now;

      // Step all active tasks
      for (const task of Array.from(this.tasks)) {
        const stillActive = task.tick(dtSec, now);
        if (!stillActive) {
          this.tasks.delete(task);
        }
      }

      // Update live FPS monitor if any listener is subscribed
      if (this.fpsListeners.size > 0) {
        this.frameTimestamps.push(now);
        const cutoff = now - 1000;
        while (this.frameTimestamps.length > 0 && this.frameTimestamps[0] < cutoff) {
          this.frameTimestamps.shift();
        }
        const measuredFps = this.frameTimestamps.length;
        for (const fn of this.fpsListeners) {
          fn(measuredFps, this.tasks.size);
        }
      }
    }

    if (this.tasks.size > 0 || this.fpsListeners.size > 0) {
      this.rafId = window.requestAnimationFrame(this.loop);
    }
  };
}

export const motionEngine = new MotionScheduler();

// ============================================================================
// Interruptible Multi-Channel Spring Group
// Maintains position + velocity per channel; redirects seamlessly mid-flight!
// ============================================================================

interface SpringChannel {
  value: number;
  velocity: number;
  target: number;
  spec: SpringSpec;
}

export class SpringGroup<K extends string> {
  private channels: Record<K, SpringChannel>;
  private onRender: (values: Record<K, number>) => void;
  private task: MotionTask;
  private active = false;

  constructor(
    initial: Record<K, number>,
    defaultSpec: SpringSpec,
    onRender: (values: Record<K, number>) => void,
    perChannelSpec?: Partial<Record<K, SpringSpec>>
  ) {
    this.onRender = onRender;
    const ch = {} as Record<K, SpringChannel>;
    for (const key of Object.keys(initial) as K[]) {
      ch[key] = {
        value: initial[key],
        velocity: 0,
        target: initial[key],
        spec: perChannelSpec?.[key] ?? defaultSpec,
      };
    }
    this.channels = ch;

    this.task = {
      tick: (dtSec: number) => this.step(dtSec),
    };
  }

  public get(key: K): number {
    return this.channels[key].value;
  }

  /**
   * Immediately set values and zero velocity (used for initial positioning before animating)
   */
  public setImmediate(values: Partial<Record<K, number>>): void {
    for (const key of Object.keys(values) as K[]) {
      const v = values[key];
      if (v === undefined) continue;
      this.channels[key].value = v;
      this.channels[key].target = v;
      this.channels[key].velocity = 0;
    }
    this.flush();
  }

  /**
   * Smoothly interrupt & redirect selected channels toward new targets, preserving velocity
   */
  public to(targets: Partial<Record<K, number>>, specOverride?: SpringSpec): void {
    if (!motionEngine.isMotionAllowed) {
      this.setImmediate(targets);
      return;
    }

    for (const key of Object.keys(targets) as K[]) {
      const next = targets[key];
      if (next === undefined) continue;
      const c = this.channels[key];
      c.target = next;
      if (specOverride) c.spec = specOverride;
    }

    if (!this.active) {
      this.active = true;
      motionEngine.add(this.task);
    }
  }

  /**
   * Add a tactile velocity impulse to a channel (e.g., on pointer tap)
   */
  public impulse(velocities: Partial<Record<K, number>>): void {
    if (!motionEngine.isMotionAllowed) return;
    for (const key of Object.keys(velocities) as K[]) {
      const dv = velocities[key];
      if (dv === undefined) continue;
      this.channels[key].velocity += dv;
    }
    if (!this.active) {
      this.active = true;
      motionEngine.add(this.task);
    }
  }

  public destroy(): void {
    this.active = false;
    motionEngine.remove(this.task);
  }

  private step(dtSec: number): boolean {
    const keys = Object.keys(this.channels) as K[];
    const steps = Math.max(1, Math.ceil(dtSec / SUBSTEP_DT));
    const h = dtSec / steps;

    for (let s = 0; s < steps; s++) {
      for (const key of keys) {
        const c = this.channels[key];
        const mass = c.spec.mass ?? 1;
        const disp = c.value - c.target;
        const force = -c.spec.stiffness * disp - c.spec.damping * c.velocity;
        const accel = force / mass;
        c.velocity += accel * h;
        c.value += c.velocity * h;
      }
    }

    let anyMoving = false;
    for (const key of keys) {
      const c = this.channels[key];
      const eps = c.spec.precision ?? 0.002;
      if (Math.abs(c.value - c.target) <= eps && Math.abs(c.velocity) <= eps * 8) {
        c.value = c.target;
        c.velocity = 0;
      } else {
        anyMoving = true;
      }
    }

    this.flush();
    if (!anyMoving) {
      this.active = false;
    }
    return anyMoving;
  }

  private flush(): void {
    const out = {} as Record<K, number>;
    for (const key of Object.keys(this.channels) as K[]) {
      out[key] = this.channels[key].value;
    }
    this.onRender(out);
  }
}

// ============================================================================
// Authentic Material Design 3 Ink Ripple (FPS-Paced & Interruptible)
// ============================================================================

export function spawnMdRipple(
  container: HTMLElement,
  clientX: number,
  clientY: number,
  options?: { color?: string; maxOpacity?: number }
): () => void {
  if (!motionEngine.config.rippleEnabled || !motionEngine.isMotionAllowed) {
    return () => undefined;
  }

  const rect = container.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return () => undefined;

  const localX = clientX - rect.left;
  const localY = clientY - rect.top;

  // Radius must reach the farthest corner of the container (M3 Bounded Ripple Spec)
  const dx = Math.max(localX, rect.width - localX);
  const dy = Math.max(localY, rect.height - localY);
  const radius = Math.hypot(dx, dy) * 1.06;
  const diameter = radius * 2;

  let host = container.querySelector(':scope > .md-ripple-layer') as HTMLSpanElement | null;
  if (!host) {
    host = document.createElement('span');
    host.className = 'md-ripple-layer';
    host.setAttribute('aria-hidden', 'true');
    container.prepend(host);
  }

  const wave = document.createElement('span');
  wave.className = 'md-ripple-wave';
  wave.style.width = `${diameter.toFixed(1)}px`;
  wave.style.height = `${diameter.toFixed(1)}px`;
  wave.style.left = `${(localX - radius).toFixed(1)}px`;
  wave.style.top = `${(localY - radius).toFixed(1)}px`;
  if (options?.color) {
    wave.style.backgroundColor = options.color;
  }
  host.appendChild(wave);

  const peakOpacity = options?.maxOpacity ?? 0.14;
  let elapsed = 0;
  let released = false;
  let releaseElapsed = 0;
  const expandDuration = 0.44;
  const fadeDuration = 0.28;

  const task: MotionTask = {
    tick: (dtSec: number) => {
      elapsed += dtSec;
      // Material 3 emphasized decelerate curve approximation
      const p = Math.min(1, elapsed / expandDuration);
      const eased = 1 - Math.pow(1 - p, 3.2);
      const scale = 0.12 + 0.88 * eased;

      let opacity = peakOpacity * Math.min(1, elapsed / 0.09);
      if (released) {
        releaseElapsed += dtSec;
        const fadeP = Math.min(1, releaseElapsed / fadeDuration);
        opacity *= 1 - fadeP * fadeP;
      }

      wave.style.transform = `scale(${scale.toFixed(4)})`;
      wave.style.opacity = opacity.toFixed(4);

      if (released && releaseElapsed >= fadeDuration) {
        wave.remove();
        return false;
      }
      // Safety auto-fade if pointerup was missed
      if (elapsed > 2.4 && !released) {
        released = true;
      }
      return true;
    },
  };

  motionEngine.add(task);

  const release = () => {
    released = true;
  };
  return release;
}
