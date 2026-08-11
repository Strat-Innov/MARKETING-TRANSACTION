# 04 — Intelligence

Covers deliverables 16–23.

Everything in §16–§21 is deterministic. AI appears only in §22–§23, and only downstream of finished analytics.

> **⚠️ Two v1.1 changes** ([v1.1](./ARCHITECTURE-FREEZE-v1.1.md)):
> 1. **The confidence formula gains a fifth factor** — cross-source *corroboration*, weighted 0.20 (v1.1 §9). New weights: support 0.35 · persistence 0.30 · recency 0.15 · corroboration 0.20. Bands, gates, and the cold-start ceiling are unchanged.
> 2. **AI ships from month 1 in three tiers** (v1.1 §8), superseding the deferral in [07](./07-scope-risks-recommendation.md). Tier 1 *explains* deterministic findings; it may not compare periods, assert trends, or recommend. Tier gating is enforced by the claim validator, not by prompt.

---

## 16. Pattern Intelligence Model

### The core constraint

The system must never assert ownership. A project may show different teams and people across different SOAs — that is normal, and treating co-occurrence as ownership would be a fabricated fact presented to management.

So the model records **observed co-occurrence over time**, and nothing more:

```
Person   ↔ Project        Team   ↔ Objective
Team     ↔ Project        Person ↔ Objective
Campaign ↔ Project        Project↔ Objective
```

All symmetric, all `INFERRED`, all evidenced.

### Entity resolution comes first (C11)

Nothing in this section works without stable identity.

```
raw token "Team  YSA"
   ↓ exact alias lookup            entities.json
   ↓ normalized lookup             lowercase · collapse ws · strip punctuation
   ↓ fuzzy candidate               Levenshtein ≤ 2 on tokens ≥ 5 chars
   ↓ → confirmed by human?         yes → alias appended · no → new entity
```

`entities.json`:

```jsonc
{
  "schemaVersion": "1.0.0",
  "entities": [
    {
      "id": "team_ysa",
      "type": "TEAM",
      "displayName": "Team Ysa",
      "aliases": ["team ysa", "Team  YSA", "TeamYsa"],
      "firstObserved": "2026-01",
      "lastObserved": "2026-08",
      "mergedFrom": []
    }
  ]
}
```

Rules: fuzzy matches are **never** auto-applied — they block the import (`BLK_UNRESOLVED_ENTITY_REQUIRED`) until a human confirms. Merges are an Admin action that appends to `mergedFrom` and triggers a full rebuild of all derived artifacts.

### Derivation, not accumulation

Associations and patterns are **recomputed from scratch** from `consolidated/*.json` on every import. They are never incrementally mutated. This guarantees that a corrected month propagates correctly and that `git checkout` of any commit yields self-consistent intelligence.

```
data/**/*.json → consolidated/YYYY.json → intelligence/{associations,patterns,naming-patterns}.json
```

Cost is trivial at this scale (12 months × ~30 campaigns), and the correctness guarantee is worth far more than the compute.

---

## 17. Association Model

### Object shape

```jsonc
{
  "associationId": "assoc_team-ysa__prj_the-levels",
  "subject": "team_ysa",
  "subjectType": "TEAM",
  "relationship": "associated_with",
  "object": "prj_the-levels",
  "objectType": "PROJECT",
  "classification": "INFERRED",
  "evidence": {
    "monthsObserved": 5,
    "monthsAvailableSinceFirstObserved": 6,
    "campaignsWithBoth": 12,
    "campaignsWithSubject": 15,
    "spendMinor": 1840000,
    "firstObserved": "2026-01",
    "lastObserved": "2026-08",
    "monthsSinceLastObserved": 0,
    "periodsPresent": ["2026-01","2026-02","2026-04","2026-06","2026-08"]
  },
  "score": {
    "support": 0.800,
    "persistence": 0.833,
    "recency": 1.000,
    "composite": 0.825
  },
  "confidence": "HIGH",
  "changes": [
    { "period": "2026-08", "type": "CONTINUED" }
  ]
}
```

### The formula (C9)

Deterministic. Pure function. No AI. Unit-tested against a fixture table.

```
support      = campaignsWithBoth / campaignsWithSubject
persistence  = monthsObserved / monthsAvailableSinceFirstObserved
recency      = 0.85 ^ monthsSinceLastObserved            (1.0 when current)

composite    = 0.45·support + 0.35·persistence + 0.20·recency
```

