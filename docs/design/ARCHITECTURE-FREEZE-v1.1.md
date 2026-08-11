# Design v1.1 — Architecture Freeze

> ## ⚠️ VALIDATED WITH CONDITIONS — see [`VALIDATION-v1.1.md`](./VALIDATION-v1.1.md)
>
> Failure-scenario validation found **6 of 18 scenarios failing as frozen**, including the critical one:
>
> **F12 FAILS.** The ledger schema in §5 below stores `campaignLineIds` — identifiers only — not campaign facts. Source Ledgers + Entity Registry are therefore **not** currently sufficient to rebuild derived state, and after PDF retention expires the data is unrecoverable. **INV-04 and INV-16 do not hold as written.**
>
> Eight architecture-level corrections (C-1…C-8) are required. **None changes a locked decision**; six strengthen them. No correction has been applied — this document remains as frozen.

**Status:** FROZEN — conditionally validated. Corrections pending as v1.2.
**Supersedes:** v1.0 (documents 00–08) where they conflict. This document is authoritative.
**Next step:** validate the frozen design against failure scenarios (§16). Implementation does not begin until that passes.

---

## 1. How to read this

v1.0 documents 00–08 remain the detailed reference. This document records:

- the **eighteen locked decisions** (§2), which may not be changed without a formal unfreeze (§15);
- the **answered questions** (§3);
- **nine v1.1 changes** (§4–§13), each specified in full and superseding the corresponding v1.0 section;
- what deliberately **did not** change (§14).

Where a v1.0 section is superseded, it is named explicitly.

---

## 2. Locked decision register

| ID | Decision | Source |
|---|---|---|
| **L1** | Vercel is the application and processing layer | v1.0 §6 |
| **L2** | GitHub is the versioned knowledge layer | v1.0 §7 |
| **L3** | Application and financial data live in **separate repositories** | C3 · Q1 answered |
| **L4** | A reporting month is a **collection of validated sources**, never a single file | C1 |
| **L5** | Source operations are **ADD / REPLACE / REMOVE / REBUILD** | §7 below |
| **L6** | One import is **one atomic commit** via the Git Data API | C6 |
| **L7** | All validation is **deterministic**. AI participates in no gate | v1.0 §12 |
| **L8** | Association confidence is **deterministic and formula-driven**. AI explains it; AI never assigns it | C9 · §9 below |
| **L9** | An **entity registry** provides canonical identity. Fuzzy matches suggest, never merge | C11 · §12 below |
| **L10** | **Source coverage and overlap detection** is a validation gate | §6 below |
| **L11** | Monetary values are **integer minor units** with explicit currency | C10 |
| **L12** | **PDFs are never permanently stored in Git.** Source metadata and hash only | C5 |
| **L13** | **Authentication and authorization are required.** GitHub write credentials never reach the browser | C8 · §10 below |
| **L14** | FAI **semantic design-token system**: brand → derived ramps → semantic → components | v1.0 §29 |
| **L15** | **Light / Dark / System** theme preference, persisted, no flash | v1.0 §28 |
| **L16** | **AI capability scales with historical evidence.** Three tiers | §8 below |
| **L17** | **Historical backfill is supported** | Q6 answered · §11 below |
| **L18** | **Facts ≠ calculations ≠ inference.** OBSERVED / CALCULATED / INFERRED / UNKNOWN, one-way | v1.0 §18 |

---

## 3. Answered questions

| Q | Answer | Effect |
|---|---|---|
| **Q1** — separate data repository? | **Yes.** `MARKETING-TRANSACTION` = application repo. `SOA-MARKETING-INTELLIGENCE-DATA` = private data repo | L3 locked; §13 |
| **Q2** — SOA data to a third-party AI? | **Structured analytical context only — never raw SOA PDFs.** Provider and privacy posture require explicit approval before the AI layer is built | §8; remains a build-gate |
| **Q3** — do consolidated SOAs occur? | Implicitly **yes** — the coverage model is built to handle mixed single + consolidated | §6 |
| **Q4** — one approver or two? | Not raised; **single Approver assumed**. Cheap to extend if wrong | §10 |
| **Q5** — scanned PDFs? | Not raised; **blocked in MVP**, OCR deferred | unchanged |
| **Q6** — historical backfill? | **Yes.** High value — Day 1 launches with historical context | L17; §11 |
| **Q7** — companion typeface? | Not raised; **neutral system-stack sans with `tabular-nums`** for UI and tables, League Spartan for wordmark and headings ≥24px | v1.0 §29 |

