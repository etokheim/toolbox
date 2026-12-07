import type { RowElementInternal } from '../../core/types';
import { RevealAnimation, stripRevealAnimation } from './reveal-animation';

/** Resolved motion for one render: travel + settle + ghosts, fade + tint only, or nothing. */
export type ToggleMotionMode = 'full' | 'fade' | false;

/** Max rows that receive an increasing stagger delay; later rows share the cap. */
const STAGGER_ROWS = 8;
/** Collapsed children kept on screen as decorative ghosts. */
const GHOST_ROWS = 3;
/** Ghost cleanup when no `animationend` arrives (animations disabled by a consumer, hidden tab). */
const GHOST_TIMEOUT = 1000;
const DEFAULT_DISTANCE = 32;
/** Rows whose position belongs to the sticky-rows plugin, not to the row flow. */
const PINNED = '.tbw-ancestor-live, [data-stuck], .tbw-sticky-row';

/**
 * Whether a disclosure activation should toggle the whole subtree: Cmd/Ctrl,
 * Shift or Option/Alt was held. Custom `disclosureRenderer`s pass the result as
 * `setExpanded(next, { recursive: isRecursiveToggleEvent(event) })`.
 * @since 3.11.0
 */
export function isRecursiveToggleEvent(event: MouseEvent | KeyboardEvent): boolean {
  return event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
}

/**
 * Stagger position (0..1 of `--tbw-toggle-stagger`) of the `index`-th revealed row.
 * Ease-out: each increment is smaller than the last, so the cascade winds down
 * and the total delay stays capped however many rows are revealed.
 */
export function staggerOrder(index: number): number {
  const t = Math.min(index, STAGGER_ROWS) / STAGGER_ROWS;
  return Math.round((1 - (1 - t) ** 3) * 1000) / 1000;
}

/**
 * Resolve the motion a hierarchy plugin may run for one toggle render.
 * `enabled` is the plugin's `isAnimationEnabled`; when it is false because the
 * user prefers reduced motion, the reveal tint and fade still run (no travel).
 */
export function resolveToggleMotion(
  animation: 'slide' | 'fade' | false | undefined,
  enabled: boolean,
  mode: unknown,
): ToggleMotionMode {
  if (animation === false) return false;
  if (enabled) return animation === 'fade' ? 'fade' : 'full';
  const reduced = (mode ?? 'reduced-motion') === 'reduced-motion' && prefersReducedMotion();
  return reduced ? 'fade' : false;
}

function prefersReducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

const dataOf = (element: HTMLElement) => (element as RowElementInternal).__rowDataRef;

interface Snapshot {
  tops: Map<unknown, number>;
  anchorKey: unknown;
  collapsing: boolean;
  ghosts: HTMLElement[];
}

/**
 * FLIP-style "tail travel" for expand / collapse (see toggle-motion.css).
 *
 * `capture()` runs synchronously when a toggle is requested, before the
 * scheduled render rebuilds the rows: it records where every rendered row is
 * and clones the first children of a collapsing node. `layout()` runs in the
 * plugin's `afterRender`: revealed rows travel the last tail from inside their
 * parent, other rows settle the same tail from where they were, and collapse
 * ghosts slide into the parent. All layout reads happen in those two toggle
 * paths; `scroll()` only drops state.
 */
export class ToggleMotion {
  #snapshot?: Snapshot;
  #settle = new RevealAnimation();
  #ghost?: { layer: HTMLElement; timer: ReturnType<typeof setTimeout> };

  /** Record the pre-toggle layout. `keyOf` maps a row element to the anchor's key space. */
  capture(
    host: HTMLElement | undefined,
    keyOf: (element: HTMLElement) => unknown,
    anchorKey: unknown,
    collapsing: boolean,
  ): void {
    this.#dropGhosts();
    const body = host?.querySelector('.rows');
    if (!body) return;
    const tops = new Map<unknown, number>();
    const ghosts: HTMLElement[] = [];
    let anchorLevel = -1;
    for (const row of body.querySelectorAll<HTMLElement>(':scope > .data-grid-row')) {
      if (row.matches(PINNED)) continue;
      const rect = row.getBoundingClientRect();
      // No layout (detached / display:none / test DOM): nothing to animate from.
      if (rect.height === 0) continue;
      tops.set(dataOf(row), rect.top);
      const level = Number(row.getAttribute('aria-level'));
      if (anchorLevel < 0) {
        if (collapsing && anchorKey !== undefined && keyOf(row) === anchorKey) anchorLevel = level || 0;
      } else if (ghosts.length < GHOST_ROWS && level > anchorLevel) {
        ghosts.push(ghostCopy(row));
      } else {
        anchorLevel = Infinity;
      }
    }
    this.#snapshot = { tops, anchorKey, collapsing, ghosts };
  }

