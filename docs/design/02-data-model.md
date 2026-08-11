# 02 — Data Model

> **⚠️ Superseded in part by [v1.1](./ARCHITECTURE-FREEZE-v1.1.md).** Three changes apply to everything below:
> 1. **"Monthly record" is now "Monthly Intelligence Snapshot"** (v1.1 §4). `foldMonth()` → `buildSnapshot()`.
> 2. **`sources[]` no longer lives inside the snapshot.** It is a separate canonical artifact, `YYYY-MM.ledger.json` (v1.1 §5). The snapshot is now 100% derived. The §10 schema below should be read with `sources` removed and the ledger schema in v1.1 §5 substituted.
> 3. **Sources carry a `coverage` block** and are subject to overlap detection (v1.1 §6). `sourcingMode` is now derived, not declared.

Covers deliverables 8–11.

---

## 8. Source / SOA Model

### Two source types, one pipeline

```
  Single SOA Transaction ─┐
                          ├──▶ DocumentEnvelope ──▶ ExtractedRecord ──▶ NormalizedRecord
  Consolidated SOA ───────┘         (identity)         (raw values)       (canonical)
```

The two types differ in *what the extractor looks for*, not in what it produces. Both converge on `NormalizedRecord` before validation. There is exactly one validation pipeline, one normalization pipeline, and one fold.

| Aspect | Single transaction | Consolidated |
|---|---|---|
| Typical period evidence | Invoice/payment date | Explicit statement period |
| Campaign count | Small (1–30) | Large |
| Expected `sourcingMode` | `TRANSACTION_SOURCED` | `CONSOLIDATED_SOURCED` |
| Replaces the month? | No — adds/replaces one source | Yes — replaces the whole source set |

### Type detection

Deterministic scoring over document features, run before extraction:

| Signal | Suggests |
|---|---|
| Single invoice/reference number in the header | Single transaction |
| Multiple invoice numbers or a statement-period header | Consolidated |
| Presence of "Statement of Account" + date range | Consolidated |
| One payment amount matching one subtotal | Single transaction |
| Multiple account sections | Consolidated |

Result is `SINGLE_TRANSACTION`, `CONSOLIDATED`, or `AMBIGUOUS`. `AMBIGUOUS` does not block — it asks the user to confirm the type in the review step, and records the confirmation in the source record.

### The month is a fold over sources (C1)

```ts
foldMonth(sources: NormalizedRecord[]): MonthlyRecord
```

Requirements on `foldMonth`:

- **Pure.** No I/O, no clock, no randomness.
- **Order-independent.** Sources are sorted by `sourceId` before folding.
- **Idempotent.** Same input set → byte-identical output, verified by test.
- **Total.** Every campaign line in every source appears exactly once in the output, or the fold throws.

Campaign lines are keyed by `campaignLineId` (see §10). Two sources contributing the same `campaignLineId` is a **conflict**, not a merge — it surfaces in review as `DUPLICATE_CAMPAIGN_ACROSS_SOURCES`.

---

## 9. Data Contract

### Source-of-truth hierarchy

```
  PDF (Blob)               evidence            immutable, hashed, not in Git
      ↓
  NormalizedRecord         validated source    embedded in monthly JSON as sources[]
      ↓
  Monthly JSON             CANONICAL           the only hand-approvable artifact
      ↓
  Monthly Markdown         derived             generated, never edited
      ↓
  Consolidated JSON        derived             rebuildable from monthly
      ↓
  Intelligence JSON        derived             rebuildable from consolidated
      ↓
  Analytics               computed at read     never persisted
      ↓
  AI Review               interpretation       cached by content hash, disposable
```

**Rule:** each layer may only read from the layer above it. Analytics may not read the PDF. The AI review may not read anything above Analytics. This is what makes the AI layer safe to remove.

### Cross-cutting conventions

| Concern | Rule |
|---|---|
| Money | `{ "amountMinor": 3642100, "currency": "PHP" }` — integer centavos, always (C10) |
| Percentages | Decimal fraction (`0.152`), never `15.2` |
| Dates | ISO-8601 date `2026-08-31`; timestamps carry offset `2026-08-31T23:00:00+08:00` |
| Period | `YYYY-MM` string, evaluated in `Asia/Manila` |
| Nulls | `null` means "not present in the source". Absent keys are a schema error |
| Division by zero | Yields `null`, never `0` or `Infinity` |
| Rounding | Never round stored values. Round only at presentation |
| Enums | Closed. Unknown values fail validation rather than pass through |
| IDs | Prefixed, lowercase, kebab. `prj_`, `team_`, `per_`, `cmp_`, `src_`, `obj_` |

