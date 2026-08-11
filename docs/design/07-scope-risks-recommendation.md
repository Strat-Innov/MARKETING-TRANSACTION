# 07 — Scope, Risks, and Final Recommendation

> **⚠️ Two v1.1 scope changes** ([v1.1](./ARCHITECTURE-FREEZE-v1.1.md)):
> 1. **AI returns to MVP**, as Tier 1 "AI Data Review" (v1.1 §8). My deferral in §37 below is superseded — Tier 1 explains deterministic findings rather than generating them, which makes day-one AI safe. Deep recommendations still wait for month 3+.
> 2. **Historical backfill is in scope** (v1.1 §11). This changes the launch profile materially: the intelligence layer starts at pattern maturity rather than cold.
>
> Risk register addition: **R5 (silent double-counting) is now mitigated by the Source Coverage Model** rather than the binary sourcing-mode flag.

Covers deliverables 37–40.

---

## 37. MVP Boundary

The brief invited me to challenge this scope. I have moved five things.

### MUST HAVE (MVP)

| Capability | Notes |
|---|---|
| Vercel application, Next.js + TypeScript | |
| **Application authentication + 4 roles** | ⬆ **Moved in.** Confidential financial data on a public URL. Not optional (C8) |
| **Entity registry with alias resolution** | ⬆ **Moved in.** Pattern intelligence is worthless without stable identity (C11) |
| GitHub integration, separate private data repo | |
| Atomic single-commit writes via Git Data API | C6 |
| PDF upload → Blob, staged extraction → KV | C4 |
| Single + consolidated SOA detection | |
| Period detection, evidence-weighted | |
| Month-mismatch blocking | |
| Multi-period blocking | C12 |
| Duplicate detection, three-signal | |
| Source add / replace workflow with diff review | C1 |
| Sourcing-mode conflict blocking | C2 |
| Financial reconciliation with structured explanation | |
| Campaign extraction: spend, impressions, CPM | |
| Objective classification, project/team/person extraction | |
| Flexible naming-pattern parser | |
| Historical association detection with deterministic confidence | C9 |
| Monthly JSON + generated Markdown | |
| Dashboard: KPIs, trend framework, project/team/campaign views | |
| Fact-vs-inference classification, end to end | |
| Light / Dark / System theme | |
| FAI design token system | |

### SHOULD HAVE (MVP if time allows; fast-follow otherwise)

- Naming-pattern knowledge file (`naming-patterns.json`)
- Data quality score surfaced in the header
- Statistical anomaly detection (deterministic rules ship in MVP; statistical ones need ≥5 months anyway)
- Annual consolidation (**must exist as a function** from day one — see below — but the `/trends` UI can follow)
- CSV export
- AI Performance Review

### ⬇ Moved OUT of MVP, with reasons

| Item | Brief says | Recommendation | Why |
|---|---|---|---|
| **AI Performance Review** | MUST | **SHOULD** | It is a *layer on top of* analytics (§47). With 1–2 months of data it can only be descriptive — restating numbers already on screen. Ship it once 3+ months exist, when it starts adding diagnostic value. Also gated on the AI data-processing decision |
| **12-month trend UI** | MUST | Framework MUST, UI SHOULD | The consolidation *function* and schema must ship day one, or the data shape is wrong forever. The `/trends` page has nothing to show until month 3 |
| **Consolidated SOA import** | MUST | MUST (if used) | Keep only if consolidated SOAs are actually part of the monthly workflow. If every month arrives as single transactions, this is speculative complexity — see open questions |

The AI move is the significant one and I want to be direct about it: shipping an AI review over one month of data produces confident-sounding prose about a dataset too thin to support it. That is the exact failure mode §15 and §24 of the brief exist to prevent. Better to ship the deterministic system, accumulate three months, then turn the AI on — by which point the claim validator has real analytics to validate against.

### NOT YET (agreed, unchanged)

CRM · sales attribution · revenue · ROAS · predictive budget optimization · automated campaign changes · automated budget changes · OCR for scanned PDFs · multi-currency · naming *business rules* (as opposed to recognized patterns) · network-graph visualizations.

---

## 38. Future Expansion

### Metric phases

```
Phase 1  spend · impressions · CPM                          ← MVP
Phase 2  + clicks · CTR · CPC
Phase 3  + leads · CPL · qualified leads · reservations
Phase 4  + sales · revenue · ROAS
```

### How the architecture absorbs each phase without a rewrite

The extension point is `campaigns[].metrics` — an optional, additive object. Adding a metric is a **minor** schema version bump:

```jsonc
"campaigns": [{
  "spend": { "amountMinor": 200000, "currency": "PHP" },
  "impressions": 264000,
  "metrics": {                        // additive; absent in Phase 1
    "clicks": 3120,                   // Phase 2
    "leads": 41,                      // Phase 3
    "revenue": { "amountMinor": 0 }   // Phase 4
  }
}]
```

