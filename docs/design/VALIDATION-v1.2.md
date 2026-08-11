# Targeted Re-Validation — Design v1.2

**Scope:** F4, F6, F8, F12, F13, F16, F18 — the seven scenarios that failed or were tightened in v1.1.
**Method:** each scenario walked against v1.2 **as specified**, with active probing for defects introduced by the corrections themselves.

**Two corrections were declared insufficient during this run and required further work before their scenario passed.** They are recorded as failures on first pass, not retro-fitted into a clean result.

---

## 1. Result

# ✅ VALIDATED — with three declared residual risks

| # | v1.1 | First pass on v1.2 | Final | Required beyond the proposed fix |
|---|---|---|---|---|
| F4 | ❌ FAIL | ✅ PASS | **PASS** | — |
| F6 | ❌ FAIL | ⚠️ **FAIL** | **PASS** | **C-5a** — stale REPLACE diff survived revalidation |
| F8 | ❌ FAIL | ⚠️ **FAIL** | **PASS** | **C-7a** — connective filtering does not stop fabrication |
| F12 | ❌ FAIL | ⚠️ **FAIL** | **PASS** | **C-9** — statistical anomalies unbuildable at stage 1 |
| F13 | ❌ FAIL | ✅ PASS | **PASS** | — (residual R-2) |
| F16 | ❌ FAIL | ✅ PASS | **PASS** | — |
| F18 | ❌ FAIL | ✅ PASS | **PASS** | — |

**Three of the seven did not pass on the fixes as proposed.** C-7a was found while applying the corrections; C-9 and C-5a were found only by walking the scenarios. This is the reason the scenarios were re-run rather than reasoned about.

Invariants: **18 of 18 hold.** Locked decisions changed: **0**.

---

## 2. Scenario walkthroughs

### F4 — Entity merge after six months ✅ PASS

**Initial state.** Six months of ledgers. Registry holds `team_ysa`, `team_ysa_caps`, `team_ysa_lower` as three entities. Ledgers hold raw names only; no resolved entity appears in any ledger.

**Execution.**

1. Admin merges the three → `team_ysa`, with `mergedFrom: [team_ysa_caps, team_ysa_lower]` and all aliases folded in.
2. `REBUILD_ALL` runs.
3. **Identity check:** `campaignLineId = sha256(normalizedRawName ‖ period ‖ dateStart ‖ dateEnd ‖ occurrenceIndex)`. No input touches the registry. **Every ID is bit-identical before and after the merge.**
4. Ledger `campaigns[].campaignLineId` references remain valid. Coverage collision detection continues to compare meaningful IDs.
5. Stage 1 resolves `Team Ysa` / `TEAM YSA` / `team ysa` → all now alias to `team_ysa`.
6. Stage 3 recomputes associations: three weak fragments collapse into one association with `monthsObserved = 6`, `campaignsWithBoth` summed across all three former variants.
7. `firstObserved` is **derived from data**, so it becomes the earliest observation among the merged set automatically. Nothing stored needed updating.

**Governing locks.** L9, L4, INV-18.

**Probe — can the merge be undone?** `distinctFrom` is Admin-editable, and `mergedFrom` records what was absorbed, so a mistaken merge is reversible by editing the registry and rebuilding. Git history preserves the pre-merge registry.

**Probe — does anything freeze the old interpretation?** No. The ledger contains no resolved entity by construction (v1.2 §1, "deliberately absent"). This is the specific property that makes the merge propagate.

**Verdict: PASS.** The scenario now demonstrates the architecture rather than breaking it.

---

### F6 — Concurrent approvers ⚠️ FAILED FIRST PASS → PASS with C-5a

**Initial state.** August ledger has 2 sources at ref `abc123`. Approver A stages `ADD_SOURCE(SOA-X)`. Approver B stages `REPLACE_SOURCE(SOA-002 → SOA-002r)`. Both validated against `abc123`.

**Execution under C-5 as proposed.**

1. A acquires the advisory lock, reads HEAD `abc123`, revalidates, commits → `def456`.
2. B acquires the lock, reads HEAD `def456`, **reloads the canonical ledger**, **re-runs the full validation gate**.
3. Coverage: SOA-002r vs SOA-X — no collision, no subsumption. **Coverage passes.**
4. Duplicate identity: SOA-002r's hash is new. **Passes.**
5. Reconciliation: unchanged. **Passes.**
6. B commits.

