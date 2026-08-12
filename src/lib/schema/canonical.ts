/**
 * Deterministic serialization (M-1).
 *
 * Every write to the data repository goes through canonicalJson. Two rebuilds
 * of identical logical data must produce identical bytes, or the F12 gate is
 * meaningless.
 *
 * Rules enforced here:
 *   - object keys sorted lexicographically (stable across engines)
 *   - 2-space indent, trailing newline
 *   - no NaN / Infinity / undefined / functions / symbols
 *   - no Date objects — timestamps are strings in canonical artifacts only
 *   - arrays preserved in the order the writer supplied (writers must pre-sort)
 */

export class NonCanonicalValueError extends Error {
  constructor(reason: string, path: string) {
    super(`non-canonical value at ${path || '<root>'}: ${reason}`);
    this.name = 'NonCanonicalValueError';
  }
}

type JsonValue = null | boolean | number | string | JsonValue[] | { [k: string]: JsonValue };

function normalize(value: unknown, path: string): JsonValue {
  if (value === null) return null;

  const t = typeof value;

  if (t === 'number') {
    const n = value as number;
    if (!Number.isFinite(n)) throw new NonCanonicalValueError(`non-finite number (${n})`, path);
    // -0 serializes as "0" but compares equal; normalize so bytes are stable.
    return Object.is(n, -0) ? 0 : n;
  }

  if (t === 'string' || t === 'boolean') return value as string | boolean;

  if (t === 'undefined') {
    throw new NonCanonicalValueError(
      'undefined — use null so the key is always present',
      path,
    );
  }

  if (t === 'function' || t === 'symbol' || t === 'bigint') {
    throw new NonCanonicalValueError(`unsupported type ${t}`, path);
  }

  if (value instanceof Date) {
    throw new NonCanonicalValueError(
      'Date object — canonical artifacts store ISO strings, and derived artifacts store no timestamps at all (C-4)',
      path,
    );
  }

  if (Array.isArray(value)) {
    return value.map((item, i) => normalize(item, `${path}[${i}]`));
  }

  if (t === 'object') {
    const input = value as Record<string, unknown>;
    const out: Record<string, JsonValue> = {};
    for (const key of Object.keys(input).sort()) {
      const v = input[key];
      if (v === undefined) {
        throw new NonCanonicalValueError(
          `undefined at key "${key}" — use null so the key is always present`,
          path,
        );
      }
      out[key] = normalize(v, path ? `${path}.${key}` : key);
    }
    return out;
  }

  throw new NonCanonicalValueError(`unserializable value`, path);
}

/** Canonical JSON text. Deterministic for any two structurally equal inputs. */
export function canonicalJson(value: unknown): string {
  return `${JSON.stringify(normalize(value, ''), null, 2)}\n`;
}

/** Canonical form without trailing newline — for hashing (cache keys, fingerprints). */
export function canonicalCompact(value: unknown): string {
  return JSON.stringify(normalize(value, ''));
}

/**
 * Stable comparator for sorting arrays before serialization. Writers must sort
 * their arrays; canonicalJson deliberately does NOT reorder arrays, because
 * array order is often semantically meaningful (e.g. occurrenceIndex).
 */
export function byKey<T>(key: (item: T) => string): (a: T, b: T) => number {
  return (a, b) => {
    const ka = key(a);
    const kb = key(b);
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  };
}
