# 05 — Experience and Design System

Covers deliverables 24–30.

---

## 24. Dashboard Architecture

### Information hierarchy — evidence first, interpretation last

```
1  EXECUTIVE KPIs             what are the headline numbers
2  12-MONTH TREND             what is the shape over time
3  CURRENT MONTH PERFORMANCE  what happened this period
4  PROJECT INTELLIGENCE       where did money go
5  TEAM / PERSON INTELLIGENCE who appeared with what
6  CAMPAIGN PERFORMANCE       the line-level evidence
7  ANOMALIES                  what broke the pattern
8  HISTORICAL PATTERNS        what repeats
9  AI PERFORMANCE REVIEW      what it might mean
```

The AI review is last, deliberately. A reader who stops at section 6 has seen every fact; a reader who starts at section 9 has seen only an interpretation. Ordering encodes the epistemics.

### Global chrome

- **Header:** period selector (defaults to latest with data), theme control, user menu, and a **data-quality chip** that turns amber/red when the current period's quality score drops below 0.90.
- **Sidebar:** Dashboard · Upload · Campaigns · Projects · Teams · Trends · Intelligence. Icon + label, tinted active state (as in the reference application).
- **Staleness banner:** if the GitHub read fell back to cache, a persistent strip states the cache age. Silent staleness is worse than an error.

### Route map

| Route | Purpose |
|---|---|
| `/` | Dashboard, current period |
| `/upload` | Target month + PDF, analyze |
| `/upload/[stageId]/validation` | Validation result |
| `/upload/[stageId]/review` | Full review, approve |
| `/campaigns` | Filterable campaign table across periods |
| `/projects` · `/projects/[id]` | Project intelligence |
| `/teams` · `/teams/[id]` | Team & person intelligence |
| `/trends` | Monthly / quarterly / YTD / rolling-12 |
| `/intelligence` | Associations, patterns, naming, entity registry |

### 25. Executive KPIs

Seven cards. Each shows value, period-over-period delta, and classification.

| KPI | Null behaviour |
|---|---|
| Total Spend | — |
| Total Impressions | — |
| Average CPM | `—` with "no impressions" note if undefined |
| Campaign Count | — |
| Project Count | — |
| Team / Person Count | — |
| Data Quality | Always present; drives the header chip |

A delta requires ≥2 months. With one month it renders `no prior period` — not `+0%`, which would be a fabricated comparison.

New KPIs appear only when the underlying data exists. There are no greyed-out placeholder cards for ROAS; a card the system cannot populate does not exist.

### Charts

Per the visualization method used throughout: pick the form from the data's job, assign colour by role, validate, then render.

| Section | Form | Why |
|---|---|---|
| 12-month spend & impressions | Two separate line charts | **Never** a dual-axis chart. Different units → different charts |
| Monthly CPM | Line, single series | Trend over time |
| Spend by project | Horizontal bar, sorted desc, top 5 + "Other" | Ranking of magnitude by category |
| Spend concentration | Stat tile (HHI) + top-3 share | A number, not a chart |
| Campaign CPM distribution | Dot strip with anomaly markers | Shows outliers in context |
| Association strength | Table with confidence chips | Not a network graph — unreadable at this scale and implies causality |

Rules that hold everywhere: one axis per chart; a legend whenever ≥2 series and direct labels when ≤4; colour follows the entity, never its rank, so filtering never repaints survivors; text wears text tokens, never series colour; grid and axes recede.

---

## 26. Upload / Validation UX

### Step 1 — Intent

```
UPLOAD SOA

  Target Month     [ August 2026    ▾ ]
  SOA PDF          [ Drop PDF here or browse ]

                                        [ ANALYZE ]
```

Target month is chosen **before** upload, deliberately: it makes the user commit to an expectation the system can then contradict.

### Step 2 — Validation result

```
SOURCE VALIDATION                                    READY FOR REVIEW

  Target month           August 2026
  Detected month         August 2026        ✓  confidence HIGH
    ✓ Statement period · ✓ Invoice date · ✓ Campaign range
    · filename hint 2026-08 (not used as evidence)

  SOA type               Single transaction ✓
  Account                FAI Marketing – Meta Ads ✓
  Campaigns extracted    27 ✓
  Reconciliation         PASS ✓   ₱36,421.00 = ₱36,421.00   Δ ₱0.00
  Duplicate check        NEW ✓
  Data quality           0.94 GOOD

  ⚠ 2 warnings
    · 2 campaigns partially parsed (project UNKNOWN)

  [ CANCEL ]                                   [ REVIEW IMPORT ]
```

Every check is shown, including the ones that passed. A validation screen that only lists problems gives no evidence that the other checks ran.

