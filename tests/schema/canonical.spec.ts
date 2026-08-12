import { describe, it, expect } from 'vitest';
import { canonicalJson, canonicalCompact, NonCanonicalValueError } from '../../src/lib/schema/canonical.js';

describe('deterministic serialization (M-1)', () => {
  it('key order does not affect output', () => {
    expect(canonicalJson({ b: 1, a: 2 })).toBe(canonicalJson({ a: 2, b: 1 }));
  });

  it('nested key order does not affect output', () => {
    const x = { outer: { z: 1, a: { q: 2, b: 3 } } };
    const y = { outer: { a: { b: 3, q: 2 }, z: 1 } };
    expect(canonicalJson(x)).toBe(canonicalJson(y));
  });

  it('round-trips: canonical(parse(canonical(x))) === canonical(x)', () => {
    const value = { b: [3, 1, 2], a: { z: null, y: 'x' } };
    const once = canonicalJson(value);
    expect(canonicalJson(JSON.parse(once))).toBe(once);
  });

  it('preserves array order (occurrenceIndex is semantic)', () => {
    expect(canonicalJson([3, 1, 2])).not.toBe(canonicalJson([1, 2, 3]));
  });

  it('rejects undefined — keys must always be present', () => {
    expect(() => canonicalJson({ a: undefined })).toThrow(NonCanonicalValueError);
  });

  it('rejects non-finite numbers', () => {
    expect(() => canonicalJson({ a: NaN })).toThrow(NonCanonicalValueError);
    expect(() => canonicalJson({ a: Infinity })).toThrow(NonCanonicalValueError);
  });

  it('rejects Date objects (C-4)', () => {
    expect(() => canonicalJson({ at: new Date() })).toThrow(NonCanonicalValueError);
  });

  it('normalizes -0 so bytes are stable', () => {
    expect(canonicalCompact({ a: -0 })).toBe(canonicalCompact({ a: 0 }));
  });

  it('ends with a trailing newline', () => {
    expect(canonicalJson({ a: 1 }).endsWith('\n')).toBe(true);
  });
});
