import { describe, it, expect } from 'vitest';
import { MockDataRepository } from '../../src/lib/data/mock.js';
import { GitHubDataRepository } from '../../src/lib/data/github.js';
import type { DataRepository } from '../../src/lib/data/contract.js';
import { ledger, sampleLedgers, sampleRegistry, source, period } from '../fixtures/builders.js';

const pre = async (repo: DataRepository, fingerprint: string | null = null) => ({
  expectedRevision: await repo.revision(),
  expectedFingerprint: fingerprint,
});

describe('DataRepository contract — mock adapter', () => {
  it('reads canonical state seeded from fixtures', async () => {
    const repo = new MockDataRepository({ ledgers: sampleLedgers(), registry: sampleRegistry() });
    expect(await repo.listPeriods()).toEqual(['2026-07', '2026-08']);
    expect((await repo.listSources(period('2026-08'))).length).toBe(2);
  });

  it('derives snapshots without any derived state being stored', async () => {
    const repo = new MockDataRepository({ ledgers: sampleLedgers(), registry: sampleRegistry() });
    const snap = await repo.getMonthlySnapshot(period('2026-08'));
    expect(snap?.summary.campaignCount).toBe(2);
    expect(snap?.summary.totalSpend.amountMinor).toBe(255_000);
  });

  it('flags zero-impression spend as a period-local anomaly', async () => {
    const repo = new MockDataRepository({ ledgers: sampleLedgers(), registry: sampleRegistry() });
    const snap = await repo.getMonthlySnapshot(period('2026-08'));
    const flagged = snap!.campaigns.filter((c) => c.anomalies.includes('ANOM_ZERO_IMPRESSION_SPEND'));
    expect(flagged.length).toBe(1);
  });

  it('averageCpm uses sum/sum and tolerates a zero-impression line', async () => {
    const repo = new MockDataRepository({ ledgers: sampleLedgers(), registry: sampleRegistry() });
    const snap = await repo.getMonthlySnapshot(period('2026-08'));
    expect(snap?.summary.averageCpm).not.toBeNull();
  });
});

describe('concurrency preconditions (C-5, C-5a)', () => {
  it('rejects a mutation against a stale revision', async () => {
    const repo = new MockDataRepository({ ledgers: sampleLedgers(), registry: sampleRegistry() });
    const stale = await pre(repo);

    const first = await repo.addSource(
      period('2026-08'),
      source({ seed: 'aug-c', period: '2026-08', campaigns: [{ rawName: 'X', spendMinor: 1, impressions: 1 }] }),
      stale,
    );
    expect(first.ok).toBe(true);

    // Second writer still holds the pre-first revision.
    const second = await repo.addSource(
      period('2026-08'),
      source({ seed: 'aug-d', period: '2026-08', campaigns: [{ rawName: 'Y', spendMinor: 1, impressions: 1 }] }),
      stale,
    );
    expect(second).toEqual({ ok: false, reason: 'REVISION_CONFLICT' });
  });

  it('F6/C-5a: rejects a replace whose target changed underneath', async () => {
    const repo = new MockDataRepository({ ledgers: sampleLedgers(), registry: sampleRegistry() });
    const target = (await repo.listSources(period('2026-08')))[0]!;

    // Approver B reviewed this fingerprint...
    const reviewedFingerprint = target.evidence.contentFingerprint;

    // ...Approver A replaces the same source first, changing its content.
    const replacementByA = source({
      seed: 'aug-a',
      period: '2026-08',
      campaigns: [{ rawName: 'PH-FB-20260803-Messages-Team Alpha Northgate', spendMinor: 999_999, impressions: 1 }],
    });
    const a = await repo.replaceSource(period('2026-08'), target.sourceId, replacementByA, await pre(repo, reviewedFingerprint));
    expect(a.ok).toBe(true);

    // B now retries with a fresh revision but the fingerprint it actually reviewed.
    const b = await repo.replaceSource(
      period('2026-08'),
      target.sourceId,
      replacementByA,
      await pre(repo, reviewedFingerprint),
    );
    expect(b).toEqual({ ok: false, reason: 'TARGET_CHANGED' });
  });

  it('duplicate source import is a no-op, not an empty commit (V7)', async () => {
    const seeded = sampleLedgers();
    const repo = new MockDataRepository({ ledgers: seeded, registry: sampleRegistry() });
    const existing = (await repo.listSources(period('2026-08')))[0]!;
    const out = await repo.addSource(period('2026-08'), existing, await pre(repo));
    expect(out).toEqual({ ok: false, reason: 'DUPLICATE_SOURCE' });
  });

  it('removing a source with a stale fingerprint is rejected', async () => {
    const repo = new MockDataRepository({ ledgers: sampleLedgers(), registry: sampleRegistry() });
    const target = (await repo.listSources(period('2026-08')))[0]!;
    const out = await repo.removeSource(period('2026-08'), target.sourceId, {
      expectedRevision: await repo.revision(),
      expectedFingerprint: 'sha256:' + '0'.repeat(64),
    });
    expect(out).toEqual({ ok: false, reason: 'TARGET_CHANGED' });
  });
});

describe('GitHub adapter implements the same contract (0.6)', () => {
  const gh: DataRepository = new GitHubDataRepository({
    owner: 'Strat-Innov', repo: 'SOA-MARKETING-INTELLIGENCE-DATA',
    branch: 'main', appId: '', installationId: '', privateKey: '',
  });

  it('is assignable to DataRepository', () => {
    expect(typeof gh.addSource).toBe('function');
    expect(typeof gh.rebuildAll).toBe('function');
  });

  it('reports NOT_IMPLEMENTED rather than silently succeeding', async () => {
    const out = await gh.addSource(
      period('2026-08'),
      source({ seed: 'x', period: '2026-08', campaigns: [] }),
      { expectedRevision: 'r' as never, expectedFingerprint: null },
    );
    expect(out).toEqual({ ok: false, reason: 'NOT_IMPLEMENTED' });
  });

  it('confines data paths to the adapter', async () => {
    const { dataPaths } = await import('../../src/lib/data/github.js');
    expect(dataPaths.ledger(period('2026-08'))).toBe('data/2026/2026-08.ledger.json');
    expect(dataPaths.entities()).toBe('intelligence/entities.json');
  });
});

describe('empty repository is valid', () => {
  it('an empty ledger set derives an empty world', async () => {
    const repo = new MockDataRepository();
    expect(await repo.listPeriods()).toEqual([]);
    expect(await repo.getMonthlySnapshot(period('2026-08'))).toBeNull();
    expect((await repo.getAssociations())?.associations).toEqual([]);
  });

  it('an empty ledger for a period still folds', async () => {
    const repo = new MockDataRepository({ ledgers: [ledger('2026-09', [])], registry: sampleRegistry() });
    const snap = await repo.getMonthlySnapshot(period('2026-09'));
    expect(snap?.summary.campaignCount).toBe(0);
    expect(snap?.summary.averageCpm).toBeNull();
  });
});
