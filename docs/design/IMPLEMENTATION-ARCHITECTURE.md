# Implementation Architecture

**Phase 3.** Translates the validated Design v1.2 into a technical implementation plan.

**This is not code.** No repository is scaffolded, no component exists, no dependency is installed. Type and schema declarations appear here as **contracts** — they are the architecture, not an implementation of it.

**Authoritative inputs:** [ARCHITECTURE-v1.2.md](./ARCHITECTURE-v1.2.md) · [VALIDATION-v1.2.md](./VALIDATION-v1.2.md) · locks L1–L18.

---

## 0. New lock — L19

> ### L19 — Historical conclusions are not immutable facts
>
> **The source observation is immutable. The interpretation may evolve.**
>
> ```
> SOA says "Team YSA"          →  immutable, forever, in the ledger
> Registry 2026 → Entity A     →  interpretation
> Registry 2027 → Entity B     →  interpretation changed; source did not
> ```
>
> Reproducibility is asserted as:
>
> ```
> same sources + same registry + same rule versions + same schema
>        ⟹  REBUILD_A == REBUILD_B
> ```
>
> and **never** as `historical commit == current rebuild`. A rebuild differing from its original commit after a registry change is **expected behaviour, not corruption**.

This lock is what gives the Source Ledger → Derived Snapshot split its purpose. Every implementation decision below is constrained by it — most visibly in §6 (no resolved entity may be persisted in a ledger) and §7 (rebuild reads the current registry, never a historical one).

---

## 1. Repository architecture

### Two repositories

| Repo | Contains | Deploys | Written by |
|---|---|---|---|
| `Strat-Innov/MARKETING-TRANSACTION` | Application, schemas, rules, tests, design docs | Vercel | Engineers via PR |
| `Strat-Innov/SOA-MARKETING-INTELLIGENCE-DATA` *(private, to create)* | Ledgers, snapshots, Markdown, consolidations, intelligence, registry | Never | App service identity only |

### Data repository layout

```
SOA-MARKETING-INTELLIGENCE-DATA/
├── README.md                          how to read this repo, for humans
├── .github/CODEOWNERS                 review required on registry changes
├── schema/                            published JSON Schema, mirrored from app at release
│   ├── ledger.schema.json
│   ├── snapshot.schema.json
│   └── intelligence.schema.json
├── data/
│   └── 2026/
│       ├── 2026-08.ledger.json        ★ CANONICAL
│       ├── 2026-08.json               derived — snapshot
│       └── 2026-08.md                 derived — rendering
├── consolidated/
│   └── 2026.json                      derived
└── intelligence/
    ├── entities.json                  ★ CANONICAL
    ├── associations.json              derived
    ├── patterns.json                  derived
    ├── naming-patterns.json           derived (observational only)
    ├── anomalies.json                 derived (history-dependent — C-9)
    └── ai-reviews/2026-08.json        cached, not derived (C-6)
```

**Branch protection:** `main` only; force-push disabled; pushes restricted to the app's GitHub App installation. Humans read; the application writes.

### Application repository layout

```
MARKETING-TRANSACTION/
├── app/                     routes — see §2
├── components/              UI — see §13
├── lib/
│   ├── schema/              Zod contracts + branded types      §6
│   ├── pdf/                 bytes → positioned text
│   ├── extract/             positioned text → RawSource        §5
│   ├── soa/                 identification, type, period detection
│   ├── validation/          gates, reconciliation, coverage     §8
│   ├── entities/            registry, resolution, merge
│   ├── naming/              static pattern registry (C-3)
│   ├── rebuild/             staged engine                       §7
│   │   ├── stages/          one module per stage
│   │   └── graph.ts         stage declarations (C-9)            §10
│   ├── analytics/           pure metric computation
│   ├── patterns/            associations, confidence, anomalies
│   ├── render/              snapshot → Markdown
│   ├── github/              read (cached) + write (Git Data API) §3
│   ├── archive/             SourceArchive port                  §4
│   ├── ai/                  client, claim registry, validator    §9
│   ├── auth/                sessions, roles, guards             §11
│   ├── theme/               FAI tokens                          §12
│   └── env.ts               validated environment
├── schema/                  emitted JSON Schema (build artifact)
├── tools/                   lints and gates                      §10, §14
└── tests/
```

### Module dependency rule

```
app/  →  lib/*  →  lib/schema
                ↘  lib/env  (only in github, ai, archive, auth)
```

`lib/rebuild`, `lib/analytics`, `lib/patterns`, `lib/render`, `lib/entities`, `lib/naming` are **pure**: they may import only `lib/schema`. An ESLint `no-restricted-imports` boundary enforces this — a pure module importing `lib/github` or `lib/env` fails the build. This is what keeps determinism (L19, INV-04) enforceable rather than aspirational.

---

## 2. Next.js architecture

