import type { EntityId, Period } from '../schema/primitives.js';
import { Fixed4Schema, normalizeCampaignName } from '../schema/primitives.js';
import type { Ledger, LedgerSource } from '../schema/ledger.js';
import type { Entity, EntityRegistry } from '../schema/entities.js';
import {
  MonthlySnapshotSchema,
  type Analytics,
  type AnnualSnapshot,
  type AssociationsArtifact,
  type AnomaliesArtifact,
  type EntityRollup,
  type MonthlySnapshot,
  type PatternsArtifact,
  type SnapshotCampaign,
} from '../schema/snapshot.js';
import { aggregateCpm, cpm, money, sumMoney, type Money } from '../schema/money.js';
import { byKey } from '../schema/canonical.js';
import type { ProducedBy } from '../schema/versions.js';
import { executionOrder } from './graph.js';

/**
 * REBUILD ENGINE.
 *
 * DerivedState = f(ledgers, registry, versions). Pure: no clock, no randomness,
 * no I/O. Everything a stage needs is supplied through RebuildInput, which is
 * what makes the F12 equality gate possible (INV-04, L19).
 *
 * Stage 0 implements stage 1 (fold-month) genuinely and registers the later
 * stages as declared-but-minimal. The gate therefore proves the determinism
 * plumbing now and tightens automatically as stages 2–4 are filled in.
 */

export interface RebuildInput {
  readonly ledgers: readonly Ledger[];
  readonly registry: EntityRegistry;
  readonly versions: ProducedBy;
}

export interface DerivedState {
  readonly snapshots: ReadonlyMap<Period, MonthlySnapshot>;
  readonly annual: ReadonlyMap<number, AnnualSnapshot>;
  readonly analytics: ReadonlyMap<Period, Analytics>;
  readonly associations: AssociationsArtifact;
  readonly patterns: PatternsArtifact;
  readonly anomalies: AnomaliesArtifact;
}

const fixed4 = (n: number) => Fixed4Schema.parse(Math.round(n));

/* ------------------------------------------------------------------------ */
/* Entity resolution                                                         */
/* ------------------------------------------------------------------------ */

interface Resolved {
  readonly value: EntityId | null;
  readonly classification: 'INFERRED' | 'UNKNOWN';
}

const UNRESOLVED: Resolved = { value: null, classification: 'UNKNOWN' };

function normalizeSurface(s: string): string {
  return normalizeCampaignName(s);
}

/**
 * Resolve a campaign's raw name to an entity of the given type.
 *
 * Substring match on normalized surface forms. Multiple matches yield UNKNOWN
 * rather than a guess — ambiguity never resolves itself (L9), and per D-2 an
 * unresolved entity does NOT block the import.
 *
 * Resolution runs at REBUILD time against the CURRENT registry, which is how a
 * later entity merge reinterprets all history (L19).
 */
function resolveFromName(
  registry: EntityRegistry,
  type: Entity['type'],
  normalizedName: string,
): Resolved {
  const matches: EntityId[] = [];
  for (const entity of registry.entities) {
    if (entity.type !== type) continue;
    const surfaces = [entity.displayName, ...entity.aliases].map(normalizeSurface);
    if (surfaces.some((s) => s.length > 0 && normalizedName.includes(s))) {
      matches.push(entity.id);
    }
  }
  if (matches.length === 1) return { value: matches[0]!, classification: 'INFERRED' };
  return UNRESOLVED;
}

/* ------------------------------------------------------------------------ */
/* Stage 1 — fold-month (period-local only)                                  */
/* ------------------------------------------------------------------------ */

function rollup(
  campaigns: readonly SnapshotCampaign[],
  pick: (c: SnapshotCampaign) => EntityId | null,
): EntityRollup[] {
  const groups = new Map<EntityId, SnapshotCampaign[]>();
  for (const c of campaigns) {
    const id = pick(c);
    if (id === null) continue;
    const list = groups.get(id) ?? [];
    list.push(c);
    groups.set(id, list);
  }
  return [...groups.entries()]
    .map(([entityId, list]) => {
      const spend = sumMoney(list.map((c) => c.spend));
      const impressions = list.reduce((acc, c) => acc + (c.impressions ?? 0), 0);
      return {
        entityId,
        spend,
        impressions,
        cpm: cpm(spend, impressions),
        campaignCount: list.length,
      };
    })
    .sort(byKey((r) => r.entityId));
}

