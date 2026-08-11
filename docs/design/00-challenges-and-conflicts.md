# 00 — Challenges, Conflicts, and Where I Disagree With the Brief

> **v1.1 status:** all twelve challenges were **accepted**. One mechanism changed: **C2's `sourcingMode` flag is superseded by the Source Coverage Model** ([v1.1 §6](./ARCHITECTURE-FREEZE-v1.1.md)) — same intent, far more precise. Note the correction recorded there: *bare interval overlap is not evidence of double-counting*; only campaign collision and subsumption block.

The brief asked me to challenge assumptions, identify conflicts between requirements, and recommend the better solution rather than blindly following both. This document is that work. Everything downstream is designed around these conclusions.

Each item states the conflict, why it matters, and the recommendation. Twelve are material. Nothing here is a style preference.

---

## C1. "One PDF replaces the month" contradicts "single SOA transactions exist"

**The conflict.** §3 of the brief says a source can be a *single SOA transaction*. §9 says each month has one canonical record, and §10 shows a REPLACE MONTH workflow. If August has five single-transaction SOAs, uploading the second one under a replace model destroys the first. Under an append model, re-uploading a corrected version of the second duplicates it.

**Why it matters.** This is the single most consequential modelling decision in the system. Getting it wrong means silent financial data loss — the exact failure the validation gate exists to prevent.

**Recommendation — the month is a fold over a set of sources.**

```
Month 2026-08
├── source A  (single transaction, invoice INV-4471)
├── source B  (single transaction, invoice INV-4488)
└── source C  (single transaction, invoice INV-4502)
                    ↓ deterministic fold
        canonical monthly record 2026-08
```

The monthly record is *derived*, never authored. Import operations are `ADD_SOURCE`, `REPLACE_SOURCE`, and `REMOVE_SOURCE` — never "replace month" except as sugar for "replace the entire source set", which is only offered for consolidated SOAs. Re-running the fold over the same source set MUST produce byte-identical output.

**Consequence.** A `sources[]` array becomes a first-class part of the monthly JSON schema, and reconciliation happens twice: per source, and across the folded month.

---

## C2. A consolidated SOA and single SOAs for the same month will double-count

**The conflict.** Not stated in the brief at all. If August has three single-transaction SOAs already imported and someone then imports the August consolidated SOA, the naive result is 2× spend. This is a data-integrity bug that reconciliation *will not catch*, because each source reconciles perfectly against itself.

**Recommendation.** A period carries a `sourcingMode`: `TRANSACTION_SOURCED` or `CONSOLIDATED_SOURCED`. Mixing modes within one period is a hard block requiring explicit user resolution — either drop the singles and keep the consolidated, or reject the consolidated. The system MUST NOT resolve this automatically, and MUST NOT silently sum across modes.

---

## C3. Putting data in the app repository couples imports to deployments

**The conflict.** §51 proposes `data/`, `consolidated/`, and `intelligence/` inside the application repository. On Vercel, a push to that repo triggers a build. So every SOA import triggers a redeploy — of a dashboard whose content did not change in a way that requires rebuilding. Worse, it makes the data's git history unreviewable (buried among code commits) and forces anyone with data-write access to have code-write access.

**Recommendation — two repositories.**

| Repository | Contents | Access |
|---|---|---|
| `soa-marketing-intelligence` (this repo) | Application code, schemas, design docs | Engineers |
| `marketing-intelligence-data` (new, **private**) | `data/`, `consolidated/`, `intelligence/` | App service identity (write); finance/marketing reviewers (read) |

The application reads data at **request time** via the GitHub Contents API with tag-based cache revalidation — not at build time. An import therefore changes the dashboard within one revalidation, with no deployment.

Trade-off accepted: two repos to provision and a schema-version handshake between them. Mitigated by pinning `schemaVersion` in every written file and validating on read.

*If you reject this*, the fallback is a single repo with a Vercel Ignored Build Step that skips builds for commits touching only `data/**` — workable, but it leaves the access-control and history-noise problems unsolved. See the open questions.

---

## C4. "No database" is right — but the system still needs two pieces of ephemeral storage