What makes this safe:

1. **`limitations.availableMetrics`** is already in the schema and already drives the UI. A KPI card appears when its metric is present and does not exist when it is not — no code change, no placeholder.
2. **The claim validator's forbidden-metric list is derived from `availableMetrics`**, not hard-coded. When leads arrive, the AI may discuss leads — automatically, and only from that period forward.
3. **Analytics functions are pure and metric-parameterized.** `computeEfficiency(spend, denominator)` yields CPM, CPC, or CPL depending on what it is handed.
4. **Historical records stay valid.** A Phase 1 month remains schema-valid under a Phase 3 reader, and correctly reports that leads were unavailable that month. Trend charts show the metric starting from the month it first exists — never backfilled, never zero-filled.

### New data sources

| Source | Integration point | Changes required |
|---|---|---|
| Meta Ads API | A new adapter producing `NormalizedRecord` | None downstream — same validation, fold, analytics |
| Google Ads / TikTok | Same | Platform enum extension |
| Budget data | New optional `budgets` block per period | Enables budget utilization, already stubbed in §21 |
| CRM / reservations | Phase 3 metrics + an entity join on project | Entity registry already provides stable IDs |

The `NormalizedRecord` interface is the seam. Anything that can produce one — a PDF, an API, a CSV — enters the same pipeline and gets the same guarantees.

### Forecasting and predictive intelligence

Deliberately last. It requires ≥12 months of clean history plus outcome metrics (Phase 3+). Attempting it earlier produces confident nonsense. The data model supports it when the time comes; nothing about it needs designing now.

### The scale boundary — when to introduce a database

Current scale: 12 months × ~30 campaigns ≈ 360 records/year. Roughly 200 KB of JSON per year. Git handles this trivially.

Introduce a database when **any one** of these becomes true:

| Trigger | Threshold |
|---|---|
| Consolidated dataset size | `consolidated/YYYY.json` > 5 MB, or full-year read latency > 500 ms |
| Import volume | > 50 imports/month, where commit serialization becomes a bottleneck |
| Concurrent writers | More than ~3 people importing simultaneously |
| Query shape | A need for ad-hoc row-level filtering the dashboard cannot precompute |
| Retention | > 5 years of history in a single consolidated file |
| Multi-tenancy | A second business unit with separate access control |

Until then, a database is infrastructure to operate, secure, back up, and migrate — for no gain. Git already provides history, audit, diff, rollback, access control, and offline readability, which a database would have to be built to replicate.

**The migration path, if it ever triggers:** Git remains the system of record; the database becomes a read-model projection rebuilt from `data/**`. Nothing about the write path or the schema changes. This is worth stating now because it means adopting a database later is not a rewrite.

---

## 39. Risks and Trade-offs

| # | Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|---|
| R1 | **PDF extraction inconsistency** — SOA layouts change without notice | High | High | Deterministic parser first, AI assist as fallback; reconciliation catches missed lines; golden-file fixture corpus; extraction method recorded per source for auditability |
| R2 | **False pattern inference** — co-occurrence read as ownership | High | High | Ownership is `UNKNOWN` unless stated; deterministic confidence with hard volume gates; cold-start ceiling; every association renders with its inference marker and disclaimer (C9, §17) |
| R3 | **Entity identity drift** — "Team Ysa" vs "team ysa" fragments the graph | High | High | Entity registry; alias resolution; fuzzy matches block for confirmation rather than auto-merging (C11) |
| R4 | **AI hallucination** | Medium | High | Interpretation layer never sees the PDF; claim validator drops any unverifiable claim; >50% drop discards the review; forbidden-metric list; deterministic limitations and confidence sections (§23) |
| R5 | **Silent double-counting** — consolidated + singles in one period | Medium | **Critical** | Sourcing-mode conflict is a hard block (C2). This is the highest-impact silent failure in the system |
| R6 | **Ambiguous reporting periods** | Medium | High | Evidence-weighted detection; conflict and multi-period both block; filename never authoritative (C12) |
| R7 | **Non-atomic writes leave inconsistent state** | Medium | High | Single commit via Git Data API; optimistic ref update with recompute-and-retry; KV write lock (C6) |
| R8 | **Confidential data in git history, permanently** | Medium | High | PDFs never committed; private repo; secret scanning; documented retention on Blob (C5) |
| R9 | **Confidential data sent to an AI provider** | Medium | High | Analytics-only payload; kill switch; **blocked on an explicit policy decision** before the AI layer ships |
| R10 | **Reconciliation false positives erode trust in the gate** | Medium | Medium | Integer centavos; zero default tolerance; structured explanation classifiers; both figures always shown (C10) |
| R11 | **Derived-data drift** — consolidated disagrees with monthly | Low | High | Full rebuild on every import; CI rebuild-equality test; nothing incremental |
| R12 | **Markdown hand-edited, diverges from JSON** | Medium | Medium | Generation banner + source hash; byte-idempotency test in CI |
| R13 | **Theme/design inconsistency as the app grows** | Medium | Medium | Four-layer tokens; lint rule banning `--fai-*` in components; contrast verified in CI, both themes |
| R14 | **Light-theme accessibility failure** — the FAI palette is dark-native | **High** | Medium | Measured and documented (§29); derived ramp steps for light theme; red restricted to large text and strokes; automated contrast gate |
| R15 | **Over-complex architecture** | Medium | Medium | No database; no queue; no ORM; no microservices. Two ephemeral stores, both justified and both rebuildable (C4) |
| R16 | **GitHub as a dependency for reads** | Low | Medium | Cached reads with tag revalidation; stale-with-banner fallback; never a hard error page |
| R17 | **Vercel function timeout on large PDFs** | Medium | Low | Background analyze function; UI polls the stage; upload goes direct to Blob |
| R18 | **Key-person knowledge concentration** | Medium | Medium | This design document set; machine-parseable commit trailers; data repo readable without the app |

