# Customer lifecycle dashboard — spec (v1)

Status: **approved 4 Dec 2026**. Any change after sign-off is made here first, then in code.

---

## 1. Problem

At a startup with 5–10 CSMs, the team usually finds out too late which customers are slipping.

- One gap is the handoffs. There are two: Sales → Onboarding at contract signature, and Onboarding → CSM at go-live. Both are manual and spread across tools, so goals, promises, stakeholders and risks get lost along the way.
- Customer data is split across the CRM, product usage, support tickets and billing.
- CSMs spend much of their week on admin and meeting prep instead of protecting accounts.
- Leadership can't tell which accounts are at risk, why, or whether anyone is acting on it.

## 2. Goal

Recreate the internal tool that a startup's RevOps or CS Ops lead would build for a CS team of 5–10. It should:

1. Combine customer signals across the journey from signed contract to renewal and expansion, with **both handoffs treated as checkpoints you can measure**.
2. Turn signals into **risk signals**, each with an owner, a response deadline and an action.
3. **Prove the automations work** by measuring retention outcomes, not hours saved.
4. Show the same data at three levels: Leadership, CSM Manager and individual CSM.

Success for the portfolio: a recruiter or hiring manager understands the problem in 30 seconds on the Overview, and in an interview the owner can explain every number using the About page.

## 3. The fictional company

All data is synthetic, and the page says so.

| Item | Value |
|---|---|
| ARR | ~$14–15M across ~250 active accounts, plus 2 years of churned and renewed history |
| Segments | Enterprise (≥$100K ARR, ~30 accounts, avg ~$200K) · Mid-Market ($25–100K, ~90 accounts, avg ~$60K) · SMB (<$25K, ~130 accounts, avg ~$15K) |
| Contract terms | SMB / Mid-Market 12 months; Enterprise 12, 24 or 36 months |
| CS team | Head of CS (Leadership persona) · 1 CS Manager · **7 CSMs**: 3 Enterprise high-touch (~10 accounts each), 3 Mid-Market (~30 each), 1 pooled CSM for SMB (~130 accounts, mostly automated outreach) |
| Handoff senders | 3 Account Executives (Handoff A), 2 Onboarding Specialists (Handoff B) |
| Data sources (generic labels) | CRM, product analytics, help desk, billing, call recorder |
| "As of" date | **Rolling**: first day of the current month. The numbers stay the same and the dates shift, so the site never looks stale. |

Sanity check against the research report: about $2M ARR per CSM; book sizes near the benchmarks of 22 (high-touch), 49 (mid) and 144 (pooled) accounts per CSM.

## 4. Customer journey and stage definitions

```
Contract signed ─▶ [HANDOFF A: Sales → Onboarding] ─▶ Onboarding ─▶ Go-live
   ─▶ [HANDOFF B: Onboarding → CSM] ─▶ Adopting ─▶ Mature ─▶ Renewal window ─▶ Renewed / Expanded / Churned
```

| Stage | Starts | Ends |
|---|---|---|
| Contract signed | Deal closed-won | Handoff A accepted by the Onboarding Specialist |
| Onboarding | Handoff A accepted | Go-live (first value: first workflow running in production) |
| Adopting | Handoff B accepted | 6 months after go-live |
| Mature | 6 months after go-live | 120 days before renewal |
| Renewal window | 120 days before renewal | Renewal closed (renewed, expanded, downsold or churned) |

## 5. Handoff records

Each handoff is a record with these items, a sender, a receiver, a sent time and an accepted time.

**Handoff A: Sales → Onboarding** (sender: AE; receiver: Onboarding Specialist)

| Item | Required |
|---|---|
| Business goals | Yes |
| Success criteria (measurable) | Yes |
| Key stakeholders (champion, exec sponsor, admin) | Yes |
| Promises made (features, timelines, discounts, custom terms) | Yes |
| Risks and concerns raised during the sale | Yes |
| Technical requirements and integrations | Yes |
| Competitors evaluated | No |
| Contract details (seats, term, renewal terms) | Auto-filled from the CRM |

**Handoff B: Onboarding → CSM** (sender: Onboarding Specialist; receiver: CSM)

| Item | Required |
|---|---|
| Success plan started | Yes |
| Use cases live | Yes |
| Integrations live vs. planned | Yes |
| Training completed (admins, end users) | Yes |
| Open issues and tickets | Yes |
| Status of each Handoff A promise (delivered / pending / at risk) | Yes |
| Adoption baseline (active seats at go-live) | Auto-filled from product analytics |
| Updated stakeholder map | Yes |

**Response deadlines**
- Handoff A: complete within 2 business days of close-won; accepted within 2 business days; kickoff within 10 days of close.
- Handoff B: complete within 5 business days of go-live; accepted within 2 business days.