### Confidence bands, with hard volume gates

Gates are evaluated first. A high composite score with thin evidence yields `INSUFFICIENT`, not `HIGH`.

| Confidence | Requires |
|---|---|
| `INSUFFICIENT` | `campaignsWithBoth < 3` **or** `monthsObserved < 2` |
| `LOW` | passes the gate, `composite < 0.45` |
| `MEDIUM` | `composite ≥ 0.45` and `monthsObserved ≥ 2` |
| `HIGH` | `composite ≥ 0.70` and `monthsObserved ≥ 3` and `campaignsWithBoth ≥ 5` |

**Cold-start rule.** With a single month of history, `monthsObserved` cannot exceed 1, so no association can exceed `LOW`. This is deliberate and matches the maturity model (§24). The system does not manufacture confidence it has not earned.

### Change detection

| Type | Trigger |
|---|---|
| `NEW` | Association first appears this period |
| `CONTINUED` | Present this period and the previous |
| `RESUMED` | Present now, absent last period, present earlier |
| `DORMANT` | Present in ≥3 consecutive prior periods, absent this period |
| `STRENGTHENED` / `WEAKENED` | Composite moved by ≥ 0.15 versus the prior period |

`DORMANT` is the one worth surfacing to management — a team that consistently appeared with a project and now doesn't is a real organizational signal.

### Display contract

Every rendered association carries confidence, evidence, and the inference marker together. Never one without the others.

```
Team Ysa  ↔  The Levels                          INFERRED · HIGH

  Observed in 5 of 6 months since 2026-01
  12 of 15 Team Ysa campaigns · ₱18,400.00
  First 2026-01 · Last 2026-08

  This is an observed historical association, not a statement of ownership.
```

That last line is not decoration. It is the difference between a defensible system and a liability.

---

## 18. Fact vs Inference Model

### The four classifications

| Class | Definition | Example | Source |
|---|---|---|---|
| `OBSERVED` | Stated in the SOA | Campaign X spent ₱2,000 | Extraction |
| `CALCULATED` | Derived arithmetically from OBSERVED | CPM = spend ÷ impressions × 1000 | Analytics |
| `INFERRED` | Derived from historical pattern | Team Ysa associated with The Levels | Pattern engine |
| `UNKNOWN` | Insufficient evidence | Project ownership | Anywhere |

### The one-way rule

```
OBSERVED   ──▶  CALCULATED  ──▶  INFERRED
                                    │
UNKNOWN    ◀────────────────────────┘   (may only degrade, never upgrade)
```

An `INFERRED` value **never** becomes `OBSERVED`, at any layer, for any reason — not through aggregation, not through the AI review, not through repetition across months. Enforced three ways:

1. **Type system.** `Classified<T> = { value: T; classification: Classification }`. Analytics functions take `Classified<T>` and return `Classified<T>`; the combining rule is `min(inputs)` on the ordering `OBSERVED > CALCULATED > INFERRED > UNKNOWN`. Producing a higher classification than any input is impossible without an explicit, reviewable cast.
2. **Schema.** `classification` is required on every inferential field; Zod rejects records where a parsed `project` is marked `OBSERVED` unless the extractor recorded an explicit project field in the source.
3. **Claim validation.** The AI review's output validator rejects any claim whose classification exceeds that of the underlying analytics fact (§23).

### Rendering

Classification is visible, not buried in a tooltip:

| Class | Treatment |
|---|---|
| `OBSERVED` | Plain |
| `CALCULATED` | Plain, with formula on hover |
| `INFERRED` | Italic + `inferred` chip + confidence |
| `UNKNOWN` | Muted `UNKNOWN` — never blank, never `—`, never `0` |

Rendering `UNKNOWN` as blank is the most common way systems like this quietly lie. A blank cell reads as "nothing there"; `UNKNOWN` reads as "we don't know", which is the true statement.

---

## 19. Campaign Name Intelligence

### Multi-pattern parser, not one regex

Campaign names carry: market, platform, date, objective, team, person, project, location, type — in varying order, with varying separators, and often incompletely.

```
PH-FB-20260803-Messages-Jayfox Team AILYN Brentville
PH-FB-20260521-Leads-Team Ysa
IG_PH_Aug2026_Awareness_TheLevels
```

Architecture:

```
tokenize(rawName)                  split on -, _, spaces; preserve order
   ↓
for each registered pattern:
   attemptMatch(tokens) → { fields, matchedTokenCount, confidence }
   ↓
best = argmax(confidence), require confidence ≥ 0.5
   ↓
unmatched tokens → dictionary pass (known entity aliases, platform codes,
                   objective vocabulary, date formats)
   ↓
still unmatched → UNKNOWN
```

A **pattern** is declarative, not code:

```jsonc
{
  "patternId": "np_market-platform-date-objective-team-person-project",
  "slots": [
    { "field": "market",    "matcher": "ENUM",     "values": ["PH"] },
    { "field": "platform",  "matcher": "ENUM",     "values": ["FB","IG","GOOGLE","TIKTOK"] },
    { "field": "dateToken", "matcher": "DATE",     "formats": ["yyyyMMdd","MMMyyyy"] },
    { "field": "objective", "matcher": "VOCAB",    "vocab": "objectives" },
    { "field": "team",      "matcher": "ENTITY",   "entityType": "TEAM",    "optional": true },
    { "field": "person",    "matcher": "ENTITY",   "entityType": "PERSON",  "optional": true },
    { "field": "project",   "matcher": "ENTITY",   "entityType": "PROJECT", "optional": true }
  ],
  "separators": ["-", "_", " "],
  "minConfidence": 0.5
}
```

Per-field confidence: `ENUM` and `DATE` matches are 1.0; `ENTITY` matches via exact alias 1.0, via normalized alias 0.9, via fuzzy 0.6 (and fuzzy blocks pending confirmation). Overall `parseConfidence` is the weighted mean over matched slots × (matched / total tokens).

### Non-negotiable

If a field cannot be confidently extracted, it is `UNKNOWN`. The parser never guesses a project from a partial token match, never assumes the last token is the project, never fills a missing objective with the most common one.

---

## 20. Naming Pattern Knowledge

### Recognized pattern ≠ business rule

This distinction is the whole point of the section, and the system enforces it structurally:

| | Recognized pattern | Business rule |
|---|---|---|
| Created by | Observation, automatically | A human, explicitly |
| Stored in | `intelligence/naming-patterns.json` (derived) | `schema/naming-rules.json` (canonical, hand-maintained) |
| Effect | Improves parsing | Can *reject* a non-conforming name |
| MVP | Yes | **No** — out of scope |

Repeated observation never promotes a pattern into a rule. In MVP there are no rules at all; non-conforming names produce `WARN`, never `BLOCK`.

### `naming-patterns.json`

```jsonc
{
  "schemaVersion": "1.0.0",
  "rebuiltAt": "2026-09-01T09:14:22+08:00",
  "patterns": [
    {
      "patternId": "np_market-platform-date-objective-team-person-project",
      "slotSignature": ["MARKET","PLATFORM","DATE","OBJECTIVE","TEAM","PERSON","PROJECT"],
      "occurrences": 84,
      "shareOfAllCampaigns": 0.62,
      "firstObserved": "2026-01",
      "lastObserved": "2026-08",
      "periodsPresent": ["2026-01","…","2026-08"],
      "status": "RECOGNIZED",
      "exampleRawNames": ["PH-FB-20260803-Messages-Jayfox Team AILYN Brentville"]
    }
  ],
  "nonConforming": {
    "count": 11,
    "shareOfAllCampaigns": 0.08,
    "examples": ["august push v2 final"]
  }
}
```

`status` is always `RECOGNIZED` in MVP. The field exists so that a future `PROMOTED_TO_RULE` state has somewhere to live without a schema break.

### Data quality score

Deterministic, published in `validation.dataQuality.score`:

```
score = 0.40 · (campaignsFullyParsed / campaignCount)
      + 0.25 · (campaignsWithResolvedProject / campaignCount)
      + 0.20 · (1 − nonConformingNameShare)
      + 0.15 · (reconciliationPassed ? 1 : 0)
```

Bands: `≥0.90 GOOD` · `0.70–0.89 FAIR` · `<0.70 POOR`. A `POOR` score is displayed on the dashboard header, not hidden in a detail page — data quality that nobody sees does not improve.

---

## 21. Analytics Framework

All analytics are pure functions over `consolidated/*.json` computed at read time. Nothing is persisted. Every output carries a classification.

### A. Financial

| Metric | Definition |
|---|---|
| Total spend | Σ campaign spend (integer minor units) |
| Spend by project / team / person / objective | Group-by on resolved entity IDs |
| Spend trend | Per-period totals, MoM absolute and relative |
| Spend concentration | Top-1 share, top-3 share, HHI = Σ(share²) |
| Budget utilization | **Deferred** — no budget data exists (§22) |

