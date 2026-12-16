// Before a call (round 75, both CSMs: "the facts are there, but I can't assemble them while saying hello"): who, what was last
// said, what we owe, what changed, and three questions. Everything comes from the account's own record.
import { useState } from 'react'
import { activityFor, recentChanges } from '../data/activity.ts'
import type { Account } from '../data/generate.ts'
import { contactsFor } from '../data/relationships.ts'
import { REQUESTS, requestsFor } from '../data/requests.ts'
import { responsesFor } from '../data/voc.ts'
import { fmtDate, fmtRelDays } from '../format.ts'
import { useLocalState } from '../localState.ts'
import { usePlayedSignals } from './Playbook.tsx'
import { openSteps, usePlans, type LogNote } from './plan.ts'

export function CallBrief({ a }: { a: Account }) {
  const signals = usePlayedSignals().filter((s) => s.accountId === a.id)
  const [notes] = useLocalState<LogNote[]>(`notes:${a.id}`, [])
  const plan = usePlans()(a.id)
  const people = contactsFor(a)
  const [who, setWho] = useState(a.champion)
  const c = people.find((x) => x.name === who) ?? people[0]
  const mine = [...notes].reverse().find((n) => n.kind && n.kind !== 'Note' && (!n.who || n.who === who))
  const past = activityFor(a, signals).find((x) => x.group === 'Conversations' && x.day <= 0)
  const said = responsesFor(a).filter((r) => r.who === who).at(-1)
  const owed = a.promises.filter((p) => p.status === 'Overdue')
  const changed = recentChanges(a, signals).filter((x) => x.tone !== 'good').slice(0, 2)
  const blocker = requestsFor(a).filter((x) => x.blocker).map((x) => REQUESTS.find((d) => d.id === x.requestId)!).find((d) => !d.status.startsWith('Shipped'))
  const isNew = a.championLeftDay !== null && who === a.champion
  const ask = [
    isNew ? 'What do you need from us in your first months?' : said && said.score <= 6 ? 'What would have made that a better answer?' : 'What has changed on your side since we last spoke?',
    a.renewalDay !== null && a.renewalDay <= 180 ? 'Who else decides on the renewal, and what will they look at?' : 'What result do you have to show by the end of next quarter?',
    blocker ? `How much does “${blocker.title}” matter to your decision?` : owed.length ? `Do you still need this: ${owed[0].text}?` : a.activeSeats < a.seats * 0.6 ? 'Which teams are not using it, and why?' : 'What is one thing we should do more of?',
  ]
  const row = (t: string, body: React.ReactNode) => <section><h3 className="flow-title">{t}</h3>{body}</section>
  return (
    <div className="stack">
      <label className="small muted draft-to">Speaking with <select className="select select-sm" value={who} onChange={(e) => setWho(e.target.value)}>{people.map((p) => <option key={p.name}>{p.name}</option>)}</select></label>
      {row('Who', <div>{c?.name}, {c?.title} ({c?.role.toLowerCase()}){isNew ? `. New in the role: the last champion left ${fmtRelDays(a.championLeftDay!)}` : ''}. {c?.sentiment === 'Unknown' ? 'No read on how they feel yet' : `${c?.sentiment} about us`}; {c?.lastTouchDays == null ? 'no direct contact in 180 days' : `last contact ${fmtRelDays(-c.lastTouchDays)}`}.</div>)}
      {row('Last said', <>
        {mine ? <div>Today, {mine.kind!.toLowerCase()}: {mine.text}</div> : past ? <div>{fmtDate(past.day)}{past.who ? `, ${past.who}` : ''}: {past.title}</div> : <div className="muted">No conversation on record.</div>}
        {said && <div>In the survey on {fmtDate(said.day)} ({said.score} of 10): “{said.comment}”</div>}
      </>)}
      {row('What we owe', owed.length || openSteps(plan).length ? <ul className="day-rows">{owed.map((p) => <li key={p.text}>Promised at the sale, late: {p.text}</li>)}{openSteps(plan).filter((s) => !s.ask).slice(0, 2).map((s) => <li key={s.id}>{s.text} ({s.owner})</li>)}</ul> : <div className="muted">Nothing is owed.</div>)}
      {row('What changed', changed.length ? <ul className="day-rows">{changed.map((x) => <li key={x.text}>{x.text}</li>)}</ul> : <div className="muted">Nothing worrying in the last 30 days.</div>)}
      {row('Ask', <ol style={{ margin: 0, paddingLeft: 20 }}>{ask.map((q) => <li key={q}>{q}</li>)}</ol>)}
    </div>
  )
}
