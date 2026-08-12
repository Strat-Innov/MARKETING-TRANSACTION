import { z } from 'zod';
import { createHash } from 'node:crypto';
import {
  CampaignLineIdSchema,
  EntityIdSchema,
  IsoDateSchema,
  PeriodSchema,
  Sha256Schema,
  SourceIdSchema,
  TimestampSchema,
  normalizeCampaignName,
  type CampaignLineId,
  type IsoDate,
  type Period,
  type SourceId,
} from './primitives.js';
import { MoneySchema } from './money.js';

/**
 * SOURCE LEDGER — canonical (C-1, L4, L19).
 *
 * "The Source Ledger records exactly what the approved source said — and
 * nothing the system concluded."
 *
 * Deliberately ABSENT: project, team, person, objective, platform, cpm,
 * parseConfidence, associations, anomalies, aggregates. Those are resolved or
 * calculated at rebuild time, which is the mechanism by which an entity merge
 * or parser upgrade propagates through all history (L19). A ledger storing
 * resolved entities would freeze a past misinterpretation into canonical data.
 */

/** A campaign line exactly as the source stated it. */
export const CampaignObservationSchema = z.object({
  campaignLineId: CampaignLineIdSchema,
  occurrenceIndex: z.number().int().nonnegative(),
  rawName: z.string().min(1),
  normalizedName: z.string().min(1),
  spend: MoneySchema,
  impressions: z.number().int().nonnegative().nullable(),
  dateStart: IsoDateSchema.nullable(),
  dateEnd: IsoDateSchema.nullable(),
});
export type CampaignObservation = z.infer<typeof CampaignObservationSchema>;

export const CoverageTypeSchema = z.enum(['POINT_IN_TIME', 'PARTIAL_PERIOD', 'FULL_PERIOD']);
export type CoverageType = z.infer<typeof CoverageTypeSchema>;

export const CoverageSchema = z.object({
  periodStart: IsoDateSchema,
  periodEnd: IsoDateSchema,
  coverageType: CoverageTypeSchema,
  basis: z.enum(['DECLARED', 'DERIVED']),
});
export type Coverage = z.infer<typeof CoverageSchema>;

export const SourceTypeSchema = z.enum(['SINGLE_TRANSACTION', 'CONSOLIDATED']);
export type SourceType = z.infer<typeof SourceTypeSchema>;

export const ReconciliationStatusSchema = z.enum([
  'RECONCILED',
  'FAILED',
  'NOT_APPLICABLE',
]);
export type ReconciliationStatus = z.infer<typeof ReconciliationStatusSchema>;

export const ReconciliationSchema = z.object({
  status: ReconciliationStatusSchema,
  statedSubtotal: MoneySchema.nullable(),
  extractedTotal: MoneySchema,
  differenceMinor: z.number().int(),
  toleranceMinor: z.number().int().nonnegative(),
  explanation: z
    .enum(['TAX_OR_FEE', 'ROUNDING', 'MISSING_LINE', 'UNEXPLAINED'])
    .nullable(),
});
export type Reconciliation = z.infer<typeof ReconciliationSchema>;

/** Completeness (C-8): deterministic signals first, human attestation only as fallback. */
export const CompletenessSignalSchema = z.enum([
  'STATED_LINE_COUNT_MATCH',
  'STATED_LINE_COUNT_MISMATCH',
  'CONTINUATION_MARKER_PRESENT',
  'NO_CONTINUATION_MARKER',
  'TRAILING_TOTAL_ROW_DETECTED',
  'PAGE_YIELD_ANOMALY',
]);
export type CompletenessSignal = z.infer<typeof CompletenessSignalSchema>;

export const AttestationSchema = z.object({
  attestedLineCount: z.number().int().nonnegative(),
  attestedBy: z.string().email(),
  attestedAt: TimestampSchema,
  statement: z.string().min(1),
});
export type Attestation = z.infer<typeof AttestationSchema>;

export const CompletenessSchema = z.object({
  extractedLineCount: z.number().int().nonnegative(),
  signals: z.array(CompletenessSignalSchema),
  attestation: AttestationSchema.nullable(),
});
export type Completeness = z.infer<typeof CompletenessSchema>;

/** Evidence archive (D-1). The PDF lives outside Git, bound by sourceHash. */
export const EvidenceSchema = z.object({
  sourceHash: Sha256Schema,
  contentFingerprint: Sha256Schema,
  fileName: z.string(),
  pageCount: z.number().int().positive(),
  archiveRef: z.string().min(1),
  retentionPolicy: z.enum(['RETAIN_INDEFINITE', 'RETAIN_YEARS_7']),
  archivedAt: TimestampSchema,
});
export type Evidence = z.infer<typeof EvidenceSchema>;

export const ProvenanceSchema = z.object({
  uploadedAt: TimestampSchema,
  uploadedBy: z.string().email(),
  approvedAt: TimestampSchema,
  approvedBy: z.string().email(),
  extraction: z.object({
    method: z.enum(['DETERMINISTIC', 'AI_ASSISTED']),
    assistModel: z.string().nullable(),
    templateId: z.string().nullable(),
  }),
  /** The canonical ref this approval was validated against (C-5). */
  validatedAgainstRef: z.string().min(1),
});
export type Provenance = z.infer<typeof ProvenanceSchema>;

