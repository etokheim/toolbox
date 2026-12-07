import { afterEach, describe, expect, it, vi } from 'vitest';
import { DataGridElement } from '../../core/grid';
import { TreePlugin } from './tree-plugin';

type Row = { id: string; name: string; children?: Row[] };

const ROWS: Row[] = [
  {
    id: 'a',
    name: 'A',
    children: [
      { id: 'a1', name: 'A1', children: [{ id: 'a1x', name: 'A1x', children: [{ id: 'leaf', name: 'Leaf' }] }] },
      { id: 'a2', name: 'A2', children: [{ id: 'a2x', name: 'A2x' }] },
    ],
  },
  { id: 'b', name: 'B', children: [{ id: 'b1', name: 'B1' }] },
];

async function setup() {
  const tree = new TreePlugin<Row>({ treeColumn: 'name', animation: false });
  const grid = document.createElement(DataGridElement.activeTag) as DataGridElement<Row>;
  grid.gridConfig = { columns: [{ field: 'name' }], plugins: [tree], getRowId: (row) => row.id };
  grid.rows = ROWS;
  document.body.append(grid);
  await vi.waitFor(() => expect(grid.hasAttribute('data-upgraded')).toBe(true));
  await grid.ready();
  await vi.waitFor(() => expect(grid.querySelector('.tree-toggle')).not.toBeNull());
  return { grid, tree };
}

const names = (grid: HTMLElement) =>
  [...grid.querySelectorAll('.rows .cell[data-field="name"]')].map((cell) => cell.textContent?.trim());

function click(grid: HTMLElement, name: string, init: MouseEventInit = {}) {
  const row = [...grid.querySelectorAll<HTMLElement>('.rows .data-grid-row')].find(
    (el) => el.querySelector('.cell[data-field="name"]')?.textContent?.trim() === name,
  );
  const toggle = row?.querySelector<HTMLElement>('.tree-toggle');
  if (!toggle) throw new Error(`no toggle for ${name}`);
  const event = new MouseEvent('click', { bubbles: true, cancelable: true, composed: true, ...init });
  // happy-dom does not initialize modifier flags.
  for (const key of ['ctrlKey', 'metaKey', 'altKey', 'shiftKey'] as const)
    Object.defineProperty(event, key, { value: init[key] ?? false });
  toggle.dispatchEvent(event);
}

const settle = () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('tree recursive expand/collapse', () => {
  it.each(['metaKey', 'ctrlKey', 'shiftKey', 'altKey'] as const)(
    '%s-click expands and collapses the whole subtree',
    async (modifier) => {
      const { grid, tree } = await setup();
      click(grid, 'A', { [modifier]: true });
      await vi.waitFor(() => expect(names(grid)).toEqual(['A', 'A1', 'A1x', 'Leaf', 'A2', 'A2x', 'B']));

      click(grid, 'A', { [modifier]: true });
      await vi.waitFor(() => expect(names(grid)).toEqual(['A', 'B']));
      expect(tree.getExpandedKeys()).toEqual([]);

      // Descendants were closed too: a plain click reopens exactly one level.
      click(grid, 'A');
      await vi.waitFor(() => expect(names(grid)).toEqual(['A', 'A1', 'A2', 'B']));
    },
  );

  it('plain click toggles one level only', async () => {
    const { grid } = await setup();
    click(grid, 'A');
    await vi.waitFor(() => expect(names(grid)).toEqual(['A', 'A1', 'A2', 'B']));
  });

  it('Shift+ArrowRight / Shift+ArrowLeft on a focused toggle cell expand / collapse recursively', async () => {
    const { grid, tree } = await setup();
    grid.focusCell(0, 0);
    await settle();
    await vi.waitFor(() => expect(grid.querySelector('.cell-focus .tree-toggle')).not.toBeNull());
    grid.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true, bubbles: true }));
    await vi.waitFor(() => expect(names(grid)).toEqual(['A', 'A1', 'A1x', 'Leaf', 'A2', 'A2x', 'B']));

    grid.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', shiftKey: true, bubbles: true }));
    await vi.waitFor(() => expect(names(grid)).toEqual(['A', 'B']));
    expect(tree.getExpandedKeys()).toEqual([]);
  });
});
