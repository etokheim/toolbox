# Editing Plugin

Inline cell editing for `<tbw-grid>` with built-in and custom editors, validation, and change tracking.

## Installation

```typescript
import { EditingPlugin } from '@toolbox-web/grid/plugins/editing';
```

## Usage

```typescript
import { EditingPlugin } from '@toolbox-web/grid/plugins/editing';

grid.gridConfig = {
  columns: [
    { field: 'name', editable: true },
    { field: 'age', editable: true, editor: 'number' },
    { field: 'active', editable: true, editor: 'boolean' },
  ],
  plugins: [new EditingPlugin({ mode: 'row', editOn: 'dblclick' })],
};
```

## Configuration

| Option              | Type                                              | Default   | Description                                                              |
| ------------------- | ------------------------------------------------- | --------- | ------------------------------------------------------------------------ |
| `mode`              | `'row' \| 'grid'`                                 | `'row'`   | Row mode: edit one row at a time. Grid mode: all editors visible         |
| `editOn`            | `'click' \| 'dblclick' \| 'manual' \| false`      | `'click'` | How editing is triggered (row mode only)                                 |
| `onBeforeEditClose` | `(event: MouseEvent \| KeyboardEvent) => boolean` | —         | Return `false` to prevent row edit from closing                          |
| `focusTrap`         | `boolean`                                         | `false`   | When `true`, focus is returned to the editing cell if it leaves the grid |
| `dirtyTracking`     | `boolean`                                         | `false`   | Track row baselines and expose dirty/pristine state                      |

## Edit Modes

### Row Mode (`'row'`)

Click/double-click a row to enter edit mode. One row at a time.

- **Enter**: Begin row edit / commit
- **F2**: Edit single cell
- **Escape**: Cancel and revert
- **Tab**: Move to next editable cell

### Grid Mode (`'grid'`)

All editable cells always show editors (spreadsheet-like).

## Single-Cell Entry

For F2/programmatic single-cell editing, Tab closes without continuing by default.
Set `tabToEdit: true` to continue with Tab/Shift+Tab, skipping non-editable cells and
leaving the grid at the outer boundary. This does not change row/grid-wide editing.
For optional single-click/Enter cell entry, use [Cell Entry](../cell-entry/README.md)
with `editOn: 'manual'`.

## Accessibility