Q2 is the one remaining **build-gate**: the AI layer is not implemented until provider and privacy posture are approved. Everything else proceeds.

---

## 4. Change 1 — Terminology

Adopted, because it clarifies what each layer actually contains.

```
        SOA SOURCES
             ↓
      SOURCE VALIDATION
             ↓
       SOURCE LEDGER            ← canonical record of what was imported
             ↓
  MONTHLY INTELLIGENCE SNAPSHOT ← derived: data + calculations + patterns + anomalies + AI
             ↓
     ANNUAL CONSOLIDATION
             ↓
    HISTORICAL INTELLIGENCE
```

| v1.0 term | v1.1 term |
|---|---|
| Monthly record | **Monthly Intelligence Snapshot** (or *snapshot*) |
| `sources[]` inside the monthly record | **Source Ledger**, its own artifact |
| Monthly JSON | Snapshot JSON |
| `MonthlyRecord` (type) | `MonthlySnapshot` |
| `foldMonth()` | `buildSnapshot()` |

Naming is normative: these names appear in file paths, type names, commit trailers, and the UI. Renaming later is expensive because they land in committed data.

---

## 5. Change 2 — The Source Ledger becomes a separate canonical artifact

**Supersedes v1.0 §10** (which embedded `sources[]` inside the monthly record).

### Why

The ledger is *input*; the snapshot is *output*. v1.0 mixed them in one file, which broke the invariant that derived data is disposable — you could not delete the snapshot and rebuild it, because the sources lived inside it.

### Layout

```
data/2026/
├── 2026-08.ledger.json    ← CANONICAL   the validated sources for this period
├── 2026-08.json           ← DERIVED     Monthly Intelligence Snapshot
└── 2026-08.md             ← DERIVED     human-readable rendering
```

### The resulting invariant

> **The canonical surface of the data repository is exactly two things: the source ledgers, and the entity registry.**
>
> Everything else — snapshots, Markdown, consolidations, associations, patterns, naming patterns — is derived and can be deleted and rebuilt byte-identically.

This is a stronger guarantee than v1.0 offered, it makes `REBUILD_MONTH` trivial, and it makes disaster recovery a single well-defined operation. A CI test asserts it: delete every derived file, rebuild from ledgers + registry, `git diff` must be empty.

### Ledger schema

```jsonc
{
  "schemaVersion": "1.1.0",
  "period": "2026-08",
  "sources": [
    {
      "sourceId": "src_2026-08_9f2c1ae4b7d0",
      "sourceType": "SINGLE_TRANSACTION",
      "accountId": "acct_fai-meta-ads",
      "documentRef": "INV-4488",
      "transactionIds": ["TXN-88213"],

      "coverage": {
        "periodStart": "2026-08-01",
        "periodEnd":   "2026-08-05",
        "coverageType": "PARTIAL_PERIOD",
        "basis": "DECLARED"
      },

      "provenance": {
        "sourceHash": "sha256:9f2c1ae4…",
        "contentFingerprint": "sha256:71ba03…",
        "fileName": "August_2026.pdf",
        "pageCount": 4,
        "blobUrl": "blob://soa/2026-08/9f2c1ae4.pdf",
        "blobRetentionUntil": "2026-10-01",
        "uploadedAt": "2026-09-01T09:02:10+08:00",
        "uploadedBy": "ops@example.com",
        "approvedBy": "manager@example.com",
        "approvedAt": "2026-09-01T09:14:22+08:00"
      },

      "extraction": { "method": "DETERMINISTIC", "assistModel": null },
      "periodDetection": { /* v1.0 §13 */ },
      "reconciliation": { /* v1.0 §14 */ },
      "campaignLineIds": ["cmp_2026-08_4a1f88c2de01", "…"],
      "statedSubtotal": { "amountMinor": 1620000, "currency": "PHP" }
    }
  ],
  "coverageAnalysis": { /* §6 */ }
}
```

