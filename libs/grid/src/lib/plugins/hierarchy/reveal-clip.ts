/**
 * Exact top clip for staggered reveals: each entering item is clipped only by
 * what really covers it at each moment — the static parent above it, or a
 * predecessor that already started travelling down onto it — never by the
 * full travel. Sampled from the same eased curves the CSS animations run.
 */

export type Easing = (progress: number) => number;

const DEFAULT_EASING: readonly number[] = [0.16, 1, 0.3, 1];
const KEYWORDS: Record<string, readonly number[]> = {
  linear: [0, 0, 1, 1],
  ease: [0.25, 0.1, 0.25, 1],
  'ease-in': [0.42, 0, 1, 1],
  'ease-out': [0, 0, 0.58, 1],
  'ease-in-out': [0.42, 0, 0.58, 1],
};

/** CSS `cubic-bezier()` as a function of linear progress. */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number): Easing {
  const at = (t: number, a: number, b: number) => 3 * (1 - t) ** 2 * t * a + 3 * (1 - t) * t * t * b + t ** 3;
  return (x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (at(mid, x1, x2) < x) lo = mid;
      else hi = mid;
    }
    return at((lo + hi) / 2, y1, y2);
  };
}

/** `--tbw-toggle-motion-easing`: keywords and `cubic-bezier()`; anything else falls back to the default curve. */
export function parseEasing(value: string | undefined): Easing {
  const text = value?.trim() ?? '';
  const match = /^cubic-bezier\(([^)]*)\)$/.exec(text);
  const points = match ? match[1].split(',').map(Number) : KEYWORDS[text];
  const valid = points?.length === 4 && points.every(Number.isFinite);
  const [x1, y1, x2, y2] = valid ? points : DEFAULT_EASING;
  return cubicBezier(x1, y1, x2, y2);
}

/** CSS `<time>` in ms (`120ms`, `0.12s`); `fallback` when unset or invalid. */
export function parseTime(value: string | undefined, fallback: number): number {
  const match = /^\s*([\d.]+)(ms|s)\s*$/.exec(value ?? '');
  const ms = match ? Number(match[1]) * (match[2] === 's' ? 1000 : 1) : NaN;
  return Number.isFinite(ms) ? ms : fallback;
}

/** An item's final box and its translateY offset over time (ms since the toggle render). */
export interface Mover {
  top: number;
  bottom: number;
  offset: (time: number) => number;
}

/** Tail travel from `from` px to 0 after `delay` (CSS `backwards` fill holds `from` during the delay). */
export function tail(from: number, delay: number, duration: number, ease: Easing): (time: number) => number {
  if (!from) return () => 0;
  return (time) => (time <= delay ? from : time >= delay + duration ? 0 : from * (1 - ease((time - delay) / duration)));
}

const STEP = 8;
const round = (value: number) => Math.round(value * 100) / 100;

/**
 * `clip-path` keyframes over `span` ms keeping `item`'s visible top at or below the
 * lowest visible bottom of every mover `above` it, clipped by exactly that overlap.
 * Undefined when nothing ever covers it (lockstep / block rows away from the parent).
 */
export function clipKeyframes(item: Mover, above: readonly Mover[], span: number): Keyframe[] | undefined {
  const height = item.bottom - item.top;
  // Overlap that remains at rest (sub-pixel row/footer borders) is not motion: never clip it,
  // so the clip ends at 0 without a snap.
  const rest = Math.max(0, ...above.map((mover) => mover.bottom - item.top));
  const steps = Math.max(1, Math.ceil(span / STEP));
  const frames: Keyframe[] = [];
  let covered = false;
  for (let k = 0; k <= steps; k++) {
    const time = (span * k) / steps;
    const top = item.top + item.offset(time);
    let edge = -Infinity;
    for (const mover of above) edge = Math.max(edge, mover.bottom + mover.offset(time));
    const clip = Math.min(height, Math.max(0, edge - top - rest));
    if (clip > 0.25) covered = true;
    frames.push({ offset: k / steps, clipPath: `inset(${round(clip)}px 0px 0px 0px)` });
  }
  return covered ? frames : undefined;
}