**Next.js App Router · TypeScript strict · Node.js runtime throughout.** Not Edge: PDF parsing requires Node APIs, and the GitHub write path uses Node crypto.

### Server/client boundary

| Concern | Placement | Rationale |
|---|---|---|
| All data reads | **Server Components** | No API surface to secure; credentials never serialize |
| Import mutations | **Route Handlers** | Explicit HTTP surface — auditable, rate-limitable, testable in isolation |
| Theme preference | Server Action | Trivial, non-sensitive, form-driven |
| Charts, tables, filters | Client Components receiving serialized props | Interactivity only |

**Route Handlers over Server Actions for the import pipeline** — deliberate. Import operations must be individually auditable, rate-limited, and testable without rendering. Server Actions obscure the HTTP boundary that the audit trail depends on. Server Actions are used only where no audit obligation exists.

### Route map

| Route | Method | Role | Notes |
|---|---|---|---|
| `/api/import/upload-url` | POST | Importer | Issues scoped, short-lived archive upload token |
| `/api/import/analyze` | POST | Importer | Background function; returns `stageId`; UI polls |
| `/api/import/stage/[id]` | GET | Importer | Staged record for review |
| `/api/import/approve` | POST | **Approver** | The only write path — §8 |
| `/api/import/discard/[id]` | POST | Importer | Drops stage + pending archive object |
| `/api/entities/resolve` | POST | Admin | Confirm merge or record `distinctFrom` |
| `/api/entities/merge` | POST | Admin | Merge → triggers `REBUILD_ALL` |
| `/api/rebuild` | POST | Admin | Explicit `REBUILD_ALL` (version bump, recovery) |
| `/api/ai/review/[period]` | POST | Viewer | Generate or return cached review |

Pages (`/`, `/upload`, `/campaigns`, `/projects/[id]`, `/teams/[id]`, `/trends`, `/intelligence`, `/settings`) are Server Components with **no public API**.

### Long-running work

`analyze` may exceed a request timeout on large PDFs with AI assist. It runs as a **background function**: the handler writes a `PENDING` stage record, returns `stageId` immediately, and the UI polls `/api/import/stage/[id]` until `READY_FOR_REVIEW` or `BLOCKED`.

### Caching

All reads pass through `lib/github/read.ts`, wrapped in the Next data cache and tagged:

```
data:period:2026-08 · data:year:2026 · data:intelligence · data:entities
```

`approve` and `rebuild` revalidate affected tags after a successful commit. GitHub unreachable → last cached snapshot served with a persistent staleness banner, never an error page.

---

## 3. GitHub integration

### Credential

**GitHub App**, not a PAT. Installation access tokens are short-lived (~1h), auto-rotating, and scoped to one repository with `contents: read/write` and nothing else. The app holds a private key in `GITHUB_APP_PRIVATE_KEY`; installation tokens are minted server-side and cached in KV for 50 minutes.

A PAT is the fallback if App installation is refused — same repository scope, but manual rotation becomes an operational burden.

### Read path

```
GET /repos/{owner}/{repo}/contents/{path}?ref=main
  → base64 decode → Zod parse → typed artifact
```

Wrapped in the data cache with the tags above. **Every read is Zod-parsed.** A file failing schema validation raises a typed error and serves stale rather than propagating malformed data — the data repo is a trust boundary like any other.

### Write path — atomic, Git Data API

```
1  GET  /git/ref/heads/main                    → baseSha
2  POST /git/blobs         ×N                  → blobShas
3  GET  /git/commits/{baseSha}                 → baseTreeSha
4  POST /git/trees         {base_tree, tree[]} → treeSha
5  POST /git/commits       {tree, parents}     → commitSha
6  PATCH /git/refs/heads/main {sha, force:false}
```

Step 6 is the correctness mechanism (K-2). One import = one commit = one atomic state transition.

### Commit message contract

```
data(2026-08): add source — 27 campaigns, PHP 36,421.00

Period: 2026-08
Operation: ADD_SOURCE
Source-Id: src_2026-08_9f2c1ae4b7d0
Source-Type: single_transaction
Source-Hash: sha256:9f2c1ae4…
Campaigns: 27
Spend-Minor: 3642100
Currency: PHP
Reconciliation: PASS
Coverage: NO_OVERLAP
Schema-Version: 1.2.0
Parser-Version: 1.0.0
Analytics-Version: 1.0.0
Pattern-Rules-Version: 1.0.0
Approved-By: manager@example.com
Validated-Against-Ref: def456a
```

Trailers make `git log` a machine-parseable audit ledger. `Validated-Against-Ref` records the canonical state the approval was made against (C-5).

### Interface

```ts
interface DataRepo {
  read<T>(path: string, schema: ZodType<T>): Promise<T>;
  readTree(prefix: string): Promise<string[]>;
  headSha(): Promise<string>;
  commitAtomic(input: {
    baseSha: string;
    files: Array<{ path: string; content: string }>;
    deletions?: string[];
    message: string;
    trailers: Record<string, string>;
  }): Promise<{ commitSha: string } | { conflict: true }>;
}
```