### Identifier strategy

| Entity | ID form | Stability |
|---|---|---|
| Project | `prj_<slug>` — `prj_the-levels` | Stable across all time; from entity registry |
| Team | `team_<slug>` — `team_ysa` | Stable |
| Person | `per_<slug>` — `per_ailyn` | Stable |
| Objective | `obj_<slug>` — `obj_messages` | Stable, closed enum-ish |
| Source | `src_<period>_<sha256[0:12]>` | Stable — derived from content |
| Campaign line | `cmp_<period>_<sha256(normalizedName+platform+dateStart)[0:12]>` | Stable within a period |
| Campaign series | `cser_<sha256(normalizedName)[0:12]>` | Stable **across** periods — enables trend on recurring names |

The campaign line / campaign series split matters: a line is a fact about one month; a series is the thing you trend.

---

## 10. Monthly JSON Schema

`schemaVersion: "1.0.0"`. Semver: patch = doc-only, minor = additive optional fields, major = anything removed or retyped. Readers MUST reject a major version they do not know.

```jsonc
{
  "schemaVersion": "1.0.0",
  "period": "2026-08",
  "generatedAt": "2026-09-01T09:14:22+08:00",
  "sourcingMode": "TRANSACTION_SOURCED",     // | CONSOLIDATED_SOURCED   (C2)

  // ── SOURCES ────────────────────────────────────────────────────────
  "sources": [
    {
      "sourceId": "src_2026-08_9f2c1ae4b7d0",
      "sourceType": "SINGLE_TRANSACTION",     // | CONSOLIDATED
      "documentRef": "INV-4488",              // nullable
      "account": "FAI Marketing – Meta Ads",  // nullable
      "sourceHash": "sha256:9f2c1ae4…",       // of the PDF bytes
      "contentFingerprint": "sha256:71ba03…", // of canonicalized extraction
      "blobUrl": "blob://soa/2026-08/9f2c1ae4.pdf",
      "fileName": "August_2026.pdf",          // recorded, NEVER authoritative
      "pageCount": 4,
      "uploadedAt": "2026-09-01T09:02:10+08:00",
      "uploadedBy": "ops@example.com",
      "approvedBy": "manager@example.com",
      "approvedAt": "2026-09-01T09:14:22+08:00",
      "extraction": { "method": "DETERMINISTIC", "assistModel": null },
      "periodDetection": { /* see §13 */ },
      "reconciliation": { /* see §14 */ }
    }
  ],

  // ── VALIDATION (of the folded month) ───────────────────────────────
  "validation": {
    "status": "PASS",                         // PASS | PASS_WITH_WARNINGS
    "targetMonthMatched": true,
    "reconciliation": {
      "status": "RECONCILED",                 // RECONCILED | FAILED | NOT_APPLICABLE
      "statedSubtotal":   { "amountMinor": 3642100, "currency": "PHP" },
      "extractedTotal":   { "amountMinor": 3642100, "currency": "PHP" },
      "differenceMinor": 0,
      "toleranceMinor": 0,
      "explanation": null
    },
    "duplicateCheck": "NEW",                  // NEW | SOURCE_REVISION | IDENTICAL_SOURCE
    "warnings": [
      { "code": "UNPARSED_CAMPAIGN_FIELD", "message": "…", "campaignLineId": "cmp_…" }
    ],
    "dataQuality": {
      "score": 0.94,                          // 0–1, deterministic, see §20
      "campaignsFullyParsed": 25,
      "campaignsPartiallyParsed": 2,
      "unresolvedEntities": 0
    }
  },

  // ── SUMMARY ────────────────────────────────────────────────────────
  "summary": {
    "campaignCount": 27,
    "totalSpend":       { "amountMinor": 3642100, "currency": "PHP" },
    "totalImpressions": 4820113,
    "averageCpm":       { "amountMinor": 756, "currency": "PHP" },  // null if impressions == 0
    "projectCount": 6,
    "teamCount": 4,
    "personCount": 7,
    "objectiveCount": 3
  },

  // ── CAMPAIGNS ──────────────────────────────────────────────────────
  "campaigns": [
    {
      "campaignLineId": "cmp_2026-08_4a1f88c2de01",
      "campaignSeriesId": "cser_8812fe0a44b1",
      "rawName": "PH-FB-20260803-Messages-Jayfox Team AILYN Brentville",
      "normalizedName": "ph-fb-20260803-messages-jayfox team ailyn brentville",
      "parsed": {
        "market":    { "value": "PH",        "classification": "OBSERVED" },
        "platform":  { "value": "FACEBOOK",  "classification": "OBSERVED" },
        "dateToken": { "value": "2026-08-03","classification": "OBSERVED" },
        "objective": { "value": "obj_messages", "classification": "OBSERVED" },
        "team":      { "value": "team_jayfox","classification": "INFERRED" },
        "person":    { "value": "per_ailyn",  "classification": "INFERRED" },
        "project":   { "value": "prj_brentville", "classification": "INFERRED" },
        "patternId": "np_market-platform-date-objective-team-person-project",
        "parseConfidence": 0.92
      },
      "spend":       { "amountMinor": 200000, "currency": "PHP" },
      "impressions": 264000,
      "cpm":         { "amountMinor": 757, "currency": "PHP" },
      "sourceId": "src_2026-08_9f2c1ae4b7d0",
      "spansPeriodBoundary": false,
      "anomalies": ["ANOM_CPM_OUTLIER_HIGH"]
    }
  ],

  // ── ENTITY ROLLUPS (all derived from campaigns[]) ───────────────────
  "projects": [
    {
      "projectId": "prj_brentville",
      "displayName": "Brentville",
      "spend":       { "amountMinor": 812000, "currency": "PHP" },
      "impressions": 1120400,
      "cpm":         { "amountMinor": 725, "currency": "PHP" },
      "campaignCount": 5,
      "objectives": ["obj_messages", "obj_leads"],
      "teamsObserved":  ["team_jayfox", "team_ysa"],
      "peopleObserved": ["per_ailyn"],
      "owner": null,                          // null unless the SOURCE states it (§29)
      "ownerClassification": "UNKNOWN"
    }
  ],
  "teams":  [ /* same shape, keyed teamId, with projectsObserved[] */ ],
  "people": [ /* same shape, keyed personId */ ],

  // ── ASSOCIATIONS (this period's contribution; see §17) ──────────────
  "associations": [
    {
      "subject": "team_ysa",
      "subjectType": "TEAM",
      "relationship": "associated_with",
      "object": "prj_the-levels",
      "objectType": "PROJECT",
      "classification": "INFERRED",
      "periodEvidence": { "campaignCount": 4, "spendMinor": 640000 }
    }
  ],

  // ── ANALYTICS SNAPSHOT (month-local only; cross-month lives in consolidated)
  "analytics": {
    "spendByProject":   [ { "id": "prj_brentville", "amountMinor": 812000 } ],
    "spendByTeam":      [ { "id": "team_jayfox",   "amountMinor": 900000 } ],
    "spendByObjective": [ { "id": "obj_messages",  "amountMinor": 1500000 } ],
    "spendConcentration": { "top1Share": 0.223, "top3Share": 0.561, "hhi": 0.118 },
    "campaignRanking": {
      "byCpmAscending":  ["cmp_…", "cmp_…"],
      "bySpendDescending": ["cmp_…", "cmp_…"]
    }
  },

  // ── ANOMALIES ──────────────────────────────────────────────────────
  "anomalies": [
    {
      "anomalyId": "ANOM_CPM_OUTLIER_HIGH",
      "kind": "BUSINESS",                     // BUSINESS | DATA_QUALITY
      "severity": "MEDIUM",                   // LOW | MEDIUM | HIGH
      "scope": { "type": "CAMPAIGN", "id": "cmp_2026-08_4a1f88c2de01" },
      "classification": "CALCULATED",
      "detail": {
        "metric": "cpm",
        "valueMinor": 1980,
        "medianMinor": 720,
        "modifiedZScore": 4.1,
        "historyPoints": 7
      }
    }
  ],

  // ── AI REVIEW (nullable — the dashboard works without it) ───────────
  "aiReview": null,

  // ── LIMITATIONS ────────────────────────────────────────────────────
  "limitations": {
    "availableMetrics": ["spend", "impressions", "cpm"],
    "unavailableMetrics": ["clicks", "ctr", "cpc", "leads", "cpl", "reservations", "revenue", "roas"],
    "historyMonthsAvailable": 8,
    "notes": ["Project ownership is not stated in the source and is therefore UNKNOWN."]
  }
}
```

