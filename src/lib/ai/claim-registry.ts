import { z } from 'zod';

/**
 * AI CLAIM CONTRACT (C-7, C-7a).
 *
 * The model does NOT write sentences. It emits { templateId, slots }; the
 * renderer produces prose deterministically. This makes fabrication
 * structurally impossible rather than filtered.
 *
 * Two structural guarantees live in this file:
 *
 *   1. `CAUSAL` is ABSENT from ClaimType. It is not forbidden by a check that
 *      could be weakened — it is unrepresentable. Adding it requires editing
 *      the union, which is a reviewed change.
 *
 *   2. There is NO general string slot. Every slot resolves to an entity
 *      reference, an analytics path, a period, or a closed enum. The single
 *      `interpretationProse` kind is Tier-3-only and template-allowlisted
 *      (residual risk R-1, deliberately bounded).
 *
 * Validated at build time by tools/check-claim-registry.ts. A developer adding
 * `reason: string` to a template breaks the build rather than shipping a
 * hallucination path.
 */

/* ------------------------------------------------------------------------ */
/* Claim types — CAUSAL deliberately absent                                  */
/* ------------------------------------------------------------------------ */

export const CLAIM_TYPES = [
  'OBSERVATION',
  'CALCULATION',
  'ASSOCIATION',
  'ATTRIBUTION',
  'COMPARISON',
  'PATTERN',
] as const;

export type ClaimType = (typeof CLAIM_TYPES)[number];
export const ClaimTypeSchema = z.enum(CLAIM_TYPES);

/** Minimum evidence tier. Gated by available history, enforced by the validator. */
export type Tier = 1 | 2 | 3;

/* ------------------------------------------------------------------------ */
/* Slot kinds — closed set, no general string                                */
/* ------------------------------------------------------------------------ */

export type SlotKind =
  | { readonly kind: 'entityRef'; readonly types: readonly string[] }
  | { readonly kind: 'entityRefList'; readonly types: readonly string[]; readonly min: number; readonly max: number }
  | { readonly kind: 'campaignRefList'; readonly min: number; readonly max: number }
  | { readonly kind: 'metricPath'; readonly unit: 'money' | 'ratio' | 'count' | 'index' }
  | { readonly kind: 'periodRef' }
  | { readonly kind: 'enumValue'; readonly values: readonly string[] }
  /** ⚠ Tier-3 only, allowlisted. The single bounded escape hatch (R-1). */
  | { readonly kind: 'interpretationProse' };

export const SLOT_KIND_NAMES = [
  'entityRef',
  'entityRefList',
  'campaignRefList',
  'metricPath',
  'periodRef',
  'enumValue',
  'interpretationProse',
] as const;

export type EvidenceCheck =
  | 'VALUE_MATCHES_PATH'
  | 'ENTITY_EXISTS'
  | 'ARITHMETIC_DECOMPOSITION'
  | 'BOTH_PERIODS_RESOLVE'
  | 'PERSISTENCE_THRESHOLD';

export interface ClaimTemplate {
  readonly templateId: string;
  readonly claimType: ClaimType;
  readonly minTier: Tier;
  readonly slots: Readonly<Record<string, SlotKind>>;
  readonly requiredEvidence: readonly EvidenceCheck[];
  /** Deterministic. Must only substitute values present in `resolved`. */
  readonly render: (resolved: Readonly<Record<string, string>>) => string;
}

/**
 * Templates permitted to use `interpretationProse`. Any template using that
 * slot kind and absent from this list fails the build gate.
 */
export const INTERPRETATION_ALLOWLIST: readonly string[] = [
  'STRATEGIC_INTERPRETATION',
] as const;

/* ------------------------------------------------------------------------ */
/* Template registry                                                         */
/* ------------------------------------------------------------------------ */