[SC 2.1.1 Keyboard](https://www.w3.org/WAI/WCAG22/Understanding/keyboard.html):
F2 opens one cell and Escape cancels it; editors receive column-based accessible
names. In row and grid modes, Tab and Shift+Tab move between editable cells, skipping rows that have none.
At the first or last editable cell, on an empty grid, or when nothing is editable, the plugin leaves the key
to the browser so focus can leave the grid (row mode commits the row first). With `tabToEdit`, boundary
Tab/Shift+Tab also leaves the grid. This supports
[SC 2.1.2 No Keyboard Trap](https://www.w3.org/WAI/WCAG22/Understanding/no-keyboard-trap.html).

## Column Configuration

| Property       | Type                                  | Description                                        |
| -------------- | ------------------------------------- | -------------------------------------------------- |
| `editable`     | `boolean \| ((row: TRow) => boolean)` | Whether the column is editable (static or per-row) |
| `editor`       | `ColumnEditorSpec`                    | Built-in editor type or custom editor factory      |
| `editorParams` | `EditorParams`                        | Configuration for built-in editors                 |
| `editorWidth`  | `number \| 'content'`                 | Cell width while its editor is focused (overlay)   |
| `editorHeight` | `number \| 'content'`                 | Cell height while its editor is focused (overlay)  |

`editorWidth` lets a narrow column's cell overlay its neighbours while its editor owns focus
(px, or `'content'` for the editor's intrinsic width). Column widths and layout are untouched;
the cell is clamped to the visible scroll area (growing left when the right lacks room) and
shrinks back when focus leaves the editor or the edit ends. `editorHeight` does the same
vertically (overlaying the rows below, growing up near the bottom). The cell grows with a short
animation (`--tbw-editor-expand-duration`, `0ms` under reduced motion) and is elevated with
`--tbw-editor-expanded-shadow`. Pinned columns and RTL grids are not expanded.

### Conditional Editing

Use a function for `editable` to control editability per row:

```typescript
columns: [
  { field: 'name', editable: true }, // always editable
  { field: 'price', editable: (row) => row.status === 'draft' }, // conditional
];
```

Use `rowEditable` on `gridConfig` to block editing for entire rows:

```typescript
gridConfig = {
  rowEditable: (row) => !row.archived,
  columns: [{ field: 'name', editable: true }],
};
```

### Built-in Editors

- `'text'` — Text input (default for string columns)
- `'number'` — Number input with min/max/step
- `'date'` — Date picker
- `'boolean'` — Checkbox toggle
- `'select'` — Dropdown with options

Date editors show `Date` values using the local calendar day and retain their local time where possible when
the day changes. Unchanged `Date` and date-string values are preserved; changing a date string
commits `YYYY-MM-DD`.

## Events

| Event                | Detail                        | Description                                                                                                                                |
| -------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `cell-commit`        | `CellCommitDetail<TRow>`      | Before-write proposal (cancelable); not acceptance evidence                                                                                |
| `cell-change`        | `CellChangeDetail<TRow>`      | Accepted field write, including interactive edits, programmatic updates and clearing                                                       |
| `row-commit`         | `RowCommitDetail<TRow>`       | Row edit session ended (cancelable)                                                                                                        |
| `edit-open`          | `EditOpenDetail<TRow>`        | Row entered edit mode                                                                                                                      |
| `before-edit-close`  | `BeforeEditCloseDetail<TRow>` | Fires synchronously before edit state is cleared on commit (row mode). Lets managed editors flush pending values. Does not fire on revert. |
| `edit-close`         | `EditCloseDetail<TRow>`       | Row left edit mode                                                                                                                         |
| `changed-rows-reset` | `ChangedRowsResetDetail`      | Change tracking reset                                                                                                                      |
| `dirty-change`       | `DirtyChangeDetail<TRow>`     | Row dirty state changed (requires `dirtyTracking: true`). Detail includes `rowId`, `row`, `original`, `type`                               |

`cell-commit.operationId` correlates a proposal with its final `cell-change.operationId`.
Capture prospective application state before the write; promote it only on the matching
accepted notification. Canceled or unchanged writes emit no `cell-change`. The identity is
not row ownership or replay authority. Values in the final notification describe the stored
field, not a derived `valueAccessor`.

Interactive edits now emit `cell-change` too. Consumers that previously recorded both
`cell-commit` and `cell-change` must use the former for validation and the latter for
accepted-write recording to avoid duplicates. A cell-level acceptance is not a successful
row close or Save: row cancellation and application commands can subsequently revert it.

Core updates and selected clearing defer built-in Editing writes until every synchronous
`commitCellValue` query participant accepts. Owner/value changes during validation reject
the pending write. This does not roll back independent cascades or side effects performed
by application callbacks or legacy eager third-party plugins.

Controlled immutable row updates can leave Editing's retained row object in the processed
view while `sourceRows` contains its same-ID replacement. After row processing settles,
subsequent edits, clearing and native history recognize this built-in substitution.
Genuine duplicate IDs and owner/value replacement during validation still reject writes.
Apply controlled feedback from final `cell-change`, not from the before-write proposal.

## API Methods

Access via `grid.getPluginByName('editing')`:

```typescript
const editing = grid.getPluginByName('editing');

// Check state
editing.isRowEditing(rowIndex);
editing.isCellEditing(rowIndex, colIndex);
editing.isRowChanged(rowIndex);

// Change tracking
editing.changedRows; // All modified rows
editing.changedRowIds; // IDs of modified rows
editing.resetChangedRows();

// Programmatic editing
editing.beginCellEdit(rowIndex, field);
editing.beginBulkEdit(rowIndex);
editing.commitActiveRowEdit();
editing.cancelActiveRowEdit();

// Validation
editing.setInvalid(rowId, field, 'Required');
editing.clearInvalid(rowId, field);
editing.isCellInvalid(rowId, field);
editing.hasInvalidCells(rowId);
editing.getInvalidFields(rowId);

// Dirty tracking (requires dirtyTracking: true)
editing.isDirty(rowId); // true if row differs from baseline
editing.isPristine(rowId); // opposite of isDirty
editing.dirty; // true if any row is dirty
editing.getDirtyRows(); // [{ id, original, current }]
editing.markAsPristine(rowId); // re-snapshot after save
editing.markAllPristine(); // re-snapshot all after batch save
editing.revertRow(rowId); // revert to baseline values
editing.getOriginalRow(rowId); // deep clone of baseline
```

## Row CSS Classes

When `dirtyTracking: true`, the plugin applies CSS classes to rows:

| CSS Class       | Meaning                            |
| --------------- | ---------------------------------- |
| `tbw-row-dirty` | Row data differs from baseline     |
| `tbw-row-new`   | Row was inserted via `insertRow()` |

## Documentation

See the [Editing docs](https://toolboxjs.com/grid/plugins/editing/) for live examples.
