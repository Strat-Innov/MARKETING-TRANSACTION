# 03 — Validation Pipeline

Covers deliverables 12–15. Everything in this document is deterministic and unit-testable. No AI participates in any decision here.

> **⚠️ v1.1 adds a gate.** **V9 CONFLICT CHECK is replaced by the Source Coverage Model** ([v1.1 §6](./ARCHITECTURE-FREEZE-v1.1.md)): pairwise coverage-interval and campaign-set analysis across all sources in a period. `BLK_SOURCING_MODE_CONFLICT` is superseded by `BLK_CAMPAIGN_COLLISION`, `BLK_SUBSUMPTION`, and `BLK_REDUNDANT_FULL_COVERAGE`. Coverage **gaps** are informational, never blocking.

---

## 12. SOA Validation Specification

### The gate

```
UPLOAD
  ↓
V1  DOCUMENT IDENTIFICATION      is this a readable PDF? is it an SOA?
  ↓
V2  SOA TYPE DETECTION           single | consolidated | ambiguous
  ↓
V3  PERIOD DETECTION             evidence-weighted → period set + confidence
  ↓
V4  TARGET MONTH VALIDATION      ■ hard gate
  ↓
V5  DATA EXTRACTION              deterministic; AI assist on failure
  ↓
V6  NORMALIZATION                entities, money, dates, names
  ↓
V7  FINANCIAL RECONCILIATION     ■ hard gate
  ↓
V8  IDENTITY / DUPLICATE CHECK   ■ hard gate on IDENTICAL_SOURCE
  ↓
V9  CONFLICT CHECK               sourcing mode, cross-source campaign collisions
  ↓
V10 REVIEW                       human
  ↓
V11 APPROVAL                     ■ Approver role required
  ↓
V12 GITHUB WRITE                 one atomic commit
```

### Gate outcomes

Every stage returns one of four outcomes. Only `PASS` and `WARN` continue.

| Outcome | Meaning | Continues? |
|---|---|---|
| `PASS` | Clean | Yes |
| `WARN` | Non-fatal; recorded in `validation.warnings[]` and shown in review | Yes |
| `BLOCK` | Cannot proceed without a human decision that changes the input | No |
| `ERROR` | System failure (unreadable PDF, GitHub down) | No |

The distinction between `BLOCK` and `ERROR` matters for UX: `BLOCK` tells the user what to do; `ERROR` tells them to retry or escalate.

### Blocking conditions (complete list)

| Code | Condition |
|---|---|
| `BLK_NOT_A_PDF` | File is not a parseable PDF |
| `BLK_NO_TEXT_LAYER` | PDF has no extractable text and OCR is out of MVP scope |
| `BLK_NOT_AN_SOA` | Document does not match SOA identification signals |
| `BLK_MONTH_MISMATCH` | Detected period ≠ target month |
| `BLK_PERIOD_UNDETERMINED` | Evidence insufficient or contradictory |
| `BLK_MULTI_PERIOD` | Document spans more than one period (C12) |
| `BLK_RECONCILIATION_FAILED` | Σ campaigns ≠ stated subtotal, unexplained |
| `BLK_IDENTICAL_SOURCE` | Byte-identical PDF already imported |
| `BLK_SOURCING_MODE_CONFLICT` | Consolidated + single sources in one period (C2) |
| `BLK_DUPLICATE_CAMPAIGN_ACROSS_SOURCES` | Same campaign line in two sources |
| `BLK_UNRESOLVED_ENTITY_REQUIRED` | A fuzzy entity match needs confirmation before write |
| `BLK_SCHEMA_VERSION_UNSUPPORTED` | Existing month record uses a newer major schema |

Each renders in the UI as: what happened · why · what the user can do next.

### What the system will not do

- Will not adjust a campaign amount to make reconciliation pass.
- Will not pick a period when evidence conflicts.
- Will not auto-merge entities on a fuzzy match.
- Will not import "the parts that worked".
- Will not let AI override any gate outcome.

---

## 13. Month Detection Specification

### Evidence hierarchy

Each candidate period accumulates weight from evidence found in the document.

| Tier | Evidence | Weight | Notes |
|---|---|---|---|
| T1 | Explicit reporting/statement period label | 100 | "Statement Period: 01–31 Aug 2026" |
| T2 | Invoice date, payment date, billing date | 60 | |
| T3 | Majority of campaign delivery date ranges | 40 | Majority = >50% of parsed campaign dates |
| T4 | Other dates in the document body | 15 | Weak; footer dates, print dates |
| T5 | Filename | 5 | **May never be the sole basis** |

