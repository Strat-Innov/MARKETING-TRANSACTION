# Design v1.2 — Corrected Architecture

**Status:** Candidate. Supersedes v1.1 where they conflict.
**Applies:** C-1…C-8, M-1…M-5, D-1, D-2, plus rule/version provenance.
**Validation:** see [`VALIDATION-v1.2.md`](./VALIDATION-v1.2.md) — targeted re-run of F4, F6, F8, F12, F13, F16, F18.

**Locked decisions L1–L18 are unchanged.** Every correction below strengthens a lock or completes a specification; none reverses a decision.

**L19 added** in [IMPLEMENTATION-ARCHITECTURE.md](./IMPLEMENTATION-ARCHITECTURE.md) §0 — *historical conclusions are not immutable facts.* The source observation is immutable; the interpretation may evolve. This formalises K-1 as a lock.

---

## 0. Five problems discovered while applying and validating the corrections

Applying a fix is not the same as verifying it. Probing each correction surfaced **five defects in the corrections themselves** — three found while applying them, two more (C-9, C-5a) found only when the targeted scenarios were actually walked — plus two clarifications without which the architecture would appear to be corrupting data.

| ID | Problem | Introduced by |
|---|---|---|
| **C-9** | `REBUILD_ALL` **cannot compute statistical anomalies at stage 1** — they need history that only exists at stage 3. Single-pass rebuild would silently produce empty anomaly sets | M-4 ordering |
| **C-5a** | A stale `REPLACE_SOURCE` diff **survives revalidation** — coverage passes, but the diff describes a source state that no longer exists | C-5 |
| **C-2a** | `campaignLineId = hash(rawName + period)` **collides** when one source contains the same campaign name twice — a real occurrence when a campaign is split across date ranges. v1.0's ID included `dateStart`, which disambiguated; C-2 removed it and created the collision | C-2 |
| **C-7a** | Forbidding `CAUSAL` and filtering causal connectives **does not stop fabrication**. "Following Team Ysa's strategy shift, CPM rose 8%" contains no causal connective, is typed `COMPARISON`, resolves every evidence reference — and still asserts a strategy shift that exists nowhere in the data | C-7 |
| **D-2a** | The entity resolution queue **never drains**. A human deciding "these are genuinely different teams" leaves no record, so every rebuild re-raises the same resolved question | D-2 |

| ID | Clarification | Without it |
|---|---|---|
| **K-1** | Rebuild reflects the **current** registry and rule versions, not the state at original import. A rebuilt month can legitimately differ from its historical commit | A reviewer diffing a rebuild against an old commit sees "corruption" |
| **K-2** | The KV lock is **advisory**. Correctness rests entirely on the conditional ref update | A lock TTL expiry during a long rebuild looks like a correctness hole |

All seven are resolved below.

---

## 1. Source Ledger v1.2 *(C-1, C-8, D-1)*

### The invariant, stated exactly

> **The Source Ledger records exactly what the approved source said — and nothing the system concluded.**

```
ledger  →  what the source said       immutable once approved
registry → identity truth              curated, includes negative decisions
snapshot → what the system concluded   derived, disposable
```

### Schema

