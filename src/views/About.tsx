// About (SPEC §11): the story in under a minute up top; the full reference (metrics, score,
// signal rules, glossary) folded away below for anyone who wants to check a number.
import { ACCOUNTS, AS_OF, CSMS, HALF_LIFE_DAYS, HEALTH_PART_LABELS, HEALTH_WEIGHTS, ONBOARDING_SHIFT, SEGMENT_WEIGHTS, SIGNAL_RULES, type HealthParts } from '../data/generate.ts'
import * as M from '../data/metrics.ts'
import { useAppState, type TabId } from '../state.tsx'
import { fmtMoney } from '../format.ts'
import { SOURCES as DATA_SOURCES, fmtAgo, isLate } from '../data/sources.ts'
import type { ReactNode } from 'react'
import { Card, SimpleTable } from '../components/ui.tsx'

const STATS = [
  {
    value: '101% / 91%',
    text: 'Median net and gross revenue retention for private B2B SaaS. The Retention tab compares against these.',
    source: 'SaaS Capital, 2025 B2B SaaS Retention Benchmarks',
    kind: 'Benchmark survey',
    url: 'https://www.saas-capital.com/blog-posts/what-is-a-good-retention-rate-for-a-private-saas-company/',
  },
  {
    value: '~2/3',
    text: 'of a CSM’s time goes to lower-value work that could be automated.',
    source: 'Bain & Company, “Customer Success at a Crossroads”, Dec 2025',
    kind: 'Practitioner survey, n=235, self-reported',
    url: 'https://www.bain.com/insights/customer-success-at-a-crossroads-evolve-with-ai-or-fade-away/',
  },
  {
    value: 'Over half',
    text: 'of customer success professionals work with fragmented data.',
    source: 'Customer Success Collective, State of Customer Success 2026',
    kind: 'Community survey',
    url: 'https://www.customersuccesscollective.com/state-of-customer-success/',
  },
  {
    value: '45%',
    text: 'of onboarding teams still grapple with siloed tools and information.',
    source: 'Rocketlane, State of Customer Onboarding 2025',
    kind: 'Vendor survey, 950+ respondents',
    url: 'https://rocketlane.com/resources/state-of-customer-onboarding-2025',
  },
]

const SOURCES = DATA_SOURCES.map((s) => s.name) // the same six as the freshness table
const ENGINE = ['Handoff record (AE → CSM)', 'Health score', 'Risk signals with owners']
const OUTPUTS = ['CS manager view', 'My book (each CSM)']

const BUILD: { n: number; name: string; what: string; tab: TabId }[] = [
  { n: 1, name: 'Unified data model', what: 'One record per account from six sources', tab: 'accounts' },
  { n: 2, name: 'Transparent health score', what: 'Six weighted parts, always shown, back-tested', tab: 'health' },
  { n: 3, name: 'Risk signals with owners and deadlines', what: '11 rules, each with an owner, deadline and action', tab: 'signals' },
  { n: 4, name: 'Champion-change detection', what: 'Champion or sponsor left raises a 24-hour signal', tab: 'signals' },
  { n: 5, name: 'Structured handoffs', what: 'Required items for the AE → CSM handoff, measured against outcomes', tab: 'handoff' },
  { n: 6, name: 'Onboarding milestone tracker', what: 'Milestones, stall rules and on-time go-live', tab: 'handoff' },
  { n: 7, name: 'Renewal timeline', what: 'T-120, T-90, T-60 and T-30 checkpoints with a risk-adjusted forecast', tab: 'renewals' },
]