`campaignLineIds` is denormalized into the ledger deliberately: overlap detection needs it without loading the snapshot, and the ledger must be independently meaningful.

> **⚠️ VALIDATION FINDING C-1 — this schema is incomplete and blocks F12.**
>
> Storing only `campaignLineIds` makes the ledger a *manifest* of what was imported rather than the *canonical record of what the source contained*. The campaign facts — raw name, spend, impressions, dates — exist **only** in the derived snapshot, so deleting snapshots destroys them irrecoverably once PDF retention lapses.
>
> The ledger must instead carry a full `campaigns[]` array per source (raw name, normalized name, spend, impressions, date range). Resolved entities and calculated metrics stay **out** — they are recomputed at rebuild time, which is exactly what makes entity merges and parser upgrades propagate correctly.
>
> See [`VALIDATION-v1.1.md`](./VALIDATION-v1.1.md) §F12 and §5.

---

## 6. Change 3 — Source Coverage Model *(new — L10)*

**Supersedes the `sourcingMode` mechanism in C2.** The intent is preserved; the mechanism is replaced with something far more precise.

### The problem restated

```
AUGUST 2026
├── SOA-001  single        ₱10,000
└── SOA-002  consolidated  ₱50,000

Each reconciles perfectly against itself.
Summed, the underlying activity is counted twice.
```

Reconciliation cannot catch this by construction, because it is a per-source check.

### Coverage declaration

Every source declares what span of activity it represents:

| Field | Values | Meaning |
|---|---|---|
| `periodStart` / `periodEnd` | dates | The activity window the document represents |
| `coverageType` | `POINT_IN_TIME` · `PARTIAL_PERIOD` · `FULL_PERIOD` | Shape of the window |
| `basis` | `DECLARED` · `DERIVED` | Stated in the document, or inferred from campaign dates |

`basis: DERIVED` lowers confidence in overlap findings and routes them to review instead of a hard block.

### Overlap detection

Evaluated pairwise across all sources in a period. **Different accounts cannot double-count each other**, so `accountId` mismatch short-circuits to `NO_OVERLAP`.

```
for each unordered pair (A, B) where A.accountId == B.accountId:

  campaignCollision = A.campaignLineIds ∩ B.campaignLineIds
  intervalsIntersect = overlap(A.coverage, B.coverage) ≠ ∅
  subsumes = A.coverage ⊇ B.coverage

  1. campaignCollision ≠ ∅
         → CAMPAIGN_COLLISION            ■ BLOCK
  2. subsumes ∧ A.type = CONSOLIDATED ∧ B.type = SINGLE_TRANSACTION
         → SUBSUMPTION                   ■ BLOCK
  3. intervalsIntersect ∧ both FULL_PERIOD
         → REDUNDANT_FULL_COVERAGE       ■ BLOCK
  4. intervalsIntersect ∧ basis is DERIVED on either side
         → WEAK_INTERVAL_OVERLAP         ⚠ WARN → review
  5. intervalsIntersect, disjoint campaigns, both partial
         → COEXISTING_COVERAGE           ✓ PASS (informational)
  6. otherwise
         → NO_OVERLAP                    ✓ PASS
```

### The important correction to the proposal

**Bare interval overlap is not evidence of double-counting.** Two invoices from one account both covering Aug 1–31 for different campaigns are legitimate and common — blocking them would make the system unusable. Rule 5 exists for exactly this case.

The hard evidence is:

- **Campaign collision** — the same campaign line appears in two sources. Definitive.
- **Subsumption** — a consolidated document's window fully contains a single transaction's window on the same account. It almost certainly restates that activity, even when campaign identifiers differ through naming drift.

These two are what block. Everything else informs.

### Derived sourcing mode

`sourcingMode` is no longer declared — it is computed:

```
CONSOLIDATED_SOURCED   ⟺ any source has coverageType = FULL_PERIOD ∧ type = CONSOLIDATED
TRANSACTION_SOURCED    ⟺ otherwise
```

A derived value cannot drift out of sync with the sources it describes.

### Coverage gaps

The union of coverage intervals is compared against the reporting month. Gaps are **informational, never blocking** — a gap may simply mean no spend occurred. It is surfaced because an unexplained gap is often the first visible sign of a missing SOA.

### `coverageAnalysis` block

```jsonc
"coverageAnalysis": {
  "sourcingMode": "TRANSACTION_SOURCED",
  "unionCoverage": [ { "start": "2026-08-01", "end": "2026-08-10" },
                     { "start": "2026-08-16", "end": "2026-08-31" } ],
  "gaps":          [ { "start": "2026-08-11", "end": "2026-08-15" } ],
  "coverageRatio": 0.839,
  "pairFindings": [
    { "a": "src_…b7d0", "b": "src_…3f21", "finding": "NO_OVERLAP" }
  ],
  "status": "PASS"
}
```

### UI — the coverage map

```
AUGUST 2026 — SOURCE COVERAGE
        01    05    10    15    20    25    31
SOA-001 ██████                                   Aug 1–5    single
SOA-002       █████                              Aug 6–10   single
SOA-003                    ███████████████████   Aug 16–31  single
        ░░░░░░░░░░░░░░░░░░░                      gap Aug 11–15

  Coverage 83.9%  ·  no overlaps  ·  1 gap (informational)
```

On a block:

```
SOA-001 ████████████                             Aug 1–10   single
SOA-004 ███████████████████████████████████████  Aug 1–31   CONSOLIDATED
        ▲▲▲▲▲▲▲▲▲▲▲▲ SUBSUMPTION

  ■ IMPORT BLOCKED — the consolidated statement covers a window
    already represented by SOA-001. Importing both would double-count.

    Resolve by:  [ REMOVE SOA-001 AND IMPORT ]   [ CANCEL IMPORT ]
```

The coverage map is the single most legible artifact in the validation UI — it makes an abstract integrity rule immediately obvious.

---

## 7. Change 4 — Four source operations

**Supersedes v1.0 §8** (three operations).

| Operation | Effect | Commit? |
|---|---|---|
| `ADD_SOURCE` | Append to ledger, rebuild snapshot + derived | Yes |
| `REPLACE_SOURCE` | Swap one source in place, rebuild | Yes |
| `REMOVE_SOURCE` | Drop a source, rebuild | Yes |
| `REBUILD_MONTH` | Rebuild snapshot + derived from unchanged ledger | Only if output differs |

`REBUILD_MONTH` changes no canonical data. It exists for: entity-registry merges, analytics or pattern-engine version changes, and recovery. Because the ledger is untouched, it is always safe. If the rebuild produces byte-identical output, **no commit is made** — a no-op rebuild must not pollute history.

---

## 8. Change 5 — AI capability tiers *(L16)*

**Supersedes v1.0 §37**, which deferred AI entirely. The tiered proposal is better and is adopted.

### The reason Day-1 AI is now safe

Tier 1 AI **explains deterministic output**. It does not generate findings. The anomalies, patterns, and quality signals it narrates were all produced by the deterministic engine before the model was called. That is a fundamentally different risk profile from asking a model to *find* something in thin data.

### Tiers

| Tier | Available | Name | Permitted claim types |
|---|---|---|---|
| **1** | Month 1 | **AI Data Review** | Explain detected anomalies · explain detected patterns · source-quality observations · data-limitation narration · structured findings |
| **2** | ≥3 months | **AI Performance Intelligence** | + historical comparison · recurring patterns · trend interpretation · substantive recommendations |
| **3** | ≥6 months | **Strategic Intelligence** | + persistent patterns · relationship-change interpretation · long-horizon recommendations · strategic observations |

Tier 1 explicitly **may not**: compare periods, assert a trend, claim a pattern recurs, or make a strategic recommendation.

### Enforcement

Tiering is enforced by the claim validator (v1.0 §23), not by prompt alone:

```
tier = 1 if historyMonths < 3
       2 if historyMonths < 6
       3 otherwise

for each claim:
    if claim.type ∉ permittedTypes(tier) → DROP
```

A Tier-2 claim emitted in a Tier-1 month is dropped regardless of what the model wrote. **The system cannot pretend to intelligence it has not earned — and that guarantee is code.**

All v1.0 §23 protections continue to apply at every tier: evidence references, numeric-literal verification, entity existence checks, classification monotonicity, forbidden-metric screening, and the 20% / 50% degradation thresholds.

### Data sent to the provider

Per Q2: **structured analytical context only.** Never the PDF, never raw extracted text. The payload is the validated analytics object plus the deterministic findings to be explained. This is unchanged from v1.0 and is now a locked constraint.

---

## 9. Change 6 — Confidence formula v1.1

**Supersedes v1.0 §17.** Cross-source confirmation is added as a fifth factor.

### Factors

| Factor | Measures | Formula |
|---|---|---|
| Support | Frequency within the subject's activity | `campaignsWithBoth / campaignsWithSubject` |
| Persistence | Consistency across time | `monthsObserved / monthsAvailableSinceFirstObserved` |
| Recency | How current | `0.85 ^ monthsSinceLastObserved` |
| **Corroboration** | **Cross-source confirmation** | `sourcesConfirming / min(3, sourcesAvailableInObservedPeriods)` |

```
composite = 0.35·support + 0.30·persistence + 0.15·recency + 0.20·corroboration
```

### Why corroboration is normalized by availability, not by a constant

An organization that issues exactly one SOA per month would otherwise be permanently penalised for something outside its control. Normalising by *achievable* sources measures **agreement**, not volume:

- 1 source exists, and it confirms → `1/1` = 1.0
- 3 sources exist, 1 confirms → `1/3` = 0.33
- 5 sources exist, 3 confirm → `3/3` = 1.0 (saturates at 3)

### Bands and gates — unchanged

Gates are evaluated first and override the composite:

| Confidence | Requires |
|---|---|
| `INSUFFICIENT` | `campaignsWithBoth < 3` **or** `monthsObserved < 2` |
| `LOW` | passes gate, `composite < 0.45` |
| `MEDIUM` | `composite ≥ 0.45` ∧ `monthsObserved ≥ 2` |
| `HIGH` | `composite ≥ 0.70` ∧ `monthsObserved ≥ 3` ∧ `campaignsWithBoth ≥ 5` |

**Cold-start rule retained (L8):** with one month of history, no association exceeds `LOW`. One appearance renders as *"Observed association — insufficient history"*, never as a relationship claim.

### Division of labour, restated

```
Deterministic engine  →  assigns the confidence
AI                    →  explains what the confidence means
```

---

## 10. Change 7 — Authentication architecture *(L13)*

**New. v1.0 §31 specified roles; this specifies the mechanism**, as requested before implementation.

### Provider and flow

- **Google Workspace SSO (OIDC)**, restricted by `hd` domain claim to the corporate domain. No password auth, no magic links, no self-registration.
- Authorization Code flow with PKCE; token exchange server-side only.
- Session as an encrypted, signed, `httpOnly` `secure` `sameSite=lax` cookie. Idle timeout 8h, absolute 24h.
- **Preview deployments sit behind Vercel Authentication.** A preview URL is a public URL.

### Authorization model

Roles are stored server-side in an allow-list (`config/access.json` in the app repo, reviewed via PR — an auditable change record and no extra infrastructure).

| Role | Read | Upload / analyze | Approve → write | Admin |
|---|---|---|---|---|
| Viewer | ✓ | | | |
| Importer | ✓ | ✓ | | |
| Approver | ✓ | ✓ | ✓ | |
| Admin | ✓ | ✓ | ✓ | ✓ |

### Enforcement — three layers

1. **Middleware** — unauthenticated requests to anything but `/login` and `/api/auth/*` redirect. Coarse gate only.
2. **Route handler** — every mutating handler re-derives the session server-side and asserts its required role. This is the real gate.
3. **Server Component** — read pages assert Viewer.

