import { afterEach, describe, expect, it, vi } from 'vitest';
import { DataGridElement } from '../../core/grid';
import { GroupingRowsPlugin } from './grouping-rows-plugin';

type Row = { id: number; dept: string; team: string; name: string };

const ROWS: Row[] = [
  { id: 1, dept: 'Eng', team: 'Web', name: 'Ann' },
  { id: 2, dept: 'Eng', team: 'Ops', name: 'Bob' },
  { id: 3, dept: 'Sales', team: 'EU', name: 'Cid' },
];

async function setup() {
  const plugin = new GroupingRowsPlugin({ groupOn: (row: Row) => [row.dept, row.team], animation: false });
  const grid = document.createElement(DataGridElement.activeTag) as DataGridElement<Row>;
  grid.gridConfig = { columns: [{ field: 'name' }], plugins: [plugin], getRowId: (row) => String(row.id) };
  grid.rows = ROWS;
  document.body.append(grid);
  await vi.waitFor(() => expect(grid.hasAttribute('data-upgraded')).toBe(true));
  await grid.ready();
  await vi.waitFor(() => expect(grid.querySelector('.group-toggle')).not.toBeNull());
  return { grid, plugin };
}

function click(grid: HTMLElement, key: string, init: MouseEventInit = {}) {
  const row = [...grid.querySelectorAll<HTMLElement>('.rows .group-row')].find((el) =>
    el.textContent?.includes(key.split('||').pop()!),
  );
  const toggle = row?.querySelector<HTMLElement>('.group-toggle');
  if (!toggle) throw new Error(`no toggle for ${key}`);
  const event = new MouseEvent('click', { bubbles: true, cancelable: true, composed: true, ...init });
  for (const k of ['ctrlKey', 'metaKey', 'altKey', 'shiftKey'] as const)
    Object.defineProperty(event, k, { value: init[k] ?? false });
  toggle.dispatchEvent(event);
}

const expanded = (plugin: GroupingRowsPlugin) => [...plugin.getExpandedGroups()].sort();

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('grouping-rows recursive expand/collapse', () => {
  it.each(['metaKey', 'ctrlKey', 'shiftKey', 'altKey'] as const)(
    '%s-click expands and collapses every nested group',
    async (modifier) => {
      const { grid, plugin } = await setup();
      click(grid, 'Eng', { [modifier]: true });
      await vi.waitFor(() => expect(expanded(plugin)).toEqual(['Eng', 'Eng||Ops', 'Eng||Web']));
      await vi.waitFor(() => expect(grid.textContent).toContain('Ann'));

      click(grid, 'Eng', { [modifier]: true });
      await vi.waitFor(() => expect(expanded(plugin)).toEqual([]));

      click(grid, 'Eng');
      await vi.waitFor(() => expect(expanded(plugin)).toEqual(['Eng']));
    },
  );

  it('plain click toggles one level', async () => {
    const { grid, plugin } = await setup();
    click(grid, 'Eng');
    await vi.waitFor(() => expect(expanded(plugin)).toEqual(['Eng']));
  });

  it('Shift+ArrowRight / Shift+ArrowLeft on a group row toggle recursively', async () => {
    const { grid, plugin } = await setup();
    grid._focusRow = 0;
    grid.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true, bubbles: true }));
    await vi.waitFor(() => expect(expanded(plugin)).toEqual(['Eng', 'Eng||Ops', 'Eng||Web']));
    grid.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', shiftKey: true, bubbles: true }));
    await vi.waitFor(() => expect(expanded(plugin)).toEqual([]));
  });
});
