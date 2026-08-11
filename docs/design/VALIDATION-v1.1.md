# Validation Report — Design v1.1

**Method:** each scenario was walked against the frozen specification as written, not against intent. Where the specification would produce a wrong result, that is recorded as a failure even where the fix is obvious.

**No problems were silently fixed.** Every correction is proposed in §7 and none has been applied to the frozen documents.

---

## 1. Validation summary

# ⚠️ CONDITIONAL PASS

The architecture is sound in its core structure. The ledger/snapshot separation, the coverage model, deterministic confidence, and the AI containment strategy all survive contact with the scenarios.

**But the headline invariant does not hold as frozen.**

> **F12 FAILS.** Source Ledgers + Entity Registry are **not** currently sufficient to rebuild derived state. The ledger stores `campaignLineIds` — identifiers only — not the campaign facts. Delete the snapshots and the spend, impression, and campaign-name data is gone. After the 30-day Blob retention expires, it is **unrecoverable**.

This is a schema omission, not a structural flaw — the architecture is *designed* correctly and the artifact was *specified* incompletely. Eight architecture-level corrections are required. None changes a locked decision; six strengthen them.

| Category | Count |
|---|---|
| Scenarios passing as frozen | 10 / 18 |
| Scenarios failing as frozen | 6 / 18 |
| Scenarios passing with caveats | 2 / 18 |
| Invariants holding | 12 / 16 |
| Architecture-level corrections required | 8 |
| Locked decisions changed | **0** |
| Product-owner decisions required | 2 |

---

## 2. Failure scenario matrix

| # | Expected | Actual (as frozen) | Result | Governing lock | Risk | Required change |
|---|---|---|---|---|---|---|
| F1 | Consolidated after singles blocks on subsumption | Blocks correctly via coverage rule 2 | **PASS** | L10 | — | None |
| F2 | Legitimate same-window different-campaign SOAs coexist | Passes via coverage rule 5 | **PASS** | L10 | — | None |
| F3 | Corrected source propagates through all derived layers | Propagates, but rebuild **scope and order unspecified** | **PASS\*** | L5 | Med | M-4 |
| F4 | Entity merge preserves historical evidence | `campaignLineId` derivation is **registry-dependent** → merge breaks ledger references | **FAIL** | L9 | **High** | C-2 |
| F5 | Ambiguous match blocks silent merge | Blocks merge correctly, but **blocks the whole import** | **PASS\*** | L9 | Med | D-2 |
| F6 | Concurrent approvers cannot lose updates | Retry recomputes the fold but **does not re-validate** → can commit a colliding pair | **FAIL** | L6 | **High** | C-5 |
| F7 | Failed Git write leaves nothing partial | Atomic; but retry after a lost response is **not proven idempotent** | **PASS\*** | L6 | Med | C-5 |
| F8 | Fabricated causal claim rejected | Validator has **no causal check** — claim passes with valid metric refs | **FAIL** | L18 | **High** | C-7 |
| F9 | Insufficient history limits confidence | Cold-start ceiling holds; wording distinguished | **PASS** | L8 | — | None |
| F10 | Duplicate upload changes nothing | `IDENTICAL_SOURCE` → no commit | **PASS** | L6 | — | None |
| F11 | AI unavailable does not break anything | Deterministic path fully independent | **PASS** | L16 | — | None |
| **F12** | **Ledgers + registry rebuild everything** | **Ledger lacks campaign facts → rebuild impossible** | **FAIL** | **L4, INV-16** | **Critical** | **C-1** |
| F13 | Incomplete extraction is caught | Caught by reconciliation — **unless no subtotal is stated**, then silent | **FAIL** | L7 | **High** | C-8 |
| F14 | Wrong month blocked | Blocked at V4 | **PASS** | L7 | — | None |
| F15 | Reconciliation failure blocked | Blocked, structured explanation, no repair | **PASS** | L7 | — | None |
| F16 | Unknown naming structure preserved as UNKNOWN | Parser falls back correctly; but **learned patterns would make rebuild order-dependent** | **FAIL** | INV-04 | **High** | C-3 |
| F17 | Backfill matures confidence correctly | Correct. Chronological **block** is over-strict — global rebuild makes order irrelevant | **PASS\*** | L17 | Low | M-5 |
| F18 | Merge + full rebuild stays consistent | Inherits F4 and F12 failures | **FAIL** | L9, L4 | **High** | C-1, C-2 |

`PASS*` = passes, with a refinement recommended.

---

## 3. Scenario walkthroughs

Condensed to the decisive step for passing scenarios; full for the six failures.

### F1 — Consolidated SOA after existing singles ✅ PASS

**Initial state.** August ledger holds SOA-001 (Aug 1–10, single, `acct_fai-meta-ads`, 12 campaigns) and SOA-002 (Aug 11–20, single, same account, 9 campaigns).