Weights are configuration, not magic numbers in code — they live in `lib/soa/period-evidence.config.ts` and are covered by tests.

### Decision rule

```
candidates = group(evidence).sumWeightsByPeriod()
top        = max(candidates)
runnerUp   = secondMax(candidates)

if top.weight  < 40                          → PERIOD_UNDETERMINED      (BLOCK)
if runnerUp.weight ≥ 0.75 × top.weight       → PERIOD_CONFLICT          (BLOCK)
if candidatesWithWeight(≥40).count > 1       → MULTI_PERIOD             (BLOCK)
if top.weight == filenameOnly                → PERIOD_UNDETERMINED      (BLOCK)

confidence:
  HIGH    T1 present, no contradicting T1/T2
  MEDIUM  no T1, but T2 and T3 agree
  LOW     anything else  → treated as REVIEW_REQUIRED (WARN, forces attention in review)
```

### Recorded output

```jsonc
"periodDetection": {
  "detectedPeriod": "2026-08",
  "candidates": [
    { "period": "2026-08", "weight": 200, "evidence": ["T1_STATEMENT_PERIOD","T2_INVOICE_DATE","T3_CAMPAIGN_RANGE"] },
    { "period": "2026-07", "weight": 15,  "evidence": ["T4_OTHER_DATE"] }
  ],
  "confidence": "HIGH",
  "conflicts": [],
  "filenameHint": "2026-08",
  "filenameUsed": false,
  "timezone": "Asia/Manila"
}
```

`filenameUsed` is recorded and displayed. The brief is explicit that `August_2026.pdf` must not be authoritative; making the fact visible is how that stays true under maintenance.

### Boundary handling

- All date parsing is anchored to `Asia/Manila`.
- A campaign whose delivery range crosses a month boundary is attributed to the **SOA's period**, not the campaign's dates, and is flagged `spansPeriodBoundary: true`.
- Ambiguous numeric date formats (`03/08/2026`) are resolved using the document's dominant format, detected from unambiguous dates elsewhere (any day > 12). If no unambiguous date exists, the field yields `UNKNOWN` and contributes no weight.

### UX contract

```
Target Month     2026-08
Detected Month   2026-08   ✓ MATCH        confidence HIGH

Evidence
  ✓ Statement period       01 Aug – 31 Aug 2026
  ✓ Invoice date           2026-08-31
  ✓ Campaign date range    2026-08-01 → 2026-08-30
  · Filename hint          2026-08  (not used as evidence)
```

On mismatch:

```
Target Month     2026-08
Detected Month   2026-07   🔴 MISMATCH

IMPORT BLOCKED
This document reports July 2026. Change the target month to 2026-07,
or upload the August document.
```

---

## 14. Reconciliation Specification

### The check

```
extractedTotalMinor = Σ campaigns[].spend.amountMinor
differenceMinor     = extractedTotalMinor − statedSubtotalMinor

RECONCILED       |differenceMinor| ≤ toleranceMinor
FAILED           otherwise
NOT_APPLICABLE   the document states no subtotal
```

Integer arithmetic throughout (C10). Default `toleranceMinor = 0`.

### Tolerance policy

Tolerance is **not** a fudge factor for extraction error. It exists only for documents that display rounded line amounts while stating an unrounded total. A non-zero tolerance:

- must be declared per source template in config, never inferred at runtime;
- is capped at `min(100, lineCount)` centavos — one centavo per line, at most ₱1.00;
- is displayed in the review UI whenever it is non-zero.

Any use of tolerance is recorded in `validation.reconciliation.toleranceMinor` so an auditor can see it.

### Structured explanation, not silent repair

When a difference exists, the system attempts to *classify* it — it never adjusts values.

| Classifier | Trigger | Result |
|---|---|---|
| `TAX_OR_FEE` | A labelled tax/fee/VAT line exists whose amount equals the difference | Explained; status may be `RECONCILED` with `explanation` set |
| `ROUNDING` | Difference ≤ tolerance and ≤ lineCount centavos | Explained |
| `MISSING_LINE` | Extracted line count < a stated line count in the document | `FAILED`, with the count gap shown |
| `UNEXPLAINED` | None of the above | `FAILED` |