Blocked state replaces the primary action entirely — there is no way to click past a block:

```
  Detected month         July 2026          🔴 MISMATCH

  IMPORT BLOCKED
  This document reports July 2026. Change the target month to
  2026-07, or upload the August document.

  [ CANCEL ]                          [ CHANGE TARGET TO JULY 2026 ]
```

### Step 3 — Review before commit

Tabs over the staged record: **Source** · **Campaigns (27)** · **Totals** · **Inferences** · **Warnings** · **Changes**.

The **Inferences** tab is the one that matters most, and it is the one most systems omit:

```
INFERRED VALUES — these are not stated in the source document

  Campaign                              Field     Value        Confidence
  PH-FB-20260803-Messages-Jayfox…       project   Brentville   0.92
  PH-FB-20260803-Messages-Jayfox…       person    AILYN        0.88
  PH-FB-20260521-Leads-Team Ysa         project   UNKNOWN      —

  22 inferred values across 27 campaigns.
  Approving records these as INFERRED. They will never be
  presented as facts stated by the source.
```

Then, and only then:

```
  [ CANCEL ]        [ SAVE FOR LATER ]        [ APPROVE & WRITE TO GITHUB ]
```

The primary button names the irreversible consequence. `SAVE FOR LATER` keeps the KV stage alive for its remaining TTL.

### Step 4 — Result

Commit SHA, files written, a link to the commit, and a link to the updated dashboard. The commit SHA is the receipt; showing it makes the audit trail feel real rather than theoretical.

---

## 27. Project Intelligence UX

`/projects/[id]`:

```
BRENTVILLE                                                    prj_brentville

  Spend ₱8,120.00   Impressions 1,120,400   CPM ₱7.25   Campaigns 5

  OWNER              UNKNOWN
                     Not stated in any source document.

  TEAMS OBSERVED
    Team Jayfox      INFERRED · HIGH    5 of 6 months · 12 campaigns
    Team Ysa         INFERRED · LOW     1 of 6 months · 2 campaigns

  PEOPLE OBSERVED
    AILYN            INFERRED · MEDIUM  3 of 6 months · 7 campaigns

  OBJECTIVES         Messages (68%) · Leads (32%)

  TREND              [12-month spend line]  [12-month CPM line]

  CHANGES THIS PERIOD
    + Team Ysa newly observed (2 campaigns)

  ANOMALIES
    ⚠ CPM 2.1× the project's 6-month median          BUSINESS · MEDIUM
```

`OWNER: UNKNOWN` with its explanation is a required element, not an empty state. It is the visible proof that the system does not manufacture ownership — the single most important trust signal on the page.

---

## 28. Team / Person Intelligence UX

Same structure, inverted. The page answers *"which projects has this team historically appeared with?"* — the heading is literally that question, so the framing cannot be misread:

```
TEAM YSA                                                          team_ysa

  Spend ₱18,400.00   Campaigns 15   CPM ₱7.41
  First observed 2026-01 · Last observed 2026-08

  PROJECTS THIS TEAM HAS APPEARED WITH
    The Levels       INFERRED · HIGH     5 of 6 months · 12 campaigns
    Brentville       INFERRED · LOW      1 of 6 months · 2 campaigns

  OBJECTIVES         Leads (73%) · Messages (27%)
  TREND              [12-month spend]  [12-month campaign count]
  CHANGES            · Brentville association NEW this period
```

Person pages are identical in structure. A person is never shown as "belonging to" a team — only as co-observed with one.

### 31. Campaign Intelligence

A single table across all periods, with sort, filter, search, and CSV export.

Columns: campaign · period · date · platform · objective · project · team · person · spend · impressions · CPM · anomalies · parse confidence.

Inferred cells render italic with an `i` marker. `UNKNOWN` renders as literal `UNKNOWN`. Filters are a single row above the table. Row click opens a detail drawer showing the raw name, the matched naming pattern, per-field parse confidence, and the source document reference.

---

## 29. FAI Design System

### Brand foundation — confirmed values

Supplied from FAI brand material:

| Token | Hex | Role |
|---|---|---|
| `--fai-teal` | `#0CB49D` | Brand secondary |
| `--fai-blue` | `#004AAD` | Brand primary |
| `--fai-amber` | `#FFBD59` | Brand accent |
| `--fai-red` | `#FF3131` | Brand accent / danger |
| `--fai-paper` | `#FAF9F6` | Light surface |
| `--fai-ink` | `#303032` | Dark surface / light-theme text |

**Typeface:** League Spartan for the FAI wordmark.

### The critical finding: this palette is dark-theme-native

Measured contrast against both brand surfaces:

| Brand hue | on `#FAF9F6` | on `#303032` | Usable as… |
|---|---|---|---|
| `#004AAD` blue | **8.1:1** ✓ AAA | 1.6:1 ✗ | Light: text, links, strokes. Dark: **fill only, must lighten for text** |
| `#0CB49D` teal | 2.6:1 ✗ | **5.0:1** ✓ AA | Dark: text/strokes. Light: **fill only, must darken** |
| `#FFBD59` amber | 1.7:1 ✗ | **7.9:1** ✓ AAA | Dark: text/strokes. Light: **fill only, must darken heavily** |
| `#FF3131` red | 3.7:1 | 3.6:1 | **Large text ≥24px, borders, icons-with-labels, UI strokes only — never small body text on either theme** |
| `#303032` ink | 12.7:1 ✓ AAA | — | Light-theme body text |
| `#FAF9F6` paper | — | 12.7:1 ✓ AAA | Dark-theme body text |

Two consequences that drive the whole system:

1. **Neither theme can use the raw hexes for the same jobs.** The light theme needs darkened teal/amber/red; the dark theme needs a lightened blue. This is why the dark theme is a purpose-built design (§41 of the brief) rather than an inversion — an inversion would produce a 1.6:1 blue on black and a 1.7:1 amber on white, both unreadable.
2. **Red is never a body-text colour.** It works exactly as the reference application uses it: card top-borders, large KPI numerals, icons paired with text labels, and status strokes. Any red text must be ≥24px or ≥19px bold.

### Ramps

Each brand hue gets a five-step ramp, generated once by holding hue and chroma and stepping lightness. Steps are named by role, not by number, so a component never picks a step by eye.

```
--fai-blue-{fill, quiet, base, strong, ink}
--fai-teal-{fill, quiet, base, strong, ink}
--fai-amber-{fill, quiet, base, strong, ink}
--fai-red-{fill, quiet, base, strong, ink}
--fai-neutral-{0…900}      derived from #FAF9F6 → #303032
```

`base` is the confirmed brand hex in every ramp. `strong` and `ink` are darkened for light-theme text; `quiet` and `fill` are lightened for dark-theme text and for tinted backgrounds. **Every step used for text or a UI stroke must be verified against its surface with the contrast validator before the ramp is frozen** — this is a build-time check, not a review-time opinion.

### Token layers

```
FAI BRAND TOKENS        --fai-blue-base: #004AAD          immutable, one file
        ↓
THEME TOKENS            --theme-accent: var(--fai-blue-strong)
        ↓
SEMANTIC TOKENS         --color-surface, --color-fg, --color-border, …
        ↓
COMPONENTS              components read ONLY semantic tokens
        ↓
APPLICATION
```

**A component that references `--fai-*` directly is a lint error.** This is the rule that makes the whole architecture hold; without enforcement the layers collapse within a month.

### Semantic tokens

**Brand:** `--color-primary`, `-hover`, `-active`, `--color-secondary`, `--color-accent`

**Surfaces:** `--color-bg`, `--color-fg`, `--color-fg-muted`, `--color-card`, `--color-card-hover`, `--color-muted`, `--color-elevated`, `--color-border`, `--color-border-strong`

**Status:** `--color-success`, `--color-warning`, `--color-danger`, `--color-info` — each with a `-fg` and `-surface` variant so tinted callouts don't require ad-hoc opacity.

**Data visualization:** `--chart-1…5`, `--chart-positive`, `--chart-negative`, `--chart-neutral`, `--chart-grid`, `--chart-axis`

### Status mapping

The palette maps to status roles almost exactly — a genuine advantage of this brand:

| Status | Hue | Note |
|---|---|---|
| Success / reconciled | teal `#0CB49D` | |
| Warning / review needed | amber `#FFBD59` | |
| Danger / blocked / failed | red `#FF3131` | |
| Info / neutral | blue `#004AAD` | |

Status colours are **reserved**. They never appear as a categorical series colour, and they always ship with an icon and a text label — never colour alone.

### Chart palette

Categorical order is fixed and never cycled:

```
1  blue    2  teal    3  amber    4  blue-quiet    5  teal-strong
```

Red is excluded — it is reserved for status. Beyond five series, the sixth and later fold into **"Other"**; a new hue is never generated. This cap is why "top 5 + Other" appears in the chart spec above rather than as an arbitrary product decision.

Sequential (magnitude): single-hue blue ramp, light → dark. Diverging (MoM change): teal ↔ red with a **neutral grey** midpoint — never a hue at the midpoint. Positive/negative deltas use `--chart-positive` (teal) and `--chart-negative` (red).

