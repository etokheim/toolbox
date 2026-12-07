import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setRowFlow, type RowFlow } from '../../core/internal/row-flow';
import { resolveToggleMotion, revealOrder, ToggleMotion, ToggleReveal } from './toggle-motion';

const ROW_HEIGHT = 30;

function rect(top: number, height = ROW_HEIGHT, left = 0, width = 300): DOMRect {
  return { top, bottom: top + height, height, left, right: left + width, width, x: left, y: top } as DOMRect;
}

/** host > .rows-viewport > .rows > rows; each row's rect follows its DOM index. */
function fixture(levels: number[]) {
  const host = document.createElement('div');
  const viewport = document.createElement('div');
  viewport.className = 'rows-viewport';
  const body = document.createElement('div');
  body.className = 'rows';
  viewport.append(body);
  host.append(viewport);
  document.body.append(host);
  viewport.getBoundingClientRect = () => rect(0, 300);
  body.getBoundingClientRect = () => rect(0, 300);
  const setRows = (rows: Array<{ key: string; level: number }>) => {
    body.replaceChildren(
      ...rows.map(({ key, level }) => {
        const row = document.createElement('div');
        row.className = 'data-grid-row';
        row.setAttribute('aria-level', String(level));
        row.dataset['key'] = key;
        (row as unknown as { __rowDataRef: unknown }).__rowDataRef = key;
        row.getBoundingClientRect = () => rect([...body.children].indexOf(row) * ROW_HEIGHT);
        return row;
      }),
    );
  };
  setRows(levels.map((level, i) => ({ key: `r${i}`, level })));
  return { host, viewport, body, setRows };
}

const keyOf = (el: HTMLElement) => el.dataset['key'];
const full = () => 'full' as const;
const rowsOf = (body: HTMLElement) => [...body.children] as HTMLElement[];

