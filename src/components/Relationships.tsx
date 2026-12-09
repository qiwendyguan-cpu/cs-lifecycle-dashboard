// Relationships section of the account panel (RUBRIC C7): role coverage, each contact's sentiment and
// last touch, and the sentiment trend.
import type { Account } from '../data/generate.ts'
import { contactsFor, coverageOf, sentimentTrend, type Sentiment } from '../data/relationships.ts'
import { fmtRelDays } from '../format.ts'
import { Pill } from './ui.tsx'

const SENT_TONE: Record<Sentiment, 'good' | 'neutral' | 'critical' | 'warning'> = { Positive: 'good', Neutral: 'neutral', Negative: 'critical', Unknown: 'warning' }

export function Relationships({ a }: { a: Account }) {
  const contacts = contactsFor(a)
  const cov = coverageOf(a, contacts)
  const trend = sentimentTrend(a)
  const change = trend[trend.length - 1] - trend[0]
  const span = trend.length === 4 ? 'over the year' : `over ${trend.length - 1} ${trend.length === 2 ? 'quarter' : 'quarters'}`

  return (
    <div className="section">
      <h3>Relationships</h3>
      <div className="cov">
        <Pill tone={cov.singleThreaded ? 'critical' : cov.engaged < cov.target ? 'warning' : 'good'}>
          {cov.engaged} {cov.engaged === 1 ? 'contact' : 'contacts'} engaged in 90 days (target {cov.target})
        </Pill>
        <Pill tone={cov.hasSponsor ? 'good' : 'warning'}>{cov.hasSponsor ? 'Exec sponsor in place' : 'No exec sponsor'}</Pill>
        {a.championLeftDay !== null && <Pill tone="critical">Champion changed {fmtRelDays(a.championLeftDay)}</Pill>}
        {cov.gaps.includes('Champion unhappy') && <Pill tone="critical">Champion unhappy</Pill>}
      </div>

      <div className="table-wrap">
        <table className="data compact">
          <thead>
            <tr><th>Contact</th><th>Role</th><th>Sentiment</th><th>Last direct touch</th></tr>
          </thead>
          <tbody>
            {contacts.map((c) => (
              <tr key={c.role + c.name}>
                <td>
                  <div className="acct-name">{c.name}</div>
                  <div className="acct-sub">{c.title}</div>
                </td>
                <td className="small">{c.role}</td>
                <td><Pill tone={SENT_TONE[c.sentiment]} dot={false}>{c.sentiment}</Pill></td>
                <td className="small">{c.lastTouchDays === null ? <span className="muted">None in 180 days</span> : c.lastTouchDays === 0 ? 'Today' : `${c.lastTouchDays} days ago`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="small muted" style={{ marginTop: 8 }}>
        {trend.length === 1 ? <>Sentiment score: {trend[0]} (first quarter as a customer)</> : <>Sentiment score by quarter: {trend.join(' → ')}
        {Math.abs(change) >= 5 ? <> ({change < 0 ? <span className="danger-text">down {-change}</span> : `up ${change}`} {span})</> : ' (steady)'}</>}
      </p>
    </div>
  )
}
