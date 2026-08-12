import { describe, it, expect } from 'vitest';
import { combine, observed, weakest, type Classification } from '../../src/lib/schema/classification.js';

describe('fact vs inference is one-way (L18, INV-08)', () => {
  it('weakest picks the bottom of the lattice', () => {
    expect(weakest(['OBSERVED', 'INFERRED'])).toBe('INFERRED');
    expect(weakest(['CALCULATED', 'UNKNOWN'])).toBe('UNKNOWN');
    expect(weakest(['OBSERVED', 'OBSERVED'])).toBe('OBSERVED');
  });

  it('INFERRED input can never yield OBSERVED output', () => {
    const r = combine('OBSERVED', [{ value: 1, classification: 'INFERRED' }], 5);
    expect(r.classification).toBe('INFERRED');
  });

  it('a null input degrades to UNKNOWN', () => {
    const r = combine('CALCULATED', [{ value: null, classification: 'OBSERVED' }], 5);
    expect(r.classification).toBe('UNKNOWN');
    expect(r.value).toBeNull();
  });

  it('property: output is never stronger than the weakest input', () => {
    const all: Classification[] = ['OBSERVED', 'CALCULATED', 'INFERRED', 'UNKNOWN'];
    const rank = { OBSERVED: 3, CALCULATED: 2, INFERRED: 1, UNKNOWN: 0 } as const;
    for (const a of all) {
      for (const b of all) {
        const r = combine('OBSERVED', [
          { value: 1, classification: a },
          { value: 1, classification: b },
        ], 1);
        expect(rank[r.classification]).toBeLessThanOrEqual(Math.min(rank[a], rank[b]));
      }
    }
  });

  it('observed() with no derivation stays OBSERVED', () => {
    expect(observed(3).classification).toBe('OBSERVED');
  });
});
