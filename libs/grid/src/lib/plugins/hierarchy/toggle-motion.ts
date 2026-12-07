import { getRowFlow } from '../../core/internal/row-flow';
import { requestRowHoverSync } from '../../core/internal/row-hover';
import type { RowElementInternal } from '../../core/types';
import { RevealAnimation, stripRevealAnimation } from './reveal-animation';
import { clipKeyframes, parseEasing, parseTime, tail, type Easing, type Mover } from './reveal-clip';

/** Resolved motion for one render: travel + settle + ghosts, fade + tint only, or nothing. */
export type ToggleMotionMode = 'full' | 'fade' | false;

/** Default exponent of the ease-in stagger curve (`--tbw-toggle-stagger-curve`). */
const DEFAULT_STAGGER_CURVE = 3;
/** Ghost cleanup when no `animationend` arrives (animations disabled by a consumer, hidden tab). */
const GHOST_TIMEOUT = 1000;
const DEFAULT_DISTANCE = 32;
/** Rows whose position belongs to the sticky-rows plugin, not to the row flow. */
const PINNED = '.tbw-ancestor-live, [data-stuck], .tbw-sticky-row';
/** PinnedRows scoped footers: absolutely placed in `.rows`; `data-level` is the owner row's `aria-level`. */
const FOOTERS = ':scope > .tbw-scoped-footer';
/** Keyframes that move or uncover content; the new-row tint is excluded (nothing moves). */
const MOVING = new Set(['tbw-reveal-move', 'tbw-reveal-fade', 'tbw-row-settle', 'tbw-ghost-move', 'tbw-ghost-band']);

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
  /** Stacked height of `ghosts` (trailing subtree items covering at least the collapse window). */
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
  /** Running reveal clips (WAAPI), keyed by element and checked against its occurrence. */
  #clips = new Map<HTMLElement, { animation: Animation; ref: unknown }>();
  /** Bumped per animated toggle and on clear: only the latest motion refreshes hover. */
  #generation = 0;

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
    const subtree: FlowItem[] = [];
    let anchorLevel = -1;
    for (const { element: row, rect, footer } of flowItems(body)) {
      tops.set(refOf(row), rect.top);
      if (footer && isStuck(row)) continue;
      const level = levelOf(row);
      if (anchorLevel < 0) {
        if (!footer && collapsing && anchorKey !== undefined && keyOf(row) === anchorKey) anchorLevel = level || 0;
      } else if (level > anchorLevel || (footer && level === anchorLevel)) {
        subtree.push({ element: row, rect, footer });
        // The collapsing node's own footer closes its subtree.
        if (footer && level === anchorLevel) anchorLevel = Infinity;
      } else {
        anchorLevel = Infinity;
      }
    }
    // Ghosts are the subtree's trailing items that fill the collapse band (own footer included): the
    // band shows the content bottom-aligned and it retracts into the parent like a closing drawer.
    const window = subtree.length ? readMetrics(host).band : 0;
    const ghosts: HTMLElement[] = [];
    let ghostHeight = 0;
    for (let i = subtree.length - 1; i >= 0 && ghostHeight < window; i--) {
      ghosts.unshift(ghostCopy(subtree[i].element));
      ghostHeight += subtree[i].rect.height;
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
    this.#reconcileClips(body);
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
    const travelled = Math.max(0, Math.min(distance, revealBottom - revealTop));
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
    const orders = new Map<HTMLElement, number>();
    sequence.forEach(({ element, rect }) => {
      const order = block ? 0 : revealOrder(rect.top - origin, reach - origin, metrics.curve);
      orders.set(element, order);
      vars.set(element, { '--tbw-reveal-travel': `${travelled}px`, '--tbw-reveal-order': String(order) });
    });
    const settled = new Map<HTMLElement, number>();
    rows.forEach((row, i) => {
      if (!revealedSet.has(row) && i !== anchorIndex)
        settled.set(row, this.#settleFrom(row, rects[i], snapshot, distance, anchorBottom, band));
    });
    for (const { element: footer, rect } of footers) {
      if (revealClass && entering.has(footer)) this.#footers.apply(footer, footer, revealClass, vars.get(footer));
      else if (!isStuck(footer))
        settled.set(footer, this.#settleFrom(footer, rect, snapshot, distance, anchorBottom, band));
    }
    if (travel && travelled > 0) {
      const flow = [
        ...rows.map((element, i) => ({ element, rect: rects[i] })),
        ...footers.filter(({ element }) => !isStuck(element)),
      ];
      this.#clipReveals(sequence, orders, settled, flow, metrics, travelled, Math.max(distance, band));
    }

    if (band > 0 && viewport && snapshot && anchorBottom !== undefined)
      this.#showGhosts(body, snapshot.ghosts, snapshot.ghostHeight, anchorBottom, viewport, band);
    if (host) this.#syncHoverWhenSettled(host, body);
    return revealed.map((row) => vars.get(row) ?? {});
  }

  /**
   * Rows move under a still pointer without pointer, render or scroll events, so the
   * core hover tracker re-hit-tests once this toggle's motion (expand or collapse) ends.
   * Animations are collected a frame later, when reveal classes have started without a
   * forced style flush; cancelled ones (recycled rows) count as ended.
   */
  #syncHoverWhenSettled(host: HTMLElement, body: HTMLElement): void {
    const generation = ++this.#generation;
    const scope = body.closest('.rows-viewport') ?? body;
    const win = body.ownerDocument.defaultView;
    const collect = () => {
      if (generation !== this.#generation) return;
      const clips = new Set([...this.#clips.values()].map(({ animation }) => animation));
      const running = (scope.getAnimations?.({ subtree: true }) ?? []).filter(
        (a) => clips.has(a) || MOVING.has((a as CSSAnimation).animationName),
      );
      void Promise.allSettled(running.map((a) => a.finished)).then(() => {
        if (generation === this.#generation) requestRowHoverSync(host);
      });
    };
    if (win) win.requestAnimationFrame(collect);
    else collect();
  }

  /** Scroll frames: no layout reads — ghosts are tied to the toggle's geometry. */
  scroll(body: Element | null | undefined): void {
    this.#dropGhosts();
    this.#reconcileClips(body);
    this.#settle.reconcile(body, refOf);
    this.#footers.reconcile(body, refOf);
  }

  clear(): void {
    this.#generation++;
    this.#snapshot = undefined;
    this.#dropGhosts();
    this.#reconcileClips(undefined);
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
  ): number {
    if (!distance || !snapshot) return 0;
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
    if (Math.abs(from) < 0.5) return 0;
    this.#settle.apply(element, refOf(element), 'tbw-row-settle', { '--tbw-settle-from': `${from}px` });
    return from;
  }

  /**
   * Clip each entering item by exactly what covers it over time: the static parent, a
   * predecessor already travelling down onto it, or a settling row. Lockstep items never
   * overlap each other, so block reveals clip only where they pass under the parent.
   */
  #clipReveals(
    sequence: ReadonlyArray<{ element: HTMLElement; rect: DOMRect }>,
    orders: ReadonlyMap<HTMLElement, number>,
    settled: ReadonlyMap<HTMLElement, number>,
    flow: ReadonlyArray<{ element: HTMLElement; rect: DOMRect }>,
    metrics: Metrics,
    travelled: number,
    reachAbove: number,
  ): void {
    const { duration, stagger, ease } = metrics;
    let span = duration;
    const movers = flow.map(({ element, rect }): Mover => {
      const order = orders.get(element);
      const delay = order === undefined ? 0 : stagger * order;
      span = Math.max(span, delay + duration);
      const from = order === undefined ? (settled.get(element) ?? 0) : -travelled;
      return { top: rect.top, bottom: rect.bottom, offset: tail(from, delay, duration, ease) };
    });
    for (const { element } of sequence) {
      const index = flow.findIndex((item) => item.element === element);
      if (index < 0 || typeof element.animate !== 'function') continue;
      const item = movers[index];
      const above = movers.filter(
        (mover, i) => i !== index && mover.top < item.top - 0.5 && mover.bottom > item.top - 2 * reachAbove,
      );
      const frames = clipKeyframes(item, above, span);
      if (!frames) continue;
      const animation = element.animate(frames, { duration: span, easing: 'linear' });
      // Clips are cancelled on recycle/scroll/clear; that rejection is expected.
      animation.finished?.catch(() => undefined);
      this.#clips.set(element, { animation, ref: refOf(element) });
      animation.onfinish = () => {
        if (this.#clips.get(element)?.animation === animation) this.#clips.delete(element);
      };
    }
  }

  /** Cancel clips whose element left `body` or now renders another occurrence. */
  #reconcileClips(body: Element | null | undefined): void {
    for (const [element, { animation, ref }] of this.#clips) {
      if (body && element.parentElement === body && refOf(element) === ref) continue;
      animation.cancel();
      this.#clips.delete(element);
    }
  }

  #showGhosts(
    body: HTMLElement,
    ghosts: HTMLElement[],
    ghostHeight: number,
    anchorBottom: number,
    viewport: DOMRect,
    band: number,
  ): void {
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
    // Bottom-aligned: the trailing ghosts (own footer last) fill the band and retract into the parent.
    layer.style.setProperty('--_tbw-ghost-offset', `${Math.max(0, ghostHeight - band)}px`);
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

interface Metrics {
  distance: number;
  band: number;
  curve: number;
  duration: number;
  stagger: number;
  ease: Easing;
}

/** Tail distance and collapse-band cap (default: twice the distance) in px, plus the timing the CSS runs. */
function readMetrics(host: HTMLElement | undefined): Metrics {
  const style = host ? getComputedStyle(host) : undefined;
  const raw = (name: string) => style?.getPropertyValue(name);
  const read = (name: string) => parseFloat(style?.getPropertyValue(name) ?? '');
  const valid = (value: number) => Number.isFinite(value) && value >= 0;
  const d = read('--tbw-toggle-motion-distance');
  const distance = valid(d) ? d : DEFAULT_DISTANCE;
  const w = read('--tbw-toggle-collapse-window');
  const c = read('--tbw-toggle-stagger-curve');
  return {
    distance,
    band: valid(w) ? w : 2 * distance,
    curve: valid(c) && c > 0 ? c : DEFAULT_STAGGER_CURVE,
    duration: parseTime(raw('--tbw-toggle-motion-duration'), 240),
    stagger: parseTime(raw('--tbw-toggle-stagger'), 120),
    ease: parseEasing(raw('--tbw-toggle-motion-easing')),
  };
}

interface Submission {
  revealed: readonly HTMLElement[];
  keys: readonly unknown[];
}

/**
 * One toggle-motion pass per grid. Composed hierarchy plugins (Tree + parent-scoped
 * GroupingRows) reveal rows of the same toggle: their reveals join one round and run a
 * single {@link ToggleMotion.layout} over the union, so stagger order and overlap clip
 * see every entering item (section headers, tree rows, footers) in one visual order,
 * measured once before any motion starts. Each element gets exactly one owner.
 */
class RevealRound {
  readonly motion = new ToggleMotion();
  readonly participants: ToggleReveal[] = [];
  /** The participant whose capture() the next layout consumes: its key space finds the anchor. */
  capturer?: ToggleReveal;
  #pending = new Map<ToggleReveal, Submission>();
  #scheduled = false;

  join(participant: ToggleReveal): void {
    if (!this.participants.includes(participant)) this.participants.push(participant);
  }

  leave(participant: ToggleReveal): void {
    const index = this.participants.indexOf(participant);
    if (index >= 0) this.participants.splice(index, 1);
    this.#pending.delete(participant);
    if (this.capturer === participant) this.capturer = undefined;
    if (this.participants.length === 0) this.motion.clear();
  }

  /** Flush once every participant reported this render; a microtask covers one that skipped. */
  submit(participant: ToggleReveal, submission: Submission, host: HTMLElement | undefined): void {
    this.join(participant);
    this.#pending.set(participant, submission);
    if (this.participants.every((p) => this.#pending.has(p))) return this.flush(host);
    if (this.#scheduled) return;
    this.#scheduled = true;
    queueMicrotask(() => {
      this.#scheduled = false;
      this.flush(host);
    });
  }

  flush(host: HTMLElement | undefined): void {
    if (this.#pending.size === 0) return;
    const pending = new Map(this.#pending);
    this.#pending.clear();
    const owners = new Map<HTMLElement, { owner: ToggleReveal; key: unknown }>();
    for (const participant of this.participants) {
      const submission = pending.get(participant);
      if (!submission?.revealed.length || participant.mode() === false) continue;
      submission.revealed.forEach((element, i) => {
        if (!owners.has(element)) owners.set(element, { owner: participant, key: submission.keys[i] });
      });
    }
    const primary =
      this.capturer ?? owners.values().next().value?.owner ?? this.participants.find((p) => pending.has(p));
    this.capturer = undefined;
    if (!primary) return;
    const claims = [...owners];
    const vars = this.motion.layout(
      host,
      primary.keyOf,
      claims.map(([element]) => element),
      primary.mode,
      primary.classes,
    );
    claims.forEach(([element, { owner, key }], i) => {
      for (const participant of this.participants) if (participant !== owner) participant.release(element);
      owner.reveal(element, key, vars[i]);
    });
  }
}

/**
 * Hierarchy helpers are inlined into every plugin bundle, so a module-level registry would
 * split per plugin. The round lives on the grid host under a global symbol instead, and
 * rounds/participants only talk through public members (structurally compatible copies).
 */
const ROUND = Symbol.for('tbw.hierarchy.revealRound');
type RoundHost = HTMLElement & { [ROUND]?: RevealRound };

/**
 * One hierarchy plugin's expand/collapse effects: the per-row reveal
 * ({@link RevealAnimation}) plus the grid's shared {@link ToggleMotion} round.
 */
export class ToggleReveal {
  readonly #reveal = new RevealAnimation();
  #own?: RevealRound;
  readonly #host: () => HTMLElement | undefined;
  /** @internal */
  readonly keyOf: (element: HTMLElement) => unknown;
  readonly #resolve: () => ToggleMotionMode;
  /** @internal */
  readonly classes: readonly [slide: string, fade: string];
  #mode?: ToggleMotionMode;

  constructor(
    host: () => HTMLElement | undefined,
    keyOf: (element: HTMLElement) => unknown,
    resolve: () => ToggleMotionMode,
    classes: readonly [slide: string, fade: string],
  ) {
    this.#host = host;
    this.keyOf = keyOf;
    this.#resolve = resolve;
    this.classes = classes;
  }

  /** Lazily resolved per render: the mode reads computed style and most renders animate nothing. */
  readonly mode = (): ToggleMotionMode => (this.#mode ??= this.#resolve());

  #round(host = this.#host()): RevealRound {
    if (!host) return (this.#own ??= new RevealRound());
    return ((host as RoundHost)[ROUND] ??= new RevealRound());
  }

  /** Call synchronously when a toggle is requested, before the render. */
  capture(anchorKey: unknown, collapsing: boolean): void {
    const host = this.#host();
    const round = this.#round(host);
    round.join(this);
    round.capturer = this;
    round.motion.capture(host, this.keyOf, anchorKey, collapsing);
  }

  /** Start of `afterRender`: drop reveals whose row was recycled or whose motion was disabled. */
  begin(body: Element | null | undefined, active = true): void {
    this.#mode = undefined;
    this.#round().join(this);
    this.#reveal.reconcile(body, this.keyOf, () => active && this.mode() !== false);
  }

  /** End of `afterRender`: run the toggle motion and reveal `revealed` (DOM order, keyed by `keys`). */
  finish(revealed: readonly HTMLElement[], keys: readonly unknown[]): void {
    const host = this.#host();
    this.#round(host).submit(this, { revealed, keys }, host);
  }

  /** {@link finish} with every rendered row in `body` whose key is in `keys`. */
  revealIn(body: Element | null | undefined, keys: ReadonlySet<unknown>): void {
    const revealed: HTMLElement[] = [];
    const revealedKeys: unknown[] = [];
    if (body && keys.size > 0 && this.mode() !== false) {
      for (const row of body.querySelectorAll<HTMLElement>(':scope > .data-grid-row')) {
        const key = this.keyOf(row);
        if (key === undefined || !keys.has(key)) continue;
        revealed.push(row);
        revealedKeys.push(key);
      }
    }
    this.finish(revealed, revealedKeys);
  }

  /** @internal Round owner: reveal `element` with this plugin's class. */
  reveal(element: HTMLElement, key: unknown, vars: Record<string, string>): void {
    const className = this.mode() === 'fade' ? this.classes[1] : this.classes[0];
    this.#reveal.apply(element, key, className, vars);
  }

  /** @internal Another participant owns `element` this round. */
  release(element: HTMLElement): void {
    this.#reveal.release(element);
  }

  scroll(body: Element | null | undefined, active = true): void {
    this.#reveal.reconcile(body, this.keyOf, () => active);
    this.#round().motion.scroll(body);
  }

  clear(): void {
    this.#reveal.clear();
    const round = this.#round();
    round.leave(this);
    if (round === this.#own) round.motion.clear();
  }
}