**Handoff completeness** = required items completed ÷ required items, measured when the handoff is accepted.

**Promise tracking:** every promise recorded in Handoff A follows the account until it's marked delivered. An overdue promise lowers the health score and raises a risk signal.

## 6. Metric dictionary

| Metric | Definition | Shown on |
|---|---|---|
| NRR (trailing 12 months) | ARR today from accounts that existed 12 months ago ÷ their ARR 12 months ago. Includes expansion, downsell and churn; excludes new logos. | Overview, Renewals |
| GRR (trailing 12 months) | Same group: Σ min(ARR today, ARR 12 months ago) ÷ ARR 12 months ago. Expansion excluded. | Overview, Renewals |
| ARR at risk | ARR of active accounts with health <50 **or** a renewal forecast of At risk / Churn expected | Overview, Health |
| Logo churn | Accounts churned in the last 12 months ÷ accounts active 12 months ago | Renewals |
| Complete handoffs | % of handoffs (A and B, last 90 days) with 100% of required items at acceptance | Overview, Handoff |
| Handoff completeness by item | % of handoffs where each item was filled in | Handoff |
| Time to accept | Business days from handoff sent to accepted | Handoff |
| Time to kickoff | Days from close-won to kickoff meeting | Handoff |
| Time to value (TTV) | Days from close-won to go-live. The median is shown. | Overview, Handoff |
| On-time go-live | % of go-lives on or before the planned date | Handoff |
| Outcome by handoff quality | For complete vs. incomplete handoffs: median TTV, % of accounts At risk 90 days after go-live, and churn rate at first renewal (contracts are annual, so churn can only happen at renewal) | Handoff |
| Overdue promises | Count and ARR of accounts with a Handoff A promise past its due date | Handoff, Health |
| License utilization | Active seats in the last 30 days ÷ licensed seats | Adoption |
| Feature breadth | Key features used, out of 8 | Adoption |
| Health score | See §7 | Health and throughout |
| Risk signals answered on time | % of signals answered within their deadline | Risk signals, Overview list |
| Save rate | Of closed signals: account still active **and** health ≥60 sixty days after the signal ÷ all closed signals | Risk signals |
| Renewal forecast (risk-adjusted) | Σ renewing ARR × category weight: Committed 95%, Likely 80%, At risk 50%, Churn expected 10% | Renewals |
| On-time renewal checkpoints | % of T-120 / T-90 / T-60 / T-30 tasks done by their due date | Renewals |
| Expansion pipeline | Open expansion opportunity ARR, broken down by source (CSM-sourced, product signal, customer request) | Overview, Expansion |
| Accounts / ARR per CSM | Compared with the segment benchmarks | Manager view |

## 7. Health score v1

The score is transparent: the parts are always shown, not only the total.

| Part | Weight | Signals |
|---|---|---|
| Usage depth and trend | 30% | Active-seat trend over 4 weeks, depth of key workflows (not logins alone) |
| Stakeholder engagement | 20% | Champion and exec sponsor in place, meetings in the last 30 days, multi-threading |
| Support | 15% | Open P1/P2 tickets, ticket volume vs. baseline |
| Commercial | 15% | Late payments, seat-reduction requests, discount dependency |
| Sentiment | 10% | NPS / CSAT, call-recorder risk mentions |
| Promises kept | 10% | Handoff A promises delivered on time |

- Score bands: **Healthy ≥70 · Watch 50–69 · At risk <50**
- Accounts with a missing data source are flagged "partial data" instead of being silently scored.
- The Health tab includes a **back-test**: how often each signal was red on accounts that churned vs. accounts that renewed. This is how the weights would be adjusted each quarter.

## 8. Risk signal rules

| Signal | Trigger | Owner | Deadline | Action |
|---|---|---|---|---|
| Handoff A incomplete | Required items missing 2 business days after close | **AE** | 48h | Complete handoff |
| Handoff B incomplete | Required items missing 5 business days after go-live | **Onboarding Specialist** | 48h | Complete handoff |
| Onboarding stalled | No integration live by day 14 of onboarding (SMB, Mid-Market) or day 30 (Enterprise), or any milestone 14+ days late | Onboarding Specialist | 48h | Unblock implementation |
| Promise overdue | A Handoff A promise is past its due date | CSM + AE | 5 days | Commitment review |
| Usage drop | Active seats down >25% over 4 weeks | CSM | 48h | Adoption recovery |
| Champion or sponsor left | Contact changed jobs, emails bouncing, or key user deactivated | CSM | 24h | Multi-thread to exec |
| Seat reduction | Downgrade request, or utilization <40% | CSM | 48h | Value review |
| Support escalation | P1 ticket on an account ≥$50K ARR, or tickets at 3× baseline | CSM + Support lead | 24h | Escalation bridge |
| Late payment | Invoice >30 days overdue | CSM + Finance | 72h | Billing check-in |
| Detractor | NPS 0–6 | CSM | 72h | Detractor follow-up |
| Renewal checkpoint missed | A T-120/90/60/30 task is overdue | CSM | 48h | Complete checkpoint |