function periodLocalAnomalies(spend: Money, impressions: number | null): string[] {
  const out: string[] = [];
  if (spend.amountMinor > 0 && (impressions ?? 0) === 0) {
    out.push('ANOM_ZERO_IMPRESSION_SPEND');
  } else if ((impressions ?? 0) < 1000 && spend.amountMinor > 50_000) {
    out.push('ANOM_SPEND_NO_DELIVERY_THRESHOLD');
  }
  return out.sort();
}

function foldMonth(
  ledger: Ledger,
  registry: EntityRegistry,
  versions: ProducedBy,
  historyMonthsAvailable: number,
): MonthlySnapshot {
  const campaigns: SnapshotCampaign[] = [];

  for (const source of [...ledger.sources].sort(byKey((s: LedgerSource) => s.sourceId))) {
    for (const obs of source.campaigns) {
      const project = resolveFromName(registry, 'PROJECT', obs.normalizedName);
      const team = resolveFromName(registry, 'TEAM', obs.normalizedName);
      const person = resolveFromName(registry, 'PERSON', obs.normalizedName);
      const objective = resolveFromName(registry, 'OBJECTIVE', obs.normalizedName);
      const platform = resolveFromName(registry, 'PLATFORM', obs.normalizedName);

      campaigns.push({
        campaignLineId: obs.campaignLineId,
        sourceId: source.sourceId,
        rawName: obs.rawName,
        spend: obs.spend,
        impressions: obs.impressions,
        cpm: cpm(obs.spend, obs.impressions),
        resolved: { project, team, person, objective, platform },
        anomalies: periodLocalAnomalies(obs.spend, obs.impressions),
      });
    }
  }

  campaigns.sort(byKey((c) => c.campaignLineId));

  const totalSpend = sumMoney(campaigns.map((c) => c.spend));
  const totalImpressions = campaigns.reduce((acc, c) => acc + (c.impressions ?? 0), 0);

  const projects = rollup(campaigns, (c) => c.resolved.project.value);
  const teams = rollup(campaigns, (c) => c.resolved.team.value);
  const people = rollup(campaigns, (c) => c.resolved.person.value);

  const unresolved = campaigns.filter((c) => c.resolved.project.value === null).length;

  const reconciliationStatus = ledger.sources.some(
    (s) => s.reconciliation.status === 'FAILED',
  )
    ? 'FAILED'
    : ledger.sources.every((s) => s.reconciliation.status === 'NOT_APPLICABLE')
      ? 'NOT_APPLICABLE'
      : 'RECONCILED';

  const resolvedShare = campaigns.length === 0 ? 1 : 1 - unresolved / campaigns.length;
  const dataQuality =
    0.25 * resolvedShare + 0.15 * (reconciliationStatus === 'RECONCILED' ? 1 : 0) + 0.6;

  return MonthlySnapshotSchema.parse({
    schemaVersion: '1.2.0',
    period: ledger.period,
    producedBy: versions,
    sourceIds: ledger.sources.map((s) => s.sourceId).sort(),
    validation: {
      status: unresolved > 0 ? 'PASS_WITH_WARNINGS' : 'PASS',
      reconciliationStatus,
      sourcingMode: ledger.coverageAnalysis.sourcingMode,
      dataQualityScore: fixed4(dataQuality * 10_000),
      warnings:
        unresolved > 0
          ? [
              {
                code: 'UNRESOLVED_PROJECT',
                message: `${unresolved} campaign(s) have no resolved project`,
              },
            ]
          : [],
    },
    summary: {
      campaignCount: campaigns.length,
      sourceCount: ledger.sources.length,
      totalSpend,
      totalImpressions,
      averageCpm: aggregateCpm(
        campaigns.map((c) => c.spend),
        campaigns.map((c) => c.impressions),
      ),
      projectCount: projects.length,
      teamCount: teams.length,
      personCount: people.length,
      unresolvedEntityCount: unresolved,
    },
    campaigns,
    projects,
    teams,
    people,
    limitations: {
      availableMetrics: ['spend', 'impressions', 'cpm'],
      unavailableMetrics: [
        'clicks',
        'ctr',
        'cpc',
        'leads',
        'cpl',
        'reservations',
        'revenue',
        'roas',
      ],
      historyMonthsAvailable,
      notes:
        unresolved > 0
          ? ['Some campaigns have no resolved project; attribution is UNKNOWN.']
          : [],
    },
  });
}

/* ------------------------------------------------------------------------ */
/* Stages 2–4                                                                */
/* ------------------------------------------------------------------------ */