**The break.** Suppose A's commit had itself modified SOA-002 — or removed it. B's staged operation is `REPLACE_SOURCE` targeting `src_…002`, and B's review screen showed a diff computed against the *old* SOA-002.

C-5 revalidates the **incoming source** against the fresh ledger. It never revalidates the **operation's target**. Coverage, collision, duplication, and reconciliation all legitimately pass — none of them examines whether the thing being replaced still looks the way B was shown.

B commits a replacement whose approved diff described a state that no longer exists. The approver authorised one change and a different one was applied.

**Weakness.** C-5 revalidated the payload, not the operation.

**Correction (C-5a).** The revalidation gate must include an **operation-target check**: for `REPLACE_SOURCE` and `REMOVE_SOURCE`, the target `sourceId` must still exist in the reloaded ledger **and** its `contentFingerprint` must be unchanged. Otherwise abort to review with the reason — never commit.

**Re-execution with C-5a.** Step 3a: target check — SOA-002's fingerprint has changed → **ABORT**. B is returned to review, shown the new state, and re-diffs. Correct.

**Probe — TOCTOU between revalidation and ref update.** The conditional ref update (`force: false`) fails with 409, and the retry re-runs the entire gate including C-5a. The advisory lock is not load-bearing (K-2); its TTL expiring mid-rebuild is harmless.

**Probe — same PDF approved twice concurrently.** B's revalidation finds `sourceHash` already present → `IDENTICAL_SOURCE` → no commit. Idempotent, which also closes F7's lost-response case.

**Probe — livelock.** Bounded at 3 attempts, then surfaced to the user as a conflict. A bounded failure, not a livelock.

**Verdict: FAIL on first pass → PASS with C-5a.**

---

### F8 — Fabricated AI claim ⚠️ FAILED FIRST PASS → PASS with C-7a

**Initial state.** Deterministic output: `OBSERVED` Team Ysa ↔ The Levels ×2; `CALCULATED` CPM +8%; `UNKNOWN` reason.

**Execution under C-7 as proposed** (claim types, `CAUSAL` forbidden, causal-connective filter).

Original F8 attack — *"CPM increased **because** Team Ysa changed its targeting strategy"* — is now caught twice: `claimType: CAUSAL` is forbidden, and "because" trips the lexical filter. **The original attack fails.**

**A second attack.** The model instead emits:

> *"Following Team Ysa's strategy shift, CPM rose 8%."*

| Check | Result |
|---|---|
| `claimType` = `COMPARISON`, permitted at Tier 2 | ✅ pass |
| Causal connective present? `because`/`due to`/`driven by`/`led to`… | ✅ **none present** |
| `metricRef` resolves | ✅ pass |
| Asserted value 8% matches evidence | ✅ pass |
| `team_ysa` exists | ✅ pass |
| Classification monotonic | ✅ pass |
| Forbidden metric | ✅ none |

**Every check passes. The claim renders.** It asserts a strategy shift that exists in no field, no enum, and no source document — and it implies causation by juxtaposition without using a single filtered word.

**Weakness.** C-7 filters a **blocklist against an open set**. Natural language has unbounded ways to assert an unsupported fact; enumerating the forbidden ones cannot succeed. The real defect is that the model writes prose at all.

**Correction (C-7a).** The model emits **typed claims with typed slots**; the renderer produces the sentence deterministically from a registered template.

**Re-execution with C-7a.** To make the second attack, the model would need a template containing a free-text slot, or a slot accepting "strategy shift" as a value. Neither exists — every slot is a `ref` into the entity registry or a `path` into the analytics payload. The validator rejects any slot carrying a literal string. **The claim is unexpressible, not filtered.**

**Probe — Tier 3 free text.** Deliberately retained as a labelled escape hatch, rendered only inside a segregated `INTERPRETATION` block, excluded from evidence-backed sections. Fabrication risk is not eliminated there — it is **confined and labelled**, which is the honest design. Recorded as residual risk **R-1**.

**Probe — selection bias.** The model still chooses *which* true claims to surface. It could omit unfavourable ones and produce a misleading-by-omission review. No validator catches this. Mitigation: the deterministic sections (Data Limitations, Confidence, and the full anomaly list) are **not** model-selected. Recorded as residual risk **R-3**.

**Verdict: FAIL on first pass → PASS with C-7a**, with R-1 and R-3 declared.