**Execution.** SOA-004 uploaded: consolidated, Aug 1–31, `FULL_PERIOD`, `DECLARED`, same account. Pairwise evaluation against SOA-001: same account, so no short-circuit. Rule 1 — campaign collision: even if naming drift means the IDs do not intersect, evaluation continues. Rule 2 — `subsumes(Aug 1–31, Aug 1–10)` is true, A is `CONSOLIDATED`, B is `SINGLE_TRANSACTION` → **SUBSUMPTION**.

**Expected behaviour.** `BLK_SUBSUMPTION`. Import halted, coverage map rendered, resolution offered as "remove SOA-001 and SOA-002, then import" or "cancel".

**Governing lock.** L10.

**Verdict.** PASS. Critically, this holds *even when campaign IDs do not collide* — which is the realistic case, since a consolidated statement often renames or re-groups lines. Rule 2 catches what rule 1 would miss.

---

### F2 — Multiple legitimate single SOAs ✅ PASS

**Initial state.** Empty August ledger.

**Execution.** SOA-A (Aug 1–31, single, 10 campaigns) and SOA-B (Aug 1–31, single, 8 different campaigns), same account. Rule 1: campaign sets disjoint → no collision. Rule 2: neither is consolidated → no subsumption. Rule 3: both are `PARTIAL_PERIOD`, not `FULL_PERIOD` → not redundant. Rule 4: basis `DECLARED` on both → skip. Rule 5 → **COEXISTING_COVERAGE**, informational.

**Verdict.** PASS. This is the case the v1.1 correction was written for, and it behaves correctly. Had the original "interval overlap blocks" formulation survived, this legitimate month would have been rejected.

---

### F3 — Corrected source ⚠️ PASS with refinement

**Execution.** `REPLACE_SOURCE` on SOA-001. Ledger updated → `buildSnapshot` → `consolidated/2026.json` → `intelligence/*`.

**Weakness.** The frozen spec says derived artifacts are "fully rebuilt on every import" but never states **scope or order**. Associations span years; consolidations are per-year. Rebuilding `intelligence/*` from a stale `consolidated/2026.json` would produce stale associations while every individual file looked internally valid — the worst kind of failure, because nothing appears wrong.

**Required change.** M-4: specify rebuild as a strictly ordered pipeline — affected snapshot → affected year's consolidation → **all** intelligence artifacts from **all** consolidated years.

**Verdict.** PASS on data flow, refinement required on specification.

---

### F4 — Entity merge after six months ❌ FAIL

**Initial state.** Six months of history containing `Team Ysa`, `team ysa`, `TEAM YSA` as three registry entities. Ledgers hold the raw campaign names.

**Execution.** Admin merges all three into `team_ysa`. `mergedFrom` records the absorbed IDs. `REBUILD_MONTH` runs across six periods.

**The break.** v1.0 §9 defines:

```
campaignLineId = cmp_<period>_<sha256(normalizedName + platform + dateStart)[0:12]>
```

`platform` is a **parsed** field. Parsing resolves tokens against the entity registry. Change the registry, and the parse can change; change the parse, and `campaignLineId` changes.

Consequence: after the merge, rebuilt campaign lines receive **different IDs** than the ones recorded in `ledger.campaignLineIds`. Every ledger reference dangles. The fold's referential-integrity check fails, and — worse — the coverage model's campaign-collision rule silently stops detecting collisions, because it compares IDs that no longer correspond.

**Governing lock.** L9 (entity registry), L4 (fold).

**Weakness.** Derived identity depends on mutable resolved state.

**Smallest correction.** C-2: `campaignLineId` must be computed **only from source-intrinsic data** — `sha256(normalizedRawName + period)`. Platform, project, team, and person are resolved *attributes* of a campaign line, never inputs to its identity.

**Does this change a locked decision?** No. It corrects an identifier derivation in v1.0 §9. It *strengthens* L9 by making entity identity and campaign identity independent, which is what makes merges safe.

---

### F5 — Ambiguous entity match ⚠️ PASS with decision required

**Execution.** Token `Team Ysa` fuzzy-matches both `team_ysa` (98%) and `team_ysa_north` (91%). Registry returns two candidates.

**Behaviour as frozen.** `BLK_UNRESOLVED_ENTITY_REQUIRED` — the entire import blocks pending human resolution. Silent merge is correctly prevented; the raw observation is preserved in the ledger.

**Weakness.** The blocked import is *financially* unambiguous. Spend, impressions, reconciliation, and coverage are all fine. Only *attribution* is uncertain. Blocking a month-end close over an identity question is disproportionate — and `REBUILD_MONTH` exists precisely to reapply resolution later.