export const CLAIM_TEMPLATES: readonly ClaimTemplate[] = [
  {
    templateId: 'PERIOD_TOTAL_SPEND',
    claimType: 'OBSERVATION',
    minTier: 1,
    slots: {
      period: { kind: 'periodRef' },
      total: { kind: 'metricPath', unit: 'money' },
    },
    requiredEvidence: ['VALUE_MATCHES_PATH'],
    render: (r) => `Total spend for ${r['period']} was ${r['total']}.`,
  },
  {
    templateId: 'ENTITY_SPEND_SHARE',
    claimType: 'CALCULATION',
    minTier: 1,
    slots: {
      entity: { kind: 'entityRef', types: ['PROJECT', 'TEAM', 'PERSON'] },
      share: { kind: 'metricPath', unit: 'ratio' },
      spend: { kind: 'metricPath', unit: 'money' },
    },
    requiredEvidence: ['VALUE_MATCHES_PATH', 'ENTITY_EXISTS'],
    render: (r) => `${r['entity']} accounted for ${r['share']} of spend (${r['spend']}).`,
  },
  {
    templateId: 'SPEND_DELTA_ATTRIBUTED_TO_CAMPAIGNS',
    claimType: 'ATTRIBUTION',
    minTier: 1,
    slots: {
      entity: { kind: 'entityRef', types: ['PROJECT', 'TEAM'] },
      deltaRel: { kind: 'metricPath', unit: 'ratio' },
      campaigns: { kind: 'campaignRefList', min: 1, max: 5 },
      sharePct: { kind: 'metricPath', unit: 'ratio' },
    },
    requiredEvidence: ['VALUE_MATCHES_PATH', 'ENTITY_EXISTS', 'ARITHMETIC_DECOMPOSITION'],
    render: (r) =>
      `${r['entity']} spend moved ${r['deltaRel']} month-over-month; ${r['campaigns']} account for ${r['sharePct']} of that change.`,
  },
  {
    templateId: 'ASSOCIATION_OBSERVED',
    claimType: 'ASSOCIATION',
    minTier: 1,
    slots: {
      subject: { kind: 'entityRef', types: ['TEAM', 'PERSON'] },
      object: { kind: 'entityRef', types: ['PROJECT'] },
      confidence: { kind: 'enumValue', values: ['INSUFFICIENT', 'LOW', 'MEDIUM', 'HIGH'] },
      monthsObserved: { kind: 'metricPath', unit: 'count' },
    },
    requiredEvidence: ['ENTITY_EXISTS', 'VALUE_MATCHES_PATH'],
    render: (r) =>
      `${r['subject']} has been observed alongside ${r['object']} in ${r['monthsObserved']} reporting periods (confidence ${r['confidence']}, inferred — not a statement of ownership).`,
  },
  {
    templateId: 'METRIC_PERIOD_COMPARISON',
    claimType: 'COMPARISON',
    minTier: 2,
    slots: {
      metric: { kind: 'enumValue', values: ['spend', 'impressions', 'cpm'] },
      current: { kind: 'periodRef' },
      previous: { kind: 'periodRef' },
      deltaRel: { kind: 'metricPath', unit: 'ratio' },
    },
    requiredEvidence: ['VALUE_MATCHES_PATH', 'BOTH_PERIODS_RESOLVE'],
    render: (r) =>
      `${r['metric']} moved ${r['deltaRel']} from ${r['previous']} to ${r['current']}.`,
  },
  {
    templateId: 'RECURRING_PATTERN',
    claimType: 'PATTERN',
    minTier: 3,
    slots: {
      subject: { kind: 'entityRef', types: ['TEAM', 'PERSON', 'PROJECT'] },
      monthsObserved: { kind: 'metricPath', unit: 'count' },
    },
    requiredEvidence: ['ENTITY_EXISTS', 'PERSISTENCE_THRESHOLD'],
    render: (r) =>
      `${r['subject']} has recurred in ${r['monthsObserved']} of the observed periods.`,
  },
  {
    templateId: 'STRATEGIC_INTERPRETATION',
    claimType: 'PATTERN',
    minTier: 3,
    slots: {
      prose: { kind: 'interpretationProse' },
    },
    requiredEvidence: [],
    render: (r) => r['prose'] ?? '',
  },
];

export function templateById(id: string): ClaimTemplate | undefined {
  return CLAIM_TEMPLATES.find((t) => t.templateId === id);
}

/* ------------------------------------------------------------------------ */
/* Emitted claim shape                                                       */
/* ------------------------------------------------------------------------ */

/**
 * What the model is permitted to emit. Note there is no free `text` field —
 * prose is produced by the renderer, not the model.
 */
export const EmittedClaimSchema = z.object({
  templateId: z.string().min(1),
  slots: z.record(
    z.string(),
    z.union([z.string(), z.array(z.string())]),
  ),
});
export type EmittedClaim = z.infer<typeof EmittedClaimSchema>;

/* ------------------------------------------------------------------------ */
/* Build-time gate (0.8)                                                     */
/* ------------------------------------------------------------------------ */

export interface RegistryViolation {
  readonly templateId: string;
  readonly slot: string | null;
  readonly rule: string;
  readonly detail: string;
}

/**
 * Validates the registry itself. Run by tools/check-claim-registry.ts and by
 * the gate test — a violation fails the build.
 */
