import { createHash } from 'node:crypto';
import {
  LedgerSchema,
  deriveCampaignLineId,
  deriveContentFingerprint,
  deriveSourceId,
  type CampaignObservation,
  type Ledger,
  type LedgerSource,
} from '../../src/lib/schema/ledger.js';
import { EntityRegistrySchema, type EntityRegistry } from '../../src/lib/schema/entities.js';
import { money } from '../../src/lib/schema/money.js';
import {
  EntityIdSchema,
  IsoDateSchema,
  PeriodSchema,
  Sha256Schema,
  TimestampSchema,
  normalizeCampaignName,
  type IsoDate,
  type Period,
} from '../../src/lib/schema/primitives.js';

/**
 * SYNTHETIC fixtures only.
 *
 * No real SOA data, no real amounts, no real personnel names. Canonical
 * financial data belongs in the private Data Repository, never in the
 * application source tree.
 *
 * Everything here is deterministic — no Date.now(), no randomness — so the
 * F12 equality gate compares like with like.
 */

const FIXED_TIMESTAMP = TimestampSchema.parse('2026-09-01T09:14:22+08:00');

export const period = (s: string): Period => PeriodSchema.parse(s);
export const isoDate = (s: string): IsoDate => IsoDateSchema.parse(s);

function fakeHash(seed: string): string {
  return createHash('sha256').update(seed).digest('hex');
}

export interface CampaignSpec {
  readonly rawName: string;
  readonly spendMinor: number;
  readonly impressions: number | null;
  readonly dateStart?: string;
  readonly dateEnd?: string;
  readonly occurrenceIndex?: number;
}

export function campaign(p: Period, spec: CampaignSpec): CampaignObservation {
  const dateStart = spec.dateStart ? isoDate(spec.dateStart) : null;
  const dateEnd = spec.dateEnd ? isoDate(spec.dateEnd) : null;
  const occurrenceIndex = spec.occurrenceIndex ?? 0;
  return {
    campaignLineId: deriveCampaignLineId({
      rawName: spec.rawName,
      period: p,
      dateStart,
      dateEnd,
      occurrenceIndex,
    }),
    occurrenceIndex,
    rawName: spec.rawName,
    normalizedName: normalizeCampaignName(spec.rawName),
    spend: money(spec.spendMinor),
    impressions: spec.impressions,
    dateStart,
    dateEnd,
  };
}

export interface SourceSpec {
  readonly seed: string;
  readonly period: string;
  readonly campaigns: readonly CampaignSpec[];
  readonly sourceType?: 'SINGLE_TRANSACTION' | 'CONSOLIDATED';
  readonly accountId?: string;
  readonly coverageStart?: string;
  readonly coverageEnd?: string;
  readonly statedSubtotalMinor?: number | null;
}

export function source(spec: SourceSpec): LedgerSource {
  const p = period(spec.period);
  const campaigns = spec.campaigns.map((c) => campaign(p, c));
  const extracted = campaigns.reduce((acc, c) => acc + c.spend.amountMinor, 0);
  const stated =
    spec.statedSubtotalMinor === undefined ? extracted : spec.statedSubtotalMinor;
  const hashHex = fakeHash(spec.seed);

  return {
    sourceId: deriveSourceId(p, hashHex),
    sourceType: spec.sourceType ?? 'SINGLE_TRANSACTION',
    accountId: EntityIdSchema.parse(spec.accountId ?? 'acct_test-account'),
    documentRef: `DOC-${spec.seed}`,
    transactionIds: [`TXN-${spec.seed}`],
    coverage: {
      periodStart: isoDate(spec.coverageStart ?? `${spec.period}-01`),
      periodEnd: isoDate(spec.coverageEnd ?? `${spec.period}-28`),
      coverageType: spec.sourceType === 'CONSOLIDATED' ? 'FULL_PERIOD' : 'PARTIAL_PERIOD',
      basis: 'DECLARED',
    },
    statedSubtotal: stated === null ? null : money(stated),
    statedLineCount: campaigns.length,
    campaigns,
    completeness: {
      extractedLineCount: campaigns.length,
      signals: ['STATED_LINE_COUNT_MATCH', 'NO_CONTINUATION_MARKER'],
      attestation: null,
    },
    evidence: {
      sourceHash: Sha256Schema.parse(`sha256:${hashHex}`),
      contentFingerprint: Sha256Schema.parse(
        deriveContentFingerprint(campaigns, stated),
      ),
      fileName: `${spec.seed}.pdf`,
      pageCount: 1,
      archiveRef: `archive://soa/${spec.period.slice(0, 4)}/${spec.period.slice(5)}/${hashHex.slice(0, 12)}.pdf`,
      retentionPolicy: 'RETAIN_INDEFINITE',
      archivedAt: FIXED_TIMESTAMP,
    },
    provenance: {
      uploadedAt: FIXED_TIMESTAMP,
      uploadedBy: 'ops@example.com',
      approvedAt: FIXED_TIMESTAMP,
      approvedBy: 'manager@example.com',
      extraction: { method: 'DETERMINISTIC', assistModel: null, templateId: 'tpl_test' },
      validatedAgainstRef: 'fixture',
    },
    periodDetection: {
      detectedPeriod: p,
      candidates: [
        { period: p, weight: 200, evidence: ['T1_STATEMENT_PERIOD', 'T2_INVOICE_DATE'] },
      ],
      confidence: 'HIGH',
      conflicts: [],
      filenameHint: p,
      filenameUsed: false,
      timezone: 'Asia/Manila',
    },
    reconciliation: {
      status: stated === null ? 'NOT_APPLICABLE' : stated === extracted ? 'RECONCILED' : 'FAILED',
      statedSubtotal: stated === null ? null : money(stated),
      extractedTotal: money(extracted),
      differenceMinor: stated === null ? 0 : extracted - stated,
      toleranceMinor: 0,
      explanation: null,
    },
  };
}

