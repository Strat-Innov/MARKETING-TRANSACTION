import { describe, it, expect } from 'vitest';
import {
  gateClaimRegistry,
  gateModuleBoundaries,
  gateNoDerivedTimestamps,
  gatePublicEnv,
  gateStageGraph,
} from '../../tools/gates.js';
import {
  checkClaimRegistry,
  CLAIM_TEMPLATES,
  type ClaimTemplate,
} from '../../src/lib/ai/claim-registry.js';
import { checkStageGraph, STAGES, type StageDeclaration } from '../../src/lib/rebuild/graph.js';

describe('build gates pass on the current tree', () => {
  for (const gate of [
    gateClaimRegistry,
    gateStageGraph,
    gateModuleBoundaries,
    gatePublicEnv,
    gateNoDerivedTimestamps,
  ]) {
    it(`${gate.name} has no failures`, () => {
      expect(gate().failures).toEqual([]);
    });
  }
});

describe('0.8 claim-slot contract rejects invalid states', () => {
  it('CAUSAL is not representable as a claim type', () => {
    // Compile-time: `claimType: 'CAUSAL'` is a type error. Runtime backstop:
    const bad = [
      { ...CLAIM_TEMPLATES[0]!, templateId: 'BAD_CAUSAL', claimType: 'CAUSAL' },
    ] as unknown as ClaimTemplate[];
    const v = checkClaimRegistry(bad);
    expect(v.some((x) => x.rule === 'KNOWN_CLAIM_TYPE')).toBe(true);
  });

  it('rejects an unrestricted prose slot — the `reason: string` case', () => {
    const bad = [
      {
        templateId: 'BAD_FREE_TEXT',
        claimType: 'CALCULATION',
        minTier: 1,
        slots: { reason: { kind: 'string' } },
        requiredEvidence: [],
        render: (r: Record<string, string>) => `because ${r['reason']}`,
      },
    ] as unknown as ClaimTemplate[];
    const v = checkClaimRegistry(bad);
    expect(v.some((x) => x.rule === 'CLOSED_SLOT_KIND')).toBe(true);
  });

  it('rejects interpretationProse outside the allowlist', () => {
    const bad = [
      {
        templateId: 'SNEAKY_PROSE',
        claimType: 'PATTERN',
        minTier: 3,
        slots: { prose: { kind: 'interpretationProse' } },
        requiredEvidence: [],
        render: (r: Record<string, string>) => r['prose'] ?? '',
      },
    ] as unknown as ClaimTemplate[];
    const v = checkClaimRegistry(bad, ['STRATEGIC_INTERPRETATION']);
    expect(v.some((x) => x.rule === 'PROSE_ALLOWLIST')).toBe(true);
  });

  it('rejects interpretationProse below tier 3', () => {
    const bad = [
      {
        templateId: 'STRATEGIC_INTERPRETATION',
        claimType: 'PATTERN',
        minTier: 1,
        slots: { prose: { kind: 'interpretationProse' } },
        requiredEvidence: [],
        render: (r: Record<string, string>) => r['prose'] ?? '',
      },
    ] as unknown as ClaimTemplate[];
    const v = checkClaimRegistry(bad, ['STRATEGIC_INTERPRETATION']);
    expect(v.some((x) => x.rule === 'PROSE_TIER3_ONLY')).toBe(true);
  });

  it('rejects an ATTRIBUTION template without arithmetic decomposition', () => {
    const bad = [
      {
        templateId: 'BAD_ATTRIBUTION',
        claimType: 'ATTRIBUTION',
        minTier: 1,
        slots: { entity: { kind: 'entityRef', types: ['PROJECT'] } },
        requiredEvidence: ['ENTITY_EXISTS'],
        render: (r: Record<string, string>) => `${r['entity']}`,
      },
    ] as unknown as ClaimTemplate[];
    const v = checkClaimRegistry(bad);
    expect(v.some((x) => x.rule === 'ATTRIBUTION_REQUIRES_DECOMPOSITION')).toBe(true);
  });

  it('rejects an empty enum slot (a free string in disguise)', () => {
    const bad = [
      {
        templateId: 'BAD_ENUM',
        claimType: 'CALCULATION',
        minTier: 1,
        slots: { pick: { kind: 'enumValue', values: [] } },
        requiredEvidence: [],
        render: (r: Record<string, string>) => `${r['pick']}`,
      },
    ] as unknown as ClaimTemplate[];
    const v = checkClaimRegistry(bad);
    expect(v.some((x) => x.rule === 'ENUM_NON_EMPTY')).toBe(true);
  });
});

describe('0.9 stage dependency lint rejects forward reads', () => {
  it('rejects a stage reading an artifact produced at a later order (C-9)', () => {
    const bad: StageDeclaration[] = [
      {
        id: 'fold-month',
        order: 1,
        reads: ['LEDGER', 'REGISTRY', 'ANOMALIES'], // history-dependent at stage 3
        writes: ['SNAPSHOT'],
        description: 'the C-9 mistake',
      },
      {
        id: 'derive-anomalies',
        order: 3,
        reads: ['CONSOLIDATED'],
        writes: ['ANOMALIES'],
        description: '',
      },
      {
        id: 'consolidate-year',
        order: 2,
        reads: ['SNAPSHOT'],
        writes: ['CONSOLIDATED'],
        description: '',
      },
    ];
    const v = checkStageGraph(bad);
    expect(v.some((x) => x.rule === 'NO_FORWARD_DEPENDENCY')).toBe(true);
  });

  it('rejects a same-order read', () => {
    const bad: StageDeclaration[] = [
      { id: 'a', order: 3, reads: ['PATTERNS'], writes: ['ASSOCIATIONS'], description: '' },
      { id: 'b', order: 3, reads: ['CONSOLIDATED'], writes: ['PATTERNS'], description: '' },
      { id: 'c', order: 2, reads: ['SNAPSHOT'], writes: ['CONSOLIDATED'], description: '' },
      { id: 'd', order: 1, reads: ['LEDGER'], writes: ['SNAPSHOT'], description: '' },
    ];
    expect(checkStageGraph(bad).some((x) => x.rule === 'NO_FORWARD_DEPENDENCY')).toBe(true);
  });

  it('rejects two writers for one artifact', () => {
    const bad: StageDeclaration[] = [
      { id: 'a', order: 1, reads: ['LEDGER'], writes: ['SNAPSHOT'], description: '' },
      { id: 'b', order: 1, reads: ['LEDGER'], writes: ['SNAPSHOT'], description: '' },
    ];
    expect(checkStageGraph(bad).some((x) => x.rule === 'SINGLE_WRITER')).toBe(true);
  });

  it('the real graph is acyclic and well-formed', () => {
    expect(checkStageGraph(STAGES)).toEqual([]);
  });
});