The categorical set must be run through the palette validator for both light and dark surfaces before being frozen — adjacent-pair CVD separation and the normal-vision floor are computed, not eyeballed.

### Typography

League Spartan is a geometric display sans with tight apertures and uniform stroke width. It is excellent for the wordmark and large headings, and **poor for dense financial tables at 12–14px**, where digit disambiguation and tabular alignment matter more than character.

| Role | Face | Notes |
|---|---|---|
| Wordmark, display headings (≥24px) | **League Spartan** | Brand voice |
| UI, body, labels | A neutral text sans (system stack or a licensed companion) | Legibility at small sizes |
| All numerals in tables and KPIs | Same text face with `font-variant-numeric: tabular-nums` | Columns must align; digits must not jitter between renders |

Micro-labels follow the reference application: uppercase, letter-spaced ~0.06em, muted foreground, ~11px.

### Visual direction

Taken from the reference application, which this system should feel continuous with:

- Near-black surfaces with slightly-raised cards; restrained hairline borders.
- KPI cards with a coloured top border carrying the status or brand hue.
- Large tabular numerals as the focal element of each card.
- Uppercase letter-spaced micro-labels above values.
- Pill badges for enumerable states (`10% Payment`, `Queued` → here: `RECONCILED`, `INFERRED`, `BLOCKED`).
- Modest corner radius (~8px), muted icons, minimal motion.

Explicitly avoided: generic SaaS purple, neon "AI" aesthetics, gradient fills, glassmorphism, oversized rounded cards, decorative animation, and any chrome that competes with the numbers.

---

## Theme Configuration Architecture (deliverable 28)

### Requirements

Light · Dark · System, defaulting to **System**, persisted across sessions, responsive to OS changes while on System, with no flash of incorrect theme.

### Mechanism

Three states, two storage locations:

| Selection | `data-theme` on `<html>` | Resolution |
|---|---|---|
| Light | `light` | Always light |
| Dark | `dark` | Always dark |
| System | *(absent)* | `prefers-color-scheme` |

- **Preference storage:** `localStorage["smi.theme"]` **and** a mirrored cookie. The cookie is what lets the server render the correct theme on first paint for an explicit choice; localStorage is the client source of truth.
- **No-flash guarantee:** a tiny blocking inline script in `<head>`, before any stylesheet, reads the cookie/localStorage and stamps `data-theme` plus `color-scheme` on `<html>`. It runs before first paint, so no incorrect theme is ever painted.
- **Live OS changes:** a `matchMedia("(prefers-color-scheme: dark)")` listener updates the resolved theme when — and only when — the selection is System.
- **CSS structure:** the complete light palette is defined on bare `:root`; dark overrides are declared twice — once under `@media (prefers-color-scheme: dark)` guarded as `:root:not([data-theme="light"])`, and once under `:root[data-theme="dark"]` — so the explicit toggle wins in both directions. No colour has its only definition inside a media query.
- **`body` gets an explicit token background.** A transparent body borrows the host background and breaks in embedded contexts.
- **Charts** read colours from the same tokens in TypeScript (emitted to CSS custom properties at build), so SVG and CSS never drift.

### Theme UX

In Settings and in the header menu:

```
  Theme
    ○ Light
    ● Dark
    ○ System        follows your device setting
```

Current selection is always visible; System shows what it currently resolves to.

### Extensibility

Because components consume only semantic tokens, a future visual revision — new brand steps, a density setting, a high-contrast mode — is a change to the theme-token layer alone. No component is touched.

---

## 30. Responsive Design

This is a business intelligence application. Desktop analytics is the priority; mobile must remain genuinely usable, not merely non-broken.

| Breakpoint | Target | Behaviour |
|---|---|---|
| `<640px` | Phone | Sidebar → bottom nav. KPIs stack 1-up. Tables → stacked record cards showing the 4 primary fields, tap to expand. Charts single-column, reduced tick density |
| `640–1024px` | Tablet | KPIs 2-up. Tables horizontally scroll within their own container with a sticky first column |
| `1024–1440px` | Laptop | Full layout. KPIs 4-up. Sidebar collapsible |
| `>1440px` | Desktop | Max content width ~1440px; charts gain height, not just width |

**Table strategy.** Horizontal scroll inside an `overflow-x: auto` container with a sticky identifying column — never a squeezed layout, never a horizontally scrolling page body. Below 640px the campaign table becomes stacked cards, because a 13-column financial table has no honest phone rendering.

**Upload on mobile** is supported (photo/file picker), but the review step warns that inspecting 27 campaigns is materially easier on a larger screen.

Charts use relative units and a container query where available; images and SVG carry `max-width: 100%`. The page body never scrolls horizontally at any breakpoint.
