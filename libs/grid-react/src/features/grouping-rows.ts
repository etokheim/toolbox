/**
 * Row Grouping feature for @toolbox-web/grid-react
 *
 * Import this module to enable the `groupingRows` prop on DataGrid.
 * Automatically bridges React JSX `groupRowRenderer` to vanilla DOM.
 *
 * @example
 * ```tsx
 * import '@toolbox-web/grid-react/features/grouping-rows';
 *
 * <DataGrid groupingRows={{ groupBy: ['department'] }} />
 * ```
 *
 * @example Custom group row renderer
 * ```tsx
 * <DataGrid groupingRows={{
 *   groupBy: ['department'],
 *   groupRowRenderer: (params) => <strong>{params.key}: {params.value} ({params.rows.length})</strong>,
 * }} />
 * ```
 *
 * @packageDocumentation
 */

import type { DataGridElement } from '@toolbox-web/grid';
import '@toolbox-web/grid/features/grouping-rows';
import type { GroupingRowsConfig as CoreGroupingRowsConfig } from '@toolbox-web/grid/plugins/grouping-rows';
export type { _Augmentation as _GroupingRowsAugmentation } from '@toolbox-web/grid/features/grouping-rows';
export type { GroupingRowsDisclosureContext } from '@toolbox-web/grid/plugins/grouping-rows';
export type { GroupingRowsConfig } from '../lib/feature-props';
import type { GroupRowRenderParams } from '@toolbox-web/grid/plugins/grouping-rows';
import { isValidElement, type ReactNode } from 'react';
import { createControlBridge } from '../lib/control-bridge';
import { registerCallbackRefresh } from '../lib/feature-callback-slots';
import type { GroupingRowsConfig } from '../lib/feature-props';
import { registerFeatureRendererBridge, trackFeaturePortal, type GridOwner } from '../lib/feature-renderers';
import {
  getPortalManager,
  registerStableFeatureCallback,
  removeFromContainer,
  renderToContainer,
} from '../lib/portal-bridge';

interface GroupPortal {
  container: HTMLElement;
  key?: string;
  params: GroupRowRenderParams;
}

type GroupResult = ReturnType<NonNullable<CoreGroupingRowsConfig['groupRowRenderer']>>;

/**
 * Bridges a React `groupRowRenderer` to the vanilla contract. The callback is
 * a stable slot wrapper (see `registerStableFeatureCallback` below), so a
 * callback-only change re-renders the live groups in place through `refresh`
 * instead of rebuilding the plugin and losing component state.
 */
function createGroupRenderer(
  reactFn: (params: GroupRowRenderParams) => ReactNode | HTMLElement | string | void,
  owner?: GridOwner,
) {
  const groups = new Map<string, GroupPortal>();
  // Groups rendered as plain strings/undefined have no live host; a callback change needs a core re-render for them.
  const plainKeys = new Set<string>();
  let prunePending = false;

  const prune = () => {
    for (const [key, group] of groups) {
      if (!group.container.isConnected) {
        if (group.key) removeFromContainer(group.key, { sync: false });
        groups.delete(key);
      }
    }
  };

  const schedulePrune = () => {
    if (prunePending) return;
    prunePending = true;
    queueMicrotask(() => {
      prunePending = false;
      prune();
    });
  };

  const refresh = () => {
    prune();
    for (const group of groups.values()) {
      const previous = group.container;
      const grid = previous.closest<HTMLElement>('tbw-grid, [data-tbw-grid]') ?? undefined;
      const next = render(group.params, grid);
      if (next instanceof HTMLElement && next !== previous) previous.replaceWith(next);
    }
    if (plainKeys.size > 0) (owner?.() as DataGridElement | null | undefined)?.requestVirtualRefresh();
    return false;
  };
  const render = (params: GroupRowRenderParams, ownerGrid?: HTMLElement): GroupResult => {
    registerCallbackRefresh(reactFn, refresh);
    const result = reactFn(params);
    const previous = groups.get(params.key);
    if (typeof result === 'string' || result === undefined) {
      if (previous?.key) removeFromContainer(previous.key, { sync: false });
      groups.delete(params.key);
      plainKeys.add(params.key);
      return result;
    }
    plainKeys.delete(params.key);
    if (result === null || result === false || result instanceof HTMLElement) {
      if (previous?.key) removeFromContainer(previous.key, { sync: false });
      const container = result instanceof HTMLElement ? result : document.createElement('span');
      if (!(result instanceof HTMLElement)) container.style.display = 'contents';
      groups.set(params.key, { container, params });
      schedulePrune();
      return container;
    }
    const grid = ownerGrid ?? owner?.() ?? undefined;
    if (!grid || !getPortalManager(grid)) throw new Error('Group JSX requires an owning DataGrid PortalManager.');
    const container = previous?.key ? previous.container : document.createElement('span');
    container.style.display = 'contents';
    const key = renderToContainer(container, result, previous?.key, grid);
    trackFeaturePortal(container, key);
    groups.set(params.key, { container, key, params });
    schedulePrune();
    return container;
  };
  return (params: GroupRowRenderParams) => render(params);
}

const disclosures = new WeakMap<
  NonNullable<GroupingRowsConfig['disclosureRenderer']>,
  NonNullable<CoreGroupingRowsConfig['disclosureRenderer']>
>();

function normalizeDisclosure(config: GroupingRowsConfig): CoreGroupingRowsConfig['disclosureRenderer'] {
  const renderer = config.disclosureRenderer;
  if (renderer && !disclosures.has(renderer)) {
    disclosures.set(
      renderer,
      createControlBridge((context) => {
        const result = renderer(context);
        if (
          result !== null &&
          !(result instanceof HTMLElement) &&
          !isValidElement(result) &&
          !(typeof result === 'object' && 'element' in result)
        )
          throw new TypeError('Expected a disclosure control or null.');
        return result;
      }),
    );
  }
  return renderer ? disclosures.get(renderer) : undefined;
}

registerFeatureRendererBridge('groupingRows', {
  keys: ['disclosureRenderer'],
  liveConfigKeys: ['groupOrder', 'emptyGroups'],
  normalize(config, owner) {
    const options = config as GroupingRowsConfig;
    const renderer = options.groupRowRenderer;
    const groupRowRenderer: CoreGroupingRowsConfig['groupRowRenderer'] = renderer
      ? createGroupRenderer(renderer, owner)
      : undefined;
    return { ...config, disclosureRenderer: normalizeDisclosure(options), groupRowRenderer };
  },
  update(grid, config) {
    const plugin = grid.getPluginByName('groupingRows');
    const options = config as GroupingRowsConfig;
    plugin?.setDisclosureRenderer(normalizeDisclosure(options));
    plugin?.setGroupOrder(options.groupOrder);
    plugin?.setEmptyGroups(options.emptyGroups);
  },
});

registerStableFeatureCallback('groupingRows', ['groupRowRenderer']);
