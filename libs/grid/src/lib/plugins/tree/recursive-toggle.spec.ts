import { afterEach, describe, expect, it, vi } from 'vitest';
import { DataGridElement } from '../../core/grid';
import type { ControlView } from '../../core/types';
import { isRecursiveToggleEvent } from './index';
import { TreePlugin } from './tree-plugin';
import type { TreeDisclosureContext } from './types';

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

const contexts = new Map<string, TreeDisclosureContext<Row>>();

/** Roma-style custom disclosure: a plain button with no `.tree-toggle` / `data-tree-key`. */
const customDisclosure = (initial: TreeDisclosureContext<Row>): ControlView<TreeDisclosureContext<Row>> => {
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
  const tree = new TreePlugin<Row>({
    treeColumn: 'name',
    animation: false,
    disclosureRenderer: custom ? customDisclosure : undefined,
  });
  const grid = document.createElement(DataGridElement.activeTag) as DataGridElement<Row>;
  grid.gridConfig = { columns: [{ field: 'name' }], plugins: [tree], getRowId: (row) => row.id };
  grid.rows = ROWS;
  document.body.append(grid);
  await vi.waitFor(() => expect(grid.hasAttribute('data-upgraded')).toBe(true));
  await grid.ready();
  await vi.waitFor(() => expect(grid.querySelector(custom ? '.my-disclosure' : '.tree-toggle')).not.toBeNull());
  return { grid, tree };
}

const names = (grid: HTMLElement) =>
  [...grid.querySelectorAll('.rows .cell[data-field="name"]')].map((cell) => cell.textContent?.trim());

function click(grid: HTMLElement, name: string, init: MouseEventInit = {}) {
  const row = [...grid.querySelectorAll<HTMLElement>('.rows .data-grid-row')].find(
    (el) => el.querySelector('.cell[data-field="name"]')?.textContent?.trim() === name,
  );
  const toggle = row?.querySelector<HTMLElement>('.tree-toggle, .my-disclosure');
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

describe('tree recursive toggle with a custom disclosureRenderer', () => {
  it.each(['metaKey', 'ctrlKey', 'shiftKey', 'altKey'] as const)(
    'setExpanded(next, { recursive }) from a %s-click toggles the whole subtree',
    async (modifier) => {
      const { grid, tree } = await setup(true);
      const events = vi.fn();
      grid.addEventListener('tree-expand', events);
      click(grid, 'A', { [modifier]: true });
      await vi.waitFor(() => expect(names(grid)).toEqual(['A', 'A1', 'A1x', 'Leaf', 'A2', 'A2x', 'B']));
      expect(events).toHaveBeenCalledTimes(1);

      click(grid, 'A', { [modifier]: true });
      await vi.waitFor(() => expect(names(grid)).toEqual(['A', 'B']));
      expect(tree.getExpandedKeys()).toEqual([]);

      click(grid, 'A');
      await vi.waitFor(() => expect(names(grid)).toEqual(['A', 'A1', 'A2', 'B']));
    },
  );

  it('recursive setExpanded normalises the subtree even when the row is already expanded', async () => {
    const { grid } = await setup(true);
    click(grid, 'A');
    await vi.waitFor(() => expect(names(grid)).toEqual(['A', 'A1', 'A2', 'B']));
    contexts.get('a')!.setExpanded(true); // no-op: already expanded
    await settle();
    expect(names(grid)).toEqual(['A', 'A1', 'A2', 'B']);
    contexts.get('a')!.setExpanded(true, { recursive: true });
    await vi.waitFor(() => expect(names(grid)).toEqual(['A', 'A1', 'A1x', 'Leaf', 'A2', 'A2x', 'B']));
  });

  it('Shift+ArrowRight / Shift+ArrowLeft work on a focused cell hosting a custom disclosure', async () => {
    const { grid, tree } = await setup(true);
    grid.focusCell(0, 0);
    await settle();
    await vi.waitFor(() => expect(grid.querySelector('.cell-focus .my-disclosure')).not.toBeNull());
    grid.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true, bubbles: true }));
    await vi.waitFor(() => expect(names(grid)).toEqual(['A', 'A1', 'A1x', 'Leaf', 'A2', 'A2x', 'B']));
    grid.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', shiftKey: true, bubbles: true }));
    await vi.waitFor(() => expect(names(grid)).toEqual(['A', 'B']));
    expect(tree.getExpandedKeys()).toEqual([]);
  });

  it('Shift+ArrowRight from inside the focused custom disclosure button toggles recursively', async () => {
    const { grid } = await setup(true);
    const button = grid.querySelector<HTMLElement>('.my-disclosure')!;
    button.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true, bubbles: true, composed: true }),
    );
    await vi.waitFor(() => expect(names(grid)).toEqual(['A', 'A1', 'A1x', 'Leaf', 'A2', 'A2x', 'B']));
  });
});
