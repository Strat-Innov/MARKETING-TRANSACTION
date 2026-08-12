import type { Period } from '../schema/primitives.js';
import type { Ledger, LedgerSource } from '../schema/ledger.js';
import type { EntityRegistry } from '../schema/entities.js';
import type {
  AnalyticsArtifactPlaceholder,
  AnnualSnapshot,
  AssociationsArtifact,
  MonthlySnapshot,
  PatternsArtifact,
} from './artifact-types.js';

/**
 * DATA REPOSITORY CONTRACT (Stage 0.4).
 *
 * The single boundary between the application and the future private Data
 * Repository. The application MUST NOT reference GitHub paths, blobs, refs, or
 * commits outside an implementation of this interface.
 *
 * Two implementations exist against it:
 *   - MockDataRepository   (fixtures, in-memory)      — current dev path
 *   - GitHubDataRepository (private data repo)        — next phase
 *
 * Swapping one for the other must not require touching business logic.
 */

/* ------------------------------------------------------------------------ */
/* Concurrency                                                               */
/* ------------------------------------------------------------------------ */

/**
 * Opaque handle for the canonical state a caller read and reviewed.
 * Carried back into every mutation so the repository can prove the caller is
 * modifying the state it actually reviewed (C-5).
 */
export type RepoRevision = string & { readonly __brand: 'RepoRevision' };

/**
 * Preconditions for a mutation.
 *
 * `expectedRevision` guards the repository as a whole (lost-update protection).
 * `expectedFingerprint` guards the specific source being replaced or removed —
 * without it, a concurrent modification to that source passes coverage,
 * collision, duplication and reconciliation checks and still commits a diff
 * the approver never saw (C-5a, scenario F6).
 */
export interface MutationPrecondition {
  readonly expectedRevision: RepoRevision;
  readonly expectedFingerprint: string | null;
}

export type MutationOutcome =
  | { readonly ok: true; readonly revision: RepoRevision; readonly changed: boolean }
  | { readonly ok: false; readonly reason: MutationFailure };

export type MutationFailure =
  | 'REVISION_CONFLICT'
  | 'TARGET_CHANGED'
  | 'TARGET_NOT_FOUND'
  | 'DUPLICATE_SOURCE'
  | 'VALIDATION_FAILED'
  | 'NOT_IMPLEMENTED';

/* ------------------------------------------------------------------------ */
/* The contract                                                              */
/* ------------------------------------------------------------------------ */

export interface DataRepository {
  /** Current canonical revision. Every mutation is checked against this. */
  revision(): Promise<RepoRevision>;

  // ---- Sources (canonical) ------------------------------------------------
  listPeriods(): Promise<readonly Period[]>;
  getLedger(period: Period): Promise<Ledger | null>;
  getSource(period: Period, sourceId: string): Promise<LedgerSource | null>;
  listSources(period: Period): Promise<readonly LedgerSource[]>;

  addSource(
    period: Period,
    source: LedgerSource,
    pre: MutationPrecondition,
  ): Promise<MutationOutcome>;

  replaceSource(
    period: Period,
    sourceId: string,
    next: LedgerSource,
    pre: MutationPrecondition,
  ): Promise<MutationOutcome>;

  removeSource(
    period: Period,
    sourceId: string,
    pre: MutationPrecondition,
  ): Promise<MutationOutcome>;

  // ---- Entities (canonical) -----------------------------------------------
  getEntityRegistry(): Promise<EntityRegistry>;
  getEntity(entityId: string): Promise<EntityRegistry['entities'][number] | null>;
  updateEntityRegistry(
    next: EntityRegistry,
    pre: MutationPrecondition,
  ): Promise<MutationOutcome>;

  // ---- Derived state (read-only to the application) ------------------------
  getMonthlySnapshot(period: Period): Promise<MonthlySnapshot | null>;
  getAnnualSnapshot(year: number): Promise<AnnualSnapshot | null>;
  getAnalytics(period: Period): Promise<AnalyticsArtifactPlaceholder | null>;
  getPatterns(): Promise<PatternsArtifact | null>;
  getAssociations(): Promise<AssociationsArtifact | null>;

  // ---- Rebuild ------------------------------------------------------------
  /** Rebuild one period and everything downstream of it. */
  rebuildMonth(period: Period): Promise<MutationOutcome>;
  /** Rebuild every derived artifact from canonical inputs. Required on version bump. */
  rebuildAll(): Promise<MutationOutcome>;
}

/** Thrown only for programmer error; domain failures are MutationOutcome values. */
export class NotImplementedError extends Error {
  constructor(what: string) {
    super(`${what} is not implemented in this adapter yet`);
    this.name = 'NotImplementedError';
  }
}
