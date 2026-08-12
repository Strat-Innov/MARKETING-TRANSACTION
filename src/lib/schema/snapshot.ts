import { z } from 'zod';
import {
  CampaignLineIdSchema,
  EntityIdSchema,
  Fixed4Schema,
  PeriodSchema,
  SourceIdSchema,
} from './primitives.js';
import { MoneySchema } from './money.js';
import { ClassificationSchema } from './classification.js';
import { ProducedBySchema } from './versions.js';

/**
 * MONTHLY INTELLIGENCE SNAPSHOT — derived, disposable.
 *
 * "What the system concluded." Rebuilt from ledger + registry + version tuple.
 *
 * Carries NO wall-clock timestamp (C-4) — a `generatedAt` field would break
 * REBUILD_A == REBUILD_B. Provenance timestamps live in the ledger.
 */

const ClassifiedEntityRef = z.object({
  value: EntityIdSchema.nullable(),
  classification: ClassificationSchema,
});

export const SnapshotCampaignSchema = z.object({
  campaignLineId: CampaignLineIdSchema,
  sourceId: SourceIdSchema,
  rawName: z.string(),
  spend: MoneySchema,
  impressions: z.number().int().nonnegative().nullable(),
  /** null when impressions are zero — never Infinity, never 0. */
  cpm: MoneySchema.nullable(),
  resolved: z.object({
    project: ClassifiedEntityRef,
    team: ClassifiedEntityRef,
    person: ClassifiedEntityRef,
    objective: ClassifiedEntityRef,
    platform: ClassifiedEntityRef,
  }),
  /** Period-local anomalies only. History-dependent ones live in intelligence (C-9). */
  anomalies: z.array(z.string()),
});
export type SnapshotCampaign = z.infer<typeof SnapshotCampaignSchema>;

export const SnapshotSummarySchema = z.object({
  campaignCount: z.number().int().nonnegative(),
  sourceCount: z.number().int().nonnegative(),
  totalSpend: MoneySchema,
  totalImpressions: z.number().int().nonnegative(),
  averageCpm: MoneySchema.nullable(),
  projectCount: z.number().int().nonnegative(),
  teamCount: z.number().int().nonnegative(),
  personCount: z.number().int().nonnegative(),
  unresolvedEntityCount: z.number().int().nonnegative(),
});
export type SnapshotSummary = z.infer<typeof SnapshotSummarySchema>;

export const EntityRollupSchema = z.object({
  entityId: EntityIdSchema,
  spend: MoneySchema,
  impressions: z.number().int().nonnegative(),
  cpm: MoneySchema.nullable(),
  campaignCount: z.number().int().nonnegative(),
});
export type EntityRollup = z.infer<typeof EntityRollupSchema>;

export const SnapshotValidationSchema = z.object({
  status: z.enum(['PASS', 'PASS_WITH_WARNINGS']),
  reconciliationStatus: z.enum(['RECONCILED', 'FAILED', 'NOT_APPLICABLE']),
  sourcingMode: z.enum(['TRANSACTION_SOURCED', 'CONSOLIDATED_SOURCED']),
  dataQualityScore: Fixed4Schema,
  warnings: z.array(z.object({ code: z.string(), message: z.string() })),
});
export type SnapshotValidation = z.infer<typeof SnapshotValidationSchema>;

export const SnapshotLimitationsSchema = z.object({
  availableMetrics: z.array(z.enum(['spend', 'impressions', 'cpm'])),
  unavailableMetrics: z.array(z.string()),
  historyMonthsAvailable: z.number().int().nonnegative(),
  notes: z.array(z.string()),
});
export type SnapshotLimitations = z.infer<typeof SnapshotLimitationsSchema>;

export const MonthlySnapshotSchema = z.object({
  schemaVersion: z.literal('1.2.0'),
  period: PeriodSchema,
  producedBy: ProducedBySchema,
  sourceIds: z.array(SourceIdSchema),
  validation: SnapshotValidationSchema,
  summary: SnapshotSummarySchema,
  campaigns: z.array(SnapshotCampaignSchema),
  projects: z.array(EntityRollupSchema),
  teams: z.array(EntityRollupSchema),
  people: z.array(EntityRollupSchema),
  limitations: SnapshotLimitationsSchema,
});
export type MonthlySnapshot = z.infer<typeof MonthlySnapshotSchema>;

/* ------------------------------------------------------------------------ */
/* Analytics — derived, computed at read time, never persisted as truth       */
/* ------------------------------------------------------------------------ */