Signal status: Open → Responded → Closed (Saved / Lost / Resolved). Overdue = open past its deadline.

## 9. Renewal timeline

| Checkpoint | Tasks |
|---|---|
| T-120 | Risk review, value summary drafted, forecast category set |
| T-90 | Stakeholders confirmed; exec sponsor outreach if the account is red |
| T-60 | Pricing approved, proposal sent |
| T-30 | Contract out for signature |

## 10. Personas

| Persona | Main question | What changes in the views |
|---|---|---|
| **Leadership** (Head of CS) | Are we keeping and growing revenue, and is the handoff problem getting better? | Company-wide totals and trends; segment and region filters |
| **CSM Manager** | Which CSMs, senders and accounts need my help this week? | Team comparison table (book size, health, overdue signals, checkpoint completion); handoff quality by sender; capacity vs. benchmarks |
| **My book** (pick one CSM) | What do I need to do today? | Filtered to one CSM; Overview becomes a worklist (overdue signals, handoffs to accept, renewals due, accounts with no contact in 30+ days) |

**Leadership view rule (applies to every tab and every later phase).** The leadership view shows only what a Head of CS reviews: at most 4 headline numbers per tab, stated in ARR where possible; one or two charts, each against a trend or benchmark (Renewals has three); and at most a top-5 exception list showing who owns each item. Item breakdowns, sender tables, signal feeds, rule tables and long account lists appear only in the CS Manager and My book views. Nothing is removed from the product; it sits in the view of the person who acts on it.

| Tab | Leadership sees |
|---|---|
| Overview | 6 headline tiles; customer journey with handoff gates; top 5 at-risk accounts by ARR with action status |
| Handoff and onboarding | Complete handoffs, time to value, on-time go-live; completeness trend; complete vs incomplete handoff outcomes (two numbers) |
| Adoption | Median license utilization; ARR under 40% utilization; ARR by utilization band |
| Health | % of ARR healthy; ARR with health under 50; ARR newly under 50; health over time with a one-line score check |
| Risk signals | ARR with an overdue signal; answered on time; save rate; top 5 overdue accounts by ARR |
| Renewals | GRR, NRR, logo churn, risk-adjusted forecast; retention vs benchmark; renewals by month by forecast; churn reasons |
| Expansion | Expansion ARR, open pipeline, CSM-sourced share; ARR bridge |
| Accounts | Same for every persona (a lookup tool) |

## 11. Screens

Global row: persona switcher · Segment · Region · CSM · Period. Every number on the page reflects the same filters.

| Tab | Contents |
|---|---|
| **Overview** | 6 tiles (NRR, GRR, ARR at risk, median TTV, expansion pipeline, complete handoffs) · journey funnel with handoff gates and stuck counts · Needs attention (from risk signals, overdue first) · health distribution over time |
| **Handoff and onboarding** | Completeness by item for A and B · time to accept and time to kickoff · outcomes for complete vs. incomplete handoffs · completeness by sender · overdue promises · live onboarding projects with milestones and stall flags |
| **Adoption** | License-utilization distribution · feature-breadth adoption · lowest-adoption accounts |
| **Health** | Distribution over time · weekly movers · parts of the score · back-test of signals |
| **Risk signals** | Signal feed (signal, account, ARR, owner, deadline, action, status) · % answered on time · save rate by action · ARR covered |
| **Renewals** | Retention trend with industry-median reference lines · ARR due by month, by forecast category · checkpoint tracker · churn reasons |
| **Expansion** | ARR bridge for the last 12 months · pipeline by stage and source · accounts near their license cap |
| **Accounts** | Searchable, sortable table of every account |
| **About** | Problem, approach, metric dictionary, signal rules, data-flow diagram, build order, sources, "how to read this dashboard" |

**Account detail panel** (opens from any account name): journey timeline including both handoffs · handoff records with missing items · promises and their status · health score parts and 13-week trend · stakeholders · open signals · renewal checklist · opportunities.

**Click-through rule:** every count or tile opens the list of accounts behind it.

## 12. Scope

**v1:** report automations 1–7. A data model drawn as a diagram, transparent health score, risk signals with owners and deadlines, champion-change detection, structured handoffs (expanded to both A and B), milestone tracker, renewal timeline. Plus all lifecycle tabs and the three personas.