`commitAtomic` returns `{ conflict: true }` rather than throwing on 409 — the retry loop in §8 is control flow, not exception handling.

---

## 4. Source storage

### Port, not a vendor

```ts
interface SourceArchive {
  put(bytes: Uint8Array, hash: Sha256): Promise<ArchiveRef>;
  get(ref: ArchiveRef): Promise<Uint8Array>;
  head(ref: ArchiveRef): Promise<{ exists: boolean; size: number }>;
  issueUploadToken(period: Period): Promise<{ url: string; token: string; expiresIn: number }>;
}
```

**Vercel Blob (private)** for MVP; S3 or equivalent behind the same port if retention or cost demands it. The port exists because D-1 makes retention long-term, and long-term storage decisions outlive MVP vendor choices.

### Content-addressed layout

```
archive://soa/{YYYY}/{MM}/{sha256}.pdf
```

Content addressing gives deduplication and tamper-evidence for free: the path *is* the hash, so `sourceHash` in the ledger and the stored object cannot silently diverge.

### Upload flow

The 4.5 MB serverless request-body limit means the PDF must not pass through a route handler:

```
client → POST /api/import/upload-url   (auth + role checked)
       ← scoped token, 5-minute expiry, single path
client → PUT directly to archive
       → POST /api/import/analyze { archiveRef }
server → verifies object exists, recomputes sha256 from stored bytes
```

The server **recomputes** the hash from stored bytes rather than trusting a client-supplied value. `sourceHash` is a security-relevant identifier (duplicate detection, evidence binding); a client-asserted hash would be forgeable.

### Retention (D-1)

`retentionPolicy: RETAIN_INDEFINITE` by default. Retention is metadata in the ledger, not an archive-side lifecycle rule, so changing policy never mutates canonical records. If the archive is lost, the ledger remains fully canonical — only document retrieval is lost.

---

## 5. PDF extraction pipeline

Deterministic first. AI assist is a fallback, never the default, and is subject to the same gates.

```
PDF bytes
   │  pdf/  — pdfjs-dist (Node build), text layer with positions
   ▼
PositionedText[]     { page, x, y, width, height, str, fontSize }
   │  extract/rows   — y-band clustering into rows
   ▼
Row[]
   │  extract/columns — x-projection → column boundaries; template match by account
   ▼
Cell[][]
   │  extract/map    — column → field, per account template
   ▼
RawSource           strings, unparsed
   │  soa/           — identify · type detect · period detect
   │  extract/normalize — money → Minor, dates → ISO, names → normalized
   ▼
NormalizedSource    ← the ledger's `campaigns[]` shape
```

### Why positional, not naive text extraction

`page.getTextContent()` returns items in document order, which is not visual order. Reading a table by concatenating strings produces plausible-looking, wrong rows — the failure mode that silently under-reports a month (F13). Row clustering on `y` with a tolerance band, then column assignment on `x`, reconstructs the table as rendered.

### Account templates

```ts
interface ExtractionTemplate {
  templateId: string;
  accountId: EntityId;
  match: { textAnchors: string[]; minPages?: number };
  columns: Array<{ field: 'campaign'|'spend'|'impressions'|'dateStart'|'dateEnd';
                   header: RegExp; align: 'left'|'right' }>;
  subtotal?: { anchor: RegExp };
  lineCount?: { anchor: RegExp };
  roundingAllowanceMinor: number;   // v1.0 §14, default 0
}
```

Templates are **static versioned code** under `lib/extract/templates/`, contributing to `parserVersion`. Adding one is a reviewed PR, not a runtime behaviour change (C-3).

### AI assist

Invoked only when no template matches or coverage falls below threshold. Constrained by a strict output schema; its result enters normalization at the same point as a deterministic extraction and faces every gate identically. `extraction.method` records `DETERMINISTIC` or `AI_ASSISTED` plus the model identifier, so any record can be audited by provenance.

### Completeness signals (C-8)

Computed during extraction, before any human is asked:

| Signal | Derived from |
|---|---|
| `STATED_LINE_COUNT_MATCH` / `_MISMATCH` | `template.lineCount` anchor |
| `CONTINUATION_MARKER_PRESENT` | "continued" / "cont'd" regex per page |
| `TRAILING_TOTAL_ROW_DETECTED` | Last row matches subtotal shape |
| `PAGE_YIELD_ANOMALY` | Page row count < 40% of the median page |

---

## 6. Data schemas

Zod is the single source of truth: static type via `z.infer`, runtime parse at every boundary, JSON Schema emitted to `schema/` at build.

### Branded primitives

