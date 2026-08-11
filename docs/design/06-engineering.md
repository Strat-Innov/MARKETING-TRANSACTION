# 06 — Engineering

> **⚠️ v1.1:** the **authentication mechanism is now fully specified** in [v1.1 §10](./ARCHITECTURE-FREEZE-v1.1.md) — OIDC provider, session handling, three-layer enforcement, role storage, credential isolation, and audit. §31 below states the roles; v1.1 §10 states how they are enforced. Repository structure also changes: the data repo is `SOA-MARKETING-INTELLIGENCE-DATA` and now stores `YYYY-MM.ledger.json` alongside the snapshot.

Covers deliverables 31–36.

---

## 31. Security Architecture

### Threat model

This system holds confidential marketing financial data for a real company and can write to a repository. The four threats that matter:

1. Unauthorized read of spend data
2. Unauthorized or accidental write to the data repository
3. Credential exposure (GitHub token, AI key, Blob token)
4. Confidential data leaving the boundary through the AI provider

### Application authentication (C8 — MVP-blocking)

- **Google Workspace SSO**, restricted to the corporate domain. No password auth, no magic links, no open sign-up.
- Session cookies: `httpOnly`, `secure`, `sameSite=lax`, short-lived with refresh.
- **Preview deployments sit behind Vercel Authentication.** A preview URL is a public URL.

### Roles

| Role | Read dashboard | Upload / analyze | Approve → GitHub write | Manage entities |
|---|---|---|---|---|
| Viewer | ✓ | | | |
| Importer | ✓ | ✓ | | |
| Approver | ✓ | ✓ | ✓ | |
| Admin | ✓ | ✓ | ✓ | ✓ |

Roles are checked **server-side in the route handler**, never in the client. A hidden button is not access control.

### Credential handling

| Secret | Storage | Exposure |
|---|---|---|
| GitHub App key / fine-grained PAT | Vercel env, server-only | Never leaves route handlers |
| AI provider key | Vercel env, server-only | Never leaves route handlers |
| Blob read/write token | Vercel env, server-only | Client receives only a short-lived scoped upload token |
| SSO client secret | Vercel env, server-only | — |

Hard rules:

- **No secret may ever appear in a `NEXT_PUBLIC_*` variable.** Enforced by a CI grep.
- The GitHub credential is scoped to **one repository**, `contents: read/write` only. Not org-wide, not `admin`, not `workflow`.
- Rotation is an operational runbook with no code change required.
- No secret is logged. Log redaction covers `token`, `key`, `secret`, `authorization`.

### Repository security

- The data repository is **private**. Branch protection on `main`; the app identity is the only writer.
- **PDFs are never committed** (C5). Once in git history, confidential financial documents cannot be removed without rewriting history everywhere.
- Secret scanning and push protection enabled on both repositories.

### Upload security

- Content-type and magic-byte validation; extension alone is not trusted.
- Size cap (25 MB) and page cap (200) enforced before parsing.
- PDF parsing runs in the serverless function with no shell-out, no external process, and no evaluation of embedded JavaScript.
- Blob storage is private with no public URLs; access is proxied through an authenticated route.

### AI boundary

- The interpretation layer receives **validated analytics JSON only** — never the PDF, never raw source text.
- Model output is untrusted input: schema-validated, then claim-validated (§23), before rendering.
- Provider, model, and data-retention posture are configuration and must be reviewed against policy — see the open question in [08](./08-decisions-and-open-questions.md).
- The system must remain fully functional with the AI layer disabled by env flag. A kill switch exists and is tested.

---

## 32. Error Handling

### Principle

Every failure resolves to a named state with a user-facing explanation and a next action. No raw stack traces, no bare "Something went wrong", no silent swallowing.

### PDF and extraction