```jsonc
{
  "schemaVersion": "1.2.0",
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

      "statedSubtotal":  { "amountMinor": 1620000, "currency": "PHP" },
      "statedLineCount": 12,

      // ── C-1: the campaign facts, as stated by the source ──────────
      "campaigns": [
        {
          "campaignLineId": "cmp_2026-08_4a1f88c2de01",
          "occurrenceIndex": 0,
          "rawName": "PH-FB-20260803-Messages-Jayfox Team AILYN Brentville",
          "normalizedName": "ph-fb-20260803-messages-jayfox team ailyn brentville",
          "spend":       { "amountMinor": 200000, "currency": "PHP" },
          "impressions": 264000,
          "dateStart": "2026-08-03",
          "dateEnd":   "2026-08-09"
        }
      ],

      // ── C-8: completeness ─────────────────────────────────────────
      "completeness": {
        "reconciliationStatus": "RECONCILED",
        "extractedLineCount": 12,
        "signals": ["STATED_LINE_COUNT_MATCH", "NO_CONTINUATION_MARKER"],
        "attestation": null
      },

      // ── D-1: evidence archive ─────────────────────────────────────
      "evidence": {
        "sourceHash": "sha256:9f2c1ae4…",
        "contentFingerprint": "sha256:71ba03…",
        "fileName": "August_2026.pdf",
        "pageCount": 4,
        "archiveRef": "archive://soa/2026/08/9f2c1ae4.pdf",
        "retentionPolicy": "RETAIN_INDEFINITE",
        "archivedAt": "2026-09-01T09:02:10+08:00"
      },

      "provenance": {
        "uploadedAt": "2026-09-01T09:02:10+08:00",
        "uploadedBy": "ops@example.com",
        "approvedAt": "2026-09-01T09:14:22+08:00",
        "approvedBy": "manager@example.com",
        "extraction": { "method": "DETERMINISTIC", "assistModel": null },
        "validatedAgainstRef": "def456a"
      },

      "periodDetection": { /* v1.0 §13, retained for audit */ },
      "reconciliation":  { /* v1.0 §14, retained for audit */ }
    }
  ],
  "coverageAnalysis": { /* v1.1 §6 */ }
}
```

### Deliberately absent

`project` · `team` · `person` · `objective` · `platform` · `cpm` · `parseConfidence` · associations · anomalies · aggregates.

These are **resolved or calculated at rebuild time**. That is not an omission — it is the mechanism by which an entity merge or a parser upgrade propagates correctly through all history. A ledger that stored resolved entities would freeze a past misinterpretation into canonical data.

### Evidence archive *(D-1)*

PDFs are retained **beyond 30 days, in private object storage, never in Git**.

```
Private source archive          GitHub Source Ledger
├── original PDF        ←──────  archiveRef
├── sourceHash          ←──────  sourceHash   (proves correspondence)
└── access-controlled            canonical structured record
```

`sourceHash` is what makes the pair meaningful: *this exact PDF produced this exact ledger record*. If the archive is ever lost, the ledger remains fully canonical and every figure remains valid — only document *retrieval* is lost, never data integrity.

---

## 2. Campaign line identity *(C-2, C-2a)*

### The rule

```
campaignLineId = "cmp_" + period + "_" +
    sha256( normalizedRawName ‖ period ‖ dateStart ‖ dateEnd ‖ occurrenceIndex )[0:12]
```

Every input is **source-intrinsic**. No registry lookup, no parsed entity, no resolved attribute.

```
RAW SOURCE IDENTITY  →  immutable  →  campaignLineId
ENTITY REGISTRY      →  derived    →  Project / Team / Person
```

Merging `Team Ysa` with `TEAM YSA` changes *interpretation*. It cannot change *source identity*.

### Why `occurrenceIndex` is required *(C-2a)*

C-2 as proposed dropped `dateStart` along with `platform`, which introduced a collision: a source legitimately containing the same campaign name twice — split across date ranges, or genuinely duplicated — would produce two lines with an identical ID. That breaks referential integrity in the fold and, worse, corrupts the coverage model's campaign-collision rule, which compares IDs.

`occurrenceIndex` is the ordinal among lines sharing `(normalizedRawName, dateStart, dateEnd)` **within one source**, assigned in document order and **stored explicitly** in the ledger rather than inferred from array position.

The ID deliberately excludes `sourceId`: two different sources containing the same campaign line must produce the **same** ID, or cross-source collision detection cannot work at all.

---

## 3. Determinism contract *(C-3, C-4, M-1, M-2, M-3, + version provenance)*

### Version tuple — recorded in every derived artifact

```jsonc
"producedBy": {
  "schemaVersion":            "1.2.0",
  "parserVersion":            "1.0.0",
  "entityResolutionVersion":  "1.0.0",
  "analyticsVersion":         "1.0.0",
  "patternRulesVersion":      "1.0.0",
  "rendererVersion":          "1.0.0"
}
```

The rules live in the application repository and are version-controlled, so this does not violate the canonical model — it makes the canonical model *complete*. Without it, a rules change would make a legitimate rebuild look like corruption.