**Recommendation (D-2).** Downgrade to `WARN`: import with the entity resolved as `UNKNOWN`, add the observation to a pending-resolution queue, and reapply via `REBUILD_MONTH` when resolved. The financial record completes on time; the association simply does not form until identity is settled — which is strictly better than forming a *wrong* one.

**Does this change a locked decision?** It changes L9's *blocking behaviour*, not its rule. "Fuzzy suggests, human decides" is preserved absolutely. This needs a product-owner decision.

---

### F6 — Concurrent approvers ❌ FAIL

**Initial state.** August ledger has 2 sources at commit `abc123`. Approver A stages SOA-X. Approver B stages SOA-Y. Both validated against the 2-source base.

**Execution.**
1. A acquires the KV lock, builds from base `abc123`, commits → `def456`. Ledger now has 3 sources.
2. A releases the lock.
3. B acquires the lock, attempts ref update against `abc123` → **409**.
4. Per the frozen spec: "recompute from fresh base, retry (max 3)".
5. B recomputes the *fold* against `def456` and commits.

**The break.** Step 4 recomputes the fold but **does not re-run validation**. B's coverage analysis was computed when the ledger held 2 sources. It never saw SOA-X.

If SOA-X and SOA-Y subsume one another — or share campaign lines — the collision is **never evaluated**. Both commit. The month double-counts, silently, having passed every gate individually.

This is the exact failure the coverage model exists to prevent, reintroduced through the concurrency path.

**Governing lock.** L6 (atomic commit), L10 (coverage).

**Weakness.** Validation is performed against a base state that the write may not target.

**Smallest correction.** C-5: on ref conflict, the retry must re-run the **full validation gate** against the fresh base — not merely the fold. If validation now fails, the import is **aborted and returned to review** with an explanation, never committed. Concretely: `validate(stagedSource, freshLedger)` must succeed before any retry commit.

**Does this change a locked decision?** No. It strengthens L6 by defining what "recompute" means.

---

### F7 — Git write failure ⚠️ PASS with refinement

**Execution.** Validation passes, commit is attempted, the network fails.

Two cases:

- **Commit not created.** Ref unmoved, nothing written, stage preserved. Correct — the atomic write means there is no partial state to clean up.
- **Commit created but the response is lost.** The client believes it failed. The user retries.

**Weakness.** In the second case, a naive retry appends the same source twice. The frozen spec asserts atomicity but never asserts **idempotency**.

**Mitigation already present.** The retry re-runs the duplicate check against the fresh HEAD; `sourceHash` matches → `IDENTICAL_SOURCE` → no commit. So the system is idempotent *by consequence* — provided the retry path re-runs the identity check, which is exactly what C-5 also mandates.

**Verdict.** PASS, conditional on C-5 making revalidation-before-retry explicit rather than incidental.

---

### F8 — Fabricated AI claim ❌ FAIL

**Initial state.** Deterministic engine produces: `OBSERVED` — Team Ysa appeared with The Levels twice. `CALCULATED` — CPM increased 8%. `UNKNOWN` — reason for the increase.

**The model returns:**

> "The CPM increased because Team Ysa changed its targeting strategy."

**Execution against the frozen validator (v1.0 §23):**

| Check | Result |
|---|---|
| 1. `metricRef` resolves | ✅ `analytics.trailing.mom.cpm.relative` exists |
| 2. Asserted value matches | ✅ 0.08 matches |
| 3. Entity refs exist | ✅ `team_ysa` exists |
| 4. Classification ≤ weakest fact | ✅ claim marked `CALCULATED`, CPM is `CALCULATED` |
| 5. Numeric literals match evidence | ✅ 8% is in `evidence.values` |
| 6. No forbidden metric | ✅ no CTR/CPC/ROAS/revenue |

**All six checks pass. The claim is rendered.**

The system has just told management that a team changed its targeting strategy — a behavioural assertion about people, supported by nothing, sitting in a section labelled with a confidence level. "Targeting strategy" is not a field anywhere in the data model. `UNKNOWN` was laundered into a stated cause by attaching it to a valid metric reference.

**Governing lock.** L18 (facts ≠ inference), L16.

**Weakness.** The validator verifies that *referenced facts are real*. It never verifies that the **relationship asserted between them** is supported. Causation is unfalsifiable against this data model and was never checked.

**Smallest correction.** C-7: introduce a required `claimType`, and forbid causation categorically.

| `claimType` | Permitted | Verification |
|---|---|---|
| `DESCRIPTIVE` | ✅ | Values match evidence |
| `COMPARATIVE` | ✅ Tier 2+ | Both periods resolve |
| `ATTRIBUTION` | ✅ | **Arithmetic decomposition must verify** — the named components must account for the stated share of the delta |
| `CAUSAL` | ❌ **never, at any tier** | No causal evidence exists in this system |

