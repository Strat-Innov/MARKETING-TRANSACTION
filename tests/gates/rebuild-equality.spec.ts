import { describe, it, expect } from 'vitest';
import { MockDataRepository } from '../../src/lib/data/mock.js';
import { buildDerivedState, projectDerivedState } from '../../src/lib/rebuild/engine.js';
import { canonicalJson } from '../../src/lib/schema/canonical.js';
import { CURRENT_VERSIONS } from '../../src/lib/schema/versions.js';
import { registry, sampleLedgers, sampleRegistry } from '../fixtures/builders.js';

/**
 * F12 — REBUILD EQUALITY CI GATE.
 *
 * Implemented BEFORE the rebuild engine is complete, deliberately: a gate
 * written afterwards gets written to match whatever the implementation happens
 * to do.
 *
 * Guarantee asserted (L19):
 *     same ledgers + same registry + same versions  =>  identical bytes
 *
 * NOT asserted: that a rebuild equals a historical commit. A registry change
 * legitimately changes interpretation — that is expected, not corruption.
 */
describe('F12 rebuild equality', () => {
  const input = () => ({
    ledgers: sampleLedgers(),
    registry: sampleRegistry(),
    versions: CURRENT_VERSIONS,
  });

  it('two independent rebuilds produce byte-identical output', () => {
    const a = canonicalJson(projectDerivedState(buildDerivedState(input())));
    const b = canonicalJson(projectDerivedState(buildDerivedState(input())));
    expect(a).toBe(b);
  });

  it('is independent of ledger input order', () => {
    const forward = input();
    const reversed = { ...input(), ledgers: [...forward.ledgers].reverse() };
    expect(canonicalJson(projectDerivedState(buildDerivedState(forward)))).toBe(
      canonicalJson(projectDerivedState(buildDerivedState(reversed))),
    );
  });

  it('derived state is fully reconstructible from ledgers + registry alone', async () => {
    const repo = new MockDataRepository({
      ledgers: sampleLedgers(),
      registry: sampleRegistry(),
    });
    const before = canonicalJson(projectDerivedState(repo.snapshotDerivedForTest()));

    // Discard every derived artifact and rebuild from canonical inputs only.
    const result = await repo.rebuildAll();
    expect(result.ok).toBe(true);

    const after = canonicalJson(projectDerivedState(repo.snapshotDerivedForTest()));
    expect(after).toBe(before);
  });

  it('contains no wall-clock timestamp that would break equality (C-4)', () => {
    const text = canonicalJson(projectDerivedState(buildDerivedState(input())));
    expect(text).not.toMatch(/"generatedAt"/);
    expect(text).not.toMatch(/"rebuiltAt"/);
  });

  it('a registry change DOES change interpretation (L19)', () => {
    const base = canonicalJson(projectDerivedState(buildDerivedState(input())));

    // Same ledgers, richer registry: a previously-unresolvable objective now
    // resolves. The sources did not change; the interpretation did.
    const widened = registry([
      { id: 'prj_northgate', type: 'PROJECT', displayName: 'Northgate' },
      { id: 'team_alpha', type: 'TEAM', displayName: 'Team Alpha', aliases: ['team alpha'] },
      { id: 'per_casey', type: 'PERSON', displayName: 'Casey' },
      { id: 'acct_test-account', type: 'ACCOUNT', displayName: 'Test Account' },
      { id: 'obj_messages', type: 'OBJECTIVE', displayName: 'Messages' },
    ]);

    const merged = buildDerivedState({ ...input(), registry: widened });
    expect(canonicalJson(projectDerivedState(merged))).not.toBe(base);
  });
});