export const PeriodEvidenceTierSchema = z.enum([
  'T1_STATEMENT_PERIOD',
  'T2_INVOICE_DATE',
  'T3_CAMPAIGN_RANGE',
  'T4_OTHER_DATE',
  'T5_FILENAME',
]);

export const PeriodDetectionSchema = z.object({
  detectedPeriod: PeriodSchema,
  candidates: z.array(
    z.object({
      period: PeriodSchema,
      weight: z.number().int().nonnegative(),
      evidence: z.array(PeriodEvidenceTierSchema),
    }),
  ),
  confidence: z.enum(['HIGH', 'MEDIUM', 'LOW']),
  conflicts: z.array(z.string()),
  filenameHint: PeriodSchema.nullable(),
  /** Recorded and displayed. Filename may never be the sole basis (V2). */
  filenameUsed: z.literal(false),
  timezone: z.literal('Asia/Manila'),
});
export type PeriodDetection = z.infer<typeof PeriodDetectionSchema>;

export const LedgerSourceSchema = z.object({
  sourceId: SourceIdSchema,
  sourceType: SourceTypeSchema,
  accountId: EntityIdSchema,
  documentRef: z.string().nullable(),
  transactionIds: z.array(z.string()),
  coverage: CoverageSchema,
  statedSubtotal: MoneySchema.nullable(),
  statedLineCount: z.number().int().nonnegative().nullable(),
  campaigns: z.array(CampaignObservationSchema),
  completeness: CompletenessSchema,
  evidence: EvidenceSchema,
  provenance: ProvenanceSchema,
  periodDetection: PeriodDetectionSchema,
  reconciliation: ReconciliationSchema,
});
export type LedgerSource = z.infer<typeof LedgerSourceSchema>;

export const CoverageFindingSchema = z.enum([
  'NO_OVERLAP',
  'COEXISTING_COVERAGE',
  'WEAK_INTERVAL_OVERLAP',
  'CAMPAIGN_COLLISION',
  'SUBSUMPTION',
  'REDUNDANT_FULL_COVERAGE',
]);
export type CoverageFinding = z.infer<typeof CoverageFindingSchema>;

export const CoverageAnalysisSchema = z.object({
  sourcingMode: z.enum(['TRANSACTION_SOURCED', 'CONSOLIDATED_SOURCED']),
  unionCoverage: z.array(z.object({ start: IsoDateSchema, end: IsoDateSchema })),
  gaps: z.array(z.object({ start: IsoDateSchema, end: IsoDateSchema })),
  pairFindings: z.array(
    z.object({ a: SourceIdSchema, b: SourceIdSchema, finding: CoverageFindingSchema }),
  ),
  status: z.enum(['PASS', 'BLOCKED']),
});
export type CoverageAnalysis = z.infer<typeof CoverageAnalysisSchema>;

export const LedgerSchema = z.object({
  schemaVersion: z.literal('1.2.0'),
  period: PeriodSchema,
  sources: z.array(LedgerSourceSchema),
  coverageAnalysis: CoverageAnalysisSchema,
});
export type Ledger = z.infer<typeof LedgerSchema>;

/* ------------------------------------------------------------------------ */
/* Identity derivation                                                       */
/* ------------------------------------------------------------------------ */

function sha256Hex(input: string): string {
  return createHash('sha256').update(input, 'utf8').digest('hex');
}

/**
 * campaignLineId — source-intrinsic only (C-2, C-2a, INV-18).
 *
 * Inputs: normalized raw name, period, dateStart, dateEnd, occurrenceIndex.
 * NOT inputs: platform, project, team, person, or anything registry-resolved.
 *
 * occurrenceIndex disambiguates a source legitimately containing the same
 * campaign name twice (C-2a). sourceId is deliberately excluded so that the
 * same campaign appearing in two sources yields the SAME id — otherwise
 * cross-source collision detection cannot work at all.
 */
export function deriveCampaignLineId(input: {
  rawName: string;
  period: Period;
  dateStart: IsoDate | null;
  dateEnd: IsoDate | null;
  occurrenceIndex: number;
}): CampaignLineId {
  const normalized = normalizeCampaignName(input.rawName);
  const material = [
    normalized,
    input.period,
    input.dateStart ?? '',
    input.dateEnd ?? '',
    String(input.occurrenceIndex),
  ].join(' ');
  return `cmp_${input.period}_${sha256Hex(material).slice(0, 12)}` as CampaignLineId;
}

/** sourceId is derived from the PDF bytes hash — content-addressed, stable. */
export function deriveSourceId(period: Period, sourceHashHex: string): SourceId {
  return `src_${period}_${sourceHashHex.slice(0, 12)}` as SourceId;
}

/**
 * contentFingerprint — canonicalized extraction, used for SOURCE_REVISION vs
 * CONTENT_DUPLICATE detection and for the C-5a operation-target check.
 * Formatting, page order, and metadata are excluded by construction.
 */
export function deriveContentFingerprint(
  campaigns: readonly CampaignObservation[],
  statedSubtotalMinor: number | null,
): string {
  const rows = [...campaigns]
    .sort((a, b) => (a.campaignLineId < b.campaignLineId ? -1 : 1))
    .map((c) => `${c.normalizedName}|${c.spend.amountMinor}|${c.impressions ?? ''}`);
  rows.push(`SUBTOTAL|${statedSubtotalMinor ?? ''}`);
  return `sha256:${sha256Hex(rows.join('\n'))}`;
}
