import { z } from 'zod';

/**
 * Validated environment. The ONLY module permitted to read process.env.
 *
 * Fails fast at boot on a missing required variable, so a misconfigured
 * deployment breaks at startup rather than at the first import attempt.
 *
 * No secret may ever appear under NEXT_PUBLIC_* — enforced at build time by
 * tools/check-public-env.ts.
 */

const EnvSchema = z.object({
  /** Which DataRepository adapter to bind. The private data repo does not exist yet. */
  DATA_ADAPTER: z.enum(['mock', 'github']).default('mock'),

  DATA_REPO_OWNER: z.string().default(''),
  DATA_REPO_NAME: z.string().default(''),
  DATA_REPO_BRANCH: z.string().default('main'),

  GITHUB_APP_ID: z.string().default(''),
  GITHUB_APP_PRIVATE_KEY: z.string().default(''),
  GITHUB_APP_INSTALLATION_ID: z.string().default(''),

  BLOB_READ_WRITE_TOKEN: z.string().default(''),

  /** AI is optional intelligence, never infrastructure. Off by default. */
  AI_ENABLED: z
    .string()
    .default('false')
    .transform((v) => v === 'true'),
  AI_PROVIDER_API_KEY: z.string().default(''),
  AI_MODEL_ID: z.string().default(''),
  AI_PROMPT_VERSION: z.string().default('1'),
});

export type Env = z.infer<typeof EnvSchema>;

let cached: Env | null = null;

export function env(): Env {
  if (cached === null) {
    const parsed = EnvSchema.safeParse(process.env);
    if (!parsed.success) {
      const issues = parsed.error.issues
        .map((i) => `  ${i.path.join('.')}: ${i.message}`)
        .join('\n');
      throw new Error(`invalid environment:\n${issues}`);
    }
    cached = parsed.data;
  }
  return cached;
}

/** Test affordance only. */
export function resetEnvForTest(): void {
  cached = null;
}

/**
 * Names that must never appear under NEXT_PUBLIC_*. Used by the build gate.
 */
export const SECRET_ENV_FRAGMENTS: readonly string[] = [
  'SECRET',
  'TOKEN',
  'KEY',
  'PASSWORD',
  'CREDENTIAL',
  'PRIVATE',
];