A hidden button is not access control. The client is never trusted with a role decision.

### Credential isolation

```
Browser ─── session cookie only ────────────────┐
                                                 │
Route handler (server) ──── GitHub App key ──────┤ never crosses
                       ──── AI provider key ─────┤ the boundary
                       ──── Blob token ──────────┘
```

- No secret may appear in a `NEXT_PUBLIC_*` variable. Enforced by a CI grep.
- The client receives only a short-lived, scoped, single-purpose Blob upload token.
- The GitHub credential is scoped to **one repository**, `contents: read/write` only.

### Audit

Every privileged action writes an audit entry: actor, action, period, source, timestamp, and — for approvals — the resulting commit SHA. `approvedBy` is carried in the ledger and in the commit trailer, so the audit trail survives independently of the application.

---

## 11. Change 8 — Historical backfill *(L17)*

**New capability**, per Q6. This is the highest-leverage decision for launch value: instead of the intelligence layer starting cold in August, it launches with pattern-level maturity.

### Design

Backfill is **not** a separate pipeline. It is the normal import path, run repeatedly, with three additions:

1. **Batch queue.** Multiple periods staged, then approved individually. No bulk auto-approve — each period passes the same gates, including the coverage model and human review.
2. **Chronological ordering enforced.** Periods are imported oldest-first, so `firstObserved`, persistence denominators, and change detection are correct. Out-of-order import is blocked with an explanatory message.
3. **Deferred derivation.** Associations, patterns, and consolidations are rebuilt **once** after the final period, not after each — avoiding N intermediate commits with transient, misleading confidence values.

### Commit shape

Each period gets its own commit (preserving per-period auditability), with a final `REBUILD` commit for derived artifacts:

```
data(2026-01): backfill — 22 campaigns, PHP 28,400.00
data(2026-02): backfill — 25 campaigns, PHP 31,100.00
…
data(2026-07): backfill — 26 campaigns, PHP 35,200.00
chore(intelligence): rebuild derived artifacts after backfill (7 periods)
```

`Operation: BACKFILL` in the trailer distinguishes backfilled periods from live imports, which matters when interpreting the audit trail later.

### Constraint

Backfill does not weaken any gate. A historical SOA that fails reconciliation, has an undetectable period, or collides on coverage is blocked exactly as a current one would be. Importing bad history to make the dashboard look fuller would defeat the purpose.

---

## 12. Change 9 — Entity registry structure

**Decision: a single `intelligence/entities.json`**, not a directory per type.

Rationale: the registry is small (low hundreds of entries at 12-month scale), and alias resolution, merge operations, and cross-type collision checks all need the whole set loaded at once. A directory split adds file coordination for no benefit at this scale, and merges would have to touch multiple files atomically.

Entity types are a field, not a directory: `TEAM` · `PERSON` · `PROJECT` · `PLATFORM` · `OBJECTIVE` · `ACCOUNT`.

> Campaigns are deliberately **not** registry entities. A campaign line is a period-scoped fact and a campaign series is derived from normalized names — neither requires curated identity.

### The locked rule (L9)

```
Detected:        "Team Ysa"
Possible match:  "Team YSA"
Similarity:      98%
Action:          REVIEW REQUIRED          ← never an automatic merge
```

Fuzzy matching **suggests**. A human **decides**. Confirmed merges append to `mergedFrom` and trigger `REBUILD_MONTH` across every affected period.

Split from the registry (registry stays canonical, this stays derived): the observed-alias list is appended automatically on exact and normalized matches; only fuzzy resolutions and merges require human action.

---

## 13. Repository naming *(L3, Q1)*

| Repository | Role | Visibility |
|---|---|---|
| `Strat-Innov/MARKETING-TRANSACTION` | **Application** — Next.js, TypeScript, UI, analytics engine, validation engine, AI orchestration, schemas, tests | as-is |
| `Strat-Innov/SOA-MARKETING-INTELLIGENCE-DATA` | **Private data** — ledgers, snapshots, Markdown, consolidations, associations, patterns, entity registry | **private, must be created** |

