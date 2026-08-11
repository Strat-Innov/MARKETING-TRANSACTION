# SOA Marketing Intelligence

A Git-native marketing intelligence platform for Filinvest Alabang Inc. It turns monthly SOA/PDF documents into a validated, versioned, auditable historical dataset — and presents that dataset as an evidence-first dashboard with an AI interpretation layer on top.

> **Status: THINK / DESIGN phase.** No application code exists yet. This repository currently contains the architecture and product design only.

## Start here

**→ [`docs/design/`](./docs/design/README.md)**

Read [`00-challenges-and-conflicts.md`](./docs/design/00-challenges-and-conflicts.md) first — it documents where the design deliberately departs from the original brief, and why.

## The idea in one paragraph

Vercel runs a Next.js application that ingests SOA PDFs, validates them deterministically — period detection, financial reconciliation, duplicate detection — before anything is written anywhere. Only after a human approves does it commit a canonical monthly JSON record plus a generated Markdown record to a separate private GitHub data repository, in a single atomic commit. The dashboard reads that data at request time, computes all analytics deterministically, and layers an AI review on top that is structurally incapable of citing a number the analytics layer did not produce. Every fact carries its epistemic status — OBSERVED, CALCULATED, INFERRED, or UNKNOWN — and that status survives all the way to the rendered pixel.

**Vercel runs the system. GitHub remembers it.**

## Design documents

| Document | Covers |
|---|---|
| [00 — Challenges and conflicts](./docs/design/00-challenges-and-conflicts.md) | 12 places the brief contradicts itself or is unsound, with recommendations |
| [01 — Architecture](./docs/design/01-architecture.md) | Executive summary, product definition, principles, workflow, Vercel, GitHub |
| [02 — Data model](./docs/design/02-data-model.md) | Source model, data contract, monthly JSON schema, Markdown schema |
| [03 — Validation pipeline](./docs/design/03-validation-pipeline.md) | Validation gates, month detection, reconciliation, duplicates |
| [04 — Intelligence](./docs/design/04-intelligence.md) | Patterns, associations, fact-vs-inference, naming, analytics, anomalies, AI |
| [05 — Experience and design system](./docs/design/05-experience-and-design-system.md) | Dashboard, upload UX, theming, FAI design system, responsive |
| [06 — Engineering](./docs/design/06-engineering.md) | Security, error handling, repo structure, conventions, standards, testing |
| [07 — Scope, risks, recommendation](./docs/design/07-scope-risks-recommendation.md) | MVP boundary, future expansion, risk register, final recommendation |
| [08 — Decisions and open questions](./docs/design/08-decisions-and-open-questions.md) | What to freeze before building, and the 7 questions that need answers |

## Next step

Answer the open questions in [08](./docs/design/08-decisions-and-open-questions.md) — particularly **Q1** (may a second private data repository be created?) and **Q2** (may SOA-derived data be sent to an AI provider?). Both are blocking: Q1 for the first stage of implementation, Q2 for the AI layer.
