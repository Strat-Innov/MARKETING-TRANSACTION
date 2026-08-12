/**
 * Derived-artifact types re-exported for the DataRepository contract.
 *
 * Kept in one module so the contract does not reach across many schema files,
 * and so later stages can widen these without touching the contract surface.
 */

export type {
  AnnualSnapshot,
  AssociationsArtifact,
  MonthlySnapshot,
  PatternsArtifact,
  AnomaliesArtifact,
} from '../schema/snapshot.js';

import type { Analytics } from '../schema/snapshot.js';

/**
 * Analytics are computed at read time and never persisted as truth. The
 * contract exposes a read for adapters that choose to cache them; the shape is
 * the same, but the name records that this is not canonical state.
 */
export type AnalyticsArtifactPlaceholder = Analytics;