---

### F12 — Full derived rebuild ⚠️ FAILED FIRST PASS → PASS with C-9

**Initial state.** Twelve months. Delete every snapshot, Markdown file, consolidation, intelligence artifact, and AI review. Retain `data/*/*.ledger.json` and `intelligence/entities.json`.

**Execute `REBUILD_ALL`.**

**Stage 1 — snapshots from ledgers + registry.**

The ledger now carries `campaigns[]` with `rawName`, `spend`, `impressions`, `dateStart`, `dateEnd`, `occurrenceIndex` (C-1). Walking the required inputs:

| Snapshot field | Source | Available? |
|---|---|---|
| `campaigns[].rawName`, `spend`, `impressions`, dates | ledger | ✅ |
| `platform`, `objective` | parsed from `rawName`, static registry (C-3) | ✅ |
| `project` / `team` / `person` | parsed + resolved against registry | ✅ |
| `cpm` | computed | ✅ |
| `summary`, rollups, period-local `analytics` | computed | ✅ |
| `sourcingMode`, `coverageAnalysis` | derived from ledger `coverage` blocks | ✅ |
| `validation`, `dataQuality` | ledger `completeness` + `reconciliation` | ✅ |
| `limitations.availableMetrics` | derived from ledger contents | ✅ |
| `limitations.historyMonthsAvailable` | count of ledger files | ✅ |
| **`anomalies[]`** | — | ❌ **see below** |

**The break.** v1.0 §10 places all anomalies inside the snapshot. But five anomaly rules — `ANOM_CPM_OUTLIER_HIGH/LOW`, `ANOM_SPEND_SPIKE`, `ANOM_CPM_DEGRADATION`, `ANOM_NEW_ASSOCIATION`, `ANOM_DORMANT_ASSOCIATION` — require **cross-period history**, which does not exist until stage 2/3.

At stage 1, `consolidated/` has been deleted and not yet rebuilt. The statistical rules have nothing to compute against. `REBUILD_ALL` would either emit empty anomaly sets (silent data loss, invisible in a diff against nothing) or require stage 1 to depend on stage 3 — a circular dependency that makes single-pass rebuild impossible.

**Weakness.** The rebuild pipeline was ordered by *artifact*, not by *data dependency*.

**Correction (C-9).** Split anomalies by dependency: period-local rules computed at stage 1 and stored in the snapshot; history-dependent rules computed at stage 3 and stored in `intelligence/anomalies.json`, keyed by `campaignLineId` and `period`. The UI joins them.

**Re-execution with C-9.**

- Stage 1 — snapshots, including six period-local anomaly rules. ✅
- Stage 2 — `consolidated/YYYY.json` per year from that year's snapshots. ✅
- Stage 3 — associations, patterns, naming-patterns, and history-dependent anomalies, from **all** consolidated years. ✅
- Stage 4 — Markdown from snapshots + intelligence. ✅

No stage depends on a later one. **Rebuild completes.**

**Reproducibility — `REBUILD A` vs `REBUILD B`:**

| Former nondeterminism | Status |
|---|---|
| `generatedAt` / `rebuiltAt` | Removed (C-4) ✅ |
| Key ordering | Canonical serialization (M-1) ✅ |
| Array ordering | Deterministic sorts (M-1) ✅ |
| Float confidence banding | Fixed-point, `≥ 7000` exact (M-2) ✅ |
| Learned naming patterns | Static registry (C-3) ✅ |
| Money | Integer minor units (L11) ✅ |
| AI review text | Excluded by contract (C-6) ✅ |

**`REBUILD A == REBUILD B`, byte-for-byte, under a fixed `(registry, versionTuple)`.**

**Probe — is `REBUILD == historical commit`?** No, and it must not be asserted. A rebuild applies the *current* registry and rule versions; an entity merge or parser upgrade since the original import will legitimately change the output. K-1 makes this explicit so correct propagation is not mistaken for corruption. The guarantee is reproducibility, not immutability of interpretation.

**Probe — what if the archive is lost?** The ledger is canonical and complete; every figure survives. Only PDF *retrieval* is lost. Data integrity is unaffected.

**Verdict: FAIL on first pass → PASS with C-9.** Source Ledgers + Entity Registry + version tuple are now genuinely sufficient.

---

### F13 — Incomplete extraction, no stated subtotal ✅ PASS (residual)