const METRICS: [string, string][] = [
  ['NRR (trailing 12 months)', 'ARR today from accounts that existed 12 months ago ÷ their ARR then. Includes expansion, downsell and churn; excludes new logos.'],
  ['GRR (trailing 12 months)', 'Same accounts: Σ min(ARR today, ARR 12 months ago) ÷ ARR 12 months ago. Expansion is excluded, so GRR can never exceed 100%.'],
  ['ARR at risk', 'ARR of active accounts with a health score under 50. The renewal forecast is separate (see Renewal forecast).'],
  ['Logo churn', 'Accounts that were customers 12 months ago and have since left ÷ accounts active 12 months ago.'],
  ['Complete handoffs', 'Share of handoffs (AE → CSM) accepted by the CSM in the selected period with every required item filled.'],
  ['Draft review time', 'Days from the handoff draft being ready (at signature) to the CSM reviewing it. Target: 2 business days.'],
  ['Time to kickoff', 'Days from contract signature to the kickoff meeting. Onboarding shows the median of kickoffs held in the period; target 10 days.'],
  ['Handoff draft gaps', 'Share of handoff drafts (by AE, sent in the period) with at least one section marked Not found: nothing on calls, in CRM notes or in email.'],
  ['Assignment balance', 'Active accounts per CSM. A new account goes to the CSM with the smallest book in its segment; expansions stay with the current CSM.'],
  ['Action plans on track', 'Of onboarding accounts that held kickoff: share with no customer task overdue and go-live not trending late.'],
  ['Late (new accounts)', 'A step past its target: draft review 2 business days, internal handoff 5 days, customer introduction 5 days, kickoff 10 days from signature; or a customer task in the action plan overdue.'],
  ['Time to value (TTV)', 'Days from contract signature to go-live (first workflow running in production). The median is shown.'],
  ['On-time go-live', 'Share of go-lives on or before the planned date.'],
  ['Poor health 90 days after go-live', 'Share of accounts with health under 50 (Poor) ninety days after go-live. The early read on handoff quality, since contracts are annual.'],
  ['License utilization', 'Seats active in the last 30 days ÷ seats purchased.'],
  ['Answered on time', 'Share of risk signals answered within their deadline.'],
  ['Save rate', 'Closed save actions where the account was still active and healthy 60 days later ÷ all closed save actions.'],
  ['Risk-adjusted renewals', 'ARR renewing in the next 120 days × forecast weight: Will renew 95%, At risk 50%, Will churn 10%.'],
  ['Renewal forecast', 'The CSM’s call on each renewal within 180 days: Will renew, At risk or Will churn, with a reason when it is At risk or Will churn (champion left, low usage or value, budget cut, competitor, pricing, re-org or M&A). Set in the account panel. The Retention tab flags renewals where the health score and the call disagree.'],
  ['Expansion pipeline', 'Open expansion opportunities on active accounts, by stage and by who found them.'],
]

const PART_SIGNALS: Record<keyof HealthParts, string> = {
  usage: 'Active-seat trend over 4 weeks and depth of key workflows, not logins alone',
  stakeholders: 'Champion and exec sponsor in place, recent meetings, more than one contact engaged',
  support: 'Open P1 and P2 tickets, ticket volume against the account’s baseline',
  commercial: 'Late payments, seat-reduction requests',
  sentiment: 'NPS and CSAT, risk mentions on recorded calls',
  promises: 'Promises made during the sale delivered on time',
}

const TRIGGERS: Record<string, string> = {
  'Handoff incomplete': 'Required items missing 2 business days after signature',
  'Onboarding stalled': 'No integration live by day 14 (day 30 for Enterprise), or a milestone 14+ days late',
  'Promise overdue': 'A promise made during the sale is past its due date',
  'Usage drop': 'Active seats down more than 25% over 4 weeks',
  'Champion or sponsor left': 'Contact changed jobs, emails bouncing, or key user deactivated',
  'Seat reduction': 'Downgrade request, or utilization under 40%',
  'Support escalation': 'P1 ticket on an account of $50K+ ARR, or tickets at 3× baseline',
  'Late payment': 'Invoice more than 30 days overdue',
  Detractor: 'NPS response of 0–6',
  'Renewal checkpoint missed': 'A T-120, T-90, T-60 or T-30 task is overdue',
}

const GLOSSARY: [string, string][] = [
  ['ARR', 'Annual recurring revenue: what a customer pays per year.'],
  ['Handoff', 'One handoff, AE → CSM, at contract signature. The CSM then runs onboarding and the rest of the post-sale journey.'],
  ['Handoff draft', 'The implementation-plan template, filled in automatically at signature from Gong calls, CRM notes and email. Each fact shows its source; gaps say Not found; each section has a confidence label. The CSM reviews it.'],
  ['Mutual action plan', 'The customer’s tasks for onboarding, grouped into milestones at 2 weeks, 1 month and 3 months after kickoff. Each task has a customer owner, a due date and a status.'],
  ['Expansion deal', 'A new service sold to an existing customer. It skips the internal handoff and introduction (same customer, same CSM) and goes straight to a kickoff for that service.'],
  ['Solutions engineer (SE)', 'The technical seller on the deal, next to the AE. Joins the internal handoff.'],
  ['Go-live', 'The customer’s first workflow running in production: the point of first value.'],
  ['Champion', 'The day-to-day advocate at the customer. An exec sponsor is the senior budget owner.'],
  ['Multi-threading', 'Building relationships with several people at an account, so one departure doesn’t put it at risk.'],
  ['Coverage model', 'High-touch (about 10 Enterprise accounts per CSM), mid-touch (about 30) or pooled (one CSM and automated outreach for 100+ small accounts).'],
  ['Health band', 'Healthy 70+, Watch 50–69, Poor under 50. An account is "at risk" when its health is Poor (under 50). The renewal forecast is separate.'],
  ['T-120 … T-30', 'Renewal checkpoints, counted in days before the renewal date.'],
  ['Detractor', 'A customer who answered 0–6 on the 0–10 NPS question.'],
]