export const AnalyticsSchema = z.object({
  schemaVersion: z.literal('1.2.0'),
  period: PeriodSchema,
  producedBy: ProducedBySchema,
  spendByProject: z.array(z.object({ entityId: EntityIdSchema, spend: MoneySchema })),
  spendByTeam: z.array(z.object({ entityId: EntityIdSchema, spend: MoneySchema })),
  spendByPerson: z.array(z.object({ entityId: EntityIdSchema, spend: MoneySchema })),
  spendByObjective: z.array(z.object({ entityId: EntityIdSchema, spend: MoneySchema })),
  concentration: z.object({
    top1Share: Fixed4Schema,
    top3Share: Fixed4Schema,
    hhi: Fixed4Schema,
  }),
});
export type Analytics = z.infer<typeof AnalyticsSchema>;

/* ------------------------------------------------------------------------ */
/* Associations & patterns — derived at stage 3                              */
/* ------------------------------------------------------------------------ */

export const ConfidenceSchema = z.enum(['INSUFFICIENT', 'LOW', 'MEDIUM', 'HIGH']);
export type Confidence = z.infer<typeof ConfidenceSchema>;

export const AssociationSchema = z.object({
  associationId: z.string().min(1),
  subject: EntityIdSchema,
  object: EntityIdSchema,
  relationship: z.literal('associated_with'),
  /** Always INFERRED. Never upgraded (L18). */
  classification: z.literal('INFERRED'),
  evidence: z.object({
    monthsObserved: z.number().int().nonnegative(),
    monthsAvailableSinceFirstObserved: z.number().int().nonnegative(),
    campaignsWithBoth: z.number().int().nonnegative(),
    campaignsWithSubject: z.number().int().nonnegative(),
    sourcesConfirming: z.number().int().nonnegative(),
    sourcesAvailableInObservedPeriods: z.number().int().nonnegative(),
    spend: MoneySchema,
    firstObserved: PeriodSchema,
    lastObserved: PeriodSchema,
    monthsSinceLastObserved: z.number().int().nonnegative(),
  }),
  /** All fixed-point x10^4 — band comparison is integer, never float (M-2). */
  score: z.object({
    support: Fixed4Schema,
    persistence: Fixed4Schema,
    recency: Fixed4Schema,
    corroboration: Fixed4Schema,
    composite: Fixed4Schema,
  }),
  confidence: ConfidenceSchema,
  change: z.enum(['NEW', 'CONTINUED', 'RESUMED', 'DORMANT', 'STRENGTHENED', 'WEAKENED']),
});
export type Association = z.infer<typeof AssociationSchema>;

export const AssociationsArtifactSchema = z.object({
  schemaVersion: z.literal('1.2.0'),
  producedBy: ProducedBySchema,
  associations: z.array(AssociationSchema),
});
export type AssociationsArtifact = z.infer<typeof AssociationsArtifactSchema>;

export const PatternSchema = z.object({
  patternId: z.string().min(1),
  kind: z.enum(['NAMING', 'FREQUENCY', 'OBJECTIVE', 'RECENCY']),
  occurrences: z.number().int().nonnegative(),
  shareOfAllCampaigns: Fixed4Schema,
  firstObserved: PeriodSchema,
  lastObserved: PeriodSchema,
  status: z.literal('RECOGNIZED'),
});
export type Pattern = z.infer<typeof PatternSchema>;

export const PatternsArtifactSchema = z.object({
  schemaVersion: z.literal('1.2.0'),
  producedBy: ProducedBySchema,
  patterns: z.array(PatternSchema),
});
export type PatternsArtifact = z.infer<typeof PatternsArtifactSchema>;

/** History-dependent anomalies — stage 3 only (C-9). */
export const AnomalySchema = z.object({
  anomalyId: z.string().min(1),
  kind: z.enum(['BUSINESS', 'DATA_QUALITY']),
  severity: z.enum(['LOW', 'MEDIUM', 'HIGH']),
  period: PeriodSchema,
  scope: z.object({
    type: z.enum(['CAMPAIGN', 'PROJECT', 'TEAM', 'PERIOD']),
    id: z.string(),
  }),
  classification: ClassificationSchema,
});
export type Anomaly = z.infer<typeof AnomalySchema>;

export const AnomaliesArtifactSchema = z.object({
  schemaVersion: z.literal('1.2.0'),
  producedBy: ProducedBySchema,
  anomalies: z.array(AnomalySchema),
});
export type AnomaliesArtifact = z.infer<typeof AnomaliesArtifactSchema>;

export const AnnualSnapshotSchema = z.object({
  schemaVersion: z.literal('1.2.0'),
  year: z.number().int(),
  producedBy: ProducedBySchema,
  months: z.array(
    z.object({
      period: PeriodSchema,
      totalSpend: MoneySchema,
      totalImpressions: z.number().int().nonnegative(),
      campaignCount: z.number().int().nonnegative(),
    }),
  ),
});
export type AnnualSnapshot = z.infer<typeof AnnualSnapshotSchema>;
