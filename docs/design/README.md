# SOA Marketing Intelligence — THINK / DESIGN Phase

> ## ✅ Current: [`ARCHITECTURE-v1.2.md`](./ARCHITECTURE-v1.2.md) — **VALIDATED**
>
> **v1.2 is the authoritative architecture.** It applies C-1…C-9, M-1…M-5, D-1, D-2 and rule/version provenance to the v1.1 freeze, and passes targeted re-validation of all seven previously-failing scenarios. 18/18 invariants hold; 0 locked decisions changed.
>
> v1.1 remains the record of the eighteen locked decisions and the nine changes that superseded v1.0. Documents 00–08 remain the detailed reference for everything later versions do not change.

**Status:** **Phase 3 — Implementation Architecture complete.** Validated at v1.2 (18/18 invariants). No implementation exists — nothing has been coded, scaffolded, or committed as application code.

```
PHASE 1 THINK      ████████████████████ 100% ✓
PHASE 2 VALIDATE   ████████████████████ 100% ✓
PHASE 3 IMPL ARCH  ████████████████████ 100% ✓
PHASE 4 BUILD      ░░░░░░░░░░░░░░░░░░░░   0%
PHASE 5 TEST       ░░░░░░░░░░░░░░░░░░░░   0%
PHASE 6 DEPLOY     ░░░░░░░░░░░░░░░░░░░░   0%
```

**Purpose:** Define the product and technical architecture completely enough that implementation can begin without major architectural ambiguity — and kill the weak ideas before they become code.

---

## Read in this order

| # | Document | Covers |
|---|---|---|
| **★** | [**ARCHITECTURE-v1.2.md**](./ARCHITECTURE-v1.2.md) | **AUTHORITATIVE.** Corrected architecture — ledger completeness, source-intrinsic identity, determinism contract, commit protocol, AI claim contract |
| **★** | [**VALIDATION-v1.2.md**](./VALIDATION-v1.2.md) | **VALIDATED.** Targeted re-run of the 7 failing scenarios; 18/18 invariants; 3 declared residual risks |
| **★** | [**IMPLEMENTATION-ARCHITECTURE.md**](./IMPLEMENTATION-ARCHITECTURE.md) | **Phase 3 — CURRENT.** Technical plan: repos, Next.js, GitHub, extraction, schemas, rebuild engine, concurrency, claim contract, auth, design system, testing |
| ○ | [ARCHITECTURE-FREEZE-v1.1.md](./ARCHITECTURE-FREEZE-v1.1.md) | Superseded by v1.2. Records the 18 locked decisions and the 9 changes that superseded v1.0 |
| ○ | [VALIDATION-v1.1.md](./VALIDATION-v1.1.md) | Superseded. The 18-scenario run that found the 6 failures v1.2 corrects |
| 0 | [00-challenges-and-conflicts.md](./00-challenges-and-conflicts.md) | **Read first.** Where the brief contradicts itself or is architecturally unsound, and what I recommend instead. Twelve challenges, each with a recommendation. |
| 1 | [01-architecture.md](./01-architecture.md) | Deliverables 1–7: Executive summary, product definition, design principles, end-to-end workflow, architecture diagram, Vercel architecture, GitHub architecture |
| 2 | [02-data-model.md](./02-data-model.md) | Deliverables 8–11: Source/SOA model, data contract, monthly JSON schema, monthly Markdown schema |
| 3 | [03-validation-pipeline.md](./03-validation-pipeline.md) | Deliverables 12–15: Validation spec, month detection spec, reconciliation spec, duplicate/replacement strategy |
| 4 | [04-intelligence.md](./04-intelligence.md) | Deliverables 16–23: Pattern intelligence, association model, fact vs inference, campaign naming, analytics, anomaly detection, AI framework, AI performance review |
| 5 | [05-experience-and-design-system.md](./05-experience-and-design-system.md) | Deliverables 24–30: Dashboard architecture, upload/validation UX, project UX, team/person UX, theme architecture, FAI design system, responsive design |
| 6 | [06-engineering.md](./06-engineering.md) | Deliverables 31–36: Security, error handling, repository structure, naming conventions, coding standards, testing strategy |
| 7 | [07-scope-risks-recommendation.md](./07-scope-risks-recommendation.md) | Deliverables 37–40: MVP boundary, future expansion, risks and trade-offs, final architecture recommendation |
| 8 | [08-decisions-and-open-questions.md](./08-decisions-and-open-questions.md) | Decisions to freeze before implementation, grouped by category — and the open questions that genuinely need your answer |

---

## The one-paragraph version

Vercel runs a Next.js application that ingests monthly SOA PDFs, validates them deterministically (period, reconciliation, duplicates) before anything is written anywhere, and — only after a human approves — commits a canonical monthly JSON record plus a generated Markdown record to a **separate private GitHub data repository** in a single atomic commit. The dashboard reads that data at request time through a cached GitHub API layer, computes all analytics deterministically from the JSON, and layers an AI interpretation on top that is structurally incapable of citing a number the analytics layer did not produce. Every fact carries a classification — OBSERVED, CALCULATED, INFERRED, or UNKNOWN — and that classification survives all the way to the pixel that renders it.

## Inputs received during design

**FAI brand values — confirmed.** Palette and typeface supplied directly: teal `#0CB49D`, blue `#004AAD`, amber `#FFBD59`, red `#FF3131`, paper `#FAF9F6`, ink `#303032`; League Spartan for the wordmark. Visual direction was additionally grounded in a screenshot of the Filinvest Milestone Tracker reference application (the live URL is blocked by this environment's egress proxy). The design system in [05](./05-experience-and-design-system.md#29-fai-design-system) is built on these values, including the measured finding that **this palette is dark-theme-native** and requires derived ramp steps for the light theme.

**Product decisions received.** D-1: source PDFs retained long-term in private object storage, never in Git — the ledger stays canonical, the PDF stays evidence, `sourceHash` binds them. D-2: an ambiguous entity match no longer blocks the import; the month imports with the entity as `UNKNOWN` and enters a resolution queue.

## Blocked input

One decision remains outstanding and is flagged rather than assumed:

- **Whether SOA-derived analytics may be sent to a third-party AI provider.** Structured analytical context only — never raw SOA PDFs. This is a data-processing and policy decision, not an engineering one, and it gates the AI layer only. Every other part of the system proceeds without it.

---

## Document conventions

- **MUST / SHOULD / MAY** are used in the RFC-2119 sense.
- Money is always written as `amountMinor` (integer centavos) in schemas, and as `₱1,234.56` in prose.
- `⚠️ CHALLENGE` marks a place where this design deliberately departs from the brief. Every one is justified in document 00.