**Rebuild equality is asserted per version tuple, never absolutely.**

### The determinism function

```
DerivedState = f( SourceLedgers , EntityRegistry , VersionTuple )
```

Pure. No clock, no randomness, no network, no filesystem ordering.

### Eliminated sources of nondeterminism

| Source | Resolution |
|---|---|
| `generatedAt` in snapshots | **Removed** (C-4) |
| `rebuiltAt` in `naming-patterns.json` | **Removed** (C-4) |
| `generatedAt` in the Markdown banner | Replaced by `sourcePeriod` + `sourceSha256`; if a date is needed it is `max(approvedAt)` from the ledger — derived, not observed |
| JSON key ordering | **M-1:** canonical serialization — keys sorted lexicographically, 2-space indent, `\n` terminator, no trailing whitespace |
| Array ordering | **M-1:** campaigns by `campaignLineId`; associations by `associationId`; sources by `sourceId`; anomalies by `(severity desc, anomalyId)` |
| Float confidence banding | **M-2:** composite computed in **fixed-point** — scaled integers at 4 decimal places. `composite ≥ 7000` is exact; `≥ 0.70` on a float is not |
| Derived monetary display values | **M-3:** round-half-even, applied only at the presentation boundary |
| Learned naming patterns | **C-3:** the pattern registry is static versioned code. `naming-patterns.json` is observational output and is **never an input to parsing** |
| AI review text | **C-6:** excluded from the guarantee — see §6 |

### Rebuild semantics *(K-1)*

> **A rebuild reflects the current registry and current rule versions — not the state at original import.**

A month rebuilt today may legitimately differ from its historical commit, because an entity merge or a parser upgrade has since improved interpretation. Both are correct; they answer different questions:

| Question | Answer |
|---|---|
| *What did we conclude in September 2026?* | The historical commit |
| *What do we conclude now from the same sources?* | The rebuild |

Rebuild-equality is therefore `REBUILD_A == REBUILD_B` under a fixed `(registry, versionTuple)` — **not** `REBUILD == historical commit`. Stating this prevents a reviewer from mistaking correct propagation for corruption.

---

## 4. Rebuild contract

### Canonical surface — exactly two things

```
data/YYYY/YYYY-MM.ledger.json     source truth
intelligence/entities.json        identity truth (incl. negative decisions)
```

### Derived — all disposable

Snapshots · Markdown · consolidations · associations · patterns · naming-patterns · analytics · AI reviews.

### Rebuild scope and order *(M-4, C-9)*

Strictly ordered. Skipping a stage produces internally-valid files that disagree with each other — the worst failure mode, because nothing looks wrong.

```
1  affected snapshot(s)        ← from ledger + registry   (period-local facts only)
2  affected year consolidation ← from that year's snapshots
3  ALL intelligence artifacts  ← from ALL consolidated years
4  affected Markdown           ← from snapshots + intelligence
```

Associations span years, so stage 3 is always global even when stage 1 touched one month.

### C-9 — anomalies must be split across stages

**Discovered during v1.2 validation.** v1.0 §10 places `anomalies[]` inside the snapshot, but statistical anomalies (`ANOM_CPM_OUTLIER`, `ANOM_SPEND_SPIKE`, `ANOM_CPM_DEGRADATION`, `ANOM_NEW_ASSOCIATION`, `ANOM_DORMANT_ASSOCIATION`) require cross-period history that does not exist until stage 3. Stage 1 cannot compute them, so `REBUILD_ALL` would either produce empty anomaly sets or require a circular second pass.

**Resolution — split by data dependency:**

| Anomaly class | Computed at | Stored in |
|---|---|---|
| **Period-local** — zero-impression spend, low-delivery threshold, reconciliation delta, naming non-conformance, unresolved project, duplicate campaign name | Stage 1 | `snapshot.anomalies[]` |
| **History-dependent** — CPM outlier, spend spike, CPM degradation, new/dormant association | Stage 3 | `intelligence/anomalies.json`, keyed by `campaignLineId` / `period` |

`snapshot.campaigns[].anomalies[]` therefore carries only period-local IDs. The UI joins the two sets for display. Single-pass ordering is preserved and no stage depends on a later one.