  /**
   * Run the motion for the render that applied a toggle. Returns the inline
   * vars for each `revealed` row (DOM order) for {@link RevealAnimation.apply}.
   */
  layout(
    host: HTMLElement | undefined,
    keyOf: (element: HTMLElement) => unknown,
    revealed: readonly HTMLElement[],
    resolveMode: () => ToggleMotionMode,
  ): Array<Record<string, string>> {
    const snapshot = this.#snapshot;
    this.#snapshot = undefined;
    // Any later render invalidates ghost geometry; a settle in flight restarts from the new layout.
    this.#dropGhosts();
    if (!snapshot && revealed.length === 0) return [];
    this.#settle.clear();
    const body = host?.querySelector<HTMLElement>('.rows');
    const mode = body ? resolveMode() : false;
    if (!body || !mode) return revealed.map(() => ({}));

    const travel = mode === 'full';
    const distance = travel ? readDistance(host) : 0;
    const rows = [...body.querySelectorAll<HTMLElement>(':scope > .data-grid-row')].filter((r) => !r.matches(PINNED));
    const rects = rows.map((row) => row.getBoundingClientRect());
    const anchorIndex =
      snapshot?.anchorKey !== undefined ? rows.findIndex((row) => keyOf(row) === snapshot.anchorKey) : -1;
    const anchorBottom = anchorIndex >= 0 ? rects[anchorIndex].bottom : undefined;

    const revealedSet = new Set(revealed);
    let revealTop = Infinity;
    let revealBottom = -Infinity;
    rows.forEach((row, i) => {
      if (!revealedSet.has(row)) return;
      revealTop = Math.min(revealTop, rects[i].top);
      revealBottom = Math.max(revealBottom, rects[i].bottom);
    });
    const tail = Math.max(0, Math.min(distance, revealBottom - revealTop));
    const viewport = (body.closest('.rows-viewport') ?? body.parentElement)?.getBoundingClientRect();
    // More revealed than fits: move as one block, no per-row cascade.
    const block = !!viewport && viewport.height > 0 && revealBottom > viewport.bottom;

    const vars = new Map<HTMLElement, Record<string, string>>();
    let order = 0;
    rows.forEach((row, i) => {
      if (revealedSet.has(row)) {
        // Clip at the parent's bottom edge; without an anchor (API / lazy load) the block's top is that edge.
        const offset = rects[i].top - (anchorBottom ?? revealTop);
        vars.set(row, {
          '--tbw-reveal-travel': `${tail}px`,
          '--tbw-reveal-clip': `${Math.max(0, tail - offset)}px`,
          '--tbw-reveal-order': String(block ? 0 : staggerOrder(order++)),
        });
        return;
      }
      if (!travel || !snapshot || i === anchorIndex) return;
      const before = snapshot.tops.get(dataOf(row));
      let from = 0;
      if (before !== undefined) from = before - rects[i].top;
      else if (snapshot.collapsing && anchorBottom !== undefined && rects[i].top >= anchorBottom) from = distance;
      from = Math.max(-distance, Math.min(distance, from));
      if (Math.abs(from) >= 0.5) {
        this.#settle.apply(row, dataOf(row), 'tbw-row-settle', { '--tbw-settle-from': `${from}px` });
      }
    });

    if (travel && snapshot?.ghosts.length && anchorBottom !== undefined && viewport) {
      this.#showGhosts(body, snapshot.ghosts, anchorBottom, viewport);
    }
    return revealed.map((row) => vars.get(row) ?? {});
  }

  /** Scroll frames: no layout reads — ghosts are tied to the toggle's geometry. */
  scroll(body: Element | null | undefined): void {
    this.#dropGhosts();
    this.#settle.reconcile(body, dataOf);
  }

  clear(): void {
    this.#snapshot = undefined;
    this.#dropGhosts();
    this.#settle.clear();
  }