> Financial data history must not be mixed into the application repository.

Code deploys independently of data. Importing an SOA never means deploying the application.

---

## 14. What did not change

Explicitly reaffirmed from v1.0, so nothing is assumed lost:

- Evidence-weighted period detection with tiers T1–T5; filename never authoritative; multi-period blocks.
- Reconciliation with zero default tolerance, structured explanation classifiers, and no silent repair.
- Three-signal duplicate detection; `IDENTICAL_SOURCE` produces no commit.
- Fact-vs-inference classification enforced by type system, schema, and claim validator.
- Anomaly detection: deterministic rules from month 1, robust statistics (median/MAD) from month 5, `BUSINESS` vs `DATA_QUALITY` never conflated.
- Naming-pattern *recognition* only — no naming business rules in MVP.
- Analytics computed at read time; nothing precomputed; `INSUFFICIENT_HISTORY` is a first-class value.
- Evidence-first dashboard ordering; `UNKNOWN` renders literally; project owner is `UNKNOWN` unless stated.
- The full FAI token architecture, the dark-native palette finding, and the derived light-theme ramps.
- No database. Vercel Blob and KV remain ephemeral, rebuildable caches.

---

## 15. Freeze criteria

A locked decision (L1–L18) changes only via: a written justification naming the decision ID, an assessment of impact on committed data, and an explicit re-freeze. Anything else — thresholds, weights, tolerances, copy, route names, chart forms — is tunable during implementation without ceremony.

**Frozen artifacts:** the eighteen decisions; the ledger/snapshot split and its canonical-surface invariant; the coverage model's block conditions; the confidence factors and gates; the AI tier boundaries; the operation set; the token layering.

**Deliberately not frozen:** confidence weights, anomaly thresholds, evidence tier weights, retention windows, and the build sequence.

---

## 16. Next step — failure-scenario validation

Before implementation, the frozen design should be walked against failure scenarios. Candidates, drawn from where this design carries the most risk:

| # | Scenario | Tests |
|---|---|---|
| F1 | Consolidated SOA imported after three singles for the same month | Subsumption block (L10) |
| F2 | Same campaign line appears in two sources with different spend | Campaign collision block |
| F3 | Corrected SOA re-issued under a new reference number | Content fingerprint → `CONTENT_DUPLICATE` |
| F4 | Entity merge applied after six months of history | `REBUILD_MONTH` across periods; association recomputation |
| F5 | Backfill imported out of chronological order | Ordering enforcement; persistence denominators |
| F6 | Two approvers import different months simultaneously | KV lock; ref conflict; recompute-and-retry |
| F7 | GitHub unavailable at the moment of approval | Stage survival; no partial write |
| F8 | AI returns a fabricated campaign ID and an invented CPC figure | Claim validator drop; forbidden-metric screen |
| F9 | A month with one source and one campaign | Cold-start ceiling; `INSUFFICIENT_HISTORY` rendering |
| F10 | SOA arrives with campaign names in an entirely new format | Parser fallback to `UNKNOWN`; no invention |
| F11 | Reconciliation off by ₱0.01 across 40 line items | Integer arithmetic; tolerance policy |
| F12 | Derived artifacts deleted and rebuilt | Canonical-surface invariant; byte-identical rebuild |

I have not run these — they are the proposed scope for the next session, per your sequencing.

---

## Summary of the evolution

```
v1.0 ORIGINAL BRIEF          v1.1 FROZEN

PDF                          SOA SOURCES
 ↓                                ↓
Monthly MD                   SOURCE VALIDATION  (+ coverage/overlap)
 ↓                                ↓
Dashboard                    SOURCE LEDGER  ←→  ENTITY REGISTRY
 ↓                                ↓
AI                           MONTHLY INTELLIGENCE SNAPSHOT
                                  ↓
                             PATTERN ENGINE  (deterministic confidence)
                                  ↓
                             HISTORICAL CONSOLIDATION
                                  ↓
                             ANALYTICS
                                  ↓
                             AI INTELLIGENCE  (tiered by evidence)
                                  ↓
                             DASHBOARD
```
