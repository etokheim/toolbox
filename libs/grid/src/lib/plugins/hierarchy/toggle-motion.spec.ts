import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setRowFlow, type RowFlow } from '../../core/internal/row-flow';
import { resolveToggleMotion, revealOrder, ToggleMotion } from './toggle-motion';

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
    expect(vars[0]).toEqual({ '--tbw-reveal-travel': '32px', '--tbw-reveal-clip': '32px', '--tbw-reveal-order': '0' });
    // Every item clips by the full travel, so its visible top stays at its final top (no overlap with c0).
    expect(vars[1]['--tbw-reveal-clip']).toBe('32px');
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

    it('shows up to 3 inert, non-focusable copies below the parent', () => {
      const { layer } = collapse();
      const ghosts = layer()!;
      expect(ghosts.style.top).toBe('30px');
      expect(ghosts.getAttribute('aria-hidden')).toBe('true');
      const copies = ghosts.querySelectorAll('.data-grid-row');
      expect([...copies].map((c) => (c as HTMLElement).dataset['key'])).toEqual(['r1', 'r2', 'r3']);
      expect(ghosts.querySelector('.cell-focus, [tabindex]')).toBeNull();
    });

    it('ghosts show in a capped band; rows below start at its bottom edge (no overlap)', () => {
      const { body, layer } = collapse();
      // 3 ghosts × 30px = 90px, capped at 2 × distance.
      expect(layer()!.style.height).toBe('64px');
      expect(layer()!.style.getPropertyValue('--_tbw-ghost-band')).toBe('64px');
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
    // 60px below the anchor, yet still clipped by the full travel so it never covers c2 while it waits.
    expect(own.style.getPropertyValue('--tbw-reveal-clip')).toBe('32px');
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
    // The ancestor footer moved up with the rows below: it settles from the ghost band's bottom (c1 + own = 60px).
    expect(outer.classList.contains('tbw-row-settle')).toBe(true);
    expect(outer.style.getPropertyValue('--tbw-settle-from')).toBe('60px');
  });
});