**Execution.** A source stating no subtotal loses five of 27 lines to a layout quirk. `reconciliationStatus = NOT_APPLICABLE`.

Under v1.2 the source **cannot auto-pass**. Deterministic signals run first:

- `statedLineCount` present and ≠ `extractedLineCount` → `STATED_LINE_COUNT_MISMATCH` → **blocked before any human is asked.**
- If absent: `CONTINUATION_MARKER_PRESENT` (an unparsed page) and `PAGE_YIELD_ANOMALY` (one page yielding far fewer lines than its peers) both fire on the realistic layout-quirk case → escalated.
- Only when **no** deterministic signal is available does the system request human attestation, recorded in the ledger with the attester's identity.

**Probe — does attestation survive rebuild?** Yes; it lives in the ledger, which is canonical.

**Residual risk R-2.** Attestation is a human control, and humans click through checkboxes. It is strictly weaker than reconciliation. The deterministic signals carry most of the weight; attestation makes the residual risk *attributable* rather than *invisible*. That is the achievable goal, not elimination.

**Verdict: PASS** with R-2 declared.

---

### F16 — Unknown naming structure ✅ PASS

**Execution.** A new naming structure matches no registered pattern above 0.5. Fields resolve to `UNKNOWN`, `ANOM_NAMING_NONCONFORMANT` fires (period-local, stage 1), financial data is unaffected. Nothing is invented.

**The v1.1 latent break** — runtime-learned patterns creating a circular dependency between `naming-patterns.json` and the parses that produce it — is closed by C-3: the pattern registry is static versioned code, and `naming-patterns.json` is observational output that is **never** an input to parsing.

**Probe — rebuild determinism.** Parsing is `f(rawName, registry, parserVersion)`. No dependency on prior imports, so rebuild is order-independent and reproducible.

**Probe — how does recognition improve?** A developer adds a pattern and bumps `parserVersion`. Per INV-17 this requires `REBUILD_ALL`, which **retroactively reinterprets all history** with the improved parser. That is a desirable property — improved parsing benefits past months — but it is a deliberate, reviewed operation with a visible diff, not a background drift. Worth calling out as an operational consequence.

**Verdict: PASS.**

---

### F18 — Rebuild after historical entity merge at twelve months ✅ PASS

Compound scenario; inherits F4 and F12.

1. Twelve months of ledgers, complete with campaign facts (C-1). ✅
2. Merge applied; `campaignLineId` unaffected (C-2, C-2a, INV-18). ✅
3. All derived data deleted. Canonical surface = ledgers + registry. ✅
4. `REBUILD_ALL` across stages 1–4, anomalies correctly split (C-9). ✅
5. Resolution applies the merged registry across all twelve months. ✅
6. Associations recompute globally: fragments collapse; confidence rises legitimately as `monthsObserved` and `campaignsWithBoth` consolidate. ✅
7. `distinctFrom` suppresses previously-rejected merge suggestions, so the resolution queue does not re-raise settled questions (D-2a). ✅
8. Version tuple recorded on every artifact; all artifacts share one tuple (INV-17). ✅
9. Git history preserves the pre-merge state — the correction is auditable. ✅

**Probe — the "corruption" misreading.** A reviewer diffing the rebuild against the twelve original commits sees changes in every month. K-1 states this is expected and correct: the historical commit answers *"what did we conclude then"*, the rebuild answers *"what do we conclude now"*. Without K-1 documented, this scenario would generate a false incident report.

**Verdict: PASS.** This is now the strongest single demonstration of the architecture.

---

## 3. Invariant verification — v1.2