export function ledger(periodStr: string, sources: readonly LedgerSource[]): Ledger {
  return LedgerSchema.parse({
    schemaVersion: '1.2.0',
    period: period(periodStr),
    sources,
    coverageAnalysis: {
      sourcingMode: sources.some((s) => s.sourceType === 'CONSOLIDATED')
        ? 'CONSOLIDATED_SOURCED'
        : 'TRANSACTION_SOURCED',
      unionCoverage: [],
      gaps: [],
      pairFindings: [],
      status: 'PASS',
    },
  });
}

export function registry(
  entities: readonly { id: string; type: string; displayName: string; aliases?: string[] }[],
): EntityRegistry {
  return EntityRegistrySchema.parse({
    schemaVersion: '1.2.0',
    entities: entities.map((e) => ({
      id: e.id,
      type: e.type,
      displayName: e.displayName,
      aliases: e.aliases ?? [],
      mergedFrom: [],
      distinctFrom: [],
    })),
  });
}

/* ------------------------------------------------------------------------ */
/* A small, deterministic two-month world used across tests                  */
/* ------------------------------------------------------------------------ */

export function sampleRegistry(): EntityRegistry {
  return registry([
    { id: 'prj_northgate', type: 'PROJECT', displayName: 'Northgate' },
    { id: 'team_alpha', type: 'TEAM', displayName: 'Team Alpha', aliases: ['team alpha'] },
    { id: 'per_casey', type: 'PERSON', displayName: 'Casey' },
    { id: 'acct_test-account', type: 'ACCOUNT', displayName: 'Test Account' },
  ]);
}

export function sampleLedgers(): readonly Ledger[] {
  return [
    ledger('2026-07', [
      source({
        seed: 'jul-a',
        period: '2026-07',
        coverageStart: '2026-07-01',
        coverageEnd: '2026-07-15',
        campaigns: [
          {
            rawName: 'PH-FB-20260703-Messages-Team Alpha Northgate',
            spendMinor: 120_000,
            impressions: 150_000,
            dateStart: '2026-07-03',
            dateEnd: '2026-07-09',
          },
          {
            rawName: 'PH-IG-20260710-Leads-Casey Northgate',
            spendMinor: 80_000,
            impressions: 96_000,
            dateStart: '2026-07-10',
            dateEnd: '2026-07-14',
          },
        ],
      }),
    ]),
    ledger('2026-08', [
      source({
        seed: 'aug-a',
        period: '2026-08',
        coverageStart: '2026-08-01',
        coverageEnd: '2026-08-10',
        campaigns: [
          {
            rawName: 'PH-FB-20260803-Messages-Team Alpha Northgate',
            spendMinor: 200_000,
            impressions: 264_000,
            dateStart: '2026-08-03',
            dateEnd: '2026-08-09',
          },
        ],
      }),
      source({
        seed: 'aug-b',
        period: '2026-08',
        coverageStart: '2026-08-11',
        coverageEnd: '2026-08-20',
        campaigns: [
          {
            rawName: 'PH-IG-20260812-Leads-Casey Northgate',
            spendMinor: 55_000,
            impressions: 0,
            dateStart: '2026-08-12',
            dateEnd: '2026-08-18',
          },
        ],
      }),
    ]),
  ];
}
