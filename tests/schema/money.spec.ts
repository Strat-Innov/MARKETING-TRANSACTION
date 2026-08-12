import { describe, it, expect } from 'vitest';
import {
  addMoney, aggregateCpm, cpm, eqMoney, formatMoney, money,
  roundHalfEven, subMoney, sumMoney, CurrencyMismatchError,
} from '../../src/lib/schema/money.js';

describe('money is exact (INV-11, L11)', () => {
  it('rejects non-integer minor amounts', () => {
    expect(() => money(1.5)).toThrow(TypeError);
  });

  it('the classic float trap does not occur', () => {
    // 0.1 + 0.2 !== 0.3 in floats; in minor units it is exact.
    expect(addMoney(money(10), money(20))).toEqual(money(30));
  });

  it('sums 40 line items without drift', () => {
    const lines = Array.from({ length: 40 }, () => money(1));
    expect(sumMoney(lines).amountMinor).toBe(40);
    expect(subMoney(sumMoney(lines), money(40)).amountMinor).toBe(0);
  });

  it('refuses to mix currencies', () => {
    const other = { amountMinor: 1, currency: 'USD' } as unknown as ReturnType<typeof money>;
    expect(() => addMoney(money(1), other)).toThrow(CurrencyMismatchError);
  });

  it('every operation returns an integer', () => {
    for (let i = 0; i < 500; i++) {
      const a = money(i * 37);
      const b = money(i * 11 + 1);
      expect(Number.isInteger(addMoney(a, b).amountMinor)).toBe(true);
      expect(Number.isInteger(subMoney(a, b).amountMinor)).toBe(true);
      const c = cpm(a, i + 1);
      if (c) expect(Number.isInteger(c.amountMinor)).toBe(true);
    }
  });
});

describe('CPM edge cases (C-10)', () => {
  it('is null at zero impressions — never Infinity, never 0', () => {
    expect(cpm(money(100_000), 0)).toBeNull();
    expect(cpm(money(100_000), null)).toBeNull();
  });

  it('aggregate CPM is sum/sum, not the mean of CPMs', () => {
    const spends = [money(100_000), money(100_000)];
    const impressions = [1_000_000, 10_000];
    const agg = aggregateCpm(spends, impressions)!;
    const meanOfCpms =
      (cpm(spends[0]!, impressions[0]!)!.amountMinor +
        cpm(spends[1]!, impressions[1]!)!.amountMinor) / 2;
    expect(agg.amountMinor).not.toBe(Math.round(meanOfCpms));
    // sum(200000)*1000 / sum(1010000)
    expect(agg.amountMinor).toBe(roundHalfEven((200_000 * 1000) / 1_010_000));
  });
});

describe('rounding is half-even and deterministic (M-3)', () => {
  it.each([
    [0.5, 0], [1.5, 2], [2.5, 2], [3.5, 4], [4.5, 4],
    [2.4, 2], [2.6, 3], [-0.4, 0], [-1.5, -2], [-2.5, -2], [-2.6, -3],
  ])('roundHalfEven(%s) = %s', (input, expected) => {
    expect(roundHalfEven(input)).toBe(expected);
  });
});

describe('formatting is presentation-only', () => {
  it('renders PHP with two decimals', () => {
    expect(formatMoney(money(3_642_100))).toBe('₱36,421.00');
    expect(formatMoney(money(-5))).toBe('-₱0.05');
  });
  it('never feeds back into computation', () => {
    expect(eqMoney(money(100), money(100))).toBe(true);
  });
});