```ts
type Brand<T, B> = T & { readonly __brand: B };

type Minor      = Brand<number, 'Minor'>;       // integer centavos
type Sha256     = Brand<string, 'Sha256'>;
type Period     = Brand<string, 'Period'>;      // YYYY-MM
type IsoDate    = Brand<string, 'IsoDate'>;     // YYYY-MM-DD
type EntityId   = Brand<string, 'EntityId'>;    // prj_… team_… per_…
type CampaignLineId = Brand<string, 'CampaignLineId'>;
type SourceId   = Brand<string, 'SourceId'>;
type Fixed4     = Brand<number, 'Fixed4'>;      // scaled ×10⁴ (M-2)
```

Branding makes `spend + impressions` a **compile error**. This is the enforcement mechanism for INV-11, not a convention.

### Money

```ts
const Money = z.object({
  amountMinor: z.number().int().brand<'Minor'>(),
  currency: z.literal('PHP'),
});
```

Arithmetic lives in `lib/schema/money.ts` and is total: `addMoney`, `sumMoney`, `subMoney`, `cpm(spend, impressions): Money | null`. **No operation returns a float.** `cpm` returns `null` when `impressions === 0` — never `Infinity`, never `0`.

### Classification (L18)

```ts
const Classification = z.enum(['OBSERVED','CALCULATED','INFERRED','UNKNOWN']);

type Classified<T> = { value: T | null; classification: Classification };

// combine is min() over OBSERVED > CALCULATED > INFERRED > UNKNOWN
declare function combine<T>(inputs: Classified<unknown>[], value: T): Classified<T>;
```

Analytics functions accept and return `Classified<T>`. Producing a stronger classification than any input requires an explicit, reviewable cast — a property test asserts monotonicity across the analytics surface.

### Source Ledger — canonical (C-1)

```ts
const LedgerCampaign = z.object({
  campaignLineId: z.string().brand<'CampaignLineId'>(),
  occurrenceIndex: z.number().int().nonnegative(),   // C-2a
  rawName: z.string().min(1),
  normalizedName: z.string().min(1),
  spend: Money,
  impressions: z.number().int().nonnegative().nullable(),
  dateStart: IsoDateSchema.nullable(),
  dateEnd: IsoDateSchema.nullable(),
});
// deliberately absent: project, team, person, objective, platform, cpm  (L19)

const LedgerSource = z.object({
  sourceId: z.string().brand<'SourceId'>(),
  sourceType: z.enum(['SINGLE_TRANSACTION','CONSOLIDATED']),
  accountId: EntityIdSchema,
  documentRef: z.string().nullable(),
  transactionIds: z.array(z.string()),
  coverage: z.object({
    periodStart: IsoDateSchema,
    periodEnd: IsoDateSchema,
    coverageType: z.enum(['POINT_IN_TIME','PARTIAL_PERIOD','FULL_PERIOD']),
    basis: z.enum(['DECLARED','DERIVED']),
  }),
  statedSubtotal: Money.nullable(),
  statedLineCount: z.number().int().nullable(),
  campaigns: z.array(LedgerCampaign),
  completeness: Completeness,     // C-8
  evidence: Evidence,             // D-1
  provenance: Provenance,
  periodDetection: PeriodDetection,
  reconciliation: Reconciliation,
});

const Ledger = z.object({
  schemaVersion: z.literal('1.2.0'),
  period: PeriodSchema,
  sources: z.array(LedgerSource),
  coverageAnalysis: CoverageAnalysis,
});
```

### Entity Registry — canonical (D-2a)

```ts
const Entity = z.object({
  id: EntityIdSchema,
  type: z.enum(['TEAM','PERSON','PROJECT','PLATFORM','OBJECTIVE','ACCOUNT']),
  displayName: z.string(),
  aliases: z.array(z.string()),
  mergedFrom: z.array(EntityIdSchema),
  distinctFrom: z.array(z.object({          // D-2a
    entityId: EntityIdSchema,
    decidedBy: z.string().email(),
    decidedAt: z.string().datetime({ offset: true }),
  })),
});
```

`firstObserved` / `lastObserved` are **not stored** — they are derived from ledgers, so a merge cannot leave them stale.

### Version provenance

```ts
const ProducedBy = z.object({
  schemaVersion: z.string(),
  parserVersion: z.string(),
  entityResolutionVersion: z.string(),
  analyticsVersion: z.string(),
  patternRulesVersion: z.string(),
  rendererVersion: z.string(),
});
```

Present on **every derived artifact**. INV-17 asserts one tuple across the repository.

### Derived artifacts

`Snapshot`, `Consolidated`, `Associations`, `Patterns`, `NamingPatterns`, `Anomalies` (C-9), `AiReview` (cached). All carry `producedBy`. **None carries a wall-clock timestamp** (C-4) — enforced by a schema test asserting no `.datetime()` field exists in any derived schema.

### Canonical serialization (M-1)

```ts
declare function canonicalJson(value: unknown): string;
// keys sorted lexicographically · 2-space indent · trailing \n
// no NaN/Infinity/undefined · arrays pre-sorted by the writer
```

