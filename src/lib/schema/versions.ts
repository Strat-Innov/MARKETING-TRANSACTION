import { z } from 'zod';

/**
 * Rule/version provenance (L19).
 *
 * Every derived artifact records the versions of the deterministic rules that
 * produced it. Without this, a rules change makes a legitimate rebuild look
 * like corruption. Rebuild equality is asserted PER version tuple, never
 * absolutely, and never against a historical commit.
 */

export const ProducedBySchema = z.object({
  schemaVersion: z.string(),
  parserVersion: z.string(),
  entityResolutionVersion: z.string(),
  analyticsVersion: z.string(),
  patternRulesVersion: z.string(),
  rendererVersion: z.string(),
});
export type ProducedBy = z.infer<typeof ProducedBySchema>;

/**
 * Current rule versions. Bumping any of these REQUIRES a REBUILD_ALL, because
 * INV-17 forbids mixed-version derived artifacts coexisting.
 */
export const CURRENT_VERSIONS: ProducedBy = Object.freeze({
  schemaVersion: '1.2.0',
  parserVersion: '0.1.0',
  entityResolutionVersion: '0.1.0',
  analyticsVersion: '0.1.0',
  patternRulesVersion: '0.1.0',
  rendererVersion: '0.1.0',
});

export function sameVersions(a: ProducedBy, b: ProducedBy): boolean {
  return (
    a.schemaVersion === b.schemaVersion &&
    a.parserVersion === b.parserVersion &&
    a.entityResolutionVersion === b.entityResolutionVersion &&
    a.analyticsVersion === b.analyticsVersion &&
    a.patternRulesVersion === b.patternRulesVersion &&
    a.rendererVersion === b.rendererVersion
  );
}
