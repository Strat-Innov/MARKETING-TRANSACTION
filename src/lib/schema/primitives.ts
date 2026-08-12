import { z } from 'zod';

/**
 * Branded primitives.
 *
 * Branding is the enforcement mechanism for INV-11 (money exact) and INV-18
 * (campaign identity source-intrinsic) — not a naming convention. `Minor +
 * impressions` is a compile error, which is the point.
 */

export const MinorSchema = z.number().int().brand<'Minor'>();
export type Minor = z.infer<typeof MinorSchema>;

/** Fixed-point scaled x10^4. Confidence bands compare integers, never floats (M-2). */
export const Fixed4Schema = z.number().int().brand<'Fixed4'>();
export type Fixed4 = z.infer<typeof Fixed4Schema>;

export const Sha256Schema = z
  .string()
  .regex(/^sha256:[0-9a-f]{64}$/, 'must be sha256:<64 hex>')
  .brand<'Sha256'>();
export type Sha256 = z.infer<typeof Sha256Schema>;

/** Reporting period, YYYY-MM. Evaluated in Asia/Manila (v1.0 C-timezone). */
export const PeriodSchema = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'must be YYYY-MM')
  .brand<'Period'>();
export type Period = z.infer<typeof PeriodSchema>;

export const IsoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'must be YYYY-MM-DD')
  .brand<'IsoDate'>();
export type IsoDate = z.infer<typeof IsoDateSchema>;

/**
 * Timestamps appear ONLY in canonical artifacts (the ledger's provenance).
 * Derived artifacts carry none — see canonical.ts and C-4.
 */
export const TimestampSchema = z.string().datetime({ offset: true }).brand<'Timestamp'>();
export type Timestamp = z.infer<typeof TimestampSchema>;

export const ENTITY_ID_PREFIX = {
  PROJECT: 'prj_',
  TEAM: 'team_',
  PERSON: 'per_',
  PLATFORM: 'plat_',
  OBJECTIVE: 'obj_',
  ACCOUNT: 'acct_',
} as const;

export const EntityTypeSchema = z.enum([
  'PROJECT',
  'TEAM',
  'PERSON',
  'PLATFORM',
  'OBJECTIVE',
  'ACCOUNT',
]);
export type EntityType = z.infer<typeof EntityTypeSchema>;

export const EntityIdSchema = z
  .string()
  .regex(/^(prj|team|per|plat|obj|acct)_[a-z0-9-]+$/, 'must be <prefix>_<kebab-slug>')
  .brand<'EntityId'>();
export type EntityId = z.infer<typeof EntityIdSchema>;

export const SourceIdSchema = z
  .string()
  .regex(/^src_\d{4}-\d{2}_[0-9a-f]{12}$/)
  .brand<'SourceId'>();
export type SourceId = z.infer<typeof SourceIdSchema>;

export const CampaignLineIdSchema = z
  .string()
  .regex(/^cmp_\d{4}-\d{2}_[0-9a-f]{12}$/)
  .brand<'CampaignLineId'>();
export type CampaignLineId = z.infer<typeof CampaignLineIdSchema>;

/** Slugify a display name into the stable portion of an EntityId. */
export function slugify(input: string): string {
  return input
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Campaign-name normalization. Pure string transform with NO registry lookup —
 * this is what makes campaignLineId invariant under entity merge (INV-18, L19).
 */
export function normalizeCampaignName(rawName: string): string {
  return rawName
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}