Every write goes through it. A test asserts `canonicalJson(parse(canonicalJson(x))) === canonicalJson(x)`.

---

## 7. Rebuild engine

```
LEDGERS + REGISTRY + VERSIONS
        ↓
    NORMALIZE            (already normalized in ledger — validate only)
        ↓
    ENTITY RESOLUTION    raw tokens → EntityId | UNKNOWN
        ↓
    MONTH FOLD           sources → snapshot        stage 1
        ↓
    HISTORICAL FOLD      snapshots → consolidated  stage 2
        ↓
    ANALYTICS + PATTERNS + HISTORY ANOMALIES       stage 3
        ↓
    RENDER               snapshot → Markdown       stage 4
        ↓
    AI CACHE             keyed by analytics hash   (not a stage)
```

### Stage contract

```ts
type ArtifactKind =
  | 'LEDGER' | 'REGISTRY'
  | 'SNAPSHOT' | 'CONSOLIDATED'
  | 'ASSOCIATIONS' | 'PATTERNS' | 'NAMING_PATTERNS' | 'ANOMALIES'
  | 'MARKDOWN';

interface Stage<I, O> {
  id: string;
  order: 1 | 2 | 3 | 4;
  reads: readonly ArtifactKind[];
  writes: readonly ArtifactKind[];
  run(input: I, ctx: RebuildContext): O;   // pure
}

interface RebuildContext {
  registry: EntityRegistry;
  versions: ProducedBy;
  periods: readonly Period[];
}
```

`run` is pure — no clock, no I/O, no randomness. `RebuildContext` supplies everything that would otherwise be ambient. This is what makes the F12 CI gate possible.

### Stage declarations (C-9)

| Stage | Order | Reads | Writes |
|---|---|---|---|
| `fold-month` | 1 | LEDGER, REGISTRY | SNAPSHOT |
| `consolidate-year` | 2 | SNAPSHOT | CONSOLIDATED |
| `derive-associations` | 3 | CONSOLIDATED | ASSOCIATIONS |
| `derive-patterns` | **4** | CONSOLIDATED, ASSOCIATIONS | PATTERNS, NAMING_PATTERNS |
| `derive-anomalies` | **4** | CONSOLIDATED, ASSOCIATIONS | ANOMALIES |
| `render-markdown` | **5** | SNAPSHOT, ANOMALIES, ASSOCIATIONS | MARKDOWN |

Period-local anomalies are produced inside `fold-month`; history-dependent anomalies only in `derive-anomalies` (C-9).

> **⚠️ C-9a — corrected during Stage 0, by this rule's own lint.**
>
> This table originally placed `derive-associations`, `derive-patterns` and
> `derive-anomalies` all at order 3, while the latter two **read**
> `ASSOCIATIONS`. That is a same-order read — the exact C-9 class of defect,
> sitting in the very specification that introduced the rule to prevent it.
>
> The stage-dependency lint rejected it on its first execution, before any
> pipeline code depended on the ordering. Associations now occupy their own
> tier, making the order total and unambiguous; `StageOrder` is `1|2|3|4|5`.
>
> This is the strongest available argument for sequencing the gates into
> Stage 0: the control caught its own author.

### Confidence in fixed-point (M-2)

```ts
declare function compositeScore(e: AssociationEvidence): Fixed4;
// 0.35·support + 0.30·persistence + 0.15·recency + 0.20·corroboration
// computed on integers scaled ×10⁴; band boundary is `>= 7000`, exact
```

No float ever reaches a band comparison. A fixture table of ~30 hand-computed cases pins every boundary.

### Rebuild scope

```ts
type RebuildScope =
  | { kind: 'MONTH'; period: Period }    // → year → all intelligence → markdown
  | { kind: 'YEAR'; year: number }
  | { kind: 'ALL' };                     // required on any version-tuple change
```

Stage 3 is **always global**: associations span years, so a single-month change still rebuilds all intelligence (M-4).

---

## 8. Concurrency architecture

```ts
async function approve(stage: StagedImport, actor: Session): Promise<ApproveResult> {
  assertRole(actor, 'Approver');
  return withAdvisoryLock('import:lock', 60_000, async () => {
    for (let attempt = 0; attempt < 3; attempt++) {
      const baseSha = await repo.headSha();
      const ledger  = await repo.read(ledgerPath(stage.period), Ledger);

      // C-5: full gate against the state about to be modified
      const gate = validateAgainst(stage, ledger);
      if (!gate.ok) return { aborted: gate.reason };      // never commit

      // C-5a: the operation's target must still be what was reviewed
      if (stage.operation !== 'ADD_SOURCE') {
        const target = ledger.sources.find(s => s.sourceId === stage.targetSourceId);
        if (!target || target.evidence.contentFingerprint !== stage.expectedTargetFingerprint)
          return { aborted: 'TARGET_CHANGED' };            // re-review required
      }

      const files  = buildAll(ledger, stage, registry, versions);
      const result = await repo.commitAtomic({ baseSha, files, ... });
      if ('conflict' in result) continue;                  // re-loop: full revalidation
      return { committed: result.commitSha };
    }
    return { aborted: 'CONFLICT_RETRIES_EXHAUSTED' };
  });
}
```

