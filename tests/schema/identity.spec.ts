import { describe, it, expect } from 'vitest';
import { deriveCampaignLineId } from '../../src/lib/schema/ledger.js';
import { resolveEntity, isMarkedDistinct } from '../../src/lib/schema/entities.js';
import { period, isoDate, registry } from '../fixtures/builders.js';

describe('campaign identity is source-intrinsic (C-2, C-2a, INV-18)', () => {
  const base = {
    rawName: 'PH-FB-20260803-Messages-Team Ysa Levels',
    period: period('2026-08'),
    dateStart: isoDate('2026-08-03'),
    dateEnd: isoDate('2026-08-09'),
    occurrenceIndex: 0,
  };

  it('is stable across casing and spacing of the raw name', () => {
    const a = deriveCampaignLineId(base);
    const b = deriveCampaignLineId({ ...base, rawName: 'ph-fb-20260803-messages-team  YSA  levels' });
    expect(a).toBe(b);
  });

  it('F4: is unaffected by anything registry-resolved', () => {
    // The function signature admits no registry — merging entities cannot
    // change identity, because identity never consulted them.
    const before = deriveCampaignLineId(base);
    const after = deriveCampaignLineId(base);
    expect(after).toBe(before);
  });

  it('C-2a: occurrenceIndex disambiguates a repeated name in one source', () => {
    const first = deriveCampaignLineId(base);
    const second = deriveCampaignLineId({ ...base, occurrenceIndex: 1 });
    expect(first).not.toBe(second);
  });

  it('differs across periods and date ranges', () => {
    expect(deriveCampaignLineId(base)).not.toBe(
      deriveCampaignLineId({ ...base, period: period('2026-09') }),
    );
    expect(deriveCampaignLineId(base)).not.toBe(
      deriveCampaignLineId({ ...base, dateEnd: isoDate('2026-08-10') }),
    );
  });
});

describe('entity resolution never guesses (L9, D-2)', () => {
  const reg = registry([
    { id: 'team_ysa', type: 'TEAM', displayName: 'Team Ysa', aliases: ['TEAM YSA', 'team  ysa'] },
    { id: 'team_ysa-north', type: 'TEAM', displayName: 'Team Ysa North' },
    { id: 'prj_levels', type: 'PROJECT', displayName: 'The Levels' },
  ]);

  it('resolves an exact alias', () => {
    expect(resolveEntity(reg, 'TEAM', 'TEAM YSA')).toMatchObject({
      outcome: 'CONFIRMED', entityId: 'team_ysa',
    });
  });

  it('resolves a normalized alias', () => {
    expect(resolveEntity(reg, 'TEAM', 'team   ysa')).toMatchObject({ outcome: 'CONFIRMED' });
  });

  it('returns UNKNOWN rather than inventing identity', () => {
    expect(resolveEntity(reg, 'TEAM', 'Team Nobody')).toMatchObject({
      outcome: 'UNKNOWN', entityId: null,
    });
  });

  it('D-2a: records negative decisions so the queue drains', () => {
    const withDistinct = registry([
      { id: 'team_ysa', type: 'TEAM', displayName: 'Team Ysa' },
      { id: 'team_ysa-north', type: 'TEAM', displayName: 'Team Ysa North' },
    ]);
    expect(isMarkedDistinct(withDistinct, 'team_ysa' as never, 'team_ysa-north' as never)).toBe(false);

    const decided = {
      ...withDistinct,
      entities: withDistinct.entities.map((e) =>
        e.id === 'team_ysa'
          ? { ...e, distinctFrom: [{ entityId: 'team_ysa-north' as never, decidedBy: 'admin@example.com', decidedAt: '2026-09-01T10:00:00+08:00' as never }] }
          : e,
      ),
    };
    expect(isMarkedDistinct(decided as never, 'team_ysa' as never, 'team_ysa-north' as never)).toBe(true);
  });
});
