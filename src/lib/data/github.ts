import type { Period } from '../schema/primitives.js';
import type { Ledger, LedgerSource } from '../schema/ledger.js';
import type { EntityRegistry } from '../schema/entities.js';
import {
  NotImplementedError,
  type DataRepository,
  type MutationOutcome,
  type MutationPrecondition,
  type RepoRevision,
} from './contract.js';
import type {
  AnalyticsArtifactPlaceholder,
  AnnualSnapshot,
  AssociationsArtifact,
  MonthlySnapshot,
  PatternsArtifact,
} from './artifact-types.js';

/**
 * GITHUB DATA ADAPTER (Stage 0.6) — interface only.
 *
 * Designed against the same DataRepository contract as the mock, so that
 * swapping MockDataRepository for GitHubDataRepository requires no change to
 * business logic.
 *
 * The private Data Repository does not exist yet, so every operation throws
 * NotImplementedError rather than silently returning empty state — a stub that
 * returned `null` would let application code appear to work against a
 * repository that is not there.
 *
 * What lands here in the next phase (all specified in
 * docs/design/IMPLEMENTATION-ARCHITECTURE.md §3 and §8):
 *
 *   revision()      → GET /git/ref/heads/main → ref SHA
 *   read paths      → GET /repos/{o}/{r}/contents/{path} + Zod parse
 *   mutations       → blobs → tree → commit → PATCH ref { force: false }
 *   concurrency     → conditional ref update is the guarantee (K-2);
 *                     full revalidation on 409 (C-5) including the
 *                     expectedFingerprint target check (C-5a)
 *
 * Path layout is confined to this adapter. No other module may know that data
 * lives in files, let alone which ones.
 */

export interface GitHubDataRepositoryConfig {
  readonly owner: string;
  readonly repo: string;
  readonly branch: string;
  readonly appId: string;
  readonly installationId: string;
  readonly privateKey: string;
}

export const dataPaths = {
  ledger: (period: Period) => `data/${period.slice(0, 4)}/${period}.ledger.json`,
  snapshot: (period: Period) => `data/${period.slice(0, 4)}/${period}.json`,
  markdown: (period: Period) => `data/${period.slice(0, 4)}/${period}.md`,
  consolidated: (year: number) => `consolidated/${year}.json`,
  entities: () => 'intelligence/entities.json',
  associations: () => 'intelligence/associations.json',
  patterns: () => 'intelligence/patterns.json',
  namingPatterns: () => 'intelligence/naming-patterns.json',
  anomalies: () => 'intelligence/anomalies.json',
  aiReview: (period: Period) => `intelligence/ai-reviews/${period}.json`,
} as const;

export class GitHubDataRepository implements DataRepository {
  readonly #config: GitHubDataRepositoryConfig;

  constructor(config: GitHubDataRepositoryConfig) {
    this.#config = config;
  }

  get config(): GitHubDataRepositoryConfig {
    return this.#config;
  }

  async revision(): Promise<RepoRevision> {
    throw new NotImplementedError('GitHubDataRepository.revision');
  }

  async listPeriods(): Promise<readonly Period[]> {
    throw new NotImplementedError('GitHubDataRepository.listPeriods');
  }

  async getLedger(_period: Period): Promise<Ledger | null> {
    throw new NotImplementedError('GitHubDataRepository.getLedger');
  }

  async getSource(_period: Period, _sourceId: string): Promise<LedgerSource | null> {
    throw new NotImplementedError('GitHubDataRepository.getSource');
  }

  async listSources(_period: Period): Promise<readonly LedgerSource[]> {
    throw new NotImplementedError('GitHubDataRepository.listSources');
  }

  async addSource(
    _period: Period,
    _source: LedgerSource,
    _pre: MutationPrecondition,
  ): Promise<MutationOutcome> {
    return { ok: false, reason: 'NOT_IMPLEMENTED' };
  }

  async replaceSource(
    _period: Period,
    _sourceId: string,
    _next: LedgerSource,
    _pre: MutationPrecondition,
  ): Promise<MutationOutcome> {
    return { ok: false, reason: 'NOT_IMPLEMENTED' };
  }

  async removeSource(
    _period: Period,
    _sourceId: string,
    _pre: MutationPrecondition,
  ): Promise<MutationOutcome> {
    return { ok: false, reason: 'NOT_IMPLEMENTED' };
  }

  async getEntityRegistry(): Promise<EntityRegistry> {
    throw new NotImplementedError('GitHubDataRepository.getEntityRegistry');
  }

  async getEntity(
    _entityId: string,
  ): Promise<EntityRegistry['entities'][number] | null> {
    throw new NotImplementedError('GitHubDataRepository.getEntity');
  }

  async updateEntityRegistry(
    _next: EntityRegistry,
    _pre: MutationPrecondition,
  ): Promise<MutationOutcome> {
    return { ok: false, reason: 'NOT_IMPLEMENTED' };
  }

  async getMonthlySnapshot(_period: Period): Promise<MonthlySnapshot | null> {
    throw new NotImplementedError('GitHubDataRepository.getMonthlySnapshot');
  }

  async getAnnualSnapshot(_year: number): Promise<AnnualSnapshot | null> {
    throw new NotImplementedError('GitHubDataRepository.getAnnualSnapshot');
  }

  async getAnalytics(_period: Period): Promise<AnalyticsArtifactPlaceholder | null> {
    throw new NotImplementedError('GitHubDataRepository.getAnalytics');
  }

  async getPatterns(): Promise<PatternsArtifact | null> {
    throw new NotImplementedError('GitHubDataRepository.getPatterns');
  }

  async getAssociations(): Promise<AssociationsArtifact | null> {
    throw new NotImplementedError('GitHubDataRepository.getAssociations');
  }

  async rebuildMonth(_period: Period): Promise<MutationOutcome> {
    return { ok: false, reason: 'NOT_IMPLEMENTED' };
  }

  async rebuildAll(): Promise<MutationOutcome> {
    return { ok: false, reason: 'NOT_IMPLEMENTED' };
  }
}
