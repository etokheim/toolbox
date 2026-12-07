import { getRowFlow } from '../../core/internal/row-flow';
import type { RowElementInternal } from '../../core/types';
import { RevealAnimation, stripRevealAnimation } from './reveal-animation';

/** Resolved motion for one render: travel + settle + ghosts, fade + tint only, or nothing. */
export type ToggleMotionMode = 'full' | 'fade' | false;

/** Default exponent of the ease-in stagger curve (`--tbw-toggle-stagger-curve`). */
const DEFAULT_STAGGER_CURVE = 3;
/** Collapsed children kept on screen as decorative ghosts. */
const GHOST_ROWS = 3;
/** Ghost cleanup when no `animationend` arrives (animations disabled by a consumer, hidden tab). */
const GHOST_TIMEOUT = 1000;
const DEFAULT_DISTANCE = 32;
/** Rows whose position belongs to the sticky-rows plugin, not to the row flow. */
const PINNED = '.tbw-ancestor-live, [data-stuck], .tbw-sticky-row';
/** PinnedRows scoped footers: absolutely placed in `.rows`; `data-level` is the owner row's `aria-level`. */
const FOOTERS = ':scope > .tbw-scoped-footer';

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
 * Stagger position (0..1 of `--tbw-toggle-stagger`) of an entering item whose top
 * sits `offset` px below the reveal origin, in a reveal `height` px tall:
 * `(offset / height) ^ curve`. Ease-in over position: items near the top start almost
 * together and later ones spread out, one continuous cascade with no step; keyed on
 * position (not index) so mixed heights, headers and footers keep the rhythm.
 */
