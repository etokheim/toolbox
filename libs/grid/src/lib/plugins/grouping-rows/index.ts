/**
 * Grouping Rows Plugin Entry Point
 * Re-exports plugin class and types for tree-shakeable imports.
 *
 * @module Plugins/Grouping Rows
 */
export { GroupingRowsPlugin } from './grouping-rows-plugin';
export { isRecursiveToggleEvent } from '../hierarchy/toggle-motion';
export type { GroupState } from './grouping-rows-plugin';
export type {
  AggregatorMap,
  DataRowModelItem,
  DefaultExpandedValue,
  GroupCollapseDetail,
  GroupDefinition,
  GroupExpandDetail,
  GroupingRowsConfig,
  GroupingRowsDisclosureContext,
  GroupLoadErrorDetail,
  GroupOnContext,
  GroupRowModelItem,
  GroupRowRenderParams,
  GroupToggleDetail,
  RenderRow,
} from './types';