### Properties

| Property | Mechanism |
|---|---|
| No lost update | Conditional ref update (`force: false`) — the guarantee (K-2) |
| Approval means current state | Full gate re-run inside the loop (C-5) |
| Stale diffs rejected | Target fingerprint check (C-5a) |
| Idempotent retry | Duplicate check inside the gate → `IDENTICAL_SOURCE` → no commit |
| Bounded | 3 attempts, then surfaced as a conflict |
| Lock failure harmless | Advisory only; TTL expiry cannot cause incorrectness |

`validateAgainst` is the **same function** used at analyze time, called with a different ledger. One implementation, two call sites — a second "revalidation" implementation would drift and reopen F6.

---

## 9. Claim validation architecture

The claim-slot registry is a **technical contract enforced at build time**, not documentation.

### Slot kinds — closed set, no free text

```ts
type SlotKind =
  | { kind: 'entityRef';       types: readonly EntityType[] }
  | { kind: 'entityRefList';   types: readonly EntityType[]; min: number; max: number }
  | { kind: 'campaignRefList'; min: number; max: number }
  | { kind: 'metricPath';      unit: 'money'|'ratio'|'count'|'index' }
  | { kind: 'periodRef' }
  | { kind: 'enumValue';       values: readonly string[] }
  | { kind: 'interpretationProse' };   // ⚠ Tier 3 only, allowlisted — R-1
```

**There is no general string slot.** Every slot resolves to a registry reference, an analytics path, a period, or a closed enum. `interpretationProse` is the single labelled escape hatch and is allowlisted by template id.

### Template registry

```ts
interface ClaimTemplate {
  templateId: string;
  claimType: 'OBSERVATION'|'CALCULATION'|'ASSOCIATION'|'ATTRIBUTION'|'COMPARISON'|'PATTERN';
  minTier: 1 | 2 | 3;
  slots: Record<string, SlotKind>;
  requiredEvidence: readonly EvidenceCheck[];
  render(resolved: ResolvedSlots): string;   // deterministic
}

type EvidenceCheck =
  | 'VALUE_MATCHES_PATH'
  | 'ENTITY_EXISTS'
  | 'ARITHMETIC_DECOMPOSITION'    // ATTRIBUTION
  | 'BOTH_PERIODS_RESOLVE'        // COMPARISON
  | 'PERSISTENCE_THRESHOLD';      // PATTERN
```

`CAUSAL` is **absent from `claimType`** — not forbidden by a check, but unrepresentable in the type. Adding it would require editing the union, which is a reviewed change.

### Build-time gate (`tools/check-claim-registry.ts`)

Fails the build when:

1. Any slot uses a kind outside `SlotKind`.
2. `interpretationProse` appears in a template not in `INTERPRETATION_ALLOWLIST`, or with `minTier < 3`.
3. Any `ATTRIBUTION` template omits `ARITHMETIC_DECOMPOSITION`.
4. Any `COMPARISON` template has `minTier < 2`.
5. Any `render` output contains a substituted value not present in `resolved`.

> **This is the F8 lesson converted into an engineering control.** A developer adding `reason: z.string()` to a template does not ship a hallucination risk — they break the build.

### Runtime validation

```
model output → Zod parse (template id + slots)
             → template exists? tier permitted?
             → resolve every slot ref against analytics + registry
             → run requiredEvidence checks
             → deterministic render
             → drop-rate: >20% DEGRADED · >50% discard review
```

The model **never emits a sentence.** It emits `{ templateId, slots }`; the renderer produces prose. Selection and ranking remain the model's job — the valuable part.

### AI review cache (C-6)

```
key = sha256( canonicalJson(analytics) ‖ canonicalJson(producedBy) ‖ promptVersion ‖ modelId )
```

Match → retain. Differ → mark stale; regenerate only on request. Never part of rebuild-equality.

---

## 10. Stage dependency architecture

### The rule

> **No stage may read an artifact written by a stage of equal or later order.**

### Enforcement (`tools/check-stage-graph.ts`)

```ts
for (const s of STAGES)
  for (const kind of s.reads) {
    const producers = STAGES.filter(p => p.writes.includes(kind));
    if (producers.some(p => p.order >= s.order))
      fail(`${s.id} (order ${s.order}) reads ${kind} produced at order ${...}`);
  }
```

`LEDGER` and `REGISTRY` have no producer — they are canonical inputs, which the check treats as order 0.

**Why this exists.** C-9 was invisible until the pipeline was walked in execution order; the schema looked fine. Without this lint, the next added metric that needs history reintroduces it — silently, as empty output rather than an error. The check runs in CI and takes milliseconds.

