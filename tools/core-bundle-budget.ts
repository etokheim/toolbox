import type { BudgetEntry } from './vite-bundle-budget.mts';

/** Core budget shared by the production build and standalone report. */
export const CORE_BUNDLE_BUDGET: BudgetEntry = {
  path: 'index.js',
  maxSize: 176 * 1024,
  maxGzip: 54.5 * 1024,
  warnGzip: 45 * 1024,
};