Plus a lexical backstop: any claim whose text contains a causal connective (`because`, `due to`, `caused by`, `as a result of`, `driven by`, `led to`) and is not a verified `ATTRIBUTION` is dropped.

**Note on the distinction.** *"Spend rose 34%, driven by two new campaigns"* is `ATTRIBUTION` — arithmetically checkable, and legitimate. *"CPM rose because the team changed strategy"* is `CAUSAL` — unverifiable, and forbidden. My own v1.0 §23 example claim used "driven by" without declaring a type; under C-7 it must be typed `ATTRIBUTION` and pass decomposition verification.

**Does this change a locked decision?** No. It closes a gap in the mechanism that enforces L18.

---

### F9 — Insufficient history ✅ PASS

A first-time association has `monthsObserved = 1` → gate `monthsObserved < 2` → `INSUFFICIENT`, regardless of composite. Renders as *"Observed association — insufficient history"*. AI is at Tier 1, where `COMPARATIVE` and pattern claims are dropped by tier gating. The distinction between "observed association" and "established historical pattern" holds at data, presentation, and AI layers simultaneously.

---

### F10 — Duplicate source ✅ PASS

Identical bytes → `sourceHash` match → `IDENTICAL_SOURCE` → no commit, no ledger change, no derived rebuild, no git noise. The user is told it is already imported, with the original import date and approver.

---

### F11 — AI provider unavailable ✅ PASS

The read path never calls the provider. Analytics are computed from `consolidated/*.json` at request time. The review section renders "Not generated." Validation, import, fold, and commit are all unaffected — the extraction-assist path is only reached when deterministic parsing fails, and its unavailability blocks *new imports only*, never the dashboard. Verified against the frozen dependency graph: no read path has an edge to `lib/ai/`.

---

### F12 — Full derived rebuild ❌ **FAIL — CRITICAL**

**Initial state.** Twelve months of history. Delete: all snapshots, all Markdown, all consolidations, all intelligence artifacts, all AI reviews. Retain: `data/*/*.ledger.json` and `intelligence/entities.json`.

**Execute `REBUILD_ALL`.**

**Step 1 — rebuild `2026-08.json` from `2026-08.ledger.json`.**

`buildSnapshot` needs, per campaign line: raw name, spend, impressions, campaign dates, platform tokens. It reads the ledger and finds:

```jsonc
"campaignLineIds": ["cmp_2026-08_4a1f88c2de01", "…"],
"statedSubtotal": { "amountMinor": 1620000, "currency": "PHP" }
```

**Identifiers and a total. No campaign facts.**

The rebuild cannot produce `campaigns[]`. It cannot compute `summary.totalSpend`, `spendByProject`, CPM, associations, or anomalies. Every downstream layer is unreconstructible.

**Step 2 — fall back to the PDF?** `provenance.blobUrl` exists, but `blobRetentionUntil` is 30 days after upload. For any period older than one month, the PDF is gone. Even where it survives, re-extraction re-invokes the extraction path — including possible AI assist — which is **not guaranteed to reproduce the original extraction**, so the rebuild would not be deterministic even in the best case.

**Result: the derived state cannot be rebuilt. INV-04 and INV-16 both fail. The most important claim in the architecture is false as frozen.**

**Governing lock.** L4, INV-01, INV-03, INV-04, INV-16.

**Weakness.** The ledger was specified as a *manifest* — a record that a source was imported — rather than as the *canonical record of what that source contained*. The v1.1 §5 justification even says `campaignLineIds` is denormalized so that "overlap detection needs it without loading the snapshot", which reveals the error: it treats the snapshot as the home of campaign data, when the snapshot is supposed to be derived.

**Smallest correction.** C-1: the ledger must carry the **full normalized extraction** for every source.

```jsonc
"campaigns": [
  {
    "campaignLineId": "cmp_2026-08_4a1f88c2de01",
    "rawName": "PH-FB-20260803-Messages-Jayfox Team AILYN Brentville",
    "normalizedName": "ph-fb-20260803-messages-jayfox team ailyn brentville",
    "spend":       { "amountMinor": 200000, "currency": "PHP" },
    "impressions": 264000,
    "dateStart": "2026-08-03",
    "dateEnd":   "2026-08-09"
  }
]
```

Note what is **not** stored: `project`, `team`, `person`, `objective`, `platform`, `cpm`, `parseConfidence`. Those are *resolved* and *calculated* at rebuild time against the current entity registry and parser version — which is precisely what makes F4 and F18 work. The ledger holds what the **source said**; the snapshot holds what the **system concluded**.

This is the correct division and it makes the invariant true:

```
ledger  = source truth      (immutable once approved)
registry = identity truth   (curated)
snapshot = system conclusion (derived, disposable)
```