---

## 11. Authentication and authorization

### Provider

**Auth.js (NextAuth) v5, Google provider, OIDC.** Domain-restricted in the `signIn` callback on the verified `hd` claim — never on the email string, which is user-controlled in appearance. JWT session strategy; `httpOnly` `secure` `sameSite=lax` cookie; 8h idle, 24h absolute.

### Roles

```ts
type Role = 'Viewer' | 'Importer' | 'Approver' | 'Admin';
```

Stored in `config/access.json` in the **application repo**, changed by PR. Auditable change history, no extra infrastructure, and role changes get review.

### Three-layer enforcement

| Layer | Enforces |
|---|---|
| `middleware.ts` | Authenticated or redirect. Coarse gate only |
| Route handler | `assertRole(session, 'Approver')` — **the real gate** |
| Server Component | `assertRole(session, 'Viewer')` on read pages |

```ts
declare function assertRole(session: Session | null, min: Role): asserts session is Session;
```

Typed as an assertion so TypeScript narrows `session` afterwards — forgetting the guard is a type error at the point of use, not a runtime hole.

### Credential isolation

```
Browser ─── session cookie only ───────────────────┐
Route handler ─ GitHub App key · AI key · archive ─┘ never crosses
```

`tools/check-public-env.ts` fails the build if any secret-shaped name appears under `NEXT_PUBLIC_*`.

### Environment

| Variable | Purpose |
|---|---|
| `GITHUB_APP_ID` · `GITHUB_APP_PRIVATE_KEY` · `GITHUB_APP_INSTALLATION_ID` | Data repo write |
| `DATA_REPO_OWNER` · `DATA_REPO_NAME` | Target repository |
| `BLOB_READ_WRITE_TOKEN` | Source archive |
| `KV_URL` · `KV_TOKEN` | Stage, lock, token cache |
| `AI_PROVIDER_API_KEY` · `AI_MODEL_ID` · `AI_PROMPT_VERSION` | AI layer |
| `AI_ENABLED` | Kill switch (§14 test) |
| `AUTH_SECRET` · `AUTH_GOOGLE_ID` · `AUTH_GOOGLE_SECRET` · `AUTH_ALLOWED_DOMAIN` | SSO |

All accessed only through `lib/env.ts`, Zod-validated, failing fast at boot.

### Preview deployments

Behind Vercel Authentication, and pointed at a **separate data repository or branch**. A preview must never write to production canonical data.

---

## 12. FAI design system implementation

### Token pipeline

```
lib/theme/brand.ts        ← 6 confirmed FAI hexes, single file
        ↓ generateRamps()  hold hue+chroma, step lightness
lib/theme/ramps.ts        ← fill · quiet · base · strong · ink
        ↓
lib/theme/semantic.ts     ← light + dark maps
        ↓ build step
app/globals.css           ← CSS custom properties
        ↓
components/               ← semantic tokens ONLY
```

`tools/check-token-usage.ts` fails the build on any `--fai-*` reference outside `lib/theme/`. Without this, the layering degrades within a month.

### Theme resolution

- Blocking inline script in `<head>`, before any stylesheet: reads cookie → `localStorage` → stamps `data-theme` and `color-scheme` on `<html>`. No flash.
- Cookie mirror lets the server render the correct theme on first paint for explicit choices.
- `matchMedia` listener updates only while the selection is `System`.
- Light palette on bare `:root`; dark declared twice — `@media (prefers-color-scheme: dark)` guarded `:root:not([data-theme="light"])`, and `:root[data-theme="dark"]`.
- `body` gets an explicit token background.

### Charts

Chart colours come from the **TypeScript** token module, not runtime CSS-var reads — SVG and CSS cannot drift. Categorical order fixed at five (blue, teal, amber, blue-quiet, teal-strong); red reserved for status; sixth series folds into "Other".

### Contrast gate

`tools/check-contrast.ts` computes WCAG ratios for every semantic pair used for text or UI strokes, in **both** themes, and fails the build below threshold. This is the control for the measured finding that the FAI palette is dark-native — `#FF3131` is additionally asserted never to appear as a small-text token.

---

## 13. Dashboard implementation architecture

### Data flow

```
Server Component
   → lib/github/read (cached, tagged)
   → Zod parse
   → lib/analytics (pure)
   → serialize
   → Client Component (presentation + interactivity only)
```

Analytics run **on the server, per request**. Nothing is precomputed, so there is no cache-invalidation class of bugs. The dataset is small enough that this is the cheaper choice.

### Section contract

Every dashboard section renders as: evidence → then interpretation, with classification visible.

```ts
interface SectionProps<T> {
  data: Classified<T>;
  history: { monthsAvailable: number };
  fallback: 'INSUFFICIENT_HISTORY' | 'UNKNOWN' | 'UNAVAILABLE';
}
```

Making `fallback` **required** means a section cannot be written without deciding what it shows when data is absent — which is how `UNKNOWN` ends up rendered as the literal word rather than as a blank cell.

