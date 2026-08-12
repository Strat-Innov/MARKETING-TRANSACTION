import { z } from 'zod';
import { EntityIdSchema, EntityTypeSchema, TimestampSchema } from './primitives.js';

/**
 * ENTITY REGISTRY — canonical (L9, D-2a).
 *
 * Identity truth. Curated by humans, including NEGATIVE decisions.
 *
 * firstObserved / lastObserved are deliberately NOT stored — they are derived
 * from ledgers, so a merge cannot leave them stale (L19).
 */

/** A human decision that two entities are genuinely distinct (D-2a). */
export const DistinctFromSchema = z.object({
  entityId: EntityIdSchema,
  decidedBy: z.string().email(),
  decidedAt: TimestampSchema,
});
export type DistinctFrom = z.infer<typeof DistinctFromSchema>;

export const EntitySchema = z.object({
  id: EntityIdSchema,
  type: EntityTypeSchema,
  displayName: z.string().min(1),
  /** Observed surface forms. Appended automatically on exact/normalized match. */
  aliases: z.array(z.string()),
  /** Entities absorbed by a confirmed merge. */
  mergedFrom: z.array(EntityIdSchema),
  /**
   * Rejected merge suggestions. Without these the resolution queue never
   * drains — every rebuild re-raises the same settled question (D-2a).
   */
  distinctFrom: z.array(DistinctFromSchema),
});
export type Entity = z.infer<typeof EntitySchema>;

export const EntityRegistrySchema = z.object({
  schemaVersion: z.literal('1.2.0'),
  entities: z.array(EntitySchema),
});
export type EntityRegistry = z.infer<typeof EntityRegistrySchema>;

/* ------------------------------------------------------------------------ */
/* Resolution                                                                */
/* ------------------------------------------------------------------------ */

export const ResolutionOutcomeSchema = z.enum([
  'CONFIRMED',
  'UNKNOWN',
  'AMBIGUOUS',
]);
export type ResolutionOutcome = z.infer<typeof ResolutionOutcomeSchema>;

export interface ResolutionResult {
  readonly outcome: ResolutionOutcome;
  readonly entityId: Entity['id'] | null;
  /** Populated when AMBIGUOUS — surfaced to the resolution queue, never auto-picked. */
  readonly candidates: readonly Entity['id'][];
}

function normalizeAlias(token: string): string {
  return token
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

/**
 * Resolve a raw token to a canonical entity.
 *
 * Exact alias → normalized alias → AMBIGUOUS/UNKNOWN. Fuzzy matching is NOT
 * performed here: a fuzzy candidate is a suggestion for the resolution queue,
 * and per L9 it may never be applied automatically in either direction.
 *
 * An unresolved token yields UNKNOWN and does NOT block the import (D-2) —
 * attribution uncertainty must not delay a financially valid month.
 */
export function resolveEntity(
  registry: EntityRegistry,
  type: Entity['type'],
  rawToken: string,
): ResolutionResult {
  const candidates = registry.entities.filter((e) => e.type === type);

  const exact = candidates.filter((e) => e.aliases.includes(rawToken));
  if (exact.length === 1) {
    return { outcome: 'CONFIRMED', entityId: exact[0]!.id, candidates: [] };
  }
  if (exact.length > 1) {
    return {
      outcome: 'AMBIGUOUS',
      entityId: null,
      candidates: exact.map((e) => e.id).sort(),
    };
  }

  const norm = normalizeAlias(rawToken);
  const normMatches = candidates.filter(
    (e) =>
      normalizeAlias(e.displayName) === norm ||
      e.aliases.some((a) => normalizeAlias(a) === norm),
  );
  if (normMatches.length === 1) {
    return { outcome: 'CONFIRMED', entityId: normMatches[0]!.id, candidates: [] };
  }
  if (normMatches.length > 1) {
    return {
      outcome: 'AMBIGUOUS',
      entityId: null,
      candidates: normMatches.map((e) => e.id).sort(),
    };
  }

  return { outcome: 'UNKNOWN', entityId: null, candidates: [] };
}

/** True when a merge between these two has been explicitly rejected (D-2a). */
export function isMarkedDistinct(
  registry: EntityRegistry,
  a: Entity['id'],
  b: Entity['id'],
): boolean {
  return registry.entities.some(
    (e) =>
      (e.id === a && e.distinctFrom.some((d) => d.entityId === b)) ||
      (e.id === b && e.distinctFrom.some((d) => d.entityId === a)),
  );
}