| State | User sees |
|---|---|
| `PDF_INVALID` | Not a readable PDF. Re-export and retry |
| `PDF_ENCRYPTED` | Password-protected. Supply an unlocked copy |
| `PDF_NO_TEXT_LAYER` | Scanned image; OCR is not supported in this version |
| `PDF_TOO_LARGE` | Exceeds 25 MB / 200 pages |
| `NOT_AN_SOA` | Does not match SOA structure. Confirm the document type |
| `EXTRACTION_INCOMPLETE` | Extracted N of M expected lines — with the discrepancy shown |

### Validation

`MONTH_MISMATCH` · `PERIOD_UNDETERMINED` · `PERIOD_CONFLICT` · `MULTI_PERIOD` · `RECONCILIATION_FAILED` · `IDENTICAL_SOURCE` · `SOURCING_MODE_CONFLICT` · `DUPLICATE_CAMPAIGN_ACROSS_SOURCES` · `UNRESOLVED_ENTITY` · `MISSING_REQUIRED_FIELD`

Each renders as **what happened · why · what you can do**, with the offending values shown.

### GitHub

| State | Behaviour |
|---|---|
| `GITHUB_AUTH_FAILED` | Import blocked; operator alert. Not a user-fixable error |
| `GITHUB_UNAVAILABLE` (read) | Serve last cached snapshot **with a staleness banner** |
| `GITHUB_UNAVAILABLE` (write) | Stage preserved; user retries. Nothing is lost |
| `GITHUB_REF_CONFLICT` | Recompute from fresh base, retry ≤3, then surface |
| `GITHUB_WRITE_FAILED` | Atomic — nothing partially written (C6). Stage preserved |

The stage surviving every write failure is what makes the write path safe to retry.

### AI

| State | Behaviour |
|---|---|
| `AI_UNAVAILABLE` | Review section: "Not generated." Dashboard fully functional |
| `AI_SCHEMA_INVALID` | Review discarded; treated as unavailable |
| `AI_CLAIMS_DEGRADED` | >20% claims dropped → banner, partial review shown |
| `AI_CLAIMS_REJECTED` | >50% dropped → review discarded entirely |
| `AI_RATE_LIMITED` | Backoff and retry; never blocks a read path |

**Analytics never depend on AI.** This is verified by a test that renders every dashboard route with the AI layer disabled.

---

## 33. Repository Structure

### Application repository (`this repo`)

```
soa-marketing-intelligence/
├── app/
│   ├── (dashboard)/
│   │   ├── page.tsx                 dashboard
│   │   ├── campaigns/
│   │   ├── projects/[id]/
│   │   ├── teams/[id]/
│   │   ├── trends/
│   │   └── intelligence/
│   ├── upload/
│   │   └── [stageId]/{validation,review}/
│   ├── settings/
│   └── api/
│       ├── import/{upload-url,analyze,stage,approve,discard}/
│       ├── ai/review/
│       └── entities/merge/
├── components/
│   ├── ui/            primitives — semantic tokens only
│   ├── dashboard/     KPI cards, section shells
│   ├── charts/        chart components + token-driven palette
│   ├── tables/        data table, filters, responsive card fallback
│   ├── validation/    gate results, evidence display
│   └── intelligence/  association cards, confidence chips
├── lib/
│   ├── pdf/           text extraction, layout heuristics
│   ├── soa/           identification, type detection, period detection
│   ├── extract/       deterministic parsers + AI-assist adapter
│   ├── entities/      registry, alias resolution, merge
│   ├── naming/        pattern matcher, pattern registry
│   ├── validation/    gates, reconciliation, identity
│   ├── fold/          sources → monthly record (pure)
│   ├── analytics/     all metric computation (pure)
│   ├── patterns/      associations, confidence, anomalies (pure)
│   ├── render/        JSON → Markdown (pure)
│   ├── github/        read (cached) + write (Git Data API)
│   ├── ai/            prompts, client, claim validator
│   ├── theme/         token definitions, theme script
│   └── schema/        Zod schemas, shared types
├── schema/            published JSON Schema files
├── tests/
│   ├── unit/
│   ├── fixtures/      redacted SOA PDFs + golden outputs
│   └── e2e/
└── docs/design/       this design
```

