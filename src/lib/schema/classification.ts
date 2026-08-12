import { z } from 'zod';

/**
 * Fact vs inference (L18).
 *
 * The ordering is a lattice: a combined value can never be stronger than its
 * weakest input. `combine` is the only sanctioned way to produce a Classified
 * value from other Classified values, and it takes the minimum — so an
 * INFERRED input can never yield an OBSERVED output.
 */

export const ClassificationSchema = z.enum([
  'OBSERVED',
  'CALCULATED',
  'INFERRED',
  'UNKNOWN',
]);
export type Classification = z.infer<typeof ClassificationSchema>;

/** Higher is stronger. UNKNOWN is the bottom of the lattice. */
const RANK: Record<Classification, number> = {
  OBSERVED: 3,
  CALCULATED: 2,
  INFERRED: 1,
  UNKNOWN: 0,
};

export function rankOf(c: Classification): number {
  return RANK[c];
}

export function weakest(classifications: readonly Classification[]): Classification {
  let current: Classification = 'OBSERVED';
  for (const c of classifications) {
    if (RANK[c] < RANK[current]) current = c;
  }
  return current;
}

export interface Classified<T> {
  readonly value: T | null;
  readonly classification: Classification;
}

export function classifiedSchema<T extends z.ZodTypeAny>(inner: T) {
  return z.object({
    value: inner.nullable(),
    classification: ClassificationSchema,
  });
}

export function observed<T>(value: T): Classified<T> {
  return { value, classification: 'OBSERVED' };
}

export function unknown<T>(): Classified<T> {
  return { value: null, classification: 'UNKNOWN' };
}

/**
 * Derive a value from other classified values.
 *
 * The result's classification is min(inputs) capped by the caller's intent —
 * a CALCULATED derivation from OBSERVED inputs is CALCULATED, but the same
 * derivation from an INFERRED input is INFERRED. Producing something stronger
 * is impossible through this function.
 */
export function combine<T>(
  intent: Exclude<Classification, 'UNKNOWN'>,
  inputs: readonly Classified<unknown>[],
  value: T | null,
): Classified<T> {
  if (value === null) return { value: null, classification: 'UNKNOWN' };
  if (inputs.length === 0) return { value, classification: intent };

  const inputFloor = weakest(inputs.map((i) => i.classification));
  const resolved: Classification =
    RANK[inputFloor] < RANK[intent] ? inputFloor : intent;

  // A null anywhere upstream degrades the result to UNKNOWN.
  if (inputs.some((i) => i.value === null)) {
    return { value: null, classification: 'UNKNOWN' };
  }

  return { value, classification: resolved };
}
