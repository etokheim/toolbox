# @toolbox-web/grid-react

[![npm](https://img.shields.io/npm/v/@toolbox-web/grid-react.svg)](https://www.npmjs.com/package/@toolbox-web/grid-react)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![GitHub Sponsors](https://img.shields.io/badge/Sponsor-❤-ea4aaa?logo=github)](https://github.com/sponsors/OysteinAmundsen)

React adapter for `@toolbox-web/grid` data grid component. Provides components and hooks for declarative React integration with custom cell renderers and editors.

## Features

- ✅ **Full React integration** - Use JSX for cell renderers and editors
- ✅ **Declarative feature props** - Enable plugins with simple props like `selection="range"`
- ✅ **Tree-shakeable features** - Only import the features you use
- ✅ **Declarative columns** - Define columns via props or `GridColumn` components
- ✅ **Render props** - Clean `children` syntax for custom cells
- ✅ **Type-level defaults** - App-wide renderers/editors via `GridTypeProvider`
- ✅ **Icon configuration** - App-wide icon overrides via `GridProvider` or `GridIconProvider`
- ✅ **Hooks API** - `useGrid` for programmatic access
- ✅ **Ref forwarding** - Access grid instance via `DataGridRef`
- ✅ **Master-detail** - `GridDetailPanel` for expandable rows
- ✅ **Tool panels** - `GridToolPanel` for custom sidebar content
- ✅ **Full type safety** - TypeScript generics support
- ✅ **React 18+** - Concurrent features and Suspense compatible

## Installation

```bash
# npm
npm install @toolbox-web/grid @toolbox-web/grid-react

# yarn
yarn add @toolbox-web/grid @toolbox-web/grid-react

# pnpm
pnpm add @toolbox-web/grid @toolbox-web/grid-react

# bun
bun add @toolbox-web/grid @toolbox-web/grid-react
```

## Quick Start

### 1. Register the Grid Component

In your application entry point, import the grid registration:

```typescript
// main.tsx or index.tsx
import '@toolbox-web/grid';
```

### 2. Use in Components

```tsx
import { DataGrid } from '@toolbox-web/grid-react';

interface Employee {
  id: number;
  name: string;
  department: string;
  salary: number;
}

function EmployeeGrid() {
  const [employees] = useState<Employee[]>([
    { id: 1, name: 'Alice', department: 'Engineering', salary: 95000 },
    { id: 2, name: 'Bob', department: 'Marketing', salary: 75000 },
    { id: 3, name: 'Charlie', department: 'Sales', salary: 85000 },
  ]);

  return (
    <DataGrid
      rows={employees}
      columns={[
        { field: 'id', header: 'ID', width: 60 },
        { field: 'name', header: 'Name', sortable: true },
        { field: 'department', header: 'Department', sortable: true },
        { field: 'salary', header: 'Salary', type: 'number' },
      ]}
    />
  );
}
```

## Enabling Features

Selection's optional `rowCheckboxRenderer` and `headerCheckboxRenderer` accept JSX,
DOM elements, persistent `ControlView` outputs or `null`. Use the React
`SelectionConfig<Row>` type and import `@toolbox-web/grid-react/features/selection`.
Both the `selection` prop and `gridConfig.features.selection` use the shared
DataGrid portal manager, preserving app providers and component state on updates.
Callback replacement replaces controls without resetting selection; later changes
to grid props such as `sortable` retain the latest callbacks. Manually
constructed core plugins remain DOM-only; omit the hooks for native checkboxes.
See the [typed contexts, accessibility and lifecycle guide](https://toolboxjs.com/grid/plugins/selection/#react-checkbox-renderers).

For a checkbox **inside an existing Name renderer**, import `SelectionCheckbox`
from `@toolbox-web/grid-react/features/selection` and forward the renderer's full
context: `<SelectionCheckbox context={context}>{state => ...}</SelectionCheckbox>`.
Configure the JSX renderer through `gridConfig.columns`, with row-mode Selection
and `checkbox: false`. Children keep Name-local providers and focused DOM across
state updates. Forward native click modifiers to `state.setChecked`, apply its
localised label/checked/disabled state, and keep Name links outside the control.
The initial host is empty until its post-commit subscription publishes state;
unmount revokes the binding. See the [embedded example](https://toolboxjs.com/grid/plugins/selection/#react-embedded-checkbox).

Features are enabled using **declarative props** with **side-effect imports**. This gives you the best of both worlds: clean, intuitive JSX and tree-shakeable bundles.

### How It Works

1. **Import the feature** - A side-effect import registers the feature factory
2. **Use the prop** - DataGrid detects the prop and creates the plugin instance

```tsx
// 1. Import features you need (once, typically in main.tsx or the component file)
import '@toolbox-web/grid-react/features/selection';
import '@toolbox-web/grid-react/features/sorting';
import '@toolbox-web/grid-react/features/filtering';

// 2. Use declarative props - no manual plugin instantiation!
<DataGrid
  rows={employees}
  columns={columns}
  selection="range" // SelectionPlugin with mode: 'range'
  sorting="multi" // MultiSortPlugin
  filtering // FilteringPlugin with defaults
/>;
```

### Why Side-Effect Imports?

- **Tree-shakeable** - Only the features you import are bundled
- **Synchronous** - No loading states, no HTTP requests, no spinners
- **Type-safe** - Full TypeScript support for feature props
- **Clean JSX** - No `plugins: [new SelectionPlugin({ mode: 'range' })]` boilerplate

### Available Features

Import from `@toolbox-web/grid-react/features/<name>`:

| Feature                 | Prop                   | Example                                                              |
| ----------------------- | ---------------------- | -------------------------------------------------------------------- |
| `selection`             | `selection`            | `selection="range"` or `selection={{ mode: 'row', checkbox: true }}` |
| `sorting`               | `sorting`              | `sorting="multi"` or `sorting={{ maxSortLevels: 3 }}`                |
| `filtering`             | `filtering`            | `filtering` or `filtering={{ debounceMs: 200 }}`                     |
| `editing`               | `editing`              | `editing="dblclick"` or `editing="click"`                            |
| `clipboard`             | `clipboard`            | `clipboard` (requires selection)                                     |
| `undo-redo`             | `undoRedo`             | `undoRedo` (requires editing)                                        |
| `context-menu`          | `contextMenu`          | `contextMenu`                                                        |
| `reorder-columns`       | `reorderColumns`       | `reorderColumns` (column drag-to-reorder)                            |
| `row-drag-drop`         | `rowDragDrop`          | `rowDragDrop` (row drag-to-reorder / cross-grid transfer)            |
| `visibility`            | `visibility`           | `visibility` (column visibility panel)                               |
| `pinned-columns`        | `pinnedColumns`        | `pinnedColumns`                                                      |
| `pinned-rows`           | `pinnedRows`           | `pinnedRows`                                                         |
| `grouping-columns`      | `groupingColumns`      | `groupingColumns`                                                    |
| `grouping-rows`         | `groupingRows`         | `groupingRows={{ groupBy: 'department' }}`                           |
| `tree`                  | `tree`                 | `tree={{ childrenField: 'children' }}`                               |
| `column-virtualization` | `columnVirtualization` | `columnVirtualization`                                               |
| `export`                | `export`               | `export`                                                             |
| `print`                 | `print`                | `print`                                                              |
| `responsive`            | `responsive`           | `responsive` (card layout on mobile)                                 |
| `master-detail`         | `masterDetail`         | `masterDetail` (use with `<GridDetailPanel>`)                        |
| `pivot`                 | `pivot`                | `pivot={{ rowFields: [...], columnFields: [...] }}`                  |
| `server-side`           | `serverSide`           | `serverSide={{ ... }}` (server-side data)                            |
| `shell`                 | `gridConfig.shell`     | header bar + tool panels (config-driven; opt-in for v3)              |

### Single-Cell Entry

For opt-in single-cell entry, import `features/cell-entry`, `features/editing` and
`features/selection` from `@toolbox-web/grid-react`, then use
`cellEntry={{ singleClick: true }}`, `editing={{ editOn: 'manual', tabToEdit: true }}`
and `selection="range"`. The same options work in `gridConfig.features`.
For selected-cell Delete/Backspace, additionally import `features/undo-redo`,
enable `undoRedo`, set `cellEntry={{ clearOnDelete: true }}` and handle
`onCellClear(detail)`. Native column `clearValue` rules remain typed to your row.
See [Cell Entry](https://toolboxjs.com/grid/plugins/cell-entry/) for keyboard,
validation and boundary-focus behaviour.

### Fill Handle

For vertical automatic fill, import `features/fill-handle`, `features/selection`,
`features/editing` and `features/undo-redo`, then use `fillHandle`,
`selection="range"` and `undoRedo`. Handle `onFillComplete(detail)` for outcomes;
`onFillStart(detail, event)` may call `event.preventDefault()` to cancel.
See [Fill Handle](https://toolboxjs.com/grid/plugins/fill-handle/).

With `features/pinned-rows` imported, `pinnedRows.slots` updates live on both the
feature prop and `gridConfig.features.pinnedRows`. Inline panel renderers, aggregation
formatters and cell callbacks use their latest values without resetting editing,
selection or Undo history. Slot additions, removals and position changes also apply
without restarting plugins. Callback-only updates retain the panel's React state;
changing its slot identity, position or render zone may remount that panel.

### Import All Features

For prototyping or when bundle size isn't critical, import all features at once:

```tsx
// Import all features (larger bundle)
import '@toolbox-web/grid-react/features';

// Now all feature props work
<DataGrid
  selection="range"
  sorting
  filtering
  editing="dblclick"
  clipboard
  undoRedo
  contextMenu
  // ... any feature prop
/>;
```

### Scoped footer controls

Import `@toolbox-web/grid-react/features/pinned-rows` to use typed
`PinnedRowsConfig<Row>.scopedFooters` through either the `pinnedRows` prop or
`gridConfig.features.pinnedRows`. The renderer accepts JSX, DOM, or a persistent
`ControlView<FooterContext<Row>>`; JSX uses the existing provider-preserving
portal manager, not a separate React root. Live callback/height updates preserve
sibling plugins, editor and Undo state. `scope.key` is occurrence identity;
group scopes also expose `parent` and `path` for application policy.

See the [scoped-footer guide](https://toolboxjs.com/grid/plugins/pinned-rows/#scoped-non-data-footers)
for empty scopes, explicit heights and replacing only your own global action slot.

### Full Example

```tsx
import '@toolbox-web/grid-react/features/selection';
import '@toolbox-web/grid-react/features/sorting';
import '@toolbox-web/grid-react/features/editing';
import '@toolbox-web/grid-react/features/filtering';
import '@toolbox-web/grid-react/features/clipboard';

import { DataGrid, type GridConfig } from '@toolbox-web/grid-react';

interface Employee {
  id: number;
  name: string;
  department: string;
  salary: number;
}

function EmployeeGrid({ employees }: { employees: Employee[] }) {
  return (
    <DataGrid
      rows={employees}
      columns={[
        { field: 'id', header: 'ID', width: 60 },
        { field: 'name', header: 'Name', editable: true },
        { field: 'department', header: 'Department', editable: true },
        { field: 'salary', header: 'Salary', type: 'number' },
      ]}
      selection="range"
      sorting="multi"
      editing="dblclick"
      filtering
      clipboard
    />
  );
}
```

## Custom Cell Renderers

### Custom drag handles

Import `@toolbox-web/grid-react/features/row-drag-drop` and use the typed
`RowDragDropConfig<T>.dragHandleRenderer` on either the feature prop or
`gridConfig.features.rowDragDrop`. Return JSX, an HTMLElement, a persistent
ControlView, or intentional null. Omission preserves the default grip.

Each returned output owns its binding callback: do not reuse one from a retired
output. JSX/DOM transitions retire old refs without detaching the successor.
Persistent `ControlView.update` keeps its binding; JSX component state survives
portal updates. Calling the current `bindHandle(null)` still detaches its handle.
Removing the ref in a later renderer result also detaches it when React retains
the same DOM node; adding the ref again restores native drag and move-menu handling.
Retiring-ref cleanup runs in a microtask so a same-commit replacement retains its
binding and open menu. Calling `bindHandle(null)` on the active output remains synchronous.

```tsx
rowDragDrop={{
  dragHandleRenderer: (ctx) => (
    <button ref={ctx.bindHandle} type="button" aria-label={ctx.ariaLabel}
      aria-disabled={ctx.disabled}><GripIcon aria-hidden /></button>
  ),
}}
```

Register one HTML root; nested SVG is supported. Native drag, click-to-menu and
Ctrl-arrow wiring belong to the plugin, not consumer handlers. Providers and the
owning grid flow through stable portals. Renderer updates preserve plugin state
and columns. `canDrag` must be pure because custom control refresh evaluates it;
destination vetoes remain separate. Manual core plugins remain DOM-only.
See the [drag controls guide](https://toolboxjs.com/grid/plugins/row-drag-drop/#custom-drag-controls).

There are two ways to define custom renderers: inline in the configuration, or via `GridColumn` components.

### Inline Configuration (Recommended)

Define renderers directly in your `GridConfig`:

```tsx
import { DataGrid, type GridConfig } from '@toolbox-web/grid-react';

const config: GridConfig<Employee> = {
  columns: [
    { field: 'name', header: 'Name' },
    {
      field: 'status',
      header: 'Status',
      // Custom React renderer - same property name as vanilla!
      renderer: (ctx) => <span className={`badge badge-${ctx.value.toLowerCase()}`}>{ctx.value}</span>,
    },
  ],
};

function EmployeeGrid() {
  return <DataGrid rows={employees} gridConfig={config} />;
}
```

**Renderer Context:**

| Property | Type      | Description              |
| -------- | --------- | ------------------------ |
| `value`  | `TValue`  | The cell value           |
| `row`    | `TRow`    | The full row data object |
| `column` | `unknown` | The column configuration |

### Using GridColumn Components

For a mixed DOM/React grid, keep native DOM-returning renderers and headers in the
`columns` prop, and supply JSX only for the matching `GridColumn` child. Remove
`renderer` and `viewRenderer` from that field's core definition so the child can
provide it; retain width, pinning and other column options there. A renderer-only
child does not require the Editing plugin. Actual editors still require Editing.
Use stable component types and occurrence keys to retain component state across
immutable row updates; do not key action components by the row object.

An unchanged `utility: true` JSX `GridColumn` can also keep its attached cell,
component state and menu lease while other columns replace callbacks. This
requires the same declaration, renderer callback, public occurrence ID, visible
field order and primitive/callback column options. Action width/config changes,
reordering/removal, editing ownership and recycling still revoke retention.
Nested option objects/arrays conservatively disable it. Raw DOM renderers retain
their existing replacement behavior; this is not general column reconciliation.

Framework view containers keep their original portal owner during temporary DOM
detachment and navigation teardown. A retired view cannot acquire a standalone
React root; late updates to it are ignored. Standalone adapter rendering on fresh
containers retains its fallback behavior.

```tsx
<DataGrid rows={rows} columns={nativeColumns} gridConfig={configWithoutColumns}>
  <GridColumn field="__actions">{renderActions}</GridColumn>
</DataGrid>
```

`gridConfig.columns` is the JSX-normalizing configuration path; do not move
existing DOM callbacks into it unchanged. The `columns` prop does not normalize
raw JSX callbacks.

Use the `GridColumn` component with a render prop:

```tsx
import { DataGrid, GridColumn } from '@toolbox-web/grid-react';

function StatusBadge({ status }: { status: string }) {
  return <span className={`badge badge-${status.toLowerCase()}`}>{status}</span>;
}

function EmployeeGrid() {
  return (
    <DataGrid rows={employees}>
      <GridColumn field="name" header="Name" />
      <GridColumn field="status">{(ctx) => <StatusBadge status={ctx.value} />}</GridColumn>
    </DataGrid>
  );
}
```

## Custom Cell Editors

Define editors inline in your configuration or via `GridColumn`:

### Inline Configuration

```tsx
const config: GridConfig<Employee> = {
  columns: [
    {
      field: 'status',
      header: 'Status',
      editable: true,
      renderer: (ctx) => <StatusBadge status={ctx.value} />,
      editor: (ctx) => (
        <select
          defaultValue={ctx.value}
          autoFocus
          onChange={(e) => ctx.commit(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && ctx.cancel()}
        >
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
        </select>
      ),
    },
  ],
};
```

**Editor Context:**

| Property | Type          | Description                  |
| -------- | ------------- | ---------------------------- |
| `value`  | `TValue`      | The current cell value       |
| `row`    | `TRow`        | The full row data object     |
| `column` | `unknown`     | The column configuration     |
| `commit` | `(v) => void` | Callback to commit new value |
| `cancel` | `() => void`  | Callback to cancel editing   |

### Using GridColumn

```tsx
<DataGrid rows={employees}>
  <GridColumn
    field="name"
    editable
    editor={(ctx) => (
      <input
        autoFocus
        defaultValue={ctx.value}
        onBlur={(e) => ctx.commit(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') ctx.commit(e.currentTarget.value);
          if (e.key === 'Escape') ctx.cancel();
        }}
      />
    )}
  />
</DataGrid>
```

## Master-Detail with GridDetailPanel

Tree, MasterDetail and GroupingRows accept typed `disclosureRenderer` callbacks returning JSX,
DOM elements, persistent `ControlView` objects, or `null`. Import the corresponding React
feature module and use `TreeConfig<T>` / `MasterDetailConfig<T>` / `GroupingRowsConfig` from this package.
Both feature props and `gridConfig.features` normalize these hooks; manually supplied
core plugins remain DOM-only.

```tsx
const tree: TreeConfig<Row> = {
  disclosureRenderer: (context) => (
    <button
      type="button"
      aria-label={`Children of ${context.row.name}`}
      aria-expanded={context.expanded}
      disabled={context.disabled}
      onClick={() => context.setExpanded(!context.expanded)}
    >
      Toggle
    </button>
  ),
};
```

Providers are shared with Name renderers and detail panels, using separate mounted slots.
Replacing only disclosure callbacks preserves plugin expansion state. Keep the native
control mounted across state updates; do not add a second Space/Enter toggle handler.
MasterDetail exposes `context.ariaLabel` and remains in its standalone utility column.
GroupingRows also exposes `ariaLabel`, with existing group keys rather than row IDs.
It preserves generated labels/counts/aggregates; use `disclosureLabel` for localization
and keep custom markup independent of private `.group-toggle` classes.
MasterDetail's config-level `detailRenderer` still supports JSX/string/HTMLElement, while a
`GridDetailPanel` child takes precedence.

Removing the last feature prop (for example, `groupingRows={undefined}`) also removes
its plugin without requiring an empty `gridConfig`. Removing an explicit `gridConfig`
clears the configuration last applied by that DataGrid, but not a later imperative
replacement. An initially unconfigured grid keeps its declarative columns.

For native Tree child sections, GroupingRows supports `childDefaultExpanded` and
`groupOrder({ parent, depth })`. Callback-only replacement or clearing of `groupOrder`
on either `groupingRows` or `gridConfig.features.groupingRows` preserves the existing
plugins, selection and expansion; an unchanged callback does not invalidate the model.
Other config changes retain the normal initialization lifecycle. See
[category ordering](https://toolboxjs.com/grid/plugins/grouping-rows/#category-order).

When Tree is active, immutable `rows` updates that replace, add or remove an
array-valued field run the full row-processing pipeline, even when parent IDs
are unchanged. This includes custom `childrenField` names and nested updates
that replace their ancestor child arrays. Plugin instances and expansion state
are retained. Because explicit Tree instances do not expose their configuration
as public API, unrelated array replacements on Tree rows conservatively take
the same path. Scalar-only updates retain the lightweight `updateRows(..., 'sync')`
path; non-Tree grids keep their existing diff behavior. Replace row objects and
ancestor arrays rather than mutating nested children in place.

Create expandable row details using the `GridDetailPanel` component:

```tsx
import { DataGrid, GridDetailPanel } from '@toolbox-web/grid-react';
import { MasterDetailPlugin } from '@toolbox-web/grid/all';

function EmployeeGrid() {
  const config: GridConfig<Employee> = {
    columns: [...],
    plugins: [new MasterDetailPlugin()],
  };

  return (
    <DataGrid rows={employees} gridConfig={config}>
      <GridDetailPanel showExpandColumn animation="slide">
        {({ row, rowIndex }) => (
          <div className="detail-panel">
            <h4>{row.name}'s Details</h4>
            <p>Email: {row.email}</p>
            <EmployeeHistory employeeId={row.id} />
          </div>
        )}
      </GridDetailPanel>
    </DataGrid>
  );
}
```

**GridDetailPanel Props:**

| Prop               | Type                                     | Default   | Description                         |
| ------------------ | ---------------------------------------- | --------- | ----------------------------------- |
| `children`         | `(ctx: DetailPanelContext) => ReactNode` | Required  | Render function for panel content   |
| `showExpandColumn` | `boolean`                                | `true`    | Show expand/collapse chevron column |
| `animation`        | `'slide' \| 'fade' \| false`             | `'slide'` | Animation style for expand/collapse |

## Custom Tool Panels with GridToolPanel

Add custom sidebar panels to the grid shell:

```tsx
import { DataGrid, GridToolPanel, GridToolButtons } from '@toolbox-web/grid-react';
import { ShellPlugin } from '@toolbox-web/grid/all';

function EmployeeGrid() {
  const config: GridConfig<Employee> = {
    columns: [...],
    plugins: [new ShellPlugin()],
  };

  return (
    <DataGrid rows={employees} gridConfig={config}>
      {/* Toolbar buttons */}
      <GridToolButtons>
        <button onClick={handleExport}>Export CSV</button>
        <button onClick={handlePrint}>Print</button>
      </GridToolButtons>

      {/* Custom sidebar panel */}
      <GridToolPanel id="quick-filters" title="Quick Filters" icon="🔍" order={10}>
        {({ grid }) => (
          <div className="filter-panel">
            <label>
              Department:
              <select onChange={(e) => applyFilter(grid, 'department', e.target.value)}>
                <option value="">All</option>
                <option value="Engineering">Engineering</option>
                <option value="Marketing">Marketing</option>
              </select>
            </label>
          </div>
        )}
      </GridToolPanel>
    </DataGrid>
  );
}
```

**GridToolPanel Props:**

| Prop       | Type                                   | Default  | Description                       |
| ---------- | -------------------------------------- | -------- | --------------------------------- |
| `id`       | `string`                               | Required | Unique panel identifier           |
| `title`    | `string`                               | Required | Panel title in accordion header   |
| `children` | `(ctx: ToolPanelContext) => ReactNode` | Required | Render function for panel content |
| `icon`     | `string`                               | -        | Icon for the accordion header     |
| `tooltip`  | `string`                               | -        | Tooltip text for header           |
| `order`    | `number`                               | `100`    | Panel sort order (lower = higher) |

## Hooks

### useGrid

Access the grid instance for programmatic control:

```tsx
import { DataGrid, useGrid } from '@toolbox-web/grid-react';

function MyComponent() {
  const { ref, isReady, forceLayout, getConfig } = useGrid<Employee>();

  const handleExport = async () => {
    const config = await getConfig();
    console.log('Columns:', config?.columns);
  };

  return (
    <>
      <button onClick={handleExport}>Export</button>
      <button onClick={() => forceLayout()}>Refresh Layout</button>
      <DataGrid ref={ref} rows={employees} />
    </>
  );
}
```

### Feature Hooks and DataGridRef

Feature hooks accept a CSS selector, grid element, `DataGridRef`, or a ref to either. Pass the
`DataGrid` ref when a toolbar or other parent component needs to control a grid rendered below it:

```tsx
import { useRef } from 'react';
import { DataGrid, type DataGridRef } from '@toolbox-web/grid-react';
import { useGridSelection } from '@toolbox-web/grid-react/features/selection';
import { useGridExport } from '@toolbox-web/grid-react/features/export';

function EmployeePage() {
  const gridRef = useRef<DataGridRef<Employee>>(null);
  const { selectAll } = useGridSelection(gridRef);
  const { exportToCsv } = useGridExport(gridRef);

  return (
    <>
      <button onClick={selectAll}>Select all</button>
      <button onClick={() => exportToCsv('employees.csv')}>Export CSV</button>
      <DataGrid ref={gridRef} rows={employees} selection="row" export />
    </>
  );
}
```

When a feature hook is used inside the `<DataGrid>` subtree, its argument may be omitted and the
grid is resolved from React context. Selector strings remain supported for existing integrations;
selector and ref targets are re-resolved when a grid mounts or disconnects, a selector match changes,
or a ref points to a different grid on render. Hook methods resolve the current target when called, so retained
methods do not keep using an earlier grid.

## Event Handling

### Via Props

```tsx
<DataGrid
  rows={employees}
  onCellEdit={(e) => console.log('Edited:', e.detail)}
  onRowClick={(e) => console.log('Clicked:', e.detail.row)}
  onSortChange={(e) => console.log('Sort:', e.detail)}
/>
```

## Type-Level Defaults

Define app-wide renderers and editors for custom column types using `GridTypeProvider`:

```tsx
import { GridTypeProvider, DataGrid, type TypeDefaultsMap } from '@toolbox-web/grid-react';
import { EditingPlugin } from '@toolbox-web/grid/plugins/editing';

// Define type defaults at app level
const typeDefaults: TypeDefaultsMap = {
  country: {
    renderer: (ctx) => <span>🌍 {ctx.value}</span>,
    editor: (ctx) => (
      <select defaultValue={ctx.value} onChange={(e) => ctx.commit(e.target.value)}>
        <option value="USA">USA</option>
        <option value="UK">UK</option>
        <option value="Germany">Germany</option>
      </select>
    ),
  },
  currency: {
    renderer: (ctx) => <span>${ctx.value.toFixed(2)}</span>,
  },
};

// Wrap your app with the provider
function App() {
  return (
    <GridTypeProvider defaults={typeDefaults}>
      <Dashboard />
    </GridTypeProvider>
  );
}

// All grids with type: 'country' columns use these components
function Dashboard() {
  return (
    <DataGrid
      rows={employees}
      gridConfig={{
        columns: [
          { field: 'name', header: 'Name' },
          { field: 'country', type: 'country', editable: true },
          { field: 'salary', type: 'currency' },
        ],
        plugins: [new EditingPlugin()],
      }}
    />
  );
}
```

**Hooks:**

| Hook                    | Description                        |
| ----------------------- | ---------------------------------- |
| `useGridTypeDefaults()` | Get all type defaults from context |
| `useTypeDefault(type)`  | Get defaults for a specific type   |

## App-Wide Icon Configuration

Customize grid icons at the application level using `GridIconProvider` or the combined `GridProvider`:

### Using GridProvider (Recommended)

```tsx
import { GridProvider, DataGrid } from '@toolbox-web/grid-react';

// Define icon overrides and type defaults together
const icons = {
  expand: '➕',
  collapse: '➖',
  sortAsc: '↑',
  sortDesc: '↓',
};

const typeDefaults = {
  country: { renderer: (ctx) => <span>🌍 {ctx.value}</span> },
};

function App() {
  return (
    <GridProvider icons={icons} defaults={typeDefaults}>
      <Dashboard />
    </GridProvider>
  );
}
```

### Using GridIconProvider (Icons Only)

```tsx
import { GridIconProvider, DataGrid } from '@toolbox-web/grid-react';

const customIcons = {
  expand: '▶',
  collapse: '▼',
  sortAsc: '△',
  sortDesc: '▽',
  filter: '<svg>...</svg>', // SVG markup supported
};

function App() {
  return (
    <GridIconProvider icons={customIcons}>
      <DataGrid rows={data} columns={columns} />
    </GridIconProvider>
  );
}
```

**Available Icons:**

| Icon           | Default | Description                          |
| -------------- | ------- | ------------------------------------ |
| `expand`       | `▶`     | Expand icon for trees/groups/details |
| `collapse`     | `▼`     | Collapse icon                        |
| `sortAsc`      | `▲`     | Sort ascending indicator             |
| `sortDesc`     | `▼`     | Sort descending indicator            |
| `sortNone`     | `⇅`     | Unsorted indicator                   |
| `filter`       | SVG     | Filter icon in headers               |
| `filterActive` | SVG     | Filter icon when active              |
| `submenuArrow` | `▶`     | Context menu submenu arrow           |
| `dragHandle`   | `⋮⋮`    | Drag handle for reordering           |
| `toolPanel`    | `☰`    | Tool panel toggle icon               |
| `print`        | `🖨️`    | Print button icon                    |

**Precedence (highest wins):**

1. `gridConfig.icons` - Per-grid overrides
2. `GridProvider`/`GridIconProvider` - App-level defaults
3. Built-in defaults

## Using Plugins (Advanced)

> **Note:** For most use cases, prefer the [declarative feature props](#enabling-features) approach above.
> The manual plugin approach is useful for advanced scenarios like custom plugin configuration or custom plugins.

Import plugins directly when you need full control over plugin configuration:

```tsx
import { DataGrid } from '@toolbox-web/grid-react';
import { SelectionPlugin } from '@toolbox-web/grid/plugins/selection';
import { FilteringPlugin } from '@toolbox-web/grid/plugins/filtering';

function MyComponent() {
  return (
    <DataGrid
      rows={employees}
      gridConfig={{
        columns: [...],
        plugins: [
          new SelectionPlugin({ mode: 'row' }),
          new FilteringPlugin({ debounceMs: 200 }),
        ],
      }}
    />
  );
}
```

Or import all plugins at once (larger bundle, but convenient):

```tsx
import { SelectionPlugin, FilteringPlugin } from '@toolbox-web/grid/all';
```

## Custom Styles

Inject custom CSS into the grid:

```tsx
<DataGrid
  rows={employees}
  customStyles={`
    .my-custom-cell { 
      background: #f0f0f0; 
      padding: 8px;
    }
  `}
/>
```

## API Reference

### Exported Components

| Component            | Description                                  |
| -------------------- | -------------------------------------------- |
| `DataGrid`           | Main grid component wrapper                  |
| `GridColumn`         | Declarative column with render props         |
| `GridDetailPanel`    | Master-detail expandable panel               |
| `GridToolPanel`      | Custom sidebar panel                         |
| `GridHeaderContent`  | Inject React content into shell header zone  |
| `GridToolbarContent` | Inject React content into shell toolbar zone |
| `GridToolButtons`    | Toolbar button container                     |
| `GridProvider`       | Combined provider for icons & type defaults  |
| `GridTypeProvider`   | App-level type defaults context              |
| `GridIconProvider`   | App-level icon overrides context             |

### Exported Hooks

| Hook                    | Description                           |
| ----------------------- | ------------------------------------- |
| `useGrid`               | Grid ref with ready state and methods |
| `useGridTypeDefaults()` | Get all type defaults from context    |
| `useTypeDefault(type)`  | Get defaults for a specific type      |
| `useGridIcons()`        | Get icon overrides from context       |

### Exported Types

```typescript
import type {
  // Primary config exports
  GridConfig,
  ColumnConfig,
  // Context types (React-specific wrappers)
  GridCellContext,
  GridEditorContext,
  GridDetailContext,
  GridToolPanelContext,
  DataGridRef,
  GridTarget,
  DataGridProps,
  // Feature props
  FeatureProps,
  // Type-level defaults
  TypeDefault,
  TypeDefaultsMap,
  GridTypeProviderProps,
  // Icon overrides
  GridIconProviderProps,
  GridProviderProps,
} from '@toolbox-web/grid-react';
```

### DataGrid Props

| Prop                 | Type                                       | Description                                    |
| -------------------- | ------------------------------------------ | ---------------------------------------------- |
| `rows`               | `TRow[]`                                   | Row data to display                            |
| `columns`            | `ColumnConfig[]`                           | Column definitions                             |
| `gridConfig`         | `GridConfig`                               | Full configuration object                      |
| `fitMode`            | `'stretch' \| 'fit-columns' \| 'auto-fit'` | Column sizing mode                             |
| `customStyles`       | `string`                                   | CSS injected via `document.adoptedStyleSheets` |
| `onDataChange`       | `(detail, event) => void`                  | Row data changed (assignment, insert, remove)  |
| `onCellCommit`       | `(detail, event) => void`                  | Cell edit committed                            |
| `onRowClick`         | `(detail, event) => void`                  | Row clicked callback                           |
| `onChangedRowsReset` | `(detail, event) => void`                  | Changed rows state was reset                   |
| `onRowsChange`       | `(rows: TRow[]) => void`                   | **Deprecated** — never fires; removed in v4    |

**Feature Props** (require corresponding feature import):

| Prop                   | Type                                                | Feature Import                   |
| ---------------------- | --------------------------------------------------- | -------------------------------- |
| `selection`            | `'cell' \| 'row' \| 'range' \| SelectionConfig`     | `features/selection`             |
| `sorting`              | `boolean \| 'single' \| 'multi' \| MultiSortConfig` | `features/sorting`               |
| `filtering`            | `boolean \| FilterConfig`                           | `features/filtering`             |
| `editing`              | `boolean \| 'click' \| 'dblclick' \| 'manual'`      | `features/editing`               |
| `clipboard`            | `boolean \| ClipboardConfig`                        | `features/clipboard`             |
| `undoRedo`             | `boolean \| UndoRedoConfig`                         | `features/undo-redo`             |
| `contextMenu`          | `boolean \| ContextMenuConfig`                      | `features/context-menu`          |
| `reorderColumns`       | `boolean \| ReorderConfig`                          | `features/reorder-columns`       |
| `rowDragDrop`          | `boolean \| RowDragDropConfig`                      | `features/row-drag-drop`         |
| `visibility`           | `boolean \| VisibilityConfig`                       | `features/visibility`            |
| `pinnedColumns`        | `boolean`                                           | `features/pinned-columns`        |
| `pinnedRows`           | `boolean \| PinnedRowsConfig`                       | `features/pinned-rows`           |
| `groupingColumns`      | `boolean \| GroupingColumnsConfig`                  | `features/grouping-columns`      |
| `groupingRows`         | `boolean \| GroupingRowsConfig`                     | `features/grouping-rows`         |
| `tree`                 | `boolean \| TreeConfig`                             | `features/tree`                  |
| `columnVirtualization` | `boolean \| ColumnVirtualizationConfig`             | `features/column-virtualization` |
| `export`               | `boolean \| ExportConfig`                           | `features/export`                |
| `print`                | `boolean \| PrintConfig`                            | `features/print`                 |
| `responsive`           | `boolean \| ResponsivePluginConfig`                 | `features/responsive`            |
| `masterDetail`         | `boolean \| MasterDetailConfig`                     | `features/master-detail`         |
| `pivot`                | `boolean \| PivotConfig`                            | `features/pivot`                 |
| `serverSide`           | `boolean \| ServerSideConfig`                       | `features/server-side`           |

### GridColumn Props

| Prop        | Type                                                    | Description                                             |
| ----------- | ------------------------------------------------------- | ------------------------------------------------------- |
| `field`     | `string`                                                | Field key in row object                                 |
| `header`    | `string`                                                | Column header text                                      |
| `type`      | `'string' \| 'number' \| 'date' \| 'boolean'`           | Data type                                               |
| `editable`  | `boolean`                                               | Enable editing                                          |
| `sortable`  | `boolean`                                               | Enable sorting                                          |
| `resizable` | `boolean`                                               | Enable column resizing                                  |
| `width`     | `string \| number`                                      | Column width                                            |
| `children`  | `(ctx: CellRenderContext<TRow, TValue>) => ReactNode`   | Custom renderer (context type from `@toolbox-web/grid`) |
| `editor`    | `(ctx: ColumnEditorContext<TRow, TValue>) => ReactNode` | Custom editor (context type from `@toolbox-web/grid`)   |

### DataGridRef Methods

`DataGridRef` can also be passed directly to React feature hooks, or through the ref object returned
by `useRef`, to target a grid from a parent component.

| Method                    | Description                 |
| ------------------------- | --------------------------- |
| `getConfig()`             | Get effective configuration |
| `ready()`                 | Wait for grid ready         |
| `forceLayout()`           | Force layout recalculation  |
| `toggleGroup(key)`        | Toggle group expansion      |
| `registerStyles(id, css)` | Register custom styles      |
| `unregisterStyles(id)`    | Remove custom styles        |

### ReactGridAdapter

The adapter class is exported for advanced use cases:

```typescript
import { ReactGridAdapter } from '@toolbox-web/grid-react';
```

In most cases, the `DataGrid` component handles adapter registration automatically.

## Demo

See the full React demo at [`demos/employee-management/react/`](../../demos/employee-management/react/) which demonstrates:

- 15+ plugins with full configuration
- Custom editors (star rating, date picker, status select, bonus slider)
- Custom renderers (status badges, rating colors, top performer stars)
- Hooks for programmatic control
- Shell integration (header, tool panels)
- Master-detail expandable rows

## Requirements

- React 18.0.0 or higher
- `@toolbox-web/grid` >= 0.2.0

## Development

```bash
# Build the library
bun nx build grid-react

# Run tests
bun nx test grid-react

# Lint
bun nx lint grid-react
```

---

## Support This Project

This grid is built and maintained by a single developer in spare time. If it saves you time or money, consider sponsoring to keep development going:

[![GitHub Sponsors](https://img.shields.io/badge/Sponsor_on_GitHub-ea4aaa?style=for-the-badge&logo=github)](https://github.com/sponsors/OysteinAmundsen)
[![Patreon](https://img.shields.io/badge/Support_on_Patreon-f96854?style=for-the-badge&logo=patreon)](https://www.patreon.com/c/OysteinAmundsen)

---

## License

MIT