function consolidateYear(
  year: number,
  snapshots: readonly MonthlySnapshot[],
  versions: ProducedBy,
): AnnualSnapshot {
  return {
    schemaVersion: '1.2.0',
    year,
    producedBy: versions,
    months: [...snapshots]
      .sort(byKey((s) => s.period))
      .map((s) => ({
        period: s.period,
        totalSpend: s.summary.totalSpend,
        totalImpressions: s.summary.totalImpressions,
        campaignCount: s.summary.campaignCount,
      })),
  };
}

function deriveAnalytics(snapshot: MonthlySnapshot, versions: ProducedBy): Analytics {
  const total = snapshot.summary.totalSpend.amountMinor;
  const shares = [...snapshot.projects]
    .map((p) => p.spend.amountMinor)
    .sort((a, b) => b - a);
  const share = (n: number) => (total === 0 ? 0 : n / total);

  const top1 = shares[0] ?? 0;
  const top3 = shares.slice(0, 3).reduce((a, b) => a + b, 0);
  const hhi = shares.reduce((acc, s) => acc + share(s) ** 2, 0);

  const project = (rollups: readonly EntityRollup[]) =>
    rollups.map((r) => ({ entityId: r.entityId, spend: r.spend }));

  return {
    schemaVersion: '1.2.0',
    period: snapshot.period,
    producedBy: versions,
    spendByProject: project(snapshot.projects),
    spendByTeam: project(snapshot.teams),
    spendByPerson: project(snapshot.people),
    spendByObjective: [],
    concentration: {
      top1Share: fixed4(share(top1) * 10_000),
      top3Share: fixed4(share(top3) * 10_000),
      hhi: fixed4(hhi * 10_000),
    },
  };
}

/* ------------------------------------------------------------------------ */
/* Orchestrator                                                              */
/* ------------------------------------------------------------------------ */

export function buildDerivedState(input: RebuildInput): DerivedState {
  // Execution order is derived from the declared stage graph, so the lint and
  // the engine cannot disagree about ordering (C-9).
  const order = executionOrder();
  if (order[0]?.id !== 'fold-month') {
    throw new Error('stage graph invariant violated: fold-month must run first');
  }

  const ledgers = [...input.ledgers].sort(byKey((l) => l.period));
  const historyMonths = ledgers.length;

  // -- stage 1 -----------------------------------------------------------
  const snapshots = new Map<Period, MonthlySnapshot>();
  for (const ledger of ledgers) {
    snapshots.set(
      ledger.period,
      foldMonth(ledger, input.registry, input.versions, historyMonths),
    );
  }

  // -- stage 2 -----------------------------------------------------------
  const annual = new Map<number, AnnualSnapshot>();
  const byYear = new Map<number, MonthlySnapshot[]>();
  for (const snap of snapshots.values()) {
    const year = Number(snap.period.slice(0, 4));
    const list = byYear.get(year) ?? [];
    list.push(snap);
    byYear.set(year, list);
  }
  for (const [year, list] of [...byYear.entries()].sort((a, b) => a[0] - b[0])) {
    annual.set(year, consolidateYear(year, list, input.versions));
  }

  // -- stage 3 -----------------------------------------------------------
  const analytics = new Map<Period, Analytics>();
  for (const [period, snap] of snapshots) {
    analytics.set(period, deriveAnalytics(snap, input.versions));
  }

  // Association / pattern / history-anomaly derivation lands in Stage 6.5.
  // Declared here so the graph, the contract and the F12 gate are wired now.
  const associations: AssociationsArtifact = {
    schemaVersion: '1.2.0',
    producedBy: input.versions,
    associations: [],
  };
  const patterns: PatternsArtifact = {
    schemaVersion: '1.2.0',
    producedBy: input.versions,
    patterns: [],
  };
  const anomalies: AnomaliesArtifact = {
    schemaVersion: '1.2.0',
    producedBy: input.versions,
    anomalies: [],
  };

  return { snapshots, annual, analytics, associations, patterns, anomalies };
}

/**
 * Canonical, order-stable projection of the whole derived state.
 *
 * This is what the F12 gate hashes. Maps are converted to sorted records so
 * insertion order can never leak into the comparison.
 */
export function projectDerivedState(state: DerivedState): unknown {
  const sortedRecord = <K extends string | number, V>(m: ReadonlyMap<K, V>) => {
    const out: Record<string, V> = {};
    for (const key of [...m.keys()].map(String).sort()) {
      out[key] = m.get(key as K) ?? m.get(Number(key) as K)!;
    }
    return out;
  };

  return {
    snapshots: sortedRecord(state.snapshots),
    annual: sortedRecord(state.annual),
    analytics: sortedRecord(state.analytics),
    associations: state.associations,
    patterns: state.patterns,
    anomalies: state.anomalies,
  };
}

export { money };
