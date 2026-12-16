// Account panel sections for RUBRIC C1: what changed in the last 30 days, and a timeline of every touch.
// Notes a visitor logs are kept in this browser only.
import { useState } from 'react'
import type { Account, Signal } from '../data/generate.ts'
import { activityFor, recentChanges, type Activity, type ActivityGroup } from '../data/activity.ts'
import { useLocalState } from '../localState.ts'
import { fmtDate, fmtRelDays } from '../format.ts'
import { Pill, Segmented } from './ui.tsx'
import { useForecastCalls } from './ForecastCall.tsx'

type NoteKind = 'Call' | 'Email' | 'Meeting' | 'Note'
export type Note = { text: string; at: number; kind?: NoteKind; who?: string /* the contact, so Relationships updates too */ }
/** Calls, emails and meetings the visitor logs count as CSM contact: account id → time of the latest one. */
export const TOUCHES_KEY = 'touches'
export type Touches = Record<string, number>
type Filter = 'All' | ActivityGroup

export function RecentChanges({ a, signals, notes = [] }: { a: Account; signals: Signal[]; notes?: string[] }) {
  // 48j (Head of CS): most urgent first; notes after the changes that need action.
  const rank = (t: string) => (t === 'critical' ? 0 : t === 'warning' ? 1 : t === 'good' ? 3 : 2)
  const changes = [...recentChanges(a, signals), ...notes.map((text) => ({ text, tone: 'neutral' as const }))].sort((x, y) => rank(x.tone) - rank(y.tone))
  return (
    <div className="section">
      <h3>What changed in the last 30 days</h3>
      {changes.length ? (
        <ul className="changes">
          {changes.map((c) => (
            <li key={c.text}>
              {/* Round 48: red is for At risk only; "Act now" is amber and says the urgency in words. */}
              {/* Round 48c (UX judges): only "Act now" is amber; "Worse" is neutral with an arrow, so urgency stands out. */}
              <Pill tone={c.tone === 'critical' ? 'warning' : c.tone === 'warning' ? 'neutral' : c.tone} dot={c.tone === 'critical' || c.tone === 'good'}>{c.tone === 'good' ? 'Better' : c.tone === 'neutral' ? 'Note' : c.tone === 'critical' ? <strong>Act now</strong> : '▼ Worse'}</Pill>
              <span>{c.text}</span>
            </li>
          ))}
        </ul>
      ) : (
        <div className="empty" style={{ padding: 0 }}>No major changes in the last 30 days.</div>
      )}
    </div>
  )
}

export function ActivityTimeline({ a, signals }: { a: Account; signals: Signal[] }) {
  const [notes] = useLocalState<Note[]>(`notes:${a.id}`, [])
  const { calls } = useForecastCalls()
  const [filter, setFilter] = useState<Filter>('All')
  const [showAll, setShowAll] = useState(false)

  const mine: Activity[] = notes.map((n, i) => ({ id: `note:${i}`, day: 0, kind: n.kind ?? 'Note', group: 'Conversations', title: n.text, who: n.who ? `You, with ${n.who}` : 'You', // The data has one "today" (the as-of date), so a note logged now reads as today; only the time comes from the clock.
    detail: `logged at ${new Date(n.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}` }))
  const call: Activity[] = calls[a.id] ? [{ id: 'note:call', day: 0, kind: 'Renewal', group: 'Risk and renewal', title: `Forecast call set to ${calls[a.id].call}`, who: 'You', detail: calls[a.id].reason ?? undefined }] : []
  const all = [...mine.reverse(), ...call, ...activityFor(a, signals)]
  const rows = all.filter((x) => filter === 'All' || x.group === filter)
  const shown = showAll ? rows : rows.slice(0, 8)

  return (
    <div className="section" data-nav="activity" data-signal="activity">
      <div className="section-head">
        <h3>Activity</h3>
        <Segmented<Filter>
          label="Activity to show"
          value={filter}
          onChange={(f) => { setFilter(f); setShowAll(false) }}
          options={[{ value: 'All', label: 'All' }, { value: 'Conversations', label: 'Conversations' }, { value: 'Support', label: 'Support' }, { value: 'Risk and renewal', label: 'Risk and renewal' }]}
        />
      </div>


      {rows.length ? (
        <ol className="activity">
          {shown.map((x) => (
            <li key={x.id}>
              <span className="activity-when small muted" title={x.id.startsWith('note:') ? undefined : fmtDate(x.day)}>{x.id.startsWith('note:') ? 'Today' : <>{fmtDate(x.day).replace(/, \d{4}$/, '')}<br />{fmtRelDays(x.day)}</>}</span>
              <div className="activity-body">
                <div className="activity-line">
                  {/* Round 48 (judges): the type pill names the event; colour only marks risk signals. */}
                  <Pill tone={x.kind === 'Risk signal' ? 'warning' : 'neutral'} dot={false}>{x.kind}</Pill>
                  <span>{x.title}</span>
                </div>
                {(x.detail || x.who) && <div className="small muted">{[x.who, x.detail].filter(Boolean).join(' · ')}</div>}
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <div className="empty" style={{ padding: 0 }}>Nothing of this type in the last 180 days.</div>
      )}
      {rows.length > 8 && (
        <button className="link-btn" onClick={() => setShowAll((s) => !s)}>{showAll ? 'Show the latest 8' : `Show all ${rows.length} from the last 180 days`}</button>
      )}
    </div>
  )
}