export function revealOrder(offset: number, height: number, curve = DEFAULT_STAGGER_CURVE): number {
  if (!(height > 0)) return 0;
  const t = Math.min(1, Math.max(0, offset / height));
  return Math.round(t ** curve * 1000) / 1000;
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
/** Rows are tracked by data occurrence; footers (no row data) by their live host element. */
const refOf = (element: HTMLElement): unknown => dataOf(element) ?? element;
const isStuck = (footer: HTMLElement) => footer.dataset['stuck'] === 'true';
const levelOf = (element: HTMLElement) =>
  Number(
    element.classList.contains('tbw-scoped-footer') ? element.dataset['level'] : element.getAttribute('aria-level'),
  );

interface FlowItem {
  element: HTMLElement;
  rect: DOMRect;
  footer: boolean;
}

/** Elements that have layout (not detached / display:none / test DOM), in visual (top) order. */
function measured(elements: Iterable<HTMLElement>, footer: boolean, items: FlowItem[] = []): FlowItem[] {
  for (const element of elements) {
    const rect = element.getBoundingClientRect();
    if (rect.height > 0) items.push({ element, rect, footer });
  }
  return items.sort((a, b) => a.rect.top - b.rect.top);
}

/** Rows (minus sticky-owned ones) and scoped footers, in visual order. */
function flowItems(body: Element): FlowItem[] {
  const rows = [...body.querySelectorAll<HTMLElement>(':scope > .data-grid-row')].filter((r) => !r.matches(PINNED));
  return measured(body.querySelectorAll<HTMLElement>(FOOTERS), true, measured(rows, false));
}

interface Snapshot {
  tops: Map<unknown, number>;
  anchorKey: unknown;
  collapsing: boolean;
  ghosts: HTMLElement[];
  /** Stacked height of `ghosts`. */
  ghostHeight: number;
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
  #footers = new RevealAnimation();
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
    let ghostHeight = 0;
    let anchorLevel = -1;
    for (const { element: row, rect, footer } of flowItems(body)) {
      tops.set(refOf(row), rect.top);
      if (footer && isStuck(row)) continue;
      const level = levelOf(row);
      if (anchorLevel < 0) {
        if (!footer && collapsing && anchorKey !== undefined && keyOf(row) === anchorKey) anchorLevel = level || 0;
      } else if (ghosts.length < GHOST_ROWS && (level > anchorLevel || (footer && level === anchorLevel))) {
        ghosts.push(ghostCopy(row));
        ghostHeight += rect.height;
        // The collapsing node's own footer closes its subtree.
        if (footer && level === anchorLevel) anchorLevel = Infinity;
      } else {
        anchorLevel = Infinity;
      }
    }
    this.#snapshot = { tops, anchorKey, collapsing, ghosts, ghostHeight };
  }

  /**
   * Run the motion for the render that applied a toggle. Returns the inline
   * vars for each `revealed` row (DOM order) for {@link RevealAnimation.apply}.
   * Scoped footers that the reveal creates get `classes` (slide / fade) themselves.
   */
  layout(
    host: HTMLElement | undefined,
    keyOf: (element: HTMLElement) => unknown,
    revealed: readonly HTMLElement[],
    resolveMode: () => ToggleMotionMode,
    classes?: readonly [slide: string, fade: string],
  ): Array<Record<string, string>> {
    const snapshot = this.#snapshot;
    this.#snapshot = undefined;
    // Any later render invalidates ghost geometry; a settle in flight restarts from the new layout.
    this.#dropGhosts();
    if (!snapshot && revealed.length === 0) return [];
    this.#settle.clear();
    const body = host?.querySelector<HTMLElement>('.rows');
    this.#footers.reconcile(body, refOf);
    const mode = body ? resolveMode() : false;
    if (!body || !mode) return revealed.map(() => ({}));
    // Scoped footers may be laid out by a plugin that runs after this one: place them before measuring.
    if (host && body.querySelector(FOOTERS)) getRowFlow(host)?.layout();

    const travel = mode === 'full';
    const metrics = readMetrics(host);
    const distance = travel ? metrics.distance : 0;
    const rows = [...body.querySelectorAll<HTMLElement>(':scope > .data-grid-row')].filter((r) => !r.matches(PINNED));
    const rects = rows.map((row) => row.getBoundingClientRect());
    const anchorIndex =
      snapshot?.anchorKey !== undefined ? rows.findIndex((row) => keyOf(row) === snapshot.anchorKey) : -1;
    const anchorBottom = anchorIndex >= 0 ? rects[anchorIndex].bottom : undefined;
    // Collapse window: the ghosts' visible band below the anchor, capped so travel stays short.
    // Rows below start exactly at its bottom edge, which closes in lockstep with their settle.
    const band =
      travel && snapshot?.collapsing && snapshot.ghosts.length && anchorBottom !== undefined
        ? Math.min(snapshot.ghostHeight, metrics.band)
        : 0;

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

    // Scoped footers created by this reveal enter with it, right after their scope's last revealed row.
    const revealClass = classes?.[mode === 'fade' ? 1 : 0];
    const footers = measured(body.querySelectorAll<HTMLElement>(FOOTERS), true);
    const entering = new Set<HTMLElement>();
    let reach = revealBottom;
    for (const { element: footer, rect } of footers) {
      const fresh = !!snapshot && !snapshot.tops.has(footer);
      if (fresh && revealClass && rect.top >= revealTop - 0.5 && rect.top <= reach + 0.5) {
        reach = Math.max(reach, rect.bottom);
        entering.add(footer);
      }
    }
    // Entering items (rows + footers) in visual order share one stagger sequence.
    const sequence = [
      ...rows.flatMap((row, i) => (revealedSet.has(row) ? [{ element: row, rect: rects[i] }] : [])),
      ...footers.filter((item) => entering.has(item.element)),
    ].sort((a, b) => a.rect.top - b.rect.top);

    // Stagger by position below the anchor (or the reveal's top) over the whole revealed height.
    const origin = anchorBottom ?? revealTop;
    const vars = new Map<HTMLElement, Record<string, string>>();
    sequence.forEach(({ element, rect }) => {
      // Clip by the full travel: clip and translate share one keyframe, so each item's visible top stays
      // pinned at its final top and wipes in — it never paints over its predecessor or above the parent.
      vars.set(element, {
        '--tbw-reveal-travel': `${tail}px`,
        '--tbw-reveal-clip': `${tail}px`,
        '--tbw-reveal-order': String(block ? 0 : revealOrder(rect.top - origin, reach - origin, metrics.curve)),
      });
    });
    rows.forEach((row, i) => {
      if (!revealedSet.has(row) && i !== anchorIndex)
        this.#settleFrom(row, rects[i], snapshot, distance, anchorBottom, band);
    });
    for (const { element: footer, rect } of footers) {
      if (revealClass && entering.has(footer)) this.#footers.apply(footer, footer, revealClass, vars.get(footer));
      else if (!isStuck(footer)) this.#settleFrom(footer, rect, snapshot, distance, anchorBottom, band);
    }

    if (band > 0 && viewport && snapshot && anchorBottom !== undefined)
      this.#showGhosts(body, snapshot.ghosts, anchorBottom, viewport, band);
    return revealed.map((row) => vars.get(row) ?? {});
  }

  /** Scroll frames: no layout reads — ghosts are tied to the toggle's geometry. */
  scroll(body: Element | null | undefined): void {
    this.#dropGhosts();
    this.#settle.reconcile(body, refOf);
    this.#footers.reconcile(body, refOf);
  }

  clear(): void {
    this.#snapshot = undefined;
    this.#dropGhosts();
    this.#settle.clear();
    this.#footers.clear();
  }

  /** Element already in its final slot: settle the last tail from where it was. */
  #settleFrom(
    element: HTMLElement,
    rect: DOMRect,
    snapshot: Snapshot | undefined,
    distance: number,
    anchorBottom: number | undefined,
    band: number,
  ): void {
    if (!distance || !snapshot) return;
    const before = snapshot.tops.get(refOf(element));
    let from = 0;
    // Below a collapse window: start at its bottom edge so nothing paints over the ghosts.
    if (band > 0 && anchorBottom !== undefined && rect.top >= anchorBottom - 0.5) from = band;
    else if (before !== undefined) from = Math.max(-distance, Math.min(distance, before - rect.top));
    // Unrendered before: anchored collapse rises from below the anchor; anchorless (collapseAll) from below.
    else if (
      snapshot.collapsing &&
      (snapshot.anchorKey === undefined || (anchorBottom !== undefined && rect.top >= anchorBottom))
    )
      from = distance;
    if (Math.abs(from) >= 0.5) {
      this.#settle.apply(element, refOf(element), 'tbw-row-settle', { '--tbw-settle-from': `${from}px` });
    }
  }

  #showGhosts(body: HTMLElement, ghosts: HTMLElement[], anchorBottom: number, viewport: DOMRect, band: number): void {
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
    layer.style.height = `${band}px`;
    layer.style.setProperty('--_tbw-ghost-band', `${band}px`);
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
  // Ghosts stack in flow: drop row footer gaps and a footer's absolute placement.
  copy.style.removeProperty('margin-bottom');
  copy.style.removeProperty('top');
  if (copy.classList.contains('tbw-scoped-footer')) copy.style.position = 'relative';
  delete copy.dataset['stuck'];
  for (const el of [copy, ...copy.querySelectorAll<HTMLElement>('[id], .cell-focus, [tabindex]')]) {
    el.removeAttribute('id');
    el.removeAttribute('tabindex');
    el.classList.remove('cell-focus');
  }
  return copy;
}

/** Tail distance and collapse-band cap (default: twice the distance), in px. */
function readMetrics(host: HTMLElement | undefined): { distance: number; band: number; curve: number } {
  const style = host ? getComputedStyle(host) : undefined;
  const read = (name: string) => parseFloat(style?.getPropertyValue(name) ?? '');
  const valid = (value: number) => Number.isFinite(value) && value >= 0;
  const d = read('--tbw-toggle-motion-distance');
  const distance = valid(d) ? d : DEFAULT_DISTANCE;
  const w = read('--tbw-toggle-collapse-window');
  const c = read('--tbw-toggle-stagger-curve');
  return { distance, band: valid(w) ? w : 2 * distance, curve: valid(c) && c > 0 ? c : DEFAULT_STAGGER_CURVE };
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
    const vars = this.#motion.layout(this.#host(), this.#keyOf, revealed, this.mode, this.#classes);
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