`TAX_OR_FEE` requires a *matching labelled line in the document*. There is no heuristic that says "it's probably tax". If we cannot point at the line, it is unexplained.

### Review presentation

```
FINANCIAL RECONCILIATION            🔴 FAILED

  Stated subtotal (source)      ₱36,421.00
  Extracted campaign total      ₱34,683.00
  Difference                    ₱ 1,738.00     4.77% of stated

  Classification   UNEXPLAINED
  Line count       27 extracted · 29 stated in document

  The system will not adjust these figures. Re-upload a corrected
  document, or contact the SOA issuer.

  [ CANCEL ]                                    [ VIEW EXTRACTED LINES ]
```

Both figures, the difference, and the status are always shown — including on success. Reconciliation that only surfaces on failure trains users to ignore it.

### Two-level reconciliation

Because a month folds multiple sources (C1), reconciliation runs twice:

1. **Per source** — against that document's stated subtotal. Recorded in `sources[].reconciliation`.
2. **Per month** — Σ of all source totals against Σ of all stated subtotals. Recorded in `validation.reconciliation`.

A month cannot be `RECONCILED` if any of its sources is `FAILED`.

---

## 15. Duplicate and Replacement Strategy

### Three identity signals, three outcomes

| Signal | Computed from | Detects |
|---|---|---|
| `sourceHash` | SHA-256 of PDF bytes | The exact same file |
| `sourceIdentity` | `(period, account, sourceType, documentRef)` | The same logical document, re-issued |
| `contentFingerprint` | SHA-256 of canonicalized extraction — sorted campaign lines + totals | The same content under a different wrapper |

Canonicalization for the fingerprint: campaigns sorted by `campaignLineId`, each reduced to `(normalizedName, spend.amountMinor, impressions)`, joined with `\n`, plus the stated subtotal. Formatting, page order, and metadata are excluded by construction.

### Decision matrix

| `sourceHash` match | `sourceIdentity` match | `contentFingerprint` match | Outcome | Action |
|---|---|---|---|---|
| ✓ | — | — | `IDENTICAL_SOURCE` | **No-op.** No commit, no record. Tell the user it's already imported |
| ✗ | ✓ | ✓ | `SOURCE_REVISION` (cosmetic) | Offer replace; diff will be empty. Usually skip |
| ✗ | ✓ | ✗ | `SOURCE_REVISION` (material) | **Replacement review** with full diff |
| ✗ | ✗ | ✓ | `CONTENT_DUPLICATE` | `WARN` — likely the same statement re-issued under a new ref. Human decides |
| ✗ | ✗ | ✗ | `NEW` | `ADD_SOURCE` |

`IDENTICAL_SOURCE` producing no commit is a hard requirement — an empty commit is noise in an audit log.

### Replacement review

Replacement operates on a **source**, not a month. The diff shown is the diff the fold would produce.

```
REPLACING SOURCE  INV-4488  in  AUGUST 2026

                        EXISTING          UPLOADED         Δ
  Campaigns                  25                27        +2
  Spend               ₱34,683.00        ₱36,421.00   +₱1,738.00
  Impressions          4,612,004         4,820,113    +208,109
  Avg CPM                 ₱7.52             ₱7.56       +₱0.04

  ADDED (2)
    + PH-FB-20260828-Leads-Team Ysa               ₱1,200.00
    + PH-IG-20260829-Messages-Team Jayfox           ₱538.00
  REMOVED (0)
  CHANGED (0)

  Month totals after replacement:  ₱36,421.00 across 27 campaigns

  [ CANCEL ]                            [ REPLACE SOURCE ]
```

Nothing is overwritten automatically. Ever. The confirm button says what it does — `REPLACE SOURCE`, not `OK`.

### Replacing an entire month

Offered only when the incoming source is `CONSOLIDATED` and would set `sourcingMode: CONSOLIDATED_SOURCED`. The confirmation requires the user to acknowledge how many existing sources will be dropped, and the diff is computed against the folded month.

### What Git provides, and what it does not

Git provides the history of the *canonical record*. It does not version the staged extraction or the Blob. That's correct: the staged record is disposable, and the PDF is content-addressed by hash — an unchanged hash means an unchanged document, so there is nothing to version.

The forbidden pattern, restated because it is the failure mode this section exists to prevent:

```
✗ 2026-08-v1.md    ✗ 2026-08-v2.md    ✗ 2026-08-final.md
✓ 2026-08.md  +  git history
```
