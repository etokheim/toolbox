/**
 * Tree Plugin Entry Point
 * Re-exports plugin class and types for tree-shakeable imports.
 *
 * @module Plugins/Tree
 */
export { TreePlugin } from './tree-plugin';
export { isRecursiveToggleEvent } from '../hierarchy/toggle-motion';
export type {
  FlattenedTreeRow,
  TreeConfig,
  TreeDisclosureContext,
  TreeExpandDetail,
  TreeLoadChildrenParams,
  TreeLoadEndDetail,
  TreeLoadErrorDetail,
  TreeLoadStartDetail,
  TreeRow,
} from './types';
