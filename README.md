# Customer lifecycle dashboard

**Live site:** https://cs-lifecycle-dashboard.vercel.app

An internal Customer Success tool of the kind a startup's RevOps or CS Ops lead would build for a team of 5–10 CSMs. It follows every customer from signed contract to renewal and expansion, measures both handoffs, and turns risk into owned, time-boxed actions.

All data is synthetic.

## The problem

At a startup with 5–10 CSMs, the team usually finds out too late which customers are slipping.

- **Handoffs lose information.** There are two: Sales → Onboarding at signature, and Onboarding → CSM at go-live. Both are manual, so goals, promises, stakeholders and risks get lost.
- **Data is scattered** across the CRM, product usage, support tickets and billing.
- **CSMs are buried in admin** instead of protecting accounts.
- **Leadership can't see** which accounts are at risk, why, or whether anyone is acting.

## What the dashboard does

| Idea | How it shows up |
|---|---|
| One record per account | Five sources (CRM, product analytics, help desk, billing, call recorder) joined into a single account view |
| Handoffs are checkpoints | Required items, a sender and an acceptance time for both handoffs; completeness is tied to whether the account is at risk 90 days after go-live |
| Every risk has an owner | 11 signal rules, each with an owner, a response deadline and an action; on-time rate and save rate are tracked |
| The health score shows its working | Six weighted parts always visible, partial data flagged, and a back-test against real renewals |
| Success is retention | GRR, NRR, at-risk rate after go-live and save rate, not hours saved |

## Three views of the same data

- **Leadership:** only the numbers a Head of CS reviews: retention, ARR at risk, forecast, time to value, expansion, plus the five largest exceptions with their owners.
- **CS manager:** the team's book sizes against benchmarks, handoff quality by sender, signal feeds and every breakdown.
- **My book:** one CSM's to-do list: overdue signals, handoffs to accept, renewal checkpoints, accounts with no recent contact.

## Tabs

Overview · Handoff and onboarding · Adoption · Health · Risk signals · Renewals · Expansion · Accounts · About

Every number opens the accounts behind it, every chart has a table view, and any account opens its full record (journey, handoffs, promises, health parts, stakeholders, signals, renewal checkpoints, opportunities).

## Scope

**Version 1 (built):** unified data model, transparent health score, risk signals with owners and deadlines, champion-change detection, structured handoffs (A and B), onboarding milestone tracker, renewal timeline.

**Version 2 (scoped):** AI meeting briefs, value and ROI reports, call summaries, automated outreach for small accounts, support routing, revenue-weighted product feedback, capacity planning.

Live integrations and AI calls are not built: a static site can't hold API keys safely.

## How it's built

- Vite, React, TypeScript and Recharts. A static site with no backend, database or secrets.
- Synthetic data from a seeded generator (`src/data/generate.ts`): a fictional B2B SaaS company with 262 active customers, about $14.3M ARR and 7 CSMs. The numbers are the same on every visit; the "as of" date is always the first of the current month.
- One function per metric (`src/data/metrics.ts`), so every tab computes a number the same way.
- Light and dark mode, works on phones, keyboard accessible, and color never the only way to tell things apart.

Every metric definition, signal rule and design decision is in [SPEC.md](SPEC.md).

## Sources cited on the About tab

- SaaS Capital, [2025 B2B SaaS Retention Benchmarks](https://www.saas-capital.com/blog-posts/what-is-a-good-retention-rate-for-a-private-saas-company/): median NRR 101%, GRR 91%
- Bain & Company, [Customer Success at a Crossroads](https://www.bain.com/insights/customer-success-at-a-crossroads-evolve-with-ai-or-fade-away/) (Dec 2025): about two-thirds of CSM time on work that could be automated (practitioner survey, self-reported)
- Customer Success Collective, [State of Customer Success 2026](https://www.customersuccesscollective.com/state-of-customer-success/): over half of CS professionals work with fragmented data
- Rocketlane, [State of Customer Onboarding 2025](https://rocketlane.com/resources/state-of-customer-onboarding-2025): 45% of teams still grapple with siloed tools and information (vendor survey)

## Run locally

```bash
npm install
npm run dev
```

## Branches

- `main`: the public site
- `dev`: work in progress, with Vercel preview links