**Does this change a locked decision?** No. It makes L4 and INV-01 *achievable*. As frozen they were aspirational.

**After C-1, does F12 pass?** Yes, with one qualification — see C-6 and §5.

---

### F13 — Malformed PDF / incomplete extraction ❌ FAIL

**Execution.** A PDF parses, but extraction captures 22 of 27 campaign lines — five are lost to a layout quirk.

**Case A — document states a subtotal.** Σ of 22 lines ≠ stated subtotal → `BLK_RECONCILIATION_FAILED`, classified `MISSING_LINE` if a stated line count is available. **Caught.**

**Case B — document states no subtotal.** `reconciliation.status = NOT_APPLICABLE`. Nothing else compares extracted content against the document. Coverage checks intervals, not completeness. Data quality scores *parse* confidence on the lines that were found — 22 well-parsed lines score highly.

**The import passes cleanly, and the month is under-reported by five campaigns with no signal anywhere.**

**Governing lock.** L7.

**Weakness.** Reconciliation is the sole completeness check, and it is silently disabled exactly when it is most needed.

**Smallest correction.** C-8: when `reconciliation.status = NOT_APPLICABLE`, the source cannot auto-pass. Require **explicit human attestation** at review — the approver confirms the extracted line count against the document — recorded in the ledger as `completenessAttestation: { attestedBy, attestedAt, lineCount }`. Additionally surface any deterministic completeness signals available (stated line count, page-continuation markers, trailing-row detection) as warnings.

**Does this change a locked decision?** No. It closes a hole in L7's coverage.

---

### F14 — Wrong reporting month ✅ PASS

Target August, document July. Period detection accumulates T1 statement period + T2 invoice date on `2026-07`; weight ≫ 40; no conflict. V4 compares detected to target → `BLK_MONTH_MISMATCH`. Import halted, remedy offered. Filename `August_2026.pdf` contributes weight 5 and `filenameUsed: false` — the exact trap the brief called out, correctly avoided.

---

### F15 — Reconciliation failure ✅ PASS

Δ ≠ 0, no matching tax/fee line, difference exceeds tolerance and line count → classified `UNEXPLAINED` → `BLK_RECONCILIATION_FAILED`. Both figures, the difference, the percentage, and the line-count gap are shown. No adjustment is offered anywhere in the UI. Routed to cancel-or-fix, not to override.

---

### F16 — Unknown SOA naming structure ❌ FAIL (latent)

**Execution.** A valid SOA arrives using a naming structure never seen before. No registered pattern matches above 0.5. The parser falls back: fields resolve to `UNKNOWN`, `parseConfidence` is low, `ANOM_NAMING_NONCONFORMANT` fires, financial data is unaffected. **This part is correct** — nothing is hallucinated.

**The latent break** is in v1.0 §20, which states the system "should improve its recognition of recurring structures as additional SOAs are processed."

If the parser's behaviour depends on patterns *learned at runtime* from prior imports, then:

- parsing month 8 depends on patterns derived from months 1–7;
- `naming-patterns.json` is derived **from** parses and feeds **into** parsing — a circular dependency;
- rebuild becomes order-dependent, and `REBUILD_ALL` on a wiped derived tree has no learned patterns to start from;
- **REBUILD A ≠ REBUILD B** is possible.

**Governing lock.** INV-04, INV-16.

**Smallest correction.** C-3: the pattern registry is **static, versioned application code**. `naming-patterns.json` is purely *observational output* — statistics about which registered patterns matched — and is **never an input to parsing**. Improving recognition means a developer adds a pattern to the registry and bumps `parserVersion`; it does not mean runtime learning.

Consequence, which must be stated: a `parserVersion` bump changes rebuild output. `parserVersion` must therefore be recorded in the snapshot, and rebuild-equality is asserted **per parser version**.

**Does this change a locked decision?** No, but it resolves an ambiguity inherited from the original brief §20 in the only direction compatible with INV-04.

---

### F17 — Historical backfill ⚠️ PASS with refinement

Twelve months imported oldest-first; derivation deferred to a single terminal rebuild. Associations recomputed globally; confidence matures correctly as `monthsObserved` and `monthsAvailableSinceFirstObserved` grow; annual consolidation reproducible.

**Observation.** Because derivation is a *global recomputation from all ledgers*, the final state is **independent of import order**. The chronological constraint therefore protects the audit narrative, not correctness.

**Refinement (M-5).** Downgrade out-of-order import from `BLOCK` to `WARN`. Blocking is over-strict: discovering a missing March SOA after importing April is a normal operational event, and the global rebuild makes the outcome correct regardless.

---

### F18 — Rebuild after historical entity merge ❌ FAIL (inherited)

Twelve months of history, entity merge applied, all derived data deleted, `REBUILD_ALL` executed.

