import { afterEach, describe, expect, it, vi } from 'vitest';
import { DataGridElement } from '../../core/grid';
import type { ControlView } from '../../core/types';
import { ToggleReveal } from '../hierarchy/toggle-motion';
import { GroupingRowsPlugin } from './grouping-rows-plugin';
import { isRecursiveToggleEvent } from './index';
import type { GroupingRowsDisclosureContext } from './types';

type Row = { id: number; dept: string; team: string; name: string };

const ROWS: Row[] = [
  { id: 1, dept: 'Eng', team: 'Web', name: 'Ann' },
  { id: 2, dept: 'Eng', team: 'Ops', name: 'Bob' },
  { id: 3, dept: 'Sales', team: 'EU', name: 'Cid' },
];

const contexts = new Map<string, GroupingRowsDisclosureContext>();

/** Custom disclosure: a plain button with no `.group-toggle`. */
const customDisclosure = (initial: GroupingRowsDisclosureContext): ControlView<GroupingRowsDisclosureContext> => {
  const element = document.createElement('button');
  element.className = 'my-disclosure';
  let current = initial;
  contexts.set(initial.key, initial);
  element.onclick = (event) => current.setExpanded(!current.expanded, { recursive: isRecursiveToggleEvent(event) });
  return {
    element,
    update: (context) => {
      current = context;
      contexts.set(context.key, context);
    },
  };
};

async function setup(custom = false) {
  const plugin = new GroupingRowsPlugin({
    groupOn: (row: Row) => [row.dept, row.team],
    animation: false,
    disclosureRenderer: custom ? customDisclosure : undefined,
  });
  const grid = document.createElement(DataGridElement.activeTag) as DataGridElement<Row>;
  grid.gridConfig = { columns: [{ field: 'name' }], plugins: [plugin], getRowId: (row) => String(row.id) };
  grid.rows = ROWS;
  document.body.append(grid);
  await vi.waitFor(() => expect(grid.hasAttribute('data-upgraded')).toBe(true));
  await grid.ready();
  await vi.waitFor(() => expect(grid.querySelector(custom ? '.my-disclosure' : '.group-toggle')).not.toBeNull());
  return { grid, plugin };
}

function click(grid: HTMLElement, key: string, init: MouseEventInit = {}) {
  const row = [...grid.querySelectorAll<HTMLElement>('.rows .group-row')].find((el) =>
    el.textContent?.includes(key.split('||').pop()!),
  );
  const toggle = row?.querySelector<HTMLElement>('.group-toggle, .my-disclosure');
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

describe('grouping-rows recursive toggle with a custom disclosureRenderer', () => {
  it.each(['metaKey', 'ctrlKey', 'shiftKey', 'altKey'] as const)(
    'setExpanded(next, { recursive }) from a %s-click toggles every nested group',
    async (modifier) => {
      const { grid, plugin } = await setup(true);
      click(grid, 'Eng', { [modifier]: true });
      await vi.waitFor(() => expect(expanded(plugin)).toEqual(['Eng', 'Eng||Ops', 'Eng||Web']));
      click(grid, 'Eng', { [modifier]: true });
      await vi.waitFor(() => expect(expanded(plugin)).toEqual([]));
      // The button reads its own context, refreshed by the next render.
      await vi.waitFor(() => expect(contexts.get('Eng')?.expanded).toBe(false));
      click(grid, 'Eng');
      await vi.waitFor(() => expect(expanded(plugin)).toEqual(['Eng']));
    },
  );

  it('recursive setExpanded normalises nested groups even when the group is already expanded', async () => {
    const { grid, plugin } = await setup(true);
    click(grid, 'Eng');
    await vi.waitFor(() => expect(expanded(plugin)).toEqual(['Eng']));
    contexts.get('Eng')!.setExpanded(true);
    expect(expanded(plugin)).toEqual(['Eng']);
    contexts.get('Eng')!.setExpanded(true, { recursive: true });
    await vi.waitFor(() => expect(expanded(plugin)).toEqual(['Eng', 'Eng||Ops', 'Eng||Web']));
  });

  it('Shift+ArrowRight / Shift+ArrowLeft from inside the custom disclosure toggle recursively', async () => {
    const { grid, plugin } = await setup(true);
    const button = () => grid.querySelector<HTMLElement>('.rows .group-row .my-disclosure')!;
    const key = (k: string) => new KeyboardEvent('keydown', { key: k, shiftKey: true, bubbles: true, composed: true });
    button().dispatchEvent(key('ArrowRight'));
    await vi.waitFor(() => expect(expanded(plugin)).toEqual(['Eng', 'Eng||Ops', 'Eng||Web']));
    button().dispatchEvent(key('ArrowLeft'));
    await vi.waitFor(() => expect(expanded(plugin)).toEqual([]));
  });
});

describe('GroupingRows collapseAll motion', () => {
  afterEach(() => document.body.replaceChildren());

  it('captures an anchorless collapse so rows scrolling into view settle', async () => {
    const { plugin } = await setup();
    plugin.expandAll();
    const capture = vi.spyOn(ToggleReveal.prototype, 'capture');
    plugin.collapseAll();
    expect(capture).toHaveBeenCalledWith(undefined, true);
    capture.mockRestore();
  });
});