### Charts

```ts
interface ChartSpec<Datum> {
  form: 'line' | 'bar' | 'dotStrip' | 'statTile';
  series: Array<{ id: EntityId | string; label: string; accessor: (d: Datum) => number | null }>;
  axis: { y: { unit: 'money'|'count'|'ratio' } };   // exactly one — never dual-axis
  emptyState: 'INSUFFICIENT_HISTORY' | 'NO_DATA';
}
```

One y-axis is structurally enforced: there is no second axis field to populate.

### Tables

One `DataTable` primitive: sort, filter, search, CSV export, sticky first column, `overflow-x: auto` container. Below 640px it switches to stacked record cards — a 13-column financial table has no honest phone rendering.

---

## 14. Testing strategy

### The three gates

**1. F12 — rebuild equality (`tests/gates/rebuild.spec.ts`)**

```
fixture data repo → delete all derived → REBUILD_ALL → assert zero diff
```

Runs on **every commit**. The single test protecting INV-04 and INV-16. Also runs `REBUILD_ALL` twice and asserts byte equality (`REBUILD_A == REBUILD_B`), and — per L19 — asserts **only** under a fixed registry and version tuple, never against historical commits.

**2. Claim-slot contract (`tools/check-claim-registry.ts`)**

Build-time. Fails on any free-text slot outside the Tier-3 allowlist, any `ATTRIBUTION` without decomposition, any tier violation.

**3. Stage-dependency lint (`tools/check-stage-graph.ts`)**

Build-time. Fails when any stage reads an artifact produced at equal or later order.

### Regression suite — one test per validated scenario

| Test | Asserts |
|---|---|
| `F1` subsumption | Consolidated over singles blocks even without campaign collision |
| `F2` coexistence | Same-window different-campaign sources both import |
| `F4` merge stability | `campaignLineId` bit-identical before/after merge; associations consolidate |
| `F6` concurrency | Simulated interleaved approve — second aborts on `TARGET_CHANGED` |
| `F8` fabrication | Both attack payloads rejected; second is *unrepresentable* in the schema |
| `F12` rebuild | The gate above |
| `F13` completeness | `NOT_APPLICABLE` + line-count mismatch blocks before human attestation |
| `F16` determinism | Parsing depends only on `(rawName, registry, parserVersion)` |
| `F18` merge + rebuild | Twelve-month merge then full rebuild stays internally consistent |

### Property tests

Money never non-integer · classification monotonicity · fold idempotency · fold order-independence · canonical serialization round-trip · confidence band boundaries exact in fixed-point.

### Fixtures

**Redacted** SOA PDFs — real structure, synthetic names and amounts. No real financial data in the corpus, ever. Covering: single, consolidated, multi-account, wrong month, multi-period, reconciliation mismatch, no subtotal, malformed names, zero impressions, scanned/no-text-layer.

### CI policy

No network. GitHub mocked at the `DataRepo` port; AI replayed from recorded fixtures. **AI prose quality is never asserted** — only that the *validator* behaves correctly on known-good and known-bad payloads. Asserting on model output produces a flaky suite that teaches the team to ignore red builds.

Plus: `AI_ENABLED=false` renders every route (INV-10), and `axe` + contrast run on key routes in both themes.

---

## 15. Delivery sequence

| Stage | Delivers | Proves |
|---|---|---|
| **0** | Two repos, auth, env validation, Zod contracts, token pipeline, **all three gates wired to CI** | The skeleton holds and the controls exist before the code they guard |
| **1** | Archive port, upload flow, `pdf/` + `extract/` with one account template | A real SOA can be read |
| **2** | Period detection, reconciliation, coverage, entity resolution, completeness signals | The gates work |
| **3** | Ledger write, fold, render, atomic commit, review + approve UI | **One real month imported, auditable, rebuildable** |
| **4** | Consolidation, analytics, dashboard, project/team/campaign views | The product is useful |
| **5** | Associations, patterns, anomalies, intelligence views, resolution queue | The product is differentiated |
| **6** | Backfill | Launches at pattern maturity |
| **7** | AI Tier 1 + claim registry *(gated on the AI privacy decision)* | The product is interpretive |

**Stage 0 ships the gates first, deliberately.** The F12 gate must exist before there is derived data to break, or it will be written to match whatever the implementation happens to do.

**Stage 3 is the milestone that matters** — one real month committed, auditable, and rebuildable. Everything after it is addition rather than foundation.

---

## 16. Explicitly not being built

OCR · multi-currency · naming business rules · CRM · attribution · revenue · ROAS · forecasting · predictive optimization · automated campaign or budget changes · network-graph visualizations · a database.

The database migration path, if a §7 scale trigger ever fires: Git remains the system of record; a database becomes a read-model projection rebuilt from `data/**`. The write path and schemas do not change. Adopting one later is not a rewrite.
