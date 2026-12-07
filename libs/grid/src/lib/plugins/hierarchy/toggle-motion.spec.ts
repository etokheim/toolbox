import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveToggleMotion, staggerOrder, ToggleMotion } from './toggle-motion';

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

describe('staggerOrder', () => {
  it('winds down: increments shrink and the total is capped', () => {
    const orders = Array.from({ length: 12 }, (_, i) => staggerOrder(i));
    expect(orders[0]).toBe(0);
    const steps = orders.slice(1, 9).map((value, i) => value - orders[i]);
    for (let i = 1; i < steps.length; i++) expect(steps[i]).toBeLessThan(steps[i - 1]);
    expect(Math.max(...orders)).toBe(1);
    expect(orders[11]).toBe(1);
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
    expect(vars[1]['--tbw-reveal-clip']).toBe('2px');
    expect(vars[1]['--tbw-reveal-order']).toBe(String(staggerOrder(1)));
    // r1 moved 60px down: it jumps and settles only the last 32px.
    expect(rows[3].classList.contains('tbw-row-settle')).toBe(true);
    expect(rows[3].style.getPropertyValue('--tbw-settle-from')).toBe('-32px');
    expect(rows[0].classList.contains('tbw-row-settle')).toBe(false);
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

    it('rows newly below the parent settle up from the distance', () => {
      const { body } = collapse();
      expect(rowsOf(body)[1].style.getPropertyValue('--tbw-settle-from')).toBe('32px');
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