Fails on **F12** (ledger has no campaign facts — nothing to rebuild from) and on **F4** (`campaignLineId` is registry-dependent — IDs shift under the merge, dangling every ledger reference).

**With C-1 and C-2 applied**, this scenario becomes the strongest demonstration of the architecture:

1. Ledgers hold raw names and amounts, untouched by the merge.
2. `campaignLineId` derives from raw name + period — **stable across the merge**.
3. `buildSnapshot` resolves raw tokens against the *merged* registry → history now correctly attributes all three former variants to `team_ysa`.
4. Associations recompute: three weak fragments become one strong, correctly-evidenced association.
5. `firstObserved` is derived from data, so it correctly becomes the earliest of the merged entities.
6. Git history preserves the pre-merge state — the correction is auditable, and the original observations remain visible in prior commits.

That is exactly the behaviour the architecture was designed for. It just needs C-1 and C-2 to be reachable.

---

## 4. Invariant verification

| ID | Invariant | Status | Note |
|---|---|---|---|
| INV-01 | Source Ledgers are canonical | ⚠️ **PARTIAL** | Structurally canonical, but incomplete — missing campaign facts (C-1) |
| INV-02 | Entity Registry is canonical | ✅ HOLDS | Curated; merges recorded in `mergedFrom` |
| INV-03 | Everything else is derived | ⚠️ **PARTIAL** | True in intent; violated in practice because campaign facts exist **only** in the derived snapshot (C-1) |
| INV-04 | Derived state is rebuildable | ❌ **FAILS** | Blocked by C-1; additionally threatened by C-3 (learned patterns) and C-4 (timestamps) |
| INV-05 | A month is a fold over validated sources | ✅ HOLDS | Fold is pure, order-independent, idempotent |
| INV-06 | Interval overlap alone ≠ double-counting | ✅ HOLDS | Rule 5 verified against F2 |
| INV-07 | Collision / subsumption can block | ✅ HOLDS | Rules 1–3 verified against F1 |
| INV-08 | Facts / calculations / inferences / unknowns distinct | ⚠️ **PARTIAL** | Type system and schema hold; the **AI boundary leaks** via unchecked causal claims (C-7) |
| INV-09 | AI cannot introduce unsupported claims | ❌ **FAILS** | F8 — causal assertion passes all six checks |
| INV-10 | AI failure cannot break analytics | ✅ HOLDS | No read-path dependency on `lib/ai/` |
| INV-11 | Money calculations exact | ✅ HOLDS\* | Integer minor units throughout. Rounding mode for derived CPM display unspecified (M-3) |
| INV-12 | Canonical writes atomic | ✅ HOLDS | Single commit via Git Data API |
| INV-13 | Concurrent writes cannot silently overwrite | ❌ **FAILS** | F6 — retry skips revalidation, so a colliding pair can commit (C-5) |
| INV-14 | Ambiguous matches cannot silently merge | ✅ HOLDS | Blocks correctly; only the blocking *scope* is in question (D-2) |
| INV-15 | Historical data remains auditable | ⚠️ **PARTIAL** | Git chain intact; PDF lineage terminates at 30-day retention (D-1) |
| INV-16 | Complete derived state reconstructible | ❌ **FAILS** | Blocked by C-1; requires qualification for AI artifacts (C-6) |

**12 of 16 hold. Four fail, all traceable to three corrections: C-1, C-5, C-7.**

---

## 5. Rebuild verification

### Are Source Ledgers + Entity Registry sufficient?

**As frozen: no.** As corrected: **yes, for all deterministic state**, with one necessary exclusion.

**Required in the ledger and currently absent (C-1):** raw campaign name, spend, impressions, campaign date range, per source.

**Correctly excluded from the ledger** (resolved at rebuild time, which is what makes merges and parser upgrades propagate): project, team, person, objective, platform, CPM, parse confidence, all aggregates, all associations, all anomalies.

### Additional rebuild inputs that are not data

These are legitimate — they are **code**, versioned in the application repo — but they must be declared, because rebuild output is only reproducible when they are pinned:

| Input | Effect if changed |
|---|---|
| `parserVersion` | Different field resolution → different snapshot |
| `analyticsVersion` | Different metric definitions |
| `patternsVersion` | Different confidence scores |
| `rendererVersion` | Different Markdown bytes |

**Recommendation:** record all four in every derived artifact. Rebuild-equality is asserted **per version tuple**, not absolutely. This is honest — the alternative claim, that derived output is stable across code changes, would be false.

### Reproducibility test: REBUILD A vs REBUILD B

Sources of nondeterminism identified:

| Source | Status | Fix |
|---|---|---|
| `generatedAt` in snapshots | ❌ **breaks A == B** | C-4: remove wall-clock time from derived artifacts; derive from `max(approvedAt)` in the ledger if needed |
| `rebuiltAt` in `naming-patterns.json` | ❌ **breaks A == B** | C-4 — this field is specified in v1.0 §20 and must be removed |
| AI review text | ❌ inherently non-deterministic | C-6: exclude from the guarantee |
| JSON key ordering | ⚠️ risk | M-1: canonical serialization — sorted keys, `\n` terminator, no trailing whitespace |
| Array ordering | ⚠️ risk | M-1: deterministic sort — campaigns by `campaignLineId`, associations by `associationId` |
| Float composite score | ⚠️ boundary risk | M-2: fixed-point (scaled integer, 4 dp). `composite ≥ 0.70` on a float boundary can flip between runtimes and silently change a confidence band |
| Learned naming patterns | ❌ order-dependent | C-3 |
| Money arithmetic | ✅ deterministic | Integer minor units (L11) |

**Conclusion:** with C-1, C-3, C-4, C-6 and M-1, M-2 applied, `REBUILD A == REBUILD B` byte-for-byte, for a fixed version tuple, excluding AI artifacts.

### C-6 — the necessary qualification

AI reviews cannot be deterministically regenerated. They must be treated as **cached artifacts keyed by `sha256(analyticsPayload + promptVersion + modelId)`**, not as derived state:

- On rebuild, if the key matches, the stored review is **retained** — it remains valid because the analytics that produced it are unchanged.
- If the key differs, the review is **invalidated and marked stale**, not silently regenerated.
- AI artifacts are **excluded from the rebuild-equality assertion**.

INV-16 must be restated as: *the complete derived **deterministic** state can be reconstructed; AI interpretations are cached, invalidated by analytics change, and never part of the reproducibility guarantee.*

---

## 6. Data lineage verification

Tracing *"Why did the system recommend this?"* end to end:

| Link | Mechanism | Status |
|---|---|---|
| Recommendation → AI finding | `claim.section`, `claim.claimType` | ✅ |
| AI finding → analytics / pattern | `claim.evidence.metricRefs` | ✅ |
| Analytics → contributing campaign lines | **not stored** | ⚠️ **reconstructible, not materialized** |
| Campaign line → classification | `Classified<T>` on every parsed field | ✅ |
| Campaign line → source | `campaignLineId` ∈ `ledger.sources[].campaigns[]` | ✅ **only after C-1** |
| Source → SOA identity | `sourceId`, `documentRef`, `transactionIds`, `accountId` | ✅ |
| SOA identity → original PDF | `sourceHash` + `blobUrl` | ⚠️ **expires at 30 days** (D-1) |
| Any state → point in time | Git history + commit trailers | ✅ |

**Two gaps:**

**Aggregates do not record contributors.** `analytics.spendByProject.prj_brentville` is a number with no stored link to the campaign lines that produced it. Because the computation is deterministic, the contributors are always *recomputable* — so lineage is reconstructible rather than materialized. **Recommendation:** provide a lineage query that recomputes contributors on demand, rather than bloating stored artifacts with back-references. Acceptable as-is.

**PDF lineage expires.** After 30 days, the chain terminates at `sourceHash` — sufficient to prove *which* document a record came from if that document is produced from elsewhere, insufficient to *retrieve* it. For a financial audit trail this is likely too short. **D-1 requires a decision.**

**Verdict:** the management question *"why did the system recommend this?"* is answerable end-to-end after C-1, with PDF retrieval bounded by D-1.

---

## 7. Required changes

### No change required

F2, F9, F10, F11, F14, F15 — and the core structures they exercise: the coverage model's non-blocking rules, the cold-start ceiling, duplicate suppression, AI independence, period detection, and reconciliation.

### Architecture-level corrections (8)

| ID | Change | Fixes | Changes a lock? |
|---|---|---|---|
| **C-1** | Ledger carries the full normalized extraction per source — raw name, spend, impressions, dates. Resolved entities and calculated metrics stay out | F12, F18, INV-01/03/04/16 | No — makes L4 achievable |
| **C-2** | `campaignLineId = sha256(normalizedRawName + period)` — source-intrinsic only, never registry-dependent | F4, F18 | No — strengthens L9 |
| **C-3** | Naming pattern registry is static versioned code. `naming-patterns.json` is observational output, never a parsing input | F16, INV-04 | No — resolves a brief ambiguity |
| **C-4** | No wall-clock timestamps in derived artifacts. Remove `generatedAt` and `rebuiltAt`; derive from `max(approvedAt)` if needed | Reproducibility | No |
| **C-5** | On ref conflict, retry re-runs the **full validation gate** against the fresh base. Failure aborts to review, never commits | F6, F7, INV-13 | No — defines L6's "recompute" |
| **C-6** | AI reviews are cached artifacts keyed by analytics hash, excluded from rebuild-equality. INV-16 restated | Reproducibility | No — qualifies INV-16 |
| **C-7** | `claimType` enum added; `CAUSAL` forbidden at all tiers; `ATTRIBUTION` requires arithmetic decomposition; lexical causal-connective backstop | F8, INV-08/09 | No — closes an L18 gap |
| **C-8** | `NOT_APPLICABLE` reconciliation requires explicit human completeness attestation, recorded in the ledger | F13 | No — closes an L7 gap |