**The conflict.** §48 asks me to think critically about whether a database is needed and to prefer the simpler Git-native architecture. I agree with the conclusion. But the brief's own workflow (§32–33) requires ANALYZE and APPROVE to be separate steps, and Vercel functions are stateless. Something must hold the extraction candidate between them.

Re-running extraction at approval time is not an option: with any LLM in the extraction path it is non-deterministic, so the user would approve one set of numbers and commit a different set. That is disqualifying.

**Recommendation — accept exactly two non-Git stores, both explicitly *not* sources of truth:**

| Store | Holds | TTL | Rebuildable? |
|---|---|---|---|
| Vercel Blob | The uploaded PDF, private | 30 days | Yes — re-upload |
| Vercel KV | The staged extraction record + validation result | 24 hours | Yes — re-analyze |

Both are caches with a rebuild path. Losing either loses no committed data. This is *not* a database in the sense §48 warns about: nothing queries them, nothing joins them, and the dashboard never reads them.

---

## C5. PDFs should not go into Git

**The conflict.** "GitHub remembers the system" (§2) plus "PDF is evidence" (§11) implies committing the PDFs. Two problems: Git is a poor binary store (every revision is retained forever, repo grows unboundedly), and — more seriously — SOA PDFs contain confidential financial data that, once committed, **cannot be removed** without rewriting history across every clone.

**Recommendation.** Git stores the *evidence chain*, not the evidence blob: SHA-256 hash, filename, byte size, page count, upload timestamp, uploader identity, and a Blob pointer. The PDF itself lives in private Vercel Blob storage under a documented retention policy. The hash makes tampering detectable; the pointer makes retrieval possible; the repository stays clean and purgeable.

---

## C6. The Contents API cannot write a month atomically

**The conflict.** An import touches at minimum `2026-08.json`, `2026-08.md`, `2026.json` (consolidation), and up to three files under `intelligence/`. The GitHub Contents API writes one file per commit. Six files = six commits, and a failure at commit four leaves the repository in a state where the monthly record and the consolidated dataset disagree.

**Recommendation.** Use the **Git Data API**: create blobs → build a tree from the base tree → create one commit → update the ref with `force: false`. One import = one commit = one atomic state transition. A rejected ref update (someone else committed meanwhile) triggers recompute-from-fresh-base and retry, bounded at 3 attempts, serialized behind a short-lived KV lock.

---

## C7. "AI must not be required" conflicts with "AI extracts the PDF"

**The conflict.** §47 says the system must work if AI is unavailable. But robust extraction from heterogeneous SOA PDFs realistically needs an LLM for the cases where deterministic table parsing fails.

**Resolution — these are two different AI roles and only one of them is load-bearing.**

| Role | Failure mode when AI is down | Acceptable? |
|---|---|---|
| **Extraction assist** — reads the PDF, emits a structured candidate | New imports blocked. Existing data, analytics, dashboard unaffected. | Yes |
| **Interpretation** — writes the AI Performance Review from validated analytics | Review section shows "unavailable". Everything else renders. | Yes |

§47's requirement is satisfied: nothing already committed depends on AI, and the dashboard never calls an AI provider on a read path. Extraction-AI unavailability degrades *ingestion*, not the product.

---

## C8. The brief never says who is allowed to use this

**The gap.** Sections 45 covers GitHub credentials thoroughly and says nothing about application users. This is a system displaying confidential marketing spend, deployed on a public-internet URL.

**Recommendation.** Authentication is MVP-blocking, not a nice-to-have. Google Workspace SSO restricted to the corporate domain, with four roles:

| Role | Can |
|---|---|
| Viewer | Read dashboard |
| Importer | Upload, analyze, stage |
| Approver | Everything above **+ write to GitHub** |
| Admin | + manage entity registry and aliases |

The GitHub write is the privileged operation and is gated on Approver. The data repository is private. No public deployment, ever — including preview deployments, which must sit behind Vercel Authentication.

---

## C9. Association confidence must be a formula, not a vibe

**The conflict.** §17 shows an association object with `"confidence": "high"` and says the numbers are illustrative. If confidence is assigned by an LLM, then INFERRED facts have no reproducible basis and the whole fact-vs-inference model (§15) collapses — you would be unable to explain to management why Team Ysa is "high confidence" on The Levels.