export function checkClaimRegistry(
  templates: readonly ClaimTemplate[] = CLAIM_TEMPLATES,
  allowlist: readonly string[] = INTERPRETATION_ALLOWLIST,
): RegistryViolation[] {
  const violations: RegistryViolation[] = [];
  const seen = new Set<string>();

  for (const t of templates) {
    if (seen.has(t.templateId)) {
      violations.push({
        templateId: t.templateId,
        slot: null,
        rule: 'UNIQUE_TEMPLATE_ID',
        detail: 'duplicate templateId',
      });
    }
    seen.add(t.templateId);

    if (!(CLAIM_TYPES as readonly string[]).includes(t.claimType)) {
      violations.push({
        templateId: t.templateId,
        slot: null,
        rule: 'KNOWN_CLAIM_TYPE',
        detail: `unknown claimType "${t.claimType}" (CAUSAL is deliberately absent)`,
      });
    }

    if (Object.keys(t.slots).length === 0 && t.claimType !== 'OBSERVATION') {
      violations.push({
        templateId: t.templateId,
        slot: null,
        rule: 'SLOTS_REQUIRED',
        detail: 'template has no slots',
      });
    }

    for (const [slotName, slot] of Object.entries(t.slots)) {
      if (!(SLOT_KIND_NAMES as readonly string[]).includes(slot.kind)) {
        violations.push({
          templateId: t.templateId,
          slot: slotName,
          rule: 'CLOSED_SLOT_KIND',
          detail: `slot kind "${slot.kind}" is not in the closed set — free-text slots are forbidden`,
        });
        continue;
      }

      if (slot.kind === 'interpretationProse') {
        if (!allowlist.includes(t.templateId)) {
          violations.push({
            templateId: t.templateId,
            slot: slotName,
            rule: 'PROSE_ALLOWLIST',
            detail: 'interpretationProse used by a template not in INTERPRETATION_ALLOWLIST',
          });
        }
        if (t.minTier !== 3) {
          violations.push({
            templateId: t.templateId,
            slot: slotName,
            rule: 'PROSE_TIER3_ONLY',
            detail: `interpretationProse requires minTier 3, found ${t.minTier}`,
          });
        }
      }

      if (slot.kind === 'enumValue' && slot.values.length === 0) {
        violations.push({
          templateId: t.templateId,
          slot: slotName,
          rule: 'ENUM_NON_EMPTY',
          detail: 'enumValue slot has no permitted values — equivalent to a free string',
        });
      }

      if (
        (slot.kind === 'entityRefList' || slot.kind === 'campaignRefList') &&
        (slot.min < 0 || slot.max < slot.min)
      ) {
        violations.push({
          templateId: t.templateId,
          slot: slotName,
          rule: 'LIST_BOUNDS',
          detail: `invalid bounds min=${slot.min} max=${slot.max}`,
        });
      }
    }

    if (
      t.claimType === 'ATTRIBUTION' &&
      !t.requiredEvidence.includes('ARITHMETIC_DECOMPOSITION')
    ) {
      violations.push({
        templateId: t.templateId,
        slot: null,
        rule: 'ATTRIBUTION_REQUIRES_DECOMPOSITION',
        detail: 'ATTRIBUTION templates must require ARITHMETIC_DECOMPOSITION',
      });
    }

    if (t.claimType === 'COMPARISON' && t.minTier < 2) {
      violations.push({
        templateId: t.templateId,
        slot: null,
        rule: 'COMPARISON_TIER',
        detail: `COMPARISON requires minTier >= 2, found ${t.minTier}`,
      });
    }

    if (t.claimType === 'PATTERN' && t.minTier < 3) {
      violations.push({
        templateId: t.templateId,
        slot: null,
        rule: 'PATTERN_TIER',
        detail: `PATTERN requires minTier >= 3, found ${t.minTier}`,
      });
    }

    // The renderer may only substitute declared slots.
    const probe: Record<string, string> = {};
    for (const name of Object.keys(t.slots)) probe[name] = ` ${name} `;
    let rendered: string;
    try {
      rendered = t.render(probe);
    } catch (err) {
      violations.push({
        templateId: t.templateId,
        slot: null,
        rule: 'RENDER_TOTAL',
        detail: `render threw: ${(err as Error).message}`,
      });
      continue;
    }
    for (const name of Object.keys(t.slots)) {
      if (!rendered.includes(` ${name} `)) {
        violations.push({
          templateId: t.templateId,
          slot: name,
          rule: 'RENDER_USES_SLOT',
          detail: 'declared slot is never substituted by render()',
        });
      }
    }
  }

  return violations;
}