### B. Delivery

| Metric | Definition | Edge case |
|---|---|---|
| Impressions | Σ impressions | — |
| CPM | `spendMinor ÷ impressions × 1000` | `impressions = 0` → `null` |
| **Aggregate CPM** | `Σspend ÷ Σimpressions × 1000` | **Never** the mean of CPMs (C10) |
| Delivery efficiency rank | Campaigns ordered by CPM ascending | Excludes `cpm = null` |

### C. Organizational

Association counts and strengths (§17), entities newly observed, entities gone dormant, relationship changes versus prior period.

### D. Historical

MoM, QoQ, YTD, rolling-12. Every historical output states `historyPoints`. Comparisons requiring more history than exists return `INSUFFICIENT_HISTORY` — a first-class value that renders as such, not as zero.

### E. Intelligence

Findings, risks, opportunities, recommendations, confidence, limitations. Deterministic *inputs* to §23; the prose is AI, the underlying facts are not.

### Data limitations, enforced

The available metric set is:

```
spend · impressions · CPM
```

The system MUST NOT display, compute, or let the AI mention: CTR, CPC, CPL, qualified leads, reservations, sales, revenue, ROAS. This is enforced by the claim validator (§23) and by the fact that no field for them exists in the schema.

---

## 22. Anomaly Detection

### Two kinds, never conflated

| Kind | Means | Action for the user |
|---|---|---|
| `DATA_QUALITY` | The record may be wrong | Check the source document |
| `BUSINESS` | The record is right and the behaviour is unusual | Investigate the campaign |

Every anomaly declares its kind. Conflating them destroys the value of both.

### Deterministic rules (available from month 1)

| ID | Kind | Trigger |
|---|---|---|
| `ANOM_ZERO_IMPRESSION_SPEND` | BUSINESS | `spend > 0` and `impressions = 0` |
| `ANOM_SPEND_NO_DELIVERY_THRESHOLD` | BUSINESS | `impressions < 1000` and `spend > ₱500` |
| `ANOM_RECONCILIATION_DELTA` | DATA_QUALITY | `differenceMinor ≠ 0` |
| `ANOM_NAMING_NONCONFORMANT` | DATA_QUALITY | `parseConfidence < 0.5` |
| `ANOM_UNRESOLVED_PROJECT` | DATA_QUALITY | Project is `UNKNOWN` |
| `ANOM_DUPLICATE_CAMPAIGN_NAME` | DATA_QUALITY | Two lines share `normalizedName` in one period |
| `ANOM_NEW_ASSOCIATION` | BUSINESS | Association `change = NEW` with `campaignsWithBoth ≥ 3` |
| `ANOM_DORMANT_ASSOCIATION` | BUSINESS | Association `change = DORMANT` |

### Statistical rules (require history)

Robust statistics — median and MAD, not mean and standard deviation, because a single extreme month would otherwise mask everything.

```
modifiedZ = 0.6745 · (x − median) / MAD
flag when |modifiedZ| ≥ 3.5
minimum 5 historical points; below that, statistical rules do not run
MAD = 0 → the rule does not fire (avoids divide-by-zero on constant series)
```

| ID | Kind | Series |
|---|---|---|
| `ANOM_CPM_OUTLIER_HIGH` / `_LOW` | BUSINESS | Campaign CPM vs the campaign series' history |
| `ANOM_SPEND_SPIKE` | BUSINESS | Period spend vs trailing periods; also requires MoM ≥ +50% **and** absolute ≥ ₱5,000 |
| `ANOM_CPM_DEGRADATION` | BUSINESS | Project-level CPM vs its own history |

The compound condition on `ANOM_SPEND_SPIKE` (statistical **and** relative **and** absolute) exists to suppress the classic false positive: a tiny campaign tripling from ₱100 to ₱300.

### Severity

`HIGH` when a DATA_QUALITY anomaly blocks trust in the totals, or a BUSINESS anomaly exceeds 10% of period spend. `MEDIUM` otherwise. `LOW` for single-campaign cosmetic issues. Severity drives ordering, not filtering — nothing is hidden.

---

## 23. AI Intelligence Framework

### Where AI is allowed

| Role | Input | Output | Failure impact |
|---|---|---|---|
| **Extraction assist** | PDF text (fallback only) | Structured candidate → deterministic validation | New imports blocked |
| **Interpretation** | Validated analytics JSON **only** | Structured review | Review section shows "unavailable" |