  #showGhosts(body: HTMLElement, ghosts: HTMLElement[], anchorBottom: number, viewport: DOMRect): void {
    const container = body.closest('.rows-viewport') ?? body.parentElement;
    if (!container) return;
    const bodyRect = body.getBoundingClientRect();
    const layer = document.createElement('div');
    layer.className = 'tbw-toggle-ghosts';
    layer.setAttribute('aria-hidden', 'true');
    layer.inert = true;
    layer.style.top = `${anchorBottom - viewport.top}px`;
    layer.style.left = `${bodyRect.left - viewport.left}px`;
    layer.style.width = `${bodyRect.width}px`;
    const inner = document.createElement('div');
    inner.append(...ghosts);
    layer.append(inner);
    const done = (event: Event) => {
      if (event.target === inner && (event as AnimationEvent).animationName === 'tbw-ghost-move') this.#dropGhosts();
    };
    inner.addEventListener('animationend', done);
    inner.addEventListener('animationcancel', done);
    container.append(layer);
    this.#ghost = { layer, timer: setTimeout(() => this.#dropGhosts(), GHOST_TIMEOUT) };
  }

  #dropGhosts(): void {
    if (!this.#ghost) return;
    clearTimeout(this.#ghost.timer);
    this.#ghost.layer.remove();
    this.#ghost = undefined;
  }
}

function ghostCopy(row: HTMLElement): HTMLElement {
  const copy = row.cloneNode(true) as HTMLElement;
  stripRevealAnimation(copy);
  copy.classList.remove('cell-focus');
  for (const el of [copy, ...copy.querySelectorAll<HTMLElement>('[id], .cell-focus, [tabindex]')]) {
    el.removeAttribute('id');
    el.removeAttribute('tabindex');
    el.classList.remove('cell-focus');
  }
  return copy;
}

function readDistance(host: HTMLElement | undefined): number {
  if (!host) return DEFAULT_DISTANCE;
  const value = parseFloat(getComputedStyle(host).getPropertyValue('--tbw-toggle-motion-distance'));
  return Number.isFinite(value) && value >= 0 ? value : DEFAULT_DISTANCE;
}

/**
 * One hierarchy plugin's expand/collapse effects: the per-row reveal
 * ({@link RevealAnimation}) plus the toggle's {@link ToggleMotion}.
 */
export class ToggleReveal {
  readonly #reveal = new RevealAnimation();
  readonly #motion = new ToggleMotion();
  readonly #host: () => HTMLElement | undefined;
  readonly #keyOf: (element: HTMLElement) => unknown;
  readonly #resolve: () => ToggleMotionMode;
  readonly #classes: readonly [slide: string, fade: string];
  #mode?: ToggleMotionMode;

  constructor(
    host: () => HTMLElement | undefined,
    keyOf: (element: HTMLElement) => unknown,
    resolve: () => ToggleMotionMode,
    classes: readonly [slide: string, fade: string],
  ) {
    this.#host = host;
    this.#keyOf = keyOf;
    this.#resolve = resolve;
    this.#classes = classes;
  }

  /** Lazily resolved per render: the mode reads computed style and most renders animate nothing. */
  readonly mode = (): ToggleMotionMode => (this.#mode ??= this.#resolve());

  /** Call synchronously when a toggle is requested, before the render. */
  capture(anchorKey: unknown, collapsing: boolean): void {
    this.#motion.capture(this.#host(), this.#keyOf, anchorKey, collapsing);
  }

  /** Start of `afterRender`: drop reveals whose row was recycled or whose motion was disabled. */
  begin(body: Element | null | undefined, active = true): void {
    this.#mode = undefined;
    this.#reveal.reconcile(body, this.#keyOf, () => active && this.mode() !== false);
  }

  /** End of `afterRender`: run the toggle motion and reveal `revealed` (DOM order, keyed by `keys`). */
  finish(revealed: readonly HTMLElement[], keys: readonly unknown[]): void {
    const vars = this.#motion.layout(this.#host(), this.#keyOf, revealed, this.mode);
    if (revealed.length === 0) return;
    const className = this.mode() === 'fade' ? this.#classes[1] : this.#classes[0];
    revealed.forEach((row, i) => this.#reveal.apply(row, keys[i], className, vars[i]));
  }

  /** {@link finish} with every rendered row in `body` whose key is in `keys`. */
  revealIn(body: Element | null | undefined, keys: ReadonlySet<unknown>): void {
    const revealed: HTMLElement[] = [];
    const revealedKeys: unknown[] = [];
    if (body && keys.size > 0 && this.mode() !== false) {
      for (const row of body.querySelectorAll<HTMLElement>(':scope > .data-grid-row')) {
        const key = this.#keyOf(row);
        if (key === undefined || !keys.has(key)) continue;
        revealed.push(row);
        revealedKeys.push(key);
      }
    }
    this.finish(revealed, revealedKeys);
  }

  scroll(body: Element | null | undefined, active = true): void {
    this.#reveal.reconcile(body, this.#keyOf, () => active);
    this.#motion.scroll(body);
  }

  clear(): void {
    this.#reveal.clear();
    this.#motion.clear();
  }
}