**Recommendation.** Association confidence is computed by a pure, deterministic, unit-tested function of support, persistence, and recency, with hard volume gates. No AI involvement whatsoever. The formula is specified in [04-intelligence.md](./04-intelligence.md#17-association-model). A consequence worth stating plainly: **with one month of data, no association can exceed LOW.** That is correct behaviour and it aligns with the maturity model in §24.

---

## C10. Money as floating point will break reconciliation

**Not in the brief, and it would bite in week one.** `0.1 + 0.2 !== 0.3`. A reconciliation gate that compares floats will produce spurious ₱0.01 failures and erode trust in the gate itself.

**Recommendation.** All monetary values are stored and computed as **integer centavos** (`amountMinor`), with `currency: "PHP"` explicit on every money object. Formatting to `₱` happens only at the presentation boundary. Reconciliation compares integers with a default tolerance of exactly zero.

Related: `CPM` where `impressions === 0` is `null`, never `Infinity` or `0`. And aggregate CPM is `sum(spend) / sum(impressions) × 1000` — **never** the average of per-campaign CPMs, which is a different and wrong number.

---

## C11. "Team Ysa" and "team ysa" are the same team, and the system will not know that

**The gap.** §16–§20 model relationships between entities but never define entity identity. Campaign names are free text typed by humans across months; casing, spacing, and spelling will drift. Without canonical identity, the pattern engine will report Team Ysa as three different teams with three weak associations instead of one strong one — which is worse than useless, because it looks like data.

**Recommendation.** An **entity registry** (`intelligence/entities.json`) mapping canonical IDs to display names and observed aliases. Resolution order: exact alias → normalized alias (lowercase, collapse whitespace, strip punctuation) → fuzzy candidate flagged for human confirmation → new entity. Fuzzy matches are *never* auto-merged; they surface in the review step. Merging two entities is an Admin action that triggers a full derived-artifact rebuild.

---

## C12. A consolidated SOA may span more than one month

**The gap.** §4 assumes exactly one detected month. A consolidated statement covering Q3, or a document straddling a period boundary, has no single answer.

**Recommendation.** Period detection returns a *set*. If the set has more than one member with material evidence weight, the result is `MULTI_PERIOD` and the import is **blocked** in MVP with an explicit message. Splitting multi-period documents is a Phase 2 capability; guessing is never acceptable.

---

## Two smaller items, recorded for completeness

**Timezone.** Month boundaries are evaluated in `Asia/Manila`. A campaign ending 2026-08-31 23:00 Manila is August. Without an explicit zone, UTC parsing would silently move it to September. All stored timestamps are ISO-8601 with offset.

**Markdown drift.** §12 assigns Markdown a real role. If Markdown is ever hand-edited it will diverge from JSON and the two "sources of truth" will disagree. Markdown MUST be generated from JSON, MUST carry a generation banner and the SHA-256 of its source JSON, and regeneration MUST be byte-idempotent — enforced by a test.

---

## Summary of departures from the brief

| # | Brief says | This design does | Severity |
|---|---|---|---|
| C1 | Replace the month | Fold a set of sources into the month | Structural |
| C2 | — | Block mixed sourcing modes per period | Structural |
| C3 | `data/` in the app repo | Separate private data repository | Structural |
| C4 | No database | No database + two explicit ephemeral caches | Clarification |
| C5 | GitHub remembers everything | PDFs in Blob, evidence chain in Git | Compliance |
| C6 | Write to GitHub | One atomic commit via the Git Data API | Correctness |
| C7 | AI must not be required | Two AI roles; only ingestion depends on one | Clarification |
| C8 | (silent) | App auth + four roles are MVP-blocking | Security |
| C9 | `confidence: "high"` | Deterministic formula, no AI | Integrity |
| C10 | (silent) | Integer centavos everywhere | Correctness |
| C11 | (silent) | Entity registry with alias resolution | Integrity |
| C12 | One detected month | Period *set*; multi-period blocks | Correctness |

None of these expand scope. C1, C3, and C9 *reduce* it, by removing workflows that cannot be made correct.