### Field rules

**Required at every level.** `schemaVersion`, `period`, `sourcingMode`, `sources`, `validation`, `summary`, `campaigns`, `limitations`. A record missing any of these is invalid, not partial.

**Nullable, and what null means.**

| Field | `null` means |
|---|---|
| `documentRef`, `account` | Not present in the source document |
| `cpm`, `averageCpm` | Impressions are zero — not "unknown", genuinely undefined |
| `owner` | Ownership not stated by the source. Never inferred (§29) |
| `aiReview` | Review not generated, or AI unavailable. Not an error |
| `explanation` (reconciliation) | Difference is zero, so nothing to explain |

**Optional and additive.** Everything under `campaigns[].metrics` in future phases (clicks, leads, revenue) is optional. Adding them is a minor version bump. Readers must tolerate unknown optional fields.

**Enums (closed).**

- `sourceType`: `SINGLE_TRANSACTION` | `CONSOLIDATED`
- `sourcingMode`: `TRANSACTION_SOURCED` | `CONSOLIDATED_SOURCED`
- `classification`: `OBSERVED` | `CALCULATED` | `INFERRED` | `UNKNOWN`
- `validation.status`: `PASS` | `PASS_WITH_WARNINGS` (failures are never written)
- `reconciliation.status`: `RECONCILED` | `FAILED` | `NOT_APPLICABLE`
- `duplicateCheck`: `NEW` | `SOURCE_REVISION` | `IDENTICAL_SOURCE`
- `anomaly.kind`: `BUSINESS` | `DATA_QUALITY`
- `severity`: `LOW` | `MEDIUM` | `HIGH`