`REBUILD_ALL` runs stages 1–4 across every period. A version-tuple change **requires** `REBUILD_ALL`: mixed-version derived artifacts must never coexist (INV-17).

---

## 5. Concurrency and commit protocol *(C-5, K-2)*

### Approval means validated against the state being modified

> Approval is not *"I validated this ten minutes ago."*
> It is *"I validated this against the exact canonical state I am about to modify."*

```
acquire advisory lock
  ↓
read current ref SHA
  ↓
RELOAD canonical ledger at that SHA
  ↓
RE-RUN FULL VALIDATION GATE against it     ← C-5
  │   coverage · collision · subsumption · duplicate identity · reconciliation
  │   + OPERATION TARGET CHECK:                                    ← C-5a
  │     REPLACE_SOURCE / REMOVE_SOURCE — the target sourceId must
  │     still exist and its contentFingerprint must be unchanged.
  │     Otherwise the staged diff describes a state that no longer
  │     exists → abort to review.
  ↓
  ├─ FAIL → ABORT, return to review with the reason. Never commit.
  ↓
build complete derived state
  ↓
conditional ref update (force: false)
  ↓
  ├─ 409 → loop (max 3 attempts), full revalidation each time
  ↓
release lock · revalidate cache tags
```

The staged source records `validatedAgainstRef` so the audit trail shows which canonical state the approval was made against.

### The lock is advisory *(K-2)*

The KV lock reduces contention. It is **not** the correctness mechanism, and it does not need to be — its TTL expiring mid-rebuild is harmless.

Correctness rests entirely on the **conditional ref update**. If two writers proceed concurrently, the second's update fails with 409, and the retry re-runs the full gate against the new HEAD. A direct human push to the data repository is caught by the same mechanism; branch protection restricting writes to the app identity is defence in depth, not the guarantee.

---

## 6. AI claim contract v1.2 *(C-6, C-7, C-7a)*

### Why C-7 alone was insufficient *(C-7a)*

Forbidding `CAUSAL` and filtering causal connectives stops the *example* found in F8. It does not stop the *class*:

> "Following Team Ysa's strategy shift, CPM rose 8%."

No causal connective. Typed `COMPARISON`. Every evidence reference resolves. The 8% matches. `team_ysa` exists. It passes every check — and asserts a strategy shift that appears nowhere in the data model.

**The defect is free text.** As long as the model writes prose, it can introduce vocabulary for things that do not exist. Filtering is a blocklist against an open set, which cannot succeed.

### The correction: structured claims, deterministic rendering

The model does not write sentences. It emits **typed claims with slots**; the renderer produces the sentence.

```jsonc
{
  "claimType": "ATTRIBUTION",
  "template": "SPEND_DELTA_ATTRIBUTED_TO_CAMPAIGNS",
  "slots": {
    "entity":    { "ref": "prj_brentville" },
    "deltaRel":  { "path": "analytics.trailing.mom.prj_brentville.relative" },
    "campaigns": { "refs": ["cmp_2026-08_4a1f88c2de01", "cmp_2026-08_77bd21ef0a93"] },
    "sharePct":  { "path": "analytics.attribution.prj_brentville.topTwoShare" }
  }
}
```

Renders deterministically as:

> *Brentville spend rose 34% month-over-month; two campaigns account for 78% of that increase.*

"Targeting strategy" has nowhere to live. There is no free-text field to put it in. Fabrication becomes **structurally impossible** rather than filtered.

**What the model still does — and it is genuinely valuable:** decide which claims are worth making, which to omit, how to rank them by materiality, and which anomalies deserve attention. That is judgement, and it is the part worth having.

### Claim types and tiers

| `claimType` | Tier | Verification |
|---|---|---|
| `OBSERVATION` | 1 | Value matches a stated source figure |
| `CALCULATION` | 1 | Value matches the analytics path |
| `ASSOCIATION` | 1 | Association exists; confidence quoted verbatim from the deterministic score |
| `ATTRIBUTION` | 1 | **Arithmetic decomposition must verify** — named components account for the stated share |
| `COMPARISON` | 2 | Both periods resolve; ≥2 months of history |
| `PATTERN` | 3 | Persistence ≥ threshold; ≥6 months |
| `CAUSAL` | — | ❌ **Forbidden at every tier.** No causal evidence framework exists in this system |

