import { z } from 'zod';
import { MinorSchema, type Minor } from './primitives.js';

/**
 * Money is integer minor units (centavos) with explicit currency (L11).
 * No operation in this module returns or accepts a float.
 */

export const CurrencySchema = z.literal('PHP');
export type Currency = z.infer<typeof CurrencySchema>;

export const MoneySchema = z.object({
  amountMinor: MinorSchema,
  currency: CurrencySchema,
});
export type Money = z.infer<typeof MoneySchema>;

export class CurrencyMismatchError extends Error {
  constructor(a: Currency, b: Currency) {
    super(`currency mismatch: ${a} vs ${b}`);
    this.name = 'CurrencyMismatchError';
  }
}

export function money(amountMinor: number, currency: Currency = 'PHP'): Money {
  if (!Number.isInteger(amountMinor)) {
    throw new TypeError(`money() requires an integer minor amount, got ${amountMinor}`);
  }
  return { amountMinor: amountMinor as Minor, currency };
}

export const ZERO_PHP = money(0);

export function addMoney(a: Money, b: Money): Money {
  if (a.currency !== b.currency) throw new CurrencyMismatchError(a.currency, b.currency);
  return money(a.amountMinor + b.amountMinor, a.currency);
}

export function subMoney(a: Money, b: Money): Money {
  if (a.currency !== b.currency) throw new CurrencyMismatchError(a.currency, b.currency);
  return money(a.amountMinor - b.amountMinor, a.currency);
}

export function sumMoney(values: readonly Money[], currency: Currency = 'PHP'): Money {
  let total = 0;
  for (const v of values) {
    if (v.currency !== currency) throw new CurrencyMismatchError(currency, v.currency);
    total += v.amountMinor;
  }
  return money(total, currency);
}

export function eqMoney(a: Money, b: Money): boolean {
  return a.currency === b.currency && a.amountMinor === b.amountMinor;
}

/**
 * CPM = spend / impressions * 1000.
 *
 * Returns null when impressions === 0 — genuinely undefined, never Infinity and
 * never 0. Rounds half-even at the minor unit (M-3); the stored value is a
 * presentation-grade derived figure, and aggregate CPM is always recomputed
 * from summed spend and summed impressions, never averaged from these.
 */
export function cpm(spend: Money, impressions: number | null): Money | null {
  if (impressions === null || impressions <= 0) return null;
  const scaled = (spend.amountMinor * 1000) / impressions;
  return money(roundHalfEven(scaled), spend.currency);
}

/** Aggregate CPM: sum(spend) / sum(impressions) * 1000. NEVER the mean of CPMs. */
export function aggregateCpm(
  spends: readonly Money[],
  impressions: readonly (number | null)[],
  currency: Currency = 'PHP',
): Money | null {
  const totalSpend = sumMoney(spends, currency);
  let totalImpressions = 0;
  for (const i of impressions) totalImpressions += i ?? 0;
  return cpm(totalSpend, totalImpressions);
}

/** Banker's rounding — deterministic and unbiased at .5 boundaries (M-3). */
export function roundHalfEven(value: number): number {
  const floor = Math.floor(value);
  const diff = value - floor;
  if (diff > 0.5) return floor + 1;
  if (diff < 0.5) return floor;
  return floor % 2 === 0 ? floor : floor + 1;
}

/** Presentation only. Never feeds back into computation. */
export function formatMoney(m: Money): string {
  const sign = m.amountMinor < 0 ? '-' : '';
  const abs = Math.abs(m.amountMinor);
  const major = Math.floor(abs / 100);
  const minor = abs % 100;
  const symbol = m.currency === 'PHP' ? '₱' : '';
  return `${sign}${symbol}${major.toLocaleString('en-PH')}.${String(minor).padStart(2, '0')}`;
}