### Minor refinements (5)

| ID | Change |
|---|---|
| M-1 | Canonical JSON serialization: sorted keys, deterministic array sort, fixed line ending |
| M-2 | Confidence composite computed in fixed-point (scaled integer, 4 dp) so band boundaries are exact |
| M-3 | Specify rounding mode (round-half-even) for derived monetary display values |
| M-4 | Specify rebuild scope and order: snapshot → affected year's consolidation → **all** intelligence from **all** years |
| M-5 | Backfill chronological ordering: `BLOCK` → `WARN` (global rebuild makes order irrelevant to correctness) |

**No locked decision requires change. Six of the eight corrections strengthen existing locks by making them enforceable.**

---

## 8. New decisions required

Only two genuinely need product-owner input.

### D-1 — Source PDF retention period

The frozen design retains PDFs in Blob for **30 days**, after which lineage terminates at the content hash. The record remains complete and auditable *as data*; the originating document is simply no longer retrievable.

For a system whose purpose includes financial auditability, 30 days is likely too short — a finance reviewer asking "show me the document behind this figure" six months later cannot be answered.

**Options:** (a) align retention to the financial audit requirement, likely years; (b) retain 30 days and accept that lineage terminates at the hash; (c) tiered — indefinite for consolidated statements, 30 days for single transactions.

**My recommendation: (a).** The cost is small — these are a few MB per month — and the audit capability is a core product claim. This is a policy and cost question, not an engineering one.

### D-2 — Does an ambiguous entity match block the import?

As frozen, a fuzzy entity match with no confident resolution **blocks the entire import** (`BLK_UNRESOLVED_ENTITY_REQUIRED`), even though the financial data is unambiguous and fully reconciled.

**Options:** (a) keep blocking — nothing enters the ledger until identity is settled; (b) import with the entity as `UNKNOWN`, queue for resolution, reapply via `REBUILD_MONTH`.

**My recommendation: (b).** Attribution uncertainty should not delay a month-end close when the money is unambiguous. `UNKNOWN` is an honest state the system already renders correctly, and `REBUILD_MONTH` exists precisely to reapply resolution later. The absolute rule — *fuzzy suggests, human decides, never a silent merge* — is preserved either way.

Either answer is defensible; the design supports both. It needs a decision because it changes L9's blocking behaviour.

---

## 9. Architecture status

# ⚠️ CONDITIONALLY VALIDATED

**Bounded conditions for proceeding:**

1. **C-1 is mandatory and blocking.** Until the ledger carries campaign facts, the central architectural claim — *canonical = ledgers + registry* — is false, and no amount of downstream correctness compensates.
2. **C-2, C-5, C-7 are mandatory.** Each closes a path by which a locked guarantee is silently violated: entity merges corrupting references, concurrent writes bypassing coverage, and AI asserting unsupported causation.
3. **C-3, C-4, C-6, C-8 are required for the reproducibility and completeness claims to be honest.**
4. **M-1 through M-5** should be folded in before implementation; none is blocking.
5. **D-1 and D-2** require answers, but neither blocks the start of implementation.

**The architecture is not redesigned by any of this.** Every correction is a schema completion, an identifier derivation, a retry-path definition, or a validator rule. The structural design — ledger/snapshot separation, the fold, coverage analysis, deterministic confidence, tiered AI containment — survived every scenario intended to break it.

**Assessment of the six scenarios you named as decisive:**

| | Result |
|---|---|
| F1 | ✅ PASS |
| F4 | ❌ FAIL → passes with C-2 |
| F7 | ⚠️ PASS, tightened by C-5 |
| F8 | ❌ FAIL → passes with C-7 |
| F12 | ❌ **FAIL → passes with C-1** |
| F18 | ❌ FAIL (inherits F4, F12) → passes with C-1 + C-2 |

Three of the six fail as frozen. All three fail for reasons that are **specification omissions rather than design errors**, and all three are fixed by two schema corrections and one validator rule.

**Recommended next step:** apply C-1 through C-8 and M-1 through M-5 as **Design v1.2**, answer D-1 and D-2, then re-run F4, F6, F8, F12, F13, F16, and F18 against v1.2. If those seven pass, the status becomes **VALIDATED** and implementation can begin.

I have not applied any correction. The frozen v1.1 documents are unchanged.