**v2 (later):** AI meeting briefs, value/ROI reports, call summaries, automated outreach for small accounts, support routing views, revenue-weighted product feedback, full capacity planning.

**Not built, explained instead:** live integrations and AI calls. A static site can't hold API keys safely. Briefs are filled in from data with templates and labeled as such.

## 13. Design

- Light and dark mode; works on phones (recruiters often open links on mobile).
- Status colors (green / yellow / orange / red) only mean status, and always come with a text label.
- Plain-language labels; the jargon used in the CS role is defined in the About page glossary.
- Accessible: keyboard navigation, a table view behind every chart, color never the only way to tell things apart.

## 14. Tech and deployment

- Vite + React + TypeScript + Recharts. A static site: no backend, no database, no secrets.
- Synthetic data from a seeded generator, so the numbers are stable on every visit.
- Public GitHub repository. Vercel connected to it. Work happens on a `dev` branch with private preview links; `main` is the public site and is updated only when production-ready.

## 15. Build phases and done criteria

| Phase | Done when |
|---|---|
| 0. Spec | This document is approved |
| 1. Repo + Vercel | Repository created; Vercel connected; preview link works |
| 2. Data + metrics | Summary page of totals reviewed and checked against the report's benchmarks |
| 3. Shared frame | Layout, filters, personas, account panel and shared components working |
| 4. Screens | Overview approved, then the remaining tabs in journey order |
| 5. About + README | Metric dictionary and story complete |
| 6. Checks | Numbers agree across tabs; phone, dark mode, accessibility and links all pass |
| 7. Launch | Merged to `main`; production link shared |

## 16. Decisions with defaults (change any of these here)

| Decision | Default |
|---|---|
| Owner credit | "Built by Wendy Guan" plus LinkedIn in the footer and About page, **only with explicit OK** |
| Repository visibility | Public |
| Site address | `cs-lifecycle-dashboard.vercel.app` |
| Visitor analytics | Off |
| Data source labels | Generic (CRM, help desk…); a "typical stack" note on the About page |
| Deadline | None; v1 as scoped above |

## 17. Sources to verify before citing on the About page

Use 3–5 headline figures at most, cite the original studies, and mark vendor research as such. From the research report: Benchmarkit/Aleph 2025 (median GRR 84%), SaaS Capital 2025 (NRR 101%, GRR 91%), Bain & Company Dec 2025 (~65% of CSM time automatable, self-reported), Customer Success Collective State of CS 2026 (52.1% fragmented data), OnRamp 2026 (62% lack onboarding visibility), Rocketlane 2025 (59.7% say handoff practices are the most outdated part of onboarding).

**Verified 4 Dec 2026 (used on the About page):**

| Figure | Source | Result |
|---|---|---|
| Median NRR 101%, GRR 91% (private B2B SaaS) | SaaS Capital, 2025 B2B SaaS Retention Benchmarks | Confirmed |
| About two-thirds (~65%) of CSM time on lower-value work AI could automate | Bain & Company, "Customer Success at a Crossroads", Dec 2025 (practitioner survey, n=235, self-reported) | Confirmed |
| Over half of CS professionals work with fragmented data | Customer Success Collective, State of Customer Success 2026 | Confirmed as "over half"; the exact 52.1% was not found, so the page uses the source's wording |
| 45% of teams still grapple with siloed tools and information | Rocketlane, State of Customer Onboarding 2025 (vendor survey, 950+ respondents) | Confirmed; replaces the 59.7% handoff figure, which could not be found |
| Benchmarkit/Aleph 84% GRR, OnRamp 62% | — | Not used: different samples from SaaS Capital, or not verified |

## 18. Change log

| Date | Change | Why |
|---|---|---|
| 4 Dec 2026 | "90-day churn" replaced by "% At risk 90 days after go-live" and "churn at first renewal" | Contracts are annual, so churn can't happen within 90 days |
| 4 Dec 2026 | Integration stall threshold is day 30 for Enterprise (day 14 for others) | Enterprise onboarding plans run ~90 days, so day 14 would flag almost every project |
| 4 Dec 2026 | Leadership view trimmed to the numbers and charts a Head of CS reviews; detail moved to the CS Manager view (§10) | Reviewer feedback: the leadership tabs were too dense to digest |
| 5 Dec 2026 | QA pass: tabs other than Overview load on demand; charts and cards named for screen readers; arrow keys move between tabs; the account drawer keeps focus inside and returns it on close; faint text darkened to pass WCAG AA contrast in both modes; small text buttons get a 24px tap target; SaaS Capital link points at its current address | First load drops from 230 KB to 89 KB gzipped; accessibility checks found these gaps |