### Changes from the brief's proposal, and why

| Change | Reason |
|---|---|
| `data/`, `consolidated/`, `intelligence/` moved to a separate repo | C3 — decouples imports from deploys, separates access control |
| `lib/entities/` added | C11 — entity resolution is a first-class concern, not a helper |
| `lib/fold/` added | C1 — the fold is the most correctness-critical function in the system and deserves its own module and test suite |
| `lib/render/` added | Markdown generation is a pure function, not a template detail |
| `lib/extract/` split from `lib/pdf/` | Separates "get text out of a PDF" from "understand an SOA" — different failure modes, different tests |
| `components/ui/` added | The enforcement point for "semantic tokens only" |

### Data repository

As specified in [01 §7](./01-architecture.md#7-github-architecture).

---

## 34. Naming Conventions

| Thing | Convention | Example |
|---|---|---|
| Data files | `YYYY-MM.{json,md}` | `2026-08.json` |
| Consolidated | `YYYY.json` | `2026.json` |
| Intelligence | kebab-case | `naming-patterns.json` |
| Routes | Plural resource nouns, kebab | `/projects/[id]`, `/api/import/approve` |
| Components | PascalCase, one per file | `AssociationCard.tsx` |
| Hooks | `use` prefix | `useThemePreference.ts` |
| Pure functions | Verb-first | `computeAssociationScore`, `foldMonth`, `renderMonthly` |
| Predicates | `is` / `has` / `can` | `isReconciled`, `hasSufficientHistory` |
| Zod schemas | `PascalCaseSchema` | `MonthlyRecordSchema` |
| Types | PascalCase, no `I` prefix | `MonthlyRecord` |
| Analytics fields | camelCase, stable, machine-readable | `spendByProject`, `averageCpm` |
| Enum values | `SCREAMING_SNAKE_CASE` | `SINGLE_TRANSACTION` |
| Error codes | `BLK_` / `ANOM_` / domain prefix | `BLK_MONTH_MISMATCH` |
| Entity IDs | `prefix_slug` | `team_ysa` |
| CSS tokens | `--fai-*` (brand) → `--theme-*` → `--color-*` / `--chart-*` | |
| Env vars | `SCREAMING_SNAKE`; secrets never `NEXT_PUBLIC_` | `GITHUB_DATA_REPO` |
| Commits (app) | Conventional Commits | `feat(validation): add period conflict detection` |
| Commits (data) | `data(YYYY-MM): <operation> — <n> campaigns, PHP <total>` + trailers | see [01 §7](./01-architecture.md#commit-message-format) |

**Never renamed once published:** analytics field names, enum values, entity ID prefixes, and error codes. They appear in committed JSON and in git history; renaming them silently invalidates historical records.

---

## 35. Coding Standards

### TypeScript

- `strict: true`, plus `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`.
- **`any` is banned** in `lib/`. `unknown` at boundaries, narrowed by Zod.
- No non-null assertions (`!`) in the data path.
- Money is a branded type: `type Minor = number & { readonly __brand: 'Minor' }` — makes it a compile error to add centavos to impressions.
- `Classified<T>` wraps every inferential value (§18).

### Server / client separation

- Data reads happen in Server Components. Client Components receive serialized props.
- No client component imports from `lib/github/`, `lib/ai/`, or anything touching credentials — enforced by an ESLint boundary rule.
- `"use client"` requires a stated reason in a comment: interactivity, or browser API.

### Validation strategy

One Zod schema per contract, used three ways: static type via `z.infer`, runtime parse at every boundary, and JSON Schema emission for `schema/`. Boundaries that parse: file upload, extraction output, AI output, GitHub read, GitHub write (pre-commit), and API request bodies.

### Purity

Everything in `lib/fold/`, `lib/analytics/`, `lib/patterns/`, and `lib/render/` is pure: no `Date.now()`, no `Math.random()`, no I/O, no env reads. Time and identity are passed in as arguments. This is what makes the determinism tests possible.

### Error handling

- Domain failures are typed results (`Result<T, DomainError>`), not thrown exceptions.
- Exceptions are reserved for programmer error and infrastructure failure.
- Every `catch` either handles or re-throws with context. Empty catch blocks are a lint error.

### Accessibility

- Semantic HTML; landmarks; one `h1` per page.
- All interactive elements keyboard-reachable with a visible focus ring meeting 3:1 against the adjacent surface.
- Colour is never the only carrier of meaning — status always ships with icon + text (§29).
- Charts have an accessible table equivalent.
- Contrast verified in **both** themes as part of CI, not by eye.

### Other

- Environment variables accessed only through a typed, validated `lib/env.ts` that fails fast at boot on a missing required var.
- Prefer boring composition over abstraction. No metaprogramming in the data path.
- Comments explain *why*; the code explains *what*.

### Git workflow

`main` protected. Short-lived feature branches. PRs require: type-check, lint, unit tests, determinism tests, and contrast checks green. Squash merge.

---

## 36. Testing Strategy

### Layers

| Layer | Scope | Runs |
|---|---|---|
| Unit | Pure functions | Every commit |
| Contract | Zod schemas vs fixtures | Every commit |
| Determinism | Idempotency and rebuild-equality | Every commit |
| Golden file | Extraction and rendering snapshots | Every commit |
| Integration | Route handlers with GitHub mocked | Every commit |
| E2E | Upload → validate → review → approve | Pre-merge |
| Accessibility | Automated axe + contrast, both themes | Pre-merge |

### The tests that actually protect this system

These are the ones worth naming explicitly, because each maps to a specific way this design fails:

1. **Fold idempotency.** `foldMonth(sources)` twice → byte-identical. Protects C1.
2. **Fold order-independence.** Shuffled source order → identical output.
3. **Consolidation rebuild equality.** Delete `consolidated/` and `intelligence/`, rebuild, `git diff` must be empty. Protects the derived-data claim.
4. **Markdown round-trip.** `renderMonthly(json)` equals the committed `.md`, byte for byte.
5. **Money arithmetic.** Property test: no operation on `Minor` produces a non-integer, and no float ever enters the reconciliation path. Protects C10.
6. **CPM edge cases.** Zero impressions → `null`. Aggregate CPM ≠ mean of CPMs.
7. **Association confidence fixture table.** ~30 hand-computed cases covering every band boundary and gate. Protects C9.
8. **Cold-start ceiling.** One month of data → no association exceeds `LOW`.
9. **Classification monotonicity.** Property test: no analytics function returns a classification stronger than its weakest input. Protects §18.
10. **Claim validator.** Fabricated model outputs — invented numbers, non-existent campaign IDs, forbidden metrics, upgraded classifications — must all be dropped. Protects §23.
11. **AI-disabled render.** Every route renders with the AI kill switch on. Protects §47 of the brief.
12. **Period detection matrix.** Fixture table across evidence combinations, including filename-only (must block) and multi-period (must block).
13. **Duplicate decision matrix.** All eight rows of the §15 table.
14. **Atomic write.** Simulated failure at each Git Data API step leaves the ref unmoved.
15. **Contrast.** Every semantic token pair used for text or UI strokes, in both themes, meets its threshold.

### Fixtures

A corpus of **redacted** SOA PDFs — real structure, synthetic entity names and amounts — covering: single transaction, consolidated, multi-account, wrong month, multi-period, reconciliation mismatch, malformed campaign names, zero-impression campaigns, and a scanned/no-text-layer document.

Redaction is mandatory. No real financial data in the test corpus, ever.

### CI policy

No network calls in CI. GitHub is mocked; the AI provider is replayed from recorded fixtures. AI output quality is not asserted — only that the **validator** behaves correctly on known-good and known-bad payloads. Asserting on model prose would produce a flaky suite that teaches the team to ignore red builds.