afterEach(() => {
  document.body.innerHTML = '';
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('revealOrder', () => {
  it('is an ease-in curve over position: (offset / height) ^ curve', () => {
    expect(revealOrder(0, 100)).toBe(0);
    expect(revealOrder(50, 100)).toBe(0.125);
    expect(revealOrder(100, 100)).toBe(1);
    expect(revealOrder(50, 100, 2)).toBe(0.25);
    // Clamped, and degenerate heights enter at once.
    expect(revealOrder(150, 100)).toBe(1);
    expect(revealOrder(-10, 100)).toBe(0);
    expect(revealOrder(10, 0)).toBe(0);
  });
});

describe('resolveToggleMotion', () => {
  beforeEach(() => vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduce') })));

  it('maps plugin animation + grid setting + user preference to a mode', () => {
    expect(resolveToggleMotion('slide', true, 'on')).toBe('full');
    expect(resolveToggleMotion(false, true, 'on')).toBe(false);
    // Reduced motion keeps fade + tint, not travel.
    expect(resolveToggleMotion('slide', false, 'reduced-motion')).toBe('fade');
    expect(resolveToggleMotion('slide', false, undefined)).toBe('fade');
    // Explicitly disabled animation stays off.
    expect(resolveToggleMotion('slide', false, false)).toBe(false);
  });
});

describe('ToggleMotion', () => {
  it('expand: revealed rows travel from inside the parent with ease-out order; rows below settle', () => {
    const { host, body, setRows } = fixture([1, 1, 1]);
    const motion = new ToggleMotion();
    motion.capture(host, keyOf, 'r0', false);
    setRows([
      { key: 'r0', level: 1 },
      { key: 'c0', level: 2 },
      { key: 'c1', level: 2 },
      { key: 'r1', level: 1 },
      { key: 'r2', level: 1 },
    ]);
    const rows = rowsOf(body);
    const vars = motion.layout(host, keyOf, [rows[1], rows[2]], full);
    expect(vars[0]).toEqual({ '--tbw-reveal-travel': '32px', '--tbw-reveal-order': '0' });
    // c1 is 30px into a 60px reveal: (1/2)^3.
    expect(vars[1]['--tbw-reveal-order']).toBe('0.125');
    // r1 moved 60px down: it jumps and settles only the last 32px.
    expect(rows[3].classList.contains('tbw-row-settle')).toBe(true);
    expect(rows[3].style.getPropertyValue('--tbw-settle-from')).toBe('-32px');
    expect(rows[0].classList.contains('tbw-row-settle')).toBe(false);
  });

  it('expand: one continuous ease-in cascade by position; gaps widen, never a step', () => {
    const { host, body, setRows } = fixture([1]);
    const motion = new ToggleMotion();
    motion.capture(host, keyOf, 'r0', false);
    setRows([{ key: 'r0', level: 1 }, ...Array.from({ length: 8 }, (_, i) => ({ key: `c${i}`, level: 2 }))]);
    const vars = motion.layout(host, keyOf, rowsOf(body).slice(1), full);
    const orders = vars.map((v) => Number(v['--tbw-reveal-order']));
    expect(orders).toEqual(Array.from({ length: 8 }, (_, i) => revealOrder(i * ROW_HEIGHT, 8 * ROW_HEIGHT)));
    const steps = orders.slice(1).map((value, i) => value - orders[i]);
    for (let i = 1; i < steps.length; i++) expect(steps[i]).toBeGreaterThan(steps[i - 1]);
    expect(orders[0]).toBe(0);
    expect(orders[7]).toBeLessThan(1);
  });

  it('expand: --tbw-toggle-stagger-curve sets the exponent', () => {
    const { host, body, setRows } = fixture([1]);
    host.style.setProperty('--tbw-toggle-stagger-curve', '1');
    const motion = new ToggleMotion();
    motion.capture(host, keyOf, 'r0', false);
    setRows([{ key: 'r0', level: 1 }, ...Array.from({ length: 4 }, (_, i) => ({ key: `c${i}`, level: 2 }))]);
    const vars = motion.layout(host, keyOf, rowsOf(body).slice(1), full);
    expect(vars.map((v) => v['--tbw-reveal-order'])).toEqual(['0', '0.25', '0.5', '0.75']);
  });

  it('expand larger than the viewport animates as one block', () => {
    const { host, body, setRows } = fixture([1]);
    const motion = new ToggleMotion();
    motion.capture(host, keyOf, 'r0', false);
    setRows([{ key: 'r0', level: 1 }, ...Array.from({ length: 15 }, (_, i) => ({ key: `c${i}`, level: 2 }))]);
    const rows = rowsOf(body).slice(1);
    const vars = motion.layout(host, keyOf, rows, full);
    expect(new Set(vars.map((v) => v['--tbw-reveal-order']))).toEqual(new Set(['0']));
  });

  describe('collapse ghosts', () => {
    function collapse() {
      const f = fixture([1, 2, 2, 2, 2, 1]);
      const motion = new ToggleMotion();
      rowsOf(f.body)[2].classList.add('cell-focus');
      motion.capture(f.host, keyOf, 'r0', true);
      f.setRows([
        { key: 'r0', level: 1 },
        { key: 'r5', level: 1 },
      ]);
      motion.layout(f.host, keyOf, [], full);
      return { ...f, motion, layer: () => f.viewport.querySelector<HTMLElement>('.tbw-toggle-ghosts') };
    }

    it("shows inert, non-focusable copies of the subtree's trailing items below the parent", () => {
      const { layer } = collapse();
      const ghosts = layer()!;
      expect(ghosts.style.top).toBe('30px');
      expect(ghosts.getAttribute('aria-hidden')).toBe('true');
      const copies = ghosts.querySelectorAll('.data-grid-row');
      // 4 children × 30px; the trailing ones covering the 64px band (r1 is never visible).
      expect([...copies].map((c) => (c as HTMLElement).dataset['key'])).toEqual(['r2', 'r3', 'r4']);
      expect(ghosts.querySelector('.cell-focus, [tabindex]')).toBeNull();
    });

    it('ghosts show in a capped band; rows below start at its bottom edge (no overlap)', () => {
      const { body, layer } = collapse();
      // 3 ghosts × 30px = 90px, capped at 2 × distance and bottom-aligned (offset 90 − 64).
      expect(layer()!.style.height).toBe('64px');
      expect(layer()!.style.getPropertyValue('--_tbw-ghost-band')).toBe('64px');
      expect(layer()!.style.getPropertyValue('--_tbw-ghost-offset')).toBe('26px');
      const below = rowsOf(body)[1];
      const from = parseFloat(below.style.getPropertyValue('--tbw-settle-from'));
      expect(below.getBoundingClientRect().top + from).toBe(30 + 64);
    });

    it('a small subtree uses its own height as the band', () => {
      const { host, body, viewport, setRows } = fixture([1, 2, 1]);
      const motion = new ToggleMotion();
      motion.capture(host, keyOf, 'r0', true);
      setRows([
        { key: 'r0', level: 1 },
        { key: 'r2', level: 1 },
      ]);
      motion.layout(host, keyOf, [], full);
      expect(viewport.querySelector<HTMLElement>('.tbw-toggle-ghosts')!.style.height).toBe('30px');
      expect(rowsOf(body)[1].style.getPropertyValue('--tbw-settle-from')).toBe('30px');
    });

    it('removes ghosts on animationend of the ghost move', () => {
      const { layer } = collapse();
      const inner = layer()!.firstElementChild!;
      const other = new Event('animationend');
      Object.defineProperty(other, 'animationName', { value: 'tbw-ghost-fade' });
      inner.dispatchEvent(other);
      expect(layer()).not.toBeNull();
      const end = new Event('animationend');
      Object.defineProperty(end, 'animationName', { value: 'tbw-ghost-move' });
      inner.dispatchEvent(end);
      expect(layer()).toBeNull();
    });

    it.each([
      ['scroll', (m: ToggleMotion, f: ReturnType<typeof fixture>) => m.scroll(f.body)],
      ['re-toggle', (m: ToggleMotion, f: ReturnType<typeof fixture>) => m.capture(f.host, keyOf, 'r0', false)],
      ['re-render', (m: ToggleMotion, f: ReturnType<typeof fixture>) => m.layout(f.host, keyOf, [], full)],
      ['detach', (m: ToggleMotion) => m.clear()],
    ])('removes ghosts on %s', (_, act) => {
      const { motion, layer, ...f } = collapse();
      expect(layer()).not.toBeNull();
      act(motion, f);
      expect(layer()).toBeNull();
    });

    it('removes ghosts after a timeout when no animation event arrives', () => {
      vi.useFakeTimers();
      const { layer } = collapse();
      vi.advanceTimersByTime(1000);
      expect(layer()).toBeNull();
    });
  });

  it('anchorless collapse (collapseAll): rows not rendered before settle up from the distance', () => {
    const { host, body, setRows } = fixture([1, 2, 2, 2]);
    const motion = new ToggleMotion();
    motion.capture(host, keyOf, undefined, true);
    setRows([
      { key: 'r0', level: 1 },
      { key: 'n1', level: 1 },
      { key: 'n2', level: 1 },
    ]);
    motion.layout(host, keyOf, [], full);
    const rows = rowsOf(body);
    expect(rows[0].classList.contains('tbw-row-settle')).toBe(false);
    for (const row of rows.slice(1)) {
      expect(row.classList.contains('tbw-row-settle')).toBe(true);
      expect(row.style.getPropertyValue('--tbw-settle-from')).toBe('32px');
    }
    expect(host.querySelector('.tbw-toggle-ghosts')).toBeNull();
  });

  it('anchored collapse keeps unrendered rows above the anchor static', () => {
    const { host, body, setRows } = fixture([1, 1, 2]);
    const motion = new ToggleMotion();
    motion.capture(host, keyOf, 'r1', true);
    setRows([
      { key: 'n0', level: 1 },
      { key: 'r1', level: 1 },
    ]);
    motion.layout(host, keyOf, [], full);
    expect(rowsOf(body)[0].classList.contains('tbw-row-settle')).toBe(false);
  });

  it('reduced motion: no travel, no settle, no ghosts', () => {
    const { host, body, viewport, setRows } = fixture([1, 2, 2, 1]);
    const motion = new ToggleMotion();
    motion.capture(host, keyOf, 'r0', true);
    setRows([
      { key: 'r0', level: 1 },
      { key: 'r3', level: 1 },
    ]);
    motion.layout(host, keyOf, [], () => 'fade');
    expect(viewport.querySelector('.tbw-toggle-ghosts')).toBeNull();
    expect(body.querySelector('.tbw-row-settle')).toBeNull();

    motion.capture(host, keyOf, 'r0', false);
    setRows([
      { key: 'r0', level: 1 },
      { key: 'c', level: 2 },
      { key: 'r3', level: 1 },
    ]);
    const vars = motion.layout(host, keyOf, [rowsOf(body)[1]], () => 'fade');
    expect(vars[0]['--tbw-reveal-travel']).toBe('0px');
    expect(body.querySelector('.tbw-row-settle')).toBeNull();
  });
});

describe('ToggleMotion: hover refresh after motion', () => {
  type Fake = Animation & { settle(): void };
  function animation(name?: string): Fake {
    let settle!: () => void;
    const finished = new Promise<Animation>((resolve) => (settle = () => resolve(fake)));
    const fake = { animationName: name, finished, settle } as unknown as Fake;
    return fake;
  }
  function setup(levels: number[]) {
    const f = fixture(levels);
    const sync = vi.fn();
    (f.host as unknown as Record<symbol, unknown>)[Symbol.for('tbw.grid.row.hover')] = {
      row: null,
      listeners: new Set(),
      sync,
    };
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => frames.push(cb));
    let running: Animation[] = [];
    f.viewport.getAnimations = () => running;
    const frame = () => frames.splice(0).forEach((cb) => cb(0));
    const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
    return { ...f, sync, frame, flush, run: (a: Animation[]) => (running = a) };
  }

  it('expand: refreshes once after every move/settle animation ends, ignoring the tint and unrelated ones', async () => {
    const { host, body, setRows, sync, frame, flush, run } = setup([1, 1]);
    const motion = new ToggleMotion();
    motion.capture(host, keyOf, 'r0', false);
    setRows([
      { key: 'r0', level: 1 },
      { key: 'c0', level: 2 },
      { key: 'r1', level: 1 },
    ]);
    const move = animation('tbw-reveal-move');
    const settle = animation('tbw-row-settle');
    run([move, settle, animation('tbw-reveal-highlight'), animation('spinner')]);
    motion.layout(host, keyOf, [rowsOf(body)[1]], full);
    frame();
    move.settle();
    await flush();
    expect(sync).not.toHaveBeenCalled();
    settle.settle();
    await flush();
    expect(sync).toHaveBeenCalledTimes(1);
  });

  it('collapse: refreshes after the ghost drawer closes; a cancelled animation counts as ended', async () => {
    const { host, setRows, sync, frame, flush, run } = setup([1, 2, 2, 1]);
    const motion = new ToggleMotion();
    motion.capture(host, keyOf, 'r0', true);
    setRows([
      { key: 'r0', level: 1 },
      { key: 'r3', level: 1 },
    ]);
    const ghost = animation('tbw-ghost-move');
    const cancelled = { animationName: 'tbw-row-settle', finished: Promise.reject(new Error('abort')) };
    run([ghost, cancelled as unknown as Animation]);
    motion.layout(host, keyOf, [], full);
    frame();
    await flush();
    expect(sync).not.toHaveBeenCalled();
    ghost.settle();
    await flush();
    expect(sync).toHaveBeenCalledTimes(1);
  });

  it('a superseded or cleared motion never refreshes; renders without a toggle arm nothing', async () => {
    const { host, body, setRows, sync, frame, flush, run } = setup([1, 1]);
    const motion = new ToggleMotion();
    const first = animation('tbw-reveal-move');
    run([first]);
    motion.capture(host, keyOf, 'r0', false);
    setRows([
      { key: 'r0', level: 1 },
      { key: 'c0', level: 2 },
      { key: 'r1', level: 1 },
    ]);
    motion.layout(host, keyOf, [rowsOf(body)[1]], full);
    frame();
    motion.clear();
    first.settle();
    await flush();
    expect(sync).not.toHaveBeenCalled();
    motion.layout(host, keyOf, [], full);
    frame();
    await flush();
    expect(sync).not.toHaveBeenCalled();
  });
});

describe('ToggleMotion: PinnedRows scoped footers', () => {
  const CLASSES = ['slide', 'fade'] as const;

  /** A scoped footer host owned by a row at `level` (its `aria-level`). */
  function footer(level: number): HTMLElement {
    const el = document.createElement('div');
    el.className = 'tbw-scoped-footer';
    el.dataset['level'] = String(level);
    el.dataset['stuck'] = 'false';
    return el;
  }

  /** Rows and footers in visual order; every item is ROW_HEIGHT tall at its DOM index. */
  function place(body: HTMLElement, items: Array<{ key: string; level: number } | HTMLElement>): void {
    body.replaceChildren(
      ...items.map((item) => {
        let el: HTMLElement;
        if (item instanceof HTMLElement) el = item;
        else {
          el = document.createElement('div');
          el.className = 'data-grid-row';
          el.setAttribute('aria-level', String(item.level));
          el.dataset['key'] = item.key;
          (el as unknown as { __rowDataRef: unknown }).__rowDataRef = item.key;
        }
        el.getBoundingClientRect = () => rect([...body.children].indexOf(el) * ROW_HEIGHT);
        return el;
      }),
    );
  }

  const row = (key: string, level: number) => ({ key, level });

  it("expand: the new scope footer reveals right after the scope's last revealed row", () => {
    const { host, body } = fixture([]);
    const outer = footer(0);
    place(body, [row('r0', 1), row('r1', 1), outer]);
    const motion = new ToggleMotion();
    motion.capture(host, keyOf, 'r0', false);
    const own = footer(1);
    place(body, [row('r0', 1), row('c1', 2), row('c2', 2), own, row('r1', 1), outer]);
    const children = rowsOf(body).slice(1, 3);
    motion.layout(host, keyOf, children, full, CLASSES);

    expect(own.classList.contains('slide')).toBe(true);
    expect(own.style.getPropertyValue('--tbw-reveal-order')).toBe(String(revealOrder(60, 90)));
    expect(own.style.getPropertyValue('--tbw-reveal-travel')).toBe('32px');
    // Retained footer below the reveal settles like the rows around it; it is not revealed.
    expect(outer.classList.contains('slide')).toBe(false);
    expect(outer.classList.contains('tbw-row-settle')).toBe(true);
    expect(outer.style.getPropertyValue('--tbw-settle-from')).toBe('-32px');
  });

  it('a footer that only scrolls in or is recreated outside the reveal stays static', () => {
    const { host, body } = fixture([]);
    place(body, [row('r0', 1), row('r1', 1)]);
    const motion = new ToggleMotion();
    motion.capture(host, keyOf, 'r0', false);
    const late = footer(1);
    place(body, [row('r0', 1), row('c1', 2), row('r1', 1), row('r2', 1), late]);
    motion.layout(host, keyOf, [rowsOf(body)[1]], full, CLASSES);
    expect(late.className).toBe('tbw-scoped-footer');

    // A plain render (no toggle) never reveals a new footer.
    const recycled = footer(1);
    place(body, [row('r0', 1), recycled]);
    motion.layout(host, keyOf, [], full, CLASSES);
    expect(recycled.className).toBe('tbw-scoped-footer');
  });

  it('reduced motion: the footer gets the fade reveal', () => {
    const { host, body } = fixture([]);
    place(body, [row('r0', 1)]);
    const motion = new ToggleMotion();
    motion.capture(host, keyOf, 'r0', false);
    const own = footer(1);
    place(body, [row('r0', 1), row('c1', 2), own]);
    motion.layout(host, keyOf, [rowsOf(body)[1]], () => 'fade', CLASSES);
    expect(own.classList.contains('fade')).toBe(true);
    expect(own.style.getPropertyValue('--tbw-reveal-travel')).toBe('0px');
  });

  it('places footers through the row flow before measuring', () => {
    const { host, body } = fixture([]);
    const own = footer(1);
    place(body, [row('r0', 1)]);
    const motion = new ToggleMotion();
    motion.capture(host, keyOf, 'r0', false);
    place(body, [row('r0', 1), row('c1', 2), own]);
    const layout = vi.fn();
    setRowFlow(host, { layout } as unknown as RowFlow);
    motion.layout(host, keyOf, [rowsOf(body)[1]], full, CLASSES);
    expect(layout).toHaveBeenCalledTimes(1);
  });

  it("collapse: the collapsing scope's footer joins the ghosts; an ancestor footer does not", () => {
    const { host, body, viewport } = fixture([]);
    const own = footer(1);
    const outer = footer(0);
    own.style.top = '60px';
    place(body, [row('r0', 1), row('c1', 2), own, outer, row('r1', 1)]);
    const motion = new ToggleMotion();
    motion.capture(host, keyOf, 'r0', true);
    place(body, [row('r0', 1), outer, row('r1', 1)]);
    motion.layout(host, keyOf, [], full, CLASSES);

    const layer = viewport.querySelector<HTMLElement>('.tbw-toggle-ghosts')!;
    const copies = layer.querySelectorAll<HTMLElement>('.tbw-scoped-footer');
    expect(copies).toHaveLength(1);
    expect(copies[0].dataset['level']).toBe('1');
    expect(copies[0].style.position).toBe('relative');
    expect(copies[0].style.top).toBe('');
    expect(copies[0].dataset['stuck']).toBeUndefined();
    // Bottom-aligned drawer: the footer is the last ghost and sits at the band's bottom (c1 + own = band).
    expect(layer.style.getPropertyValue('--_tbw-ghost-offset')).toBe('0px');
    const ghosts = layer.querySelectorAll('.data-grid-row, .tbw-scoped-footer');
    expect(ghosts[ghosts.length - 1].classList.contains('tbw-scoped-footer')).toBe(true);
    // The ancestor footer moved up with the rows below: it settles from the ghost band's bottom (c1 + own = 60px).
    expect(outer.classList.contains('tbw-row-settle')).toBe(true);
    expect(outer.style.getPropertyValue('--tbw-settle-from')).toBe('60px');
  });

  it('collapse of a scope taller than the band keeps its footer in the ghost band (closing drawer)', () => {
    const { host, body, viewport } = fixture([]);
    const own = footer(1);
    place(body, [row('r0', 1), row('c1', 2), row('c2', 2), row('c3', 2), own, row('r1', 1)]);
    const motion = new ToggleMotion();
    motion.capture(host, keyOf, 'r0', true);
    place(body, [row('r0', 1), row('r1', 1)]);
    motion.layout(host, keyOf, [], full, CLASSES);

    const layer = viewport.querySelector<HTMLElement>('.tbw-toggle-ghosts')!;
    const ghosts = [...layer.querySelectorAll<HTMLElement>('.data-grid-row, .tbw-scoped-footer')];
    // Trailing items covering the 64px band: c2, c3 and the footer (90px), bottom-aligned by 90 − 64.
    expect(ghosts.map((g) => g.dataset['key'] ?? 'footer')).toEqual(['c2', 'c3', 'footer']);
    expect(layer.style.height).toBe('64px');
    expect(layer.style.getPropertyValue('--_tbw-ghost-offset')).toBe('26px');
  });
});

describe('ToggleMotion: overlap-only reveal clip', () => {
  type Call = { el: HTMLElement; frames: Keyframe[]; options: KeyframeAnimationOptions; cancel: () => void };
  let calls: Call[];
  beforeEach(() => {
    calls = [];
    vi.spyOn(HTMLElement.prototype, 'animate').mockImplementation(function (
      this: HTMLElement,
      frames: Keyframe[] | PropertyIndexedKeyframes | null,
      options?: number | KeyframeAnimationOptions,
    ) {
      const cancel = vi.fn();
      calls.push({
        el: this,
        frames: frames as Keyframe[],
        options: options as KeyframeAnimationOptions,
        cancel,
      });
      return { cancel, onfinish: null } as unknown as Animation;
    });
  });
  afterEach(() => vi.restoreAllMocks());

  const insets = (frames: Keyframe[]) => frames.map((f) => parseFloat(String(f.clipPath).slice(6)));

  function expand(children: number) {
    const f = fixture([1, 1]);
    const motion = new ToggleMotion();
    motion.capture(f.host, keyOf, 'r0', false);
    f.setRows([
      { key: 'r0', level: 1 },
      ...Array.from({ length: children }, (_, i) => ({ key: `c${i}`, level: 2 })),
      { key: 'r1', level: 1 },
    ]);
    const rows = rowsOf(f.body);
    const vars = motion.layout(f.host, keyOf, rows.slice(1, 1 + children), full);
    return { ...f, motion, rows, vars };
  }

  it('never clips at t=0 beyond the real overlap: the first child only under the parent', () => {
    const { rows } = expand(4);
    const first = calls.find((c) => c.el === rows[1])!;
    // Starts 32px up, fully under the static parent; clip retracts to 0 as it settles.
    expect(insets(first.frames)[0]).toBe(30);
    expect(insets(first.frames).at(-1)).toBe(0);
  });

  it('a waiting staggered row is unclipped until its predecessor travels onto it', () => {
    const { rows } = expand(4);
    const last = calls.find((c) => c.el === rows[4]);
    expect(last).toBeDefined();
    const values = insets(last!.frames);
    // At t=0 every row waits 32px up in lockstep: no overlap, nothing blacked out.
    expect(values[0]).toBe(0);
    expect(Math.max(...values)).toBeGreaterThan(0);
    expect(values.at(-1)).toBe(0);
    // Never more than the real offset to the predecessor (≤ travel).
    expect(Math.max(...values)).toBeLessThanOrEqual(32);
  });

  it('block reveals clip only the rows passing under the parent', () => {
    const { rows, vars } = expand(15);
    expect(new Set(vars.map((v) => v['--tbw-reveal-order']))).toEqual(new Set(['0']));
    const clipped = calls.map((c) => rows.indexOf(c.el));
    // Row 1 (top at 30) and row 2 (top at 60, 32px up = 28 < parent bottom 30) only.
    expect(clipped).toEqual([1, 2]);
  });

  it('cancels a clip when its row is recycled or leaves the body', () => {
    const { host, body, motion, rows } = expand(4);
    const tracked = calls.map((c) => c.el);
    expect(tracked.length).toBeGreaterThan(0);
    (rows[1] as unknown as { __rowDataRef: unknown }).__rowDataRef = 'other';
    rows[2].remove();
    motion.scroll(body);
    const cancelled = calls.filter((c) => (c.cancel as ReturnType<typeof vi.fn>).mock.calls.length);
    expect(cancelled.map((c) => c.el)).toEqual(
      calls.filter((c) => c.el === rows[1] || c.el === rows[2]).map((c) => c.el),
    );
    motion.clear();
    expect(calls.every((c) => (c.cancel as ReturnType<typeof vi.fn>).mock.calls.length)).toBe(true);
    void host;
  });

  it('composed owners (tree + grouping) share one round: one owner, one clip, one visual order', () => {
    const f = fixture([1, 1]);
    const tree = new ToggleReveal(() => f.host, keyOf, full, ['tbw-tree-slide-in', 'tbw-tree-fade-in']);
    const group = new ToggleReveal(() => f.host, keyOf, full, ['tbw-group-slide-in', 'tbw-group-fade-in']);
    tree.capture('r0', false);
    f.setRows([
      { key: 'r0', level: 1 },
      { key: 't0', level: 2 },
      { key: 'h', level: 2 },
      { key: 'c0', level: 3 },
      { key: 'c1', level: 3 },
      { key: 'r1', level: 1 },
    ]);
    const rows = rowsOf(f.body);
    tree.begin(f.body);
    group.begin(f.body);
    tree.finish([rows[1], rows[3], rows[4]], ['t0', 'c0', 'c1']);
    expect(calls).toHaveLength(0); // waits for the grouping owner of the same render
    group.finish([rows[2], rows[3]], ['h', 'c0']);

    // Exactly one reveal class and at most one clip per element.
    for (const row of rows.slice(1, 5)) {
      const owned = [...row.classList].filter((c) => c.endsWith('-slide-in'));
      expect(owned).toHaveLength(1);
      expect(calls.filter((c) => c.el === row).length, row.dataset['key']).toBeLessThanOrEqual(1);
    }
    expect(rows[2].classList.contains('tbw-group-slide-in')).toBe(true);
    expect(rows[3].classList.contains('tbw-tree-slide-in')).toBe(true);
    // One visual order across both owners: the header leads its cargo row.
    const order = (row: HTMLElement) => parseFloat(row.style.getPropertyValue('--tbw-reveal-order'));
    expect(order(rows[1])).toBeLessThan(order(rows[2]));
    expect(order(rows[2])).toBeLessThan(order(rows[3]));
    // The cargo row moves in near-lockstep with the header above it: ≤1px clip at the start.
    const cargo = calls.find((c) => c.el === rows[3]);
    expect(cargo ? insets(cargo.frames)[0] : 0).toBeLessThanOrEqual(1);
    tree.clear();
    group.clear();
  });

  it('owners from separately bundled module copies still share the round', async () => {
    vi.resetModules();
    const copy = (await import('./toggle-motion?bundle-copy')) as typeof import('./toggle-motion');
    expect(copy.ToggleReveal).not.toBe(ToggleReveal);
    const f = fixture([1, 1]);
    const tree = new ToggleReveal(() => f.host, keyOf, full, ['tbw-tree-slide-in', 'tbw-tree-fade-in']);
    const group = new copy.ToggleReveal(() => f.host, keyOf, full, ['tbw-group-slide-in', 'tbw-group-fade-in']);
    tree.capture('r0', false);
    f.setRows([
      { key: 'r0', level: 1 },
      { key: 'c0', level: 2 },
      { key: 'r1', level: 1 },
    ]);
    const row = rowsOf(f.body)[1];
    tree.begin(f.body);
    group.begin(f.body);
    tree.finish([row], ['c0']);
    group.finish([row], ['c0']);
    expect([...row.classList].filter((c) => c.endsWith('-slide-in'))).toEqual(['tbw-tree-slide-in']);
    expect(calls.filter((c) => c.el === row)).toHaveLength(1);
    tree.clear();
    group.clear();
  });

  it('a lone owner still flushes when a composed owner skips its render', async () => {
    const f = fixture([1, 1]);
    const tree = new ToggleReveal(() => f.host, keyOf, full, ['tbw-tree-slide-in', 'tbw-tree-fade-in']);
    const group = new ToggleReveal(() => f.host, keyOf, full, ['tbw-group-slide-in', 'tbw-group-fade-in']);
    group.begin(f.body);
    tree.capture('r0', false);
    f.setRows([
      { key: 'r0', level: 1 },
      { key: 'c0', level: 2 },
      { key: 'r1', level: 1 },
    ]);
    tree.begin(f.body);
    tree.finish([rowsOf(f.body)[1]], ['c0']);
    await Promise.resolve();
    expect(rowsOf(f.body)[1].classList.contains('tbw-tree-slide-in')).toBe(true);
    tree.clear();
    group.clear();
  });

  it('reduced motion adds no clip', () => {
    const f = fixture([1, 1]);
    const motion = new ToggleMotion();
    motion.capture(f.host, keyOf, 'r0', false);
    f.setRows([
      { key: 'r0', level: 1 },
      { key: 'c0', level: 2 },
      { key: 'r1', level: 1 },
    ]);
    motion.layout(f.host, keyOf, [rowsOf(f.body)[1]], () => 'fade');
    expect(calls).toHaveLength(0);
  });
});