**Relationships.** `campaigns[].sourceId` → `sources[].sourceId`. `campaigns[].parsed.*.value` for team/person/project → entity registry IDs. `projects[].teamsObserved` → team IDs present in the same document. All references are validated at write time; a dangling reference fails the fold.

### Consolidated schema (`consolidated/2026.json`)

Same conventions. Adds `months[]` with per-month summaries, `series[]` for campaign-series trends, and `trailing` blocks for MoM / QoQ / YTD / rolling-12. It contains **no** information not derivable from `data/2026/*.json` — deleting and rebuilding it must be a no-op diff. This is enforced by a CI test.

---

## 11. Monthly Markdown Schema

Markdown is the human and AI-context artifact. It is generated from the JSON and never edited.

````markdown
<!-- GENERATED FILE — DO NOT EDIT
     source: data/2026/2026-08.json
     sourceSha256: 71ba03c9e4…
     generator: render/monthly@1.0.0
     generatedAt: 2026-09-01T09:14:22+08:00
-->

# Marketing Intelligence — August 2026

> **Data basis:** 27 campaigns from 3 source documents · 8 months of history available
> **Available metrics:** spend, impressions, CPM
> **Not available:** clicks, CTR, CPC, leads, reservations, revenue, ROAS

## 1. Source
| Source | Type | Ref | Campaigns | Spend | Reconciliation |
|---|---|---|---|---|---|
| src_…b7d0 | Single transaction | INV-4488 | 12 | ₱16,200.00 | ✓ PASS |

## 2. Validation
- Target month **2026-08** · Detected **2026-08** · ✓ match (confidence HIGH)
- Reconciliation: ✓ RECONCILED · difference ₱0.00
- Duplicate check: NEW
- Data quality: 0.94 · 2 campaigns partially parsed

## 3. Executive Summary
Three sentences of *generated* prose, built from template + numbers — not AI.

## 4. Financial Summary
## 5. Campaign Data
## 6. Objective Analysis
## 7. Project Analysis
## 8. Team / Person Analysis
## 9. Historical Associations
## 10. Detected Patterns
## 11. Anomalies
## 12. Trend Analysis

## 13. AI Performance Review
_Not generated._            ← or the full structured review, clearly fenced

## 14. Data Limitations
## 15. Confidence
````

### Improvements over the brief's proposed structure

Three changes, each with a reason:

1. **A data-basis blockquote immediately under the title.** The brief puts limitations at the end (§13). By then a reader has already formed conclusions from numbers whose limits they did not know. Stating the metric inventory *first* is the single highest-leverage change to prevent over-reading the data.
2. **"Source" and "Validation" before "Executive Summary".** Evidence-first (§26) applies to the document as well as the dashboard.
3. **The AI section is explicitly fenced and skippable.** When AI is unavailable the section says so in one line. It never silently vanishes — a missing section reads as an oversight, an explicit "not generated" reads as a state.

### Generation guarantees

- `renderMonthly(json)` is pure and deterministic. Same JSON → identical bytes.
- Every number in the Markdown is read from the JSON. The renderer performs no arithmetic beyond formatting.
- Classification markers are preserved in prose: inferred values render as *Team Ysa (inferred)*, never as bare fact.
- A CI test asserts `renderMonthly(parse(md_source_json)) === committed_md` for every committed month.