Correlation does not become causation because a language model wrote it confidently. If a causal framework is ever built, `CAUSAL` becomes admissible — and not before.

### Tier 3 free text

Permitted, and **segregated**: rendered only in an explicitly labelled `INTERPRETATION` block, visually distinct, excluded from all evidence-backed sections, and never mixed with templated claims. A reader can always tell which sentences are machine-verified and which are commentary.

### Validator — retained and extended

All v1.0 §23 checks remain (refs resolve, values match, entities exist, classification monotonicity, forbidden metrics, 20%/50% degradation), plus: `claimType` must be permitted at the current tier; `ATTRIBUTION` decomposition must verify arithmetically; `template` must exist in the registry; every slot must be a typed reference, never a literal string.

### AI review cache *(C-6)*

```
key = sha256( canonical(analyticsPayload) ‖ versionTuple ‖ promptVersion ‖ modelId )
```

Key matches → retained. Key differs → **invalidated and marked stale**, never silently regenerated. Excluded from rebuild-equality assertions. Including the version tuple in the key is essential: a rules change must invalidate the review, or stale interpretation would attach to fresh analytics.

---

## 7. Completeness attestation *(C-8)*

When `reconciliationStatus = NOT_APPLICABLE`, reconciliation cannot detect missing lines. The source **cannot auto-pass**.

**Deterministic signals first** — computed, not asked:

| Signal | Meaning |
|---|---|
| `STATED_LINE_COUNT_MATCH` / `_MISMATCH` | Document states a line count |
| `CONTINUATION_MARKER_PRESENT` | "continued…" suggests an unparsed page |
| `TRAILING_TOTAL_ROW_DETECTED` | A total row exists that reconciliation could use |
| `PAGE_YIELD_ANOMALY` | One page yielded far fewer lines than its peers |

Any adverse signal escalates to a warning. Only when no deterministic signal is available does the system fall back to **human attestation**:

```jsonc
"attestation": {
  "attestedLineCount": 22,
  "attestedBy": "manager@example.com",
  "attestedAt": "2026-09-01T09:14:22+08:00",
  "statement": "Confirmed 22 campaign lines against the source document."
}
```

Recorded in the ledger, surfaced in the audit trail, and attributed to a named person.

**Honest limitation:** attestation is a human control and humans click through checkboxes. It is weaker than reconciliation and is a fallback, not an equivalent. The deterministic signals carry most of the weight; the attestation makes the residual risk *attributable* rather than *invisible*, which is the achievable goal.

---

## 8. Entity resolution queue *(D-2, D-2a)*

### Import is no longer blocked by attribution uncertainty

```
Financial validation   ✓
Month validation       ✓
Reconciliation         ✓
Source validation      ✓
Coverage validation    ✓
─────────────────────────
Entity attribution     ⚠ UNKNOWN  →  resolution queue
─────────────────────────
IMPORT PROCEEDS
```

The campaign is imported; its `team`/`project`/`person` resolve to `UNKNOWN`; the raw token is preserved in the ledger. No association forms — which is strictly better than forming a wrong one.

On resolution:

```
Entity Registry updated → REBUILD_MONTH → associations → analytics → intelligence
```

This is precisely the payoff of the derived/rebuildable architecture.

### The queue is derived, not canonical

It is recomputed by scanning ledgers for tokens that do not resolve against the registry. No new canonical artifact.

### Negative decisions are canonical *(D-2a)*

A human deciding *"`Team Ysa North` is genuinely a different team from `Team Ysa`"* is a **decision**, not an observation. Without recording it, the queue is recomputed from ledgers on every rebuild and re-raises the same resolved question forever — the queue never drains.

