import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { checkClaimRegistry } from '../src/lib/ai/claim-registry.js';
import { checkStageGraph } from '../src/lib/rebuild/graph.js';
import { SECRET_ENV_FRAGMENTS } from '../src/lib/env.js';

/**
 * Build-time gates.
 *
 * Each returns a list of human-readable failures. Empty list = pass.
 * Invoked both by `npm run gates` and by tests/gates/*.spec.ts, so the same
 * checks run in CI whether or not the standalone script is used.
 */

export interface GateResult {
  readonly name: string;
  readonly failures: readonly string[];
}

const ROOT = new URL('..', import.meta.url).pathname;

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === '.git' || entry === '.next') continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(ts|tsx)$/.test(entry)) out.push(full);
  }
  return out;
}

/* -- 0.8 claim-slot registry --------------------------------------------- */

export function gateClaimRegistry(): GateResult {
  const failures = checkClaimRegistry().map(
    (v) => `${v.templateId}${v.slot ? `.${v.slot}` : ''} — ${v.rule}: ${v.detail}`,
  );
  return { name: 'claim-registry', failures };
}

/* -- 0.9 stage dependency ------------------------------------------------- */

export function gateStageGraph(): GateResult {
  const failures = checkStageGraph().map((v) => `${v.rule}: ${v.detail}`);
  return { name: 'stage-graph', failures };
}

/* -- module boundaries ---------------------------------------------------- */

/**
 * Pure modules may import only from lib/schema and each other. A pure module
 * importing lib/github, lib/env, lib/data or node:fs would make determinism
 * unenforceable (INV-04).
 */
const PURE_DIRS = ['rebuild', 'analytics', 'patterns', 'render', 'entities', 'naming'];
const FORBIDDEN_IN_PURE = [
  '../data/',
  '../github/',
  '../ai/',
  '../env',
  'node:fs',
  'node:process',
  'node:http',
];

export function gateModuleBoundaries(): GateResult {
  const failures: string[] = [];
  const libDir = join(ROOT, 'src', 'lib');

  for (const file of walk(libDir)) {
    const rel = relative(libDir, file);
    const top = rel.split(sep)[0] ?? '';
    if (!PURE_DIRS.includes(top)) continue;

    const text = readFileSync(file, 'utf8');
    for (const forbidden of FORBIDDEN_IN_PURE) {
      if (text.includes(`from '${forbidden}`) || text.includes(`from "${forbidden}`)) {
        failures.push(
          `pure module src/lib/${rel} imports "${forbidden}" — pure modules may import only lib/schema`,
        );
      }
    }
  }
  return { name: 'module-boundaries', failures };
}

/* -- public env leakage --------------------------------------------------- */

export function gatePublicEnv(): GateResult {
  const failures: string[] = [];
  const files = [
    ...walk(join(ROOT, 'src')),
    ...walk(join(ROOT, 'tools')),
  ];

  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    const matches = text.matchAll(/NEXT_PUBLIC_([A-Z0-9_]+)/g);
    for (const m of matches) {
      const name = m[1] ?? '';
      if (SECRET_ENV_FRAGMENTS.some((frag) => name.includes(frag))) {
        failures.push(
          `${relative(ROOT, file)} references NEXT_PUBLIC_${name} — secrets must never be public`,
        );
      }
    }
  }
  return { name: 'public-env', failures };
}

/* -- derived artifacts carry no wall-clock timestamps (C-4) --------------- */

/**
 * A `generatedAt` on a derived artifact silently breaks REBUILD_A == REBUILD_B.
 * The ledger is canonical and may carry provenance timestamps; derived schemas
 * may not.
 */
/** Strip comments so a lint never fires on the prose that explains it. */
function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
}

export function gateNoDerivedTimestamps(): GateResult {
  const failures: string[] = [];
  const derivedSchemaFiles = ['snapshot.ts'];

  for (const name of derivedSchemaFiles) {
    const file = join(ROOT, 'src', 'lib', 'schema', name);
    const text = stripComments(readFileSync(file, 'utf8'));
    for (const banned of ['generatedAt', 'rebuiltAt', 'TimestampSchema']) {
      if (text.includes(banned)) {
        failures.push(
          `src/lib/schema/${name} references "${banned}" — derived artifacts must carry no wall-clock time (C-4)`,
        );
      }
    }
  }
  return { name: 'no-derived-timestamps', failures };
}

export const ALL_GATES = [
  gateClaimRegistry,
  gateStageGraph,
  gateModuleBoundaries,
  gatePublicEnv,
  gateNoDerivedTimestamps,
] as const;

export function runAllGates(): readonly GateResult[] {
  return ALL_GATES.map((g) => g());
}
