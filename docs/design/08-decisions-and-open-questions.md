# 08 — Decisions to Freeze, and Open Questions

> **⚠️ Superseded by [v1.1](./ARCHITECTURE-FREEZE-v1.1.md).** The decisions below are now **frozen** as the eighteen-item register in v1.1 §2, and **all seven open questions are answered** in v1.1 §3. Q1 = yes, separate private repo (`SOA-MARKETING-INTELLIGENCE-DATA`); Q6 = yes, backfill. Q2 remains the single **build-gate**: the AI layer is not implemented until the provider and privacy posture are explicitly approved — structured analytical context only, never raw SOA PDFs.

---

## Design decisions to freeze before implementation

Freezing means: implementation may assume these and does not need to revisit them. Changing one after Stage 3 of the build is expensive.

### Product decisions

| # | Decision |
|---|---|
| P1 | Scope is monthly SOA ingestion → historical intelligence. Not campaign management, not CRM, not attribution |
| P2 | Available metrics in Phase 1 are **spend, impressions, CPM only**. CTR/CPC/CPL/ROAS are absent from the schema, the UI, and the AI's permitted vocabulary |
| P3 | The system **never asserts ownership**. Project owner is `UNKNOWN` unless a source document states it |
| P4 | Ambiguity blocks. The system asks a human rather than choosing |
| P5 | Four roles: Viewer, Importer, Approver, Admin. GitHub writes require Approver |
| P6 | The AI Performance Review moves to SHOULD-HAVE and ships once ≥3 months of history exist |
| P7 | The dashboard must be fully functional with the AI layer disabled |

### Architecture decisions

| # | Decision |
|---|---|
| A1 | Next.js + TypeScript on Vercel; Node runtime, not Edge |
| A2 | **Two repositories** — application and a separate private data repository (C3) |
| A3 | No database in MVP. Vercel Blob (PDFs, 30d) and Vercel KV (stage 24h, write lock) are ephemeral caches, not sources of truth (C4) |
| A4 | Data is read at **request time** via cached GitHub reads with tag revalidation — never at build time |
| A5 | One import = **one atomic commit** via the Git Data API, with optimistic ref update and bounded retry (C6) |
| A6 | **PDFs are never committed to Git.** Git stores hash + pointer + provenance (C5) |
| A7 | Derived artifacts (`consolidated/`, `intelligence/`) are fully rebuilt on every import and must rebuild byte-identically |
| A8 | All functions in `fold/`, `analytics/`, `patterns/`, `render/` are pure — no clock, no randomness, no I/O |

### Data decisions

| # | Decision |
|---|---|
| D1 | **A month is a fold over a set of sources.** Operations are ADD/REPLACE/REMOVE_SOURCE (C1) |
| D2 | A period is either `TRANSACTION_SOURCED` or `CONSOLIDATED_SOURCED`. Mixing blocks (C2) |
| D3 | Money is **integer centavos** with explicit currency, everywhere. No floats in the money path (C10) |
| D4 | `CPM` with zero impressions is `null`. Aggregate CPM is Σspend ÷ Σimpressions × 1000, never a mean of CPMs |
| D5 | Month boundaries are evaluated in `Asia/Manila`; all timestamps carry an offset |
| D6 | Identifier scheme: `prj_` `team_` `per_` `obj_` `src_` `cmp_` `cser_`. Never renamed once published |
| D7 | Campaign **line** (period-scoped) and campaign **series** (cross-period) are distinct identities |
| D8 | `schemaVersion` is semver; additive changes are minor; unknown major versions are rejected on read |
| D9 | Markdown is generated from JSON, carries a generation banner and source hash, and is never hand-edited |
| D10 | An **entity registry** with alias resolution is canonical infrastructure. Fuzzy matches never auto-merge (C11) |

### Validation decisions

