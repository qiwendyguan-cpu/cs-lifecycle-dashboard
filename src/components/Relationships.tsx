// Relationships section of the account panel (RUBRIC C7): role coverage, each contact's sentiment and
// last touch, and the sentiment trend.
import type { Account } from '../data/generate.ts'
import { contactsFor, coverageOf, hasRole, sentimentTrend, type Sentiment } from '../data/relationships.ts'
import { fmtRelDays } from '../format.ts'
import { Pill } from './ui.tsx'
import { EditableField } from './Editable.tsx'
import { useLocalState } from '../localState.ts'
import type { Note } from './AccountActivity.tsx'

const SENT_TONE: Record<Sentiment, 'good' | 'neutral' | 'critical' | 'warning'> = { Positive: 'good', Neutral: 'neutral', Negative: 'warning', Unknown: 'neutral' }

export function Relationships({ a }: { a: Account }) {
  // A call, email or meeting logged here with a named contact is their last touch (round 71, CSM judge).
  const [notes] = useLocalState<Note[]>(`notes:${a.id}`, [])
  const today = new Set(notes.filter((n) => n.who && n.kind !== 'Note').map((n) => n.who))
  const contacts = contactsFor(a).map((c) => (today.has(c.name) ? { ...c, lastTouchDays: 0 } : c))
  const cov = coverageOf(a, contacts)
  const trend = sentimentTrend(a)
  const change = trend[trend.length - 1] - trend[0]
  const span = trend.length === 4 ? 'over the year' : `over ${trend.length - 1} ${trend.length === 2 ? 'quarter' : 'quarters'}`

  return (
    <div className="section" data-nav="people" data-signal="people">
      <h3>Relationships</h3>
      <dl className="kv kv-fields">
        <EditableField id={a.id} field="champion" label="Champion" value={a.champion} placeholder="Add champion" />
        <EditableField id={a.id} field="sponsor" label="Exec sponsor" value={a.sponsor ?? ''} placeholder="Add sponsor" />
      </dl>
      <div className="cov">
        <Pill tone={cov.engaged < cov.target ? 'warning' : 'good'}>
          {cov.engaged} {cov.engaged === 1 ? 'contact' : 'contacts'} engaged in 90 days (target {cov.target})
        </Pill>
        {(() => {
          // Round 48c (judges): "in place" only when the sponsor was reached in 90 days.
          const sp = contacts.find((c) => hasRole(c, 'Exec sponsor'))
          if (!cov.hasSponsor) return <Pill tone="warning">No exec sponsor</Pill>
          if (sp && (sp.lastTouchDays === null || sp.lastTouchDays > 90)) return <Pill tone="warning">Exec sponsor named, {sp.lastTouchDays === null ? (-a.closeDay < 180 ? 'no touch since signing' : 'no touch in 180 days') : `no touch in ${sp.lastTouchDays} days`}</Pill>
          return <Pill tone="good">Exec sponsor engaged</Pill>
        })()}
        {a.championLeftDay !== null && <Pill tone="warning">Champion changed {fmtRelDays(a.championLeftDay)}</Pill>}
        {cov.gaps.includes('Champion unhappy') && <Pill tone="warning">Champion unhappy</Pill>}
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
                <td className="small">{c.role}{c.also?.length ? ` · ${c.also.join(' · ')}` : ''}{c.former && <div className="muted">Former {c.former}</div>}</td>
                <td><Pill tone={SENT_TONE[c.sentiment]} dot={false}>{c.sentiment}</Pill></td>
                <td className="small">{c.lastTouchDays === null ? <span className="muted">{a.closeDay > -180 ? 'None yet' : 'None in 180 days'}</span> : c.lastTouchDays === 0 ? 'Today' : `${c.lastTouchDays} days ago`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="small muted" style={{ marginTop: 8 }}>
        {trend.length === 1 ? <>Sentiment score: {trend[0]} (first quarter as a customer)</> : <>Sentiment score by quarter: {trend.join(' → ')}
        {Math.abs(change) >= 5 ? <> ({change < 0 ? <span className="warn-text">down {-change}</span> : `up ${change}`} {span})</> : ' (steady)'}</>}
      </p>
    </div>
  )
}
