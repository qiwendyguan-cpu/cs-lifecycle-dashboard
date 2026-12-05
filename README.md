# Customer lifecycle dashboard

An internal Customer Success dashboard of the kind a startup's RevOps or CS Ops lead would build for a team of 5–10 CSMs. It follows each customer from signed contract through both handoffs (Sales → Onboarding, Onboarding → CSM), onboarding, adoption, health, renewal and expansion. It also turns churn signals into owned, time-boxed actions and measures whether those actions keep customers.

**Status:** in progress. The design and every metric definition are in [SPEC.md](SPEC.md).

All data is synthetic.

## Run locally

```bash
npm install
npm run dev
```

## Branches

- `main`: the public site, updated only when production-ready
- `dev`: work in progress, with Vercel preview links
