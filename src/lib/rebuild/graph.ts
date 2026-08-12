/**
 * STAGE DEPENDENCY GRAPH (C-9, 0.9).
 *
 * Stages declare what they read and write. A stage may never read an artifact
 * produced by a stage of equal or later order.
 *
 * This exists because C-9 was invisible in the schema and only appeared when
 * the pipeline was walked in execution order — and its failure mode is EMPTY
 * OUTPUT, not an error. Without this lint, the next metric that needs history
 * reintroduces it silently.
 */

export type ArtifactKind =
  | 'LEDGER'
  | 'REGISTRY'
  | 'SNAPSHOT'
  | 'CONSOLIDATED'
  | 'ASSOCIATIONS'
  | 'PATTERNS'
  | 'NAMING_PATTERNS'
  | 'ANOMALIES'
  | 'MARKDOWN';

/** Canonical inputs have no producer — treated as order 0. */
export const CANONICAL_ARTIFACTS: readonly ArtifactKind[] = ['LEDGER', 'REGISTRY'];

/**
 * NOTE — corrected during Stage 0 by this file's own lint.
 *
 * ARCHITECTURE-v1.2 §Rebuild scope placed derive-associations, derive-patterns
 * and derive-anomalies all at order 3, while the latter two READ ASSOCIATIONS.
 * That is a same-order read: the C-9 class of defect, in the very spec that
 * introduced the rule. Associations now occupy their own tier so the ordering
 * is total and unambiguous.
 */
export type StageOrder = 1 | 2 | 3 | 4 | 5;

export interface StageDeclaration {
  readonly id: string;
  readonly order: StageOrder;
  readonly reads: readonly ArtifactKind[];
  readonly writes: readonly ArtifactKind[];
  readonly description: string;
}

export const STAGES: readonly StageDeclaration[] = [
  {
    id: 'fold-month',
    order: 1,
    reads: ['LEDGER', 'REGISTRY'],
    writes: ['SNAPSHOT'],
    description:
      'Period-local facts only: resolve entities, compute CPM, roll up, apply period-local anomaly rules.',
  },
  {
    id: 'consolidate-year',
    order: 2,
    reads: ['SNAPSHOT'],
    writes: ['CONSOLIDATED'],
    description: 'Fold a year of snapshots into the annual dataset.',
  },
  {
    id: 'derive-associations',
    order: 3,
    reads: ['CONSOLIDATED'],
    writes: ['ASSOCIATIONS'],
    description: 'Deterministic association scoring across ALL consolidated years.',
  },
  {
    id: 'derive-patterns',
    order: 4,
    reads: ['CONSOLIDATED', 'ASSOCIATIONS'],
    writes: ['PATTERNS', 'NAMING_PATTERNS'],
    description: 'Observational pattern statistics. Never an input to parsing (C-3).',
  },
  {
    id: 'derive-anomalies',
    order: 4,
    reads: ['CONSOLIDATED', 'ASSOCIATIONS'],
    writes: ['ANOMALIES'],
    description:
      'History-dependent anomalies only — CPM outlier, spend spike, degradation, new/dormant association (C-9).',
  },
  {
    id: 'render-markdown',
    order: 5,
    reads: ['SNAPSHOT', 'ANOMALIES', 'ASSOCIATIONS'],
    writes: ['MARKDOWN'],
    description: 'Human-readable rendering. Byte-idempotent from its inputs.',
  },
];

export interface StageViolation {
  readonly stageId: string;
  readonly artifact: ArtifactKind;
  readonly producerId: string;
  readonly rule: string;
  readonly detail: string;
}

/**
 * The lint. Rejects:
 *   - a stage reading an artifact produced at equal or later order
 *   - a stage reading an artifact nothing produces and which is not canonical
 *   - two stages writing the same artifact
 */
export function checkStageGraph(
  stages: readonly StageDeclaration[] = STAGES,
): StageViolation[] {
  const violations: StageViolation[] = [];

  const writers = new Map<ArtifactKind, StageDeclaration[]>();
  for (const s of stages) {
    for (const w of s.writes) {
      const list = writers.get(w) ?? [];
      list.push(s);
      writers.set(w, list);
    }
  }

  for (const [artifact, list] of writers) {
    if (list.length > 1) {
      violations.push({
        stageId: list.map((s) => s.id).join(','),
        artifact,
        producerId: '',
        rule: 'SINGLE_WRITER',
        detail: `${artifact} is written by ${list.length} stages`,
      });
    }
  }

  for (const stage of stages) {
    for (const artifact of stage.reads) {
      if (CANONICAL_ARTIFACTS.includes(artifact)) continue;

      const producers = writers.get(artifact) ?? [];
      if (producers.length === 0) {
        violations.push({
          stageId: stage.id,
          artifact,
          producerId: '',
          rule: 'HAS_PRODUCER',
          detail: `${artifact} is read but never produced, and is not canonical`,
        });
        continue;
      }

      for (const producer of producers) {
        if (producer.order >= stage.order) {
          violations.push({
            stageId: stage.id,
            artifact,
            producerId: producer.id,
            rule: 'NO_FORWARD_DEPENDENCY',
            detail: `${stage.id} (order ${stage.order}) reads ${artifact} produced by ${producer.id} (order ${producer.order})`,
          });
        }
      }
    }
  }

  return violations;
}

/** Execution order for REBUILD_ALL. Stable: by order, then by id. */
export function executionOrder(
  stages: readonly StageDeclaration[] = STAGES,
): readonly StageDeclaration[] {
  return [...stages].sort((a, b) =>
    a.order !== b.order ? a.order - b.order : a.id < b.id ? -1 : 1,
  );
}