export function AboutView() {
  const { setTab } = useAppState()
  const active = M.activeAccounts(ACCOUNTS)
  const asOf = AS_OF.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })

  return (
    <div className="stack about">
      <Card title="Why this exists">
        <p className="lead">
          At a startup with 5–10 CSMs, the team usually finds out too late which customers are slipping. Customer data is split across the CRM, product usage, support
          tickets and billing. The handoff from the AE to the CSM at signature is manual, so goals, promises and risks get lost on the
          way. CSMs spend their week on admin instead of protecting accounts, and leadership can’t see which accounts are at risk, why, or whether anyone is acting.
        </p>
        <p className="lead">
          This is the internal tool a RevOps or CS Ops lead would build to fix that: one view of every customer from signed contract to renewal, with the AE → CSM handoff measured
          and every risk turned into an owned, time-boxed action.
        </p>
      </Card>

      <section aria-labelledby="why-stats">
        <h2 id="why-stats" className="section-title">The problem in numbers</h2>
        <div className="stat-grid">
          {STATS.map((s) => (
            <div className="card stat-card" key={s.source}>
              <div className="tile-value num">{s.value}</div>
              <p>{s.text}</p>
              <div className="small muted">
                <a href={s.url} target="_blank" rel="noreferrer">{s.source}</a> · {s.kind}
              </div>
            </div>
          ))}
        </div>
      </section>

      <Card title="How to read it in a minute">
        <ul className="plain">
          <li><strong>Pick a view at the top right.</strong> CS manager is the Head of CS reviewing every CSM’s book: Overview opens with six headline numbers (active ARR, NRR, GRR, ARR at risk, time to value, pipeline) and every other page with at most four, then who needs help, then the detail. My book is one CSM’s to-do list.</li>
          <li><strong>Three tabs.</strong> Overview; Onboarding (who is waiting on a handoff, stuck projects, promises owed); and Accounts, whose sub-tabs follow the account: All accounts, Health &amp; risk (health score or risk signals), Adoption (seat-based or usage-based), Retention, Expansion, Feedback and Billing. Find an account opens any account from anywhere; Back steps through tabs and panels.</li>
          <li><strong>It is the CSM’s home base and meant to be edited.</strong> In an account, fields marked ✎ change in place and write back to the named Salesforce field; “Prepare QBR” builds the review brief; checklists and playbook steps tick off. In this demo, edits are saved in your browser only.</li>
          <li><strong>Every number opens the accounts behind it</strong>, every chart has a Table button, and any account name opens its full record.</li>
          <li><strong>Filters apply to everything.</strong> Period sets the comparison window for the headline numbers.</li>
          <li><strong>Green, yellow, orange and red only mean status</strong>, and always come with a label.</li>
        </ul>
      </Card>

      <Card title="How it works" sub="Six sources feed one record per account. Three engines turn that record into the views each role acts on.">
        <div className="flow" role="img" aria-label={`Data flow: ${SOURCES.join(', ')} feed one account record, which drives ${ENGINE.join(', ')}, which feed the ${OUTPUTS.join(', ')}.`}>
          <FlowCol title="Sources" items={SOURCES} />
          <FlowArrow />
          <FlowCol title="Joined" items={['One account record']} accent />
          <FlowArrow />
          <FlowCol title="Engines" items={ENGINE} />
          <FlowArrow />
          <FlowCol title="Views" items={OUTPUTS} />
        </div>
        <div className="grid grid-2" style={{ marginTop: 16 }}>
          <Idea title="Handoffs are checkpoints, not emails">
            The AE → CSM handoff is a form with required items, a sender and an acceptance time. Completeness is measured, and tied to whether the customer is at risk 90 days after go-live.
          </Idea>
          <Idea title="Every signal has an owner and a deadline">
            Eleven rules raise signals. Each names who acts, how fast, and which action to run, so “someone should look at this” becomes a task that can be overdue.
          </Idea>
          <Idea title="The health score shows its working">
            Six weighted parts are always visible, accounts with missing data are flagged, and a back-test checks that the score was red before customers left.
          </Idea>
          <Idea title="Success is retention, not hours saved">
            The proof is fewer accounts at risk after go-live, a higher save rate and better GRR, not how much admin was automated.
          </Idea>
        </div>
      </Card>

      <Card title="What was built" sub="Version 1 covers seven automations. The rest are scoped for version 2.">
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr><th className="right">#</th><th>Automation</th><th>What it does</th><th>Where to see it</th></tr>
            </thead>
            <tbody>
              {BUILD.map((b) => (
                <tr key={b.n}>
                  <td className="right num">{b.n}</td>
                  <td>{b.name}</td>
                  <td className="small">{b.what}</td>
                  <td><button className="link-btn" onClick={() => setTab(b.tab)}>{TAB_NAME[b.tab]}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="small muted" style={{ marginTop: 10 }}>
          Built since the first version: revenue-weighted feature requests (Feedback), billing and collections, QBR prep, inline edits and usage-based adoption. Version 2: AI meeting briefs, value and ROI reports, call summaries, support routing and capacity planning. Live integrations and AI calls aren’t built: a static site can’t hold API keys safely.
        </p>
      </Card>

      <section aria-labelledby="reference">
        <h2 id="reference" className="section-title">Reference</h2>
        <div className="stack">
          <Ref title="Metric definitions">
            <SimpleTable head={['Metric', 'Definition']} rows={METRICS} />
          </Ref>
          <Ref title="Health score">
            <SimpleTable
              head={['Part', 'Enterprise', 'Mid-Market', 'SMB', 'Based on']}
              rows={(Object.keys(HEALTH_WEIGHTS) as (keyof HealthParts)[]).map((k) => [HEALTH_PART_LABELS[k], ...(['Enterprise', 'Mid-Market', 'SMB'] as const).map((s) => `${Math.round(SEGMENT_WEIGHTS[s][k] * 100)}%`), PART_SIGNALS[k]])}
            />
            <p className="small muted" style={{ marginTop: 8 }}>
              Weights differ by segment: Enterprise renewals turn on people, so stakeholders weigh more; pooled SMB accounts have little contact, so usage weighs more. Before go-live, {Math.round(ONBOARDING_SHIFT * 100)} points move from usage to promises kept. Older events fade: a champion who left {HALF_LIFE_DAYS} days ago counts half as much as one who left this week.
            </p>
            <p className="small muted" style={{ marginTop: 8 }}>Bands: Healthy 70+, Watch 50–69, Poor under 50. An account is "at risk" when its health is Poor (under 50). The renewal forecast is separate. Weights would be revisited each quarter using the back-test on the Health tab.</p>
          </Ref>
          <Ref title="Risk signal rules">
            <SimpleTable head={['Signal', 'Raised when', 'Owner', 'Answer within', 'Action']} rows={SIGNAL_RULES.map((r) => [r.type, TRIGGERS[r.type], r.owner, `${r.hours} hours`, r.action])} />
          </Ref>
          <Ref title="Glossary">
            <SimpleTable head={['Term', 'Meaning']} rows={GLOSSARY} />
          </Ref>
          <Ref title="Data freshness by source">
            <SimpleTable
              head={['Source', 'Typical tool', 'Last sync', 'Expected every', 'Status', 'Feeds']}
              rows={DATA_SOURCES.map((s) => [s.name, s.system, fmtAgo(s.lastSyncHours), `${s.expectedHours} hours`, isLate(s) ? 'Late' : 'On time', s.feeds])}
            />
            <p className="small muted" style={{ marginTop: 8 }}>Times count back from the as-of date and are simulated. A late source would flag every view it feeds.</p>
          </Ref>
          <Ref title="About the data">
            <p>
              Every number is synthetic: a fictional B2B SaaS company with {active.length} active customers, {fmtMoney(M.totalArr(active))} ARR, {CSMS.length} CSMs and two years of
              history. The data comes from a fixed seed, so it is the same on every visit. Dates roll forward: the dashboard is always “as of” the first of the current month
              ({asOf}).
            </p>
            <p>
              Source names are generic. A typical startup stack would be Salesforce or HubSpot (CRM), Pendo or Amplitude (product analytics), Zendesk (help desk), Stripe or
              Chargebee (billing) and Gong (call recorder).
            </p>
          </Ref>
        </div>
      </section>
    </div>
  )
}

const TAB_NAME: Partial<Record<TabId, string>> = {
  accounts: 'Accounts',
  health: 'Accounts › Health & risk',
  signals: 'Accounts › Health & risk › Risk signals',
  handoff: 'Onboarding',
  renewals: 'Accounts › Retention',
}

function FlowCol({ title, items, accent }: { title: string; items: string[]; accent?: boolean }) {
  return (
    <div className="flow-col">
      <div className="flow-title">{title}</div>
      {items.map((i) => (
        <div key={i} className={`flow-box${accent ? ' accent' : ''}`}>{i}</div>
      ))}
    </div>
  )
}
const FlowArrow = () => <div className="flow-arrow" aria-hidden="true">→</div>

function Idea({ title, children }: { title: string; children: string }) {
  return (
    <div className="idea">
      <h3>{title}</h3>
      <p>{children}</p>
    </div>
  )
}

function Ref({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="card ref">
      <summary>{title}</summary>
      <div style={{ marginTop: 12 }}>{children}</div>
    </details>
  )
}
