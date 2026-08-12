import { createHash } from 'node:crypto';
import type { Period } from '../schema/primitives.js';
import { LedgerSchema, type Ledger, type LedgerSource } from '../schema/ledger.js';
import { EntityRegistrySchema, type EntityRegistry } from '../schema/entities.js';
import { canonicalCompact, byKey } from '../schema/canonical.js';
import { CURRENT_VERSIONS } from '../schema/versions.js';
import { buildDerivedState, type DerivedState } from '../rebuild/engine.js';
import type {
  DataRepository,
  MutationOutcome,
  MutationPrecondition,
  RepoRevision,
} from './contract.js';
import type {
  AnalyticsArtifactPlaceholder,
  AnnualSnapshot,
  AssociationsArtifact,
  MonthlySnapshot,
  PatternsArtifact,
} from './artifact-types.js';

/**
 * MOCK DATA REPOSITORY (Stage 0.5).
 *
 * In-memory, deterministic, seeded from tests/fixtures. Exists solely so the
 * application can be built and tested before the private Data Repository is
 * created.
 *
 * It holds ONLY canonical state — ledgers and the entity registry — and derives
 * everything else on demand through the same engine the GitHub adapter will
 * use. That is deliberate: if the mock stored derived state, it would let the
 * application depend on something the real adapter must rebuild, and the F12
 * guarantee would be untested until production.
 *
 * NO production-looking canonical financial data lives in the application
 * source tree. Fixtures are synthetic and live under tests/fixtures/.
 */
export class MockDataRepository implements DataRepository {
  #ledgers = new Map<string, Ledger>();
  #registry: EntityRegistry;
  #derived: DerivedState | null = null;

  constructor(seed?: { ledgers?: readonly Ledger[]; registry?: EntityRegistry }) {
    this.#registry =
      seed?.registry ?? EntityRegistrySchema.parse({ schemaVersion: '1.2.0', entities: [] });
    for (const ledger of seed?.ledgers ?? []) {
      this.#ledgers.set(ledger.period, LedgerSchema.parse(ledger));
    }
  }

  /* -- revision --------------------------------------------------------- */

  /**
   * Content-addressed revision: a hash over all canonical state. Two
   * repositories holding identical canonical data share a revision, which
   * makes the concurrency tests deterministic.
   */
  async revision(): Promise<RepoRevision> {
    return this.#revisionSync();
  }

  #revisionSync(): RepoRevision {
    const periods = [...this.#ledgers.keys()].sort();
    const material = canonicalCompact({
      ledgers: periods.map((p) => this.#ledgers.get(p)),
      registry: this.#registry,
    });
    return createHash('sha256').update(material).digest('hex').slice(0, 16) as RepoRevision;
  }

  #invalidate(): void {
    this.#derived = null;
  }