The interpretation role **never sees the PDF**. It cannot hallucinate a number from a document it cannot read; it can only misuse numbers it was given, and the validator catches that.

### Extraction assist

Runs only when the deterministic parser fails or returns low coverage. Constrained by:

- Structured output against the extraction schema (strict tool use / JSON schema output).
- Temperature not applicable on current models; determinism sought through schema constraint, not sampling parameters.
- Output is treated as **untrusted input**: it enters the same validation pipeline at V6 and must survive reconciliation like any other extraction.
- `sources[].extraction.method` records `DETERMINISTIC` or `AI_ASSISTED`, and the assist model identifier, so any record can be audited by provenance.

An AI-assisted extraction that fails reconciliation is blocked exactly like a deterministic one. The AI gets no special trust.

### Interpretation: the claim contract

The model is required to emit claims, each carrying evidence references:

```jsonc
{
  "section": "WHAT_CHANGED",
  "claim": "Spend on Brentville rose 34% month-over-month, driven by two new campaigns.",
  "classification": "CALCULATED",
  "confidence": "HIGH",
  "evidence": {
    "metricRefs": ["analytics.spendByProject.prj_brentville",
                   "analytics.trailing.mom.prj_brentville.relative"],
    "entityRefs": ["prj_brentville"],
    "campaignRefs": ["cmp_2026-08_4a1f88c2de01", "cmp_2026-08_77bd21ef0a93"],
    "values": [{ "path": "analytics.trailing.mom.prj_brentville.relative", "value": 0.34 }]
  }
}
```

### The claim validator (deterministic, runs on every review)

A claim is **dropped** unless all hold:

1. Every `metricRef` path resolves in the analytics payload that was sent.
2. Every asserted `value` equals the value at that path (exact, after normalization).
3. Every `entityRef` / `campaignRef` exists in the period's record.
4. The claim's `classification` does not exceed the classification of its weakest referenced fact.
5. Every number appearing in the claim text matches a value in `evidence.values` (numeric-literal scan).
6. No forbidden metric appears in the text (`CTR`, `CPC`, `CPL`, `ROAS`, `revenue`, `leads`, `reservations`, `conversions`, `sales`).

Outcome handling:

- Dropped claims are counted and logged.
- If **> 20%** of claims are dropped, the review is marked `DEGRADED` and displayed with a banner stating that some model output failed validation.
- If **> 50%** are dropped, the review is discarded entirely and the section renders as unavailable.

This is the concrete answer to "AI hallucination" in the risk register. The model cannot state a number the analytics layer did not produce, because such a statement is mechanically removed before rendering.

### Caching and cost

Reviews are cached by `sha256(analyticsPayload + promptVersion + modelId)`. Identical analytics never re-bill. Prompt and model identifiers are configuration, not hard-coded — model selection is an operational decision recorded in env, not a design commitment.

### AI maturity model

The review's available depth is a function of history, enforced by the prompt *and* by the validator's history-aware rules.

| History | Mode | Permitted claim types |
|---|---|---|
| 1 month | Descriptive | What happened. No comparisons, no patterns |
| 2–3 months | Diagnostic | + what changed |
| 4–6 months | Pattern | + what repeats; associations up to MEDIUM |
| 7–12 months | Strategic | + what consistently works or fails; associations up to HIGH |

With one month of data, a claim of type `PATTERN` or `TREND` is dropped by the validator regardless of what the model wrote. The system cannot pretend to historical intelligence it does not have — and that guarantee is code, not prompt.

### AI Performance Review — the nine sections

Fixed structure, rendered in this order, each backed by claims:

1. **What happened** — material activity this period
2. **What changed** — versus prior periods (requires ≥2 months)
3. **Patterns detected** — recurring associations (requires ≥4 months)
4. **Anomalies** — narrated from §22 output, never invented
5. **Risks** — potential issues, each tied to an evidenced claim
6. **Opportunities** — patterns worth exploiting
7. **Recommended actions** — specific, evidence-backed, and explicitly scoped to what the data supports
8. **Data limitations** — what the system cannot determine, generated from `limitations` (not AI)
9. **Confidence** — overall, plus the drop-rate if `DEGRADED`

Sections 8 and 9 are **deterministic**, generated from the record. The model does not get to self-assess its own limitations — that is precisely the thing an unreliable narrator is worst at.