| # | Decision |
|---|---|
| V1 | Nothing is written to GitHub before an Approver approves |
| V2 | Period detection is evidence-weighted with tiers T1–T5. **Filename may never be the sole basis** |
| V3 | Period detection returns a *set*; multi-period documents block (C12) |
| V4 | Reconciliation tolerance defaults to **zero**, is per-template configuration only, is capped at one centavo per line, and is always displayed when non-zero |
| V5 | The system never adjusts a figure to make reconciliation pass. Differences are classified or reported unexplained |
| V6 | Duplicate detection uses three signals: `sourceHash`, `sourceIdentity`, `contentFingerprint` |
| V7 | `IDENTICAL_SOURCE` produces **no commit** |
| V8 | Replacement always shows a full diff and requires explicit confirmation |

### AI decisions

| # | Decision |
|---|---|
| AI1 | Two roles only: extraction assist (input edge) and interpretation (output edge) |
| AI2 | The interpretation layer receives **validated analytics JSON only** — never the PDF, never raw text |
| AI3 | Every claim carries evidence references and is **dropped** if it fails deterministic validation |
| AI4 | >20% claims dropped → review marked `DEGRADED`; >50% → review discarded |
| AI5 | The forbidden-metric list is derived from `limitations.availableMetrics`, not hard-coded |
| AI6 | The "Data Limitations" and "Confidence" sections are **generated deterministically**, not by the model |
| AI7 | Claim types are gated by available history: no pattern or trend claims before the maturity threshold |
| AI8 | AI-assisted extraction gets **no special trust** — it enters the same validation pipeline |
| AI9 | An env kill switch disables all AI, and CI verifies every route renders with it off |

### UI/UX decisions

| # | Decision |
|---|---|
| U1 | Evidence-first ordering. The AI review is the last section on the page |
| U2 | Every validation check is displayed, including passing ones |
| U3 | `UNKNOWN` renders as the literal word — never blank, never `—`, never `0` |
| U4 | Inferred values always render with an inference marker and confidence |
| U5 | Primary buttons name their consequence (`APPROVE & WRITE TO GITHUB`, `REPLACE SOURCE`) |
| U6 | Theme is Light / Dark / System, default **System**, persisted, with no flash of incorrect theme |
| U7 | Desktop-first analytics; tables scroll within a container with a sticky first column, and become stacked cards below 640px. The page body never scrolls horizontally |
| U8 | No dual-axis charts. Different units mean different charts |
| U9 | Categorical chart colours are a fixed order of five, never cycled; the sixth series onward folds into "Other" |

### Branding decisions

| # | Decision |
|---|---|
| B1 | Confirmed FAI palette: teal `#0CB49D`, blue `#004AAD`, amber `#FFBD59`, red `#FF3131`, paper `#FAF9F6`, ink `#303032` |
| B2 | League Spartan for the wordmark and display headings; a companion text face for UI and body, with `tabular-nums` for all figures |
| B3 | Four token layers: `--fai-*` → `--theme-*` → semantic → components. **A component referencing `--fai-*` directly is a lint error** |
| B4 | The dark theme is purpose-built, not an inversion. The palette is dark-native; the light theme uses darkened ramp steps for teal, amber, and red |
| B5 | `#FF3131` is never small body text (3.6–3.7:1). Large text ≥24px, borders, icons-with-labels, and UI strokes only |
| B6 | Status colours are reserved and always ship with an icon and text label — never colour alone |
| B7 | Contrast is verified in CI for both themes. Not a review-time judgement |

---

## Open questions

Only questions whose answers would **materially change the architecture or product behaviour**. Everything else I have decided and documented.

---

### Q1 — Data repository: may I create a second private repository? ⚠️ Blocking for Stage 0

This design puts `data/`, `consolidated/`, and `intelligence/` in a **separate private repository** (C3), so that imports don't trigger deploys, data history stays readable, and finance reviewers can be given data access without code access.