  #check(pre: MutationPrecondition): MutationOutcome | null {
    if (pre.expectedRevision !== this.#revisionSync()) {
      return { ok: false, reason: 'REVISION_CONFLICT' };
    }
    return null;
  }

  /* -- sources ---------------------------------------------------------- */

  async listPeriods(): Promise<readonly Period[]> {
    return [...this.#ledgers.keys()].sort() as Period[];
  }

  async getLedger(period: Period): Promise<Ledger | null> {
    return this.#ledgers.get(period) ?? null;
  }

  async listSources(period: Period): Promise<readonly LedgerSource[]> {
    return this.#ledgers.get(period)?.sources ?? [];
  }

  async getSource(period: Period, sourceId: string): Promise<LedgerSource | null> {
    return this.#ledgers.get(period)?.sources.find((s) => s.sourceId === sourceId) ?? null;
  }

  async addSource(
    period: Period,
    source: LedgerSource,
    pre: MutationPrecondition,
  ): Promise<MutationOutcome> {
    const conflict = this.#check(pre);
    if (conflict) return conflict;

    const ledger = this.#ledgers.get(period) ?? this.#emptyLedger(period);
    if (ledger.sources.some((s) => s.sourceId === source.sourceId)) {
      // Identical source re-import is a no-op, never an empty commit (V7).
      return { ok: false, reason: 'DUPLICATE_SOURCE' };
    }

    this.#write(period, {
      ...ledger,
      sources: [...ledger.sources, source].sort(byKey((s) => s.sourceId)),
    });
    return { ok: true, revision: this.#revisionSync(), changed: true };
  }

  async replaceSource(
    period: Period,
    sourceId: string,
    next: LedgerSource,
    pre: MutationPrecondition,
  ): Promise<MutationOutcome> {
    const conflict = this.#check(pre);
    if (conflict) return conflict;

    const ledger = this.#ledgers.get(period);
    const target = ledger?.sources.find((s) => s.sourceId === sourceId);
    if (!ledger || !target) return { ok: false, reason: 'TARGET_NOT_FOUND' };

    // C-5a: the thing being replaced must still be what the approver reviewed.
    if (
      pre.expectedFingerprint !== null &&
      target.evidence.contentFingerprint !== pre.expectedFingerprint
    ) {
      return { ok: false, reason: 'TARGET_CHANGED' };
    }

    this.#write(period, {
      ...ledger,
      sources: ledger.sources
        .map((s) => (s.sourceId === sourceId ? next : s))
        .sort(byKey((s) => s.sourceId)),
    });
    return { ok: true, revision: this.#revisionSync(), changed: true };
  }

  async removeSource(
    period: Period,
    sourceId: string,
    pre: MutationPrecondition,
  ): Promise<MutationOutcome> {
    const conflict = this.#check(pre);
    if (conflict) return conflict;

    const ledger = this.#ledgers.get(period);
    const target = ledger?.sources.find((s) => s.sourceId === sourceId);
    if (!ledger || !target) return { ok: false, reason: 'TARGET_NOT_FOUND' };

    if (
      pre.expectedFingerprint !== null &&
      target.evidence.contentFingerprint !== pre.expectedFingerprint
    ) {
      return { ok: false, reason: 'TARGET_CHANGED' };
    }

    this.#write(period, {
      ...ledger,
      sources: ledger.sources.filter((s) => s.sourceId !== sourceId),
    });
    return { ok: true, revision: this.#revisionSync(), changed: true };
  }

  #write(period: Period, ledger: Ledger): void {
    this.#ledgers.set(period, LedgerSchema.parse(ledger));
    this.#invalidate();
  }

  #emptyLedger(period: Period): Ledger {
    return LedgerSchema.parse({
      schemaVersion: '1.2.0',
      period,
      sources: [],
      coverageAnalysis: {
        sourcingMode: 'TRANSACTION_SOURCED',
        unionCoverage: [],
        gaps: [],
        pairFindings: [],
        status: 'PASS',
      },
    });
  }

  /* -- entities --------------------------------------------------------- */

  async getEntityRegistry(): Promise<EntityRegistry> {
    return this.#registry;
  }

  async getEntity(entityId: string) {
    return this.#registry.entities.find((e) => e.id === entityId) ?? null;
  }

  async updateEntityRegistry(
    next: EntityRegistry,
    pre: MutationPrecondition,
  ): Promise<MutationOutcome> {
    const conflict = this.#check(pre);
    if (conflict) return conflict;
    this.#registry = EntityRegistrySchema.parse(next);
    this.#invalidate();
    return { ok: true, revision: this.#revisionSync(), changed: true };
  }

  /* -- derived ---------------------------------------------------------- */

  #ensureDerived(): DerivedState {
    if (this.#derived === null) {
      const periods = [...this.#ledgers.keys()].sort() as Period[];
      this.#derived = buildDerivedState({
        ledgers: periods.map((p) => this.#ledgers.get(p)!),
        registry: this.#registry,
        versions: CURRENT_VERSIONS,
      });
    }
    return this.#derived;
  }

  async getMonthlySnapshot(period: Period): Promise<MonthlySnapshot | null> {
    return this.#ensureDerived().snapshots.get(period) ?? null;
  }

  async getAnnualSnapshot(year: number): Promise<AnnualSnapshot | null> {
    return this.#ensureDerived().annual.get(year) ?? null;
  }

  async getAnalytics(period: Period): Promise<AnalyticsArtifactPlaceholder | null> {
    return this.#ensureDerived().analytics.get(period) ?? null;
  }

  async getPatterns(): Promise<PatternsArtifact | null> {
    return this.#ensureDerived().patterns;
  }

  async getAssociations(): Promise<AssociationsArtifact | null> {
    return this.#ensureDerived().associations;
  }

  /* -- rebuild ---------------------------------------------------------- */

  async rebuildMonth(_period: Period): Promise<MutationOutcome> {
    // Stage 3 is always global, so a month rebuild is a full rebuild here (M-4).
    return this.rebuildAll();
  }

  async rebuildAll(): Promise<MutationOutcome> {
    this.#invalidate();
    this.#ensureDerived();
    return { ok: true, revision: this.#revisionSync(), changed: false };
  }

  /** Test affordance: the full derived state, for the F12 equality gate. */
  snapshotDerivedForTest(): DerivedState {
    return this.#ensureDerived();
  }
}