| ID | Invariant | v1.1 | v1.2 | Established by |
|---|---|---|---|---|
| INV-01 | Ledgers canonical **and complete** | ⚠️ | ✅ | C-1 |
| INV-02 | Registry canonical, incl. negative decisions | ✅ | ✅ | D-2a |
| INV-03 | Everything else derived | ⚠️ | ✅ | C-1 |
| INV-04 | Derived state rebuildable | ❌ | ✅ | C-1, C-3, C-4, **C-9** |
| INV-05 | Month is a fold over sources | ✅ | ✅ | — |
| INV-06 | Interval overlap alone ≠ double-count | ✅ | ✅ | — |
| INV-07 | Collision / subsumption can block | ✅ | ✅ | — |
| INV-08 | Fact classes distinct | ⚠️ | ✅ | C-7a |
| INV-09 | AI cannot introduce unsupported claims | ❌ | ✅ | **C-7a** |
| INV-10 | AI failure cannot break analytics | ✅ | ✅ | — |
| INV-11 | Money exact | ✅ | ✅ | M-2, M-3 |
| INV-12 | Canonical writes atomic | ✅ | ✅ | — |
| INV-13 | Concurrent writes cannot silently overwrite | ❌ | ✅ | C-5, **C-5a** |
| INV-14 | Ambiguous matches cannot silently merge | ✅ | ✅ | D-2, D-2a |
| INV-15 | Auditable; evidence retained | ⚠️ | ✅ | D-1 |
| INV-16 | Deterministic derived state reconstructible | ❌ | ✅ | C-1, C-6, C-9 |
| INV-17 | All derived artifacts share one version tuple | — | ✅ | version provenance |
| INV-18 | Campaign identity source-intrinsic | — | ✅ | C-2, C-2a |

**18 / 18 hold.**

---

## 4. Data lineage — re-verified

| Link | v1.1 | v1.2 |
|---|---|---|
| Recommendation → claim | ✅ | ✅ `claimType` + `template` |
| Claim → analytics | ✅ | ✅ typed slot `path` refs |
| Analytics → contributing lines | ⚠️ recomputable | ⚠️ recomputable (accepted) |
| Line → classification | ✅ | ✅ |
| Line → source | ❌ | ✅ **ledger `campaigns[]`** (C-1) |
| Source → SOA identity | ✅ | ✅ |
| SOA identity → original PDF | ⚠️ 30 days | ✅ **long-term archive** (D-1) |
| Any state → point in time | ✅ | ✅ Git + trailers |
| Derived state → producing rules | ❌ | ✅ **version tuple** |

*"Why did the system recommend this?"* is now answerable end-to-end, down to the original PDF, and — new in v1.2 — down to the exact rule versions that produced the interpretation.

The one accepted gap: aggregates do not store back-references to contributing campaign lines. Because computation is deterministic, contributors are always recomputable on demand. Materialising them would bloat every artifact to buy nothing.

---

## 5. Declared residual risks

These are **not** defects. They are limits inherent to the problem, recorded so they are managed rather than discovered later.

| ID | Risk | Why it cannot be eliminated | Containment |
|---|---|---|---|
| **R-1** | Tier 3 free-text interpretation can contain unsupported assertions | Strategic narrative has genuine value and cannot be fully templated | Segregated into a labelled `INTERPRETATION` block; excluded from evidence-backed sections; visually distinct; Tier 3 only |
| **R-2** | Completeness attestation is a human control | When a document states neither a subtotal nor a line count, no deterministic check can prove completeness | Four deterministic signals run first and carry most of the weight; attestation is attributed to a named person and recorded in the canonical ledger |
| **R-3** | AI selection bias — misleading by omission | The model chooses which true claims to surface; no validator detects a truthful but unrepresentative selection | Data Limitations, Confidence, and the complete anomaly list are deterministic and **not** model-selected |

All three are **bounded, visible, and attributable**. None can cause a wrong number to enter the canonical record.

---

## 6. Architecture status

# ✅ VALIDATED

Seven targeted scenarios re-run. **Three failed on the corrections as proposed** and required C-5a, C-7a, and C-9 before passing. All seven now pass. 18 of 18 invariants hold. Zero locked decisions changed.

**What this validation is not.** It is a logical walkthrough of a specification, not an execution of code. It establishes that the design is internally consistent and that the named failure modes are structurally prevented. It cannot establish that an implementation will honour the specification — that is what the test suite in [06 §36](./06-engineering.md) exists for, and every scenario here should become an executable test.

**Recommended next step:** implementation architecture for Vercel + GitHub.

Three things should carry into that phase as executable tests rather than prose:

1. **F12 as a CI gate.** Delete all derived artifacts, `REBUILD_ALL`, assert an empty `git diff`. This is the single test that protects the central invariant, and it must run on every commit.
2. **The claim-slot registry as a typed contract.** C-7a only holds if no template ever acquires a free-text slot. That is a schema constraint enforceable at build time — make it one, or R-1 quietly widens.
3. **The stage-dependency rule as a lint.** C-9 was invisible until the pipeline was walked in order. Encode "no stage may read an artifact produced by a later stage" as a check, or the next added metric reintroduces it.