**I need to know:**
- Can a second private repo (`marketing-intelligence-data`) be created under `Strat-Innov`?
- Is `MARKETING-TRANSACTION` intended to be the application repo, the data repo, or both?

**If a second repo is not possible**, the fallback is a single repo with a Vercel Ignored Build Step for `data/**` commits. It works, but leaves access control and history noise unsolved. I'd rather know now than refactor at Stage 3.

---

### Q2 — May SOA-derived data be sent to a third-party AI provider? ⚠️ Blocking for the AI layer

The interpretation layer sends **aggregated, validated analytics** — spend totals, campaign names, project/team/person names, CPM figures. Not the PDF, not raw source text. Even so, campaign names contain personnel names and project names, and totals are confidential financial figures.

**I need to know:**
- Is sending this to an external AI provider permitted under FAI policy?
- If yes, are there constraints — data retention posture, region, a specific approved vendor?
- Does the same answer apply to the **extraction assist** role, which would see more of the document?

**If the answer is no**, the design still works: the AI sections render as unavailable, and everything else is unaffected. That is the whole point of the two-edge design. But I need the answer before building the AI layer, not after.

---

### Q3 — Do consolidated SOAs actually occur in your monthly workflow?

The brief specifies both single-transaction and consolidated SOAs. Consolidated support carries real cost: a second extraction path, the sourcing-mode conflict rule (C2), and the whole-month replacement workflow.

**I need to know:** in a typical month, do you receive one consolidated statement, several single transactions, or both?

- **Only single transactions** → consolidated support moves to Phase 2. Meaningful MVP simplification.
- **Only consolidated** → the fold-over-sources model still applies but is much simpler in practice.
- **Both** → build as designed.

I've designed for "both" because it is the safe assumption, but if it's wrong I'm building a pipeline you'll never use.

---

### Q4 — Who approves an import, and is one approver enough?

Design assumes a single Approver can commit to the data repository.

**I need to know:** does a financial record require two-person review before it becomes canonical?

If yes, the review step gains a second state (`PENDING_SECOND_APPROVAL`) and the KV stage TTL must extend well beyond 24 hours — likely to 7 days, which changes the staging design. Cheap to build now, disruptive to retrofit.

---

### Q5 — Are scanned (image-only) SOA PDFs a real possibility?

MVP blocks PDFs with no text layer (`BLK_NO_TEXT_LAYER`) and does not include OCR.

**I need to know:** does any SOA arrive as a scan or photo?

If even occasionally, OCR needs to be in the Phase 2 plan and the extraction interface should be shaped for it now. If never, the block is correct and permanent.

---

### Q6 — How far back does history go, and do you want to backfill?

The maturity model (§24) and every trend feature depend on accumulated history. Starting from zero means the dashboard is thin until roughly month three.

**I need to know:** do historical SOA PDFs exist for earlier months, and do you want to import them at launch?

If yes, a bulk-import path should be designed into Stage 3 rather than bolted on — and the system would arrive at "pattern intelligence" maturity on day one instead of month six. This is the single highest-leverage question for perceived product value at launch.

---

### Q7 — Companion typeface for UI and tables

League Spartan is confirmed for the FAI wordmark. It is a display face: geometric, tight-apertured, and weak for dense 12–14px financial tables where digit disambiguation and column alignment matter.

**I need to know:** is there an approved FAI companion/body typeface?

If not, I'll specify a neutral system-stack sans with `tabular-nums` and use League Spartan for the wordmark and headings ≥24px only. That is a safe default — but if brand guidelines name a body face, it should be used instead.

---

## What I did not ask

For completeness, decisions I made rather than escalating: the confidence formula weights, the anomaly thresholds, the evidence tier weights, the retention windows, the chart forms, the route structure, the tolerance cap, the identifier scheme, and the build sequence. All are documented, all are configuration or clearly-marked judgement calls, and all can be tuned during implementation without architectural consequence.