```jsonc
{
  "id": "team_ysa",
  "type": "TEAM",
  "displayName": "Team Ysa",
  "aliases": ["team ysa", "Team  YSA", "TEAM YSA"],
  "mergedFrom": ["team_ysa_caps", "team_ysa_lower"],
  "distinctFrom": [
    { "entityId": "team_ysa_north", "decidedBy": "admin@example.com",
      "decidedAt": "2026-09-01T10:00:00+08:00" }
  ]
}
```

`distinctFrom` suppresses the suggestion permanently and is auditable. L9's absolute rule is untouched: **fuzzy suggests, human decides, never a silent merge** — in both directions.

---

## 9. Backfill *(M-5)*

Out-of-order import downgraded from `BLOCK` to `WARN`.

Derivation is a global recomputation from all ledgers, so the final state is **independent of import order**. The chronological constraint protected the audit narrative, not correctness — and blocking made a normal operational event (discovering a missing March SOA after importing April) impossible to handle.

The warning remains, because ordered import still produces a more readable commit history.

---

## 10. Invariants v1.2

| ID | Invariant | Change |
|---|---|---|
| INV-01 | Source Ledgers are canonical **and complete** | strengthened (C-1) |
| INV-02 | Entity Registry is canonical, **including negative decisions** | strengthened (D-2a) |
| INV-03 | Everything else is derived | now true |
| INV-04 | Derived state is rebuildable from ledgers + registry + version tuple | now achievable |
| INV-05 | A month is a fold over validated sources | unchanged |
| INV-06 | Interval overlap alone ≠ double-counting | unchanged |
| INV-07 | Collision / subsumption can block | unchanged |
| INV-08 | Facts / calculations / inferences / unknowns distinct | unchanged |
| INV-09 | AI cannot introduce unsupported claims | now structural (C-7a) |
| INV-10 | AI failure cannot break analytics | unchanged |
| INV-11 | Money exact — integer minor units, fixed-point scores | strengthened (M-2, M-3) |
| INV-12 | Canonical writes atomic | unchanged |
| INV-13 | Concurrent writes cannot silently overwrite | now enforced (C-5) |
| INV-14 | Ambiguous matches cannot silently merge | unchanged; blocking scope relaxed (D-2) |
| INV-15 | Historical data auditable, **evidence retained long-term** | strengthened (D-1) |
| INV-16 | Complete derived **deterministic** state reconstructible; AI cached, excluded | qualified (C-6) |
| **INV-17** | **All derived artifacts share one version tuple.** Mixed versions never coexist | **new** |
| **INV-18** | **Campaign line identity is source-intrinsic** and invariant under registry change | **new** (C-2) |

---

## 11. Change summary

| ID | Applied |
|---|---|
| C-1 | Ledger carries full `campaigns[]` |
| C-2 | `campaignLineId` source-intrinsic |
| **C-2a** | **`occurrenceIndex` added — C-2 alone collides on repeated names** |
| C-3 | Static parser registry; naming-patterns observational only |
| C-4 | No wall-clock timestamps in derived artifacts |
| C-5 | Reload + full revalidation immediately before commit |
| **C-5a** | **Operation-target check — a stale REPLACE/REMOVE diff must abort** |
| C-6 | AI reviews cached by analytics hash + version tuple |
| C-7 | Claim types; `CAUSAL` forbidden at every tier |
| **C-7a** | **Structured claims with deterministic rendering — C-7 alone does not stop fabrication** |
| C-8 | Deterministic completeness signals + attestation fallback |
| **C-9** | **Anomalies split period-local (stage 1) / history-dependent (stage 3)** |
| M-1 | Canonical serialization and array ordering |
| M-2 | Fixed-point confidence composite |
| M-3 | Round-half-even at the presentation boundary |
| M-4 | Rebuild scope and strict ordering |
| M-5 | Backfill ordering `BLOCK` → `WARN` |
| D-1 | PDFs retained long-term in private archive, never in Git |
| D-2 | Import with `UNKNOWN` + resolution queue |
| **D-2a** | **`distinctFrom` negative decisions — without them the queue never drains** |
| — | Version provenance in every derived artifact (INV-17) |
| **K-1** | **Rebuild reflects current registry/versions, not the original commit** |
| **K-2** | **Lock is advisory; conditional ref update is the guarantee** |

**Locked decisions changed: 0.**