### Trade-offs accepted, stated plainly

| Trade-off | Chose | Gave up | Why |
|---|---|---|---|
| Git vs database | Git | Ad-hoc querying, high write concurrency | Audit, history, and simplicity matter more at this scale; migration path preserved |
| Two repos vs one | Two | One-repo simplicity | Decoupled deploys, separated access control (C3) |
| Deterministic confidence vs AI scoring | Deterministic | Nuance | Reproducibility and defensibility are the product |
| Blocking on ambiguity vs best-effort import | Blocking | Convenience | A wrong number that looks right is worse than no number |
| Recompute derived data vs incremental | Recompute | Some compute | Correctness under correction; trivial cost at this scale |
| Read-time analytics vs precomputed | Read-time | Some latency | No cache-invalidation class of bugs; dataset is small |
| AI review deferred | Deferred | An MVP demo feature | Thin data produces confident nonsense |

---

## 40. Final Architecture Recommendation

**Build it as specified in these documents.** The Git-native, Vercel-native architecture in the brief is the right call for this problem at this scale, and it should be preserved. My recommendation adopts it with twelve corrections, of which five are structural:

1. **The month is a fold over a set of sources**, not a file to be replaced (C1).
2. **Data lives in a separate private repository** from the application (C3).
3. **One import is one atomic commit** via the Git Data API (C6).
4. **Association confidence is a formula**, not a model output (C9).
5. **Entity identity is explicit infrastructure**, not an emergent property of string matching (C11).

Plus: authentication is MVP-blocking; PDFs stay out of Git; mixed sourcing modes and multi-period documents block; money is integer centavos; and the AI review ships when there is enough history to justify it.

### What makes this design defensible

Each property maps to a specific decision, not to good intentions:

| Property | Guaranteed by |
|---|---|
| **Simple** | No database, no queue, no ORM. Two ephemeral caches, both rebuildable |
| **Git-native** | Canonical records are files; history is git history; the data repo is readable without the app |
| **Vercel-native** | Server Components for reads, Node route handlers for writes, Blob and KV for staging |
| **Auditable** | Source hash → validated record → atomic commit → machine-parseable trailers |
| **Maintainable** | Pure functions in the data path; four-layer tokens; strict types; boring code |
| **Pattern-aware** | Entity registry + deterministic association scoring + change detection |
| **AI-augmented** | AI at both edges only; claim validator; kill switch; never on a read path |
| **FAI-branded** | Confirmed palette, measured contrast, purpose-built dark and light themes |
| **Ready for 12 months** | Additive schema, `availableMetrics` driving the UI, rebuildable derived data |

### Recommended build sequence

| Stage | Delivers | Proves |
|---|---|---|
| 0 | Repos, auth, theme tokens, schema + Zod, CI with contrast + determinism gates | The skeleton holds |
| 1 | Upload → Blob → deterministic extraction → stage | We can read a real SOA |
| 2 | Period detection, reconciliation, identity check, entity registry | The gates work |
| 3 | Fold, render, atomic commit, review + approve UI | End-to-end, one month imported |
| 4 | Consolidation, analytics, dashboard, project/team/campaign views | The product is useful |
| 5 | Associations, patterns, anomalies, intelligence views | The product is differentiated |
| 6 | AI review + claim validator *(after ≥3 months of data)* | The product is interpretive |

Stage 3 is the milestone that matters: at that point one real month is committed, auditable, and rebuildable. Everything after it is addition rather than foundation.

### The one thing to hold onto

If a decision has to be made under time pressure later, hold this line: **deterministic before interpretive, and never invent.** Every other element of this design is negotiable. Those two are what make the output something management can act on.
