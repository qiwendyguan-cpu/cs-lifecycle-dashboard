// Before a call (round 75, both CSMs: "the facts are there, but I can't assemble them while saying hello"): who, what was last
// said, what we owe, what changed, and three questions. Everything comes from the account's own record.
import { useState } from 'react'
import { activityFor, recentChanges } from '../data/activity.ts'
import { HANDOFF_A_ITEMS, type Account } from '../data/generate.ts'
import { contactsFor } from '../data/relationships.ts'
import { REQUESTS, requestsFor } from '../data/requests.ts'
import { successPlanFor } from '../data/successPlan.ts'
import { responsesFor } from '../data/voc.ts'
import { contractFor, looksDelivered } from '../data/contract.ts'
import { lockedIn } from '../data/metrics.ts'
import { overdueInvoices } from '../data/invoices.ts'
import { fmtDate, fmtMoney, fmtRelDays, plural } from '../format.ts'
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
  const other = responsesFor(a).filter((r) => r.who !== who && r.score <= 6 && r.quarter >= 2).at(-1) // someone else's bad answer (round 76, CSM judge)
  const owed = a.promises.filter((p) => p.status === 'Overdue')
  const uncaptured = !a.promises.length && HANDOFF_A_ITEMS.some((t, i) => /promise/i.test(t) && !a.handoffA.items[i])
  const changed = recentChanges(a, signals).filter((x) => x.tone !== 'good').slice(0, 2)
  const blocker = requestsFor(a).filter((x) => x.blocker).map((x) => REQUESTS.find((d) => d.id === x.requestId)!).find((d) => !d.status.startsWith('Shipped'))
  const goals = successPlanFor(a)?.goals ?? []
  const isNew = a.championLeftDay !== null && who === a.champion
  // Round 76 (CSM and CS Ops judges): the renewal, the call and the unpaid invoice are why most calls happen.
  const k = contractFor(a), inv = overdueInvoices([a]).sort((x, y) => y.daysPastDue - x.daysPastDue)
  const standing = [
    ...(a.renewalDay !== null && a.renewalDay >= 0 && a.renewalDay <= 180 ? [`Renews ${fmtDate(a.renewalDay)} (${fmtRelDays(a.renewalDay)})${a.forecast ? `, called ${a.forecast}${a.forecastReason ? `: ${a.forecastReason.toLowerCase()}` : ''}` : ''}${k.noticeDay !== null && k.noticeDay >= 0 ? `. Notice deadline ${fmtRelDays(k.noticeDay)}` : k.autoRenew ? '' : '. Needs a signature'}`] : []),
    ...(a.seatReductionRequested ? [`They asked to cut seats: ${a.activeSeats} of ${a.seats} in use`] : a.onboarding.status === 'Live' && a.seats > 0 && a.activeSeats / a.seats < 0.6 ? [`${a.activeSeats} of ${a.seats} seats in use`] : []),
    ...(inv.length ? [`Invoice of ${fmtMoney(inv[0].amount)} is ${plural(inv[0].daysPastDue, 'day')} late${inv.length > 1 ? `, and ${inv.length - 1} more` : ''}`] : []),
  ]
  const ask = [
    isNew ? 'What do you need from us in your first months?' : said && said.score <= 6 ? 'What would have made that a better answer?' : 'What has changed on your side since we last spoke?',
    a.seatReductionRequested ? 'How many seats do you need, and what is behind the change?' : lockedIn(a) ? 'What would you want to change in the next term?' : a.renewalDay !== null && a.renewalDay <= 180 ? 'Who else decides on the renewal, and what will they look at?' : 'What result do you have to show by the end of next quarter?',
    blocker ? `How much does “${blocker.title}” matter to your decision?` : owed.length ? (looksDelivered(a, owed[0].text) ? `Can we call this one delivered: ${owed[0].text}?` : `Do you still need this: ${owed[0].text}?`) : a.activeSeats < a.seats * 0.6 ? 'Which teams are not using it, and why?' : 'What is one thing we should do more of?',
  ]
  const row = (t: string, body: React.ReactNode) => <section><h3 className="flow-title">{t}</h3>{body}</section>
  return (
    <div className="stack">
      <label className="small muted draft-to">Speaking with <select className="select select-sm" value={who} onChange={(e) => setWho(e.target.value)}>{people.map((p) => <option key={p.name}>{p.name}</option>)}</select></label>
      {row('Who', <div>{c?.name}, {c?.title} ({c?.role.toLowerCase()}){isNew ? `. New in the role: the last champion left ${fmtRelDays(a.championLeftDay!)}` : ''}. {c?.sentiment === 'Unknown' ? 'No read on how they feel yet' : `${c?.sentiment} about us`}; {c?.lastTouchDays == null ? 'no direct contact in 180 days' : `last contact ${fmtRelDays(-c.lastTouchDays)}`}.</div>)}
      {standing.length > 0 && row('Where it stands', <div>{standing.join('. ')}.</div>)}
      {row('Last said', <>
        {mine ? <div>Today, {mine.kind!.toLowerCase()}: {mine.text}</div> : past ? <div>{fmtDate(past.day)}{past.who ? `, ${past.who}` : ''}: {past.title}</div> : <div className="muted">No conversation on record.</div>}
        {said && <div>In the survey on {fmtDate(said.day)} ({said.score} of 10): “{said.comment}”</div>}
        {other && <div>{other.who} on {fmtDate(other.day)} ({other.score} of 10): “{other.comment}”</div>}
      </>)}
      {row('What we owe', owed.length || a.openP1 > 0 || openSteps(plan).length ? <ul className="day-rows">{a.openP1 > 0 && <li>A fix date for their open priority-1 ticket</li>}{owed.map((p) => <li key={p.text}>{looksDelivered(a, p.text) ? <>Looks delivered, they use it: confirm and close “{p.text}”</> : <>Promised at the sale, late: {p.text}</>}</li>)}{openSteps(plan).filter((s) => !s.ask).slice(0, 2).map((s) => <li key={s.id}>{s.text} ({s.owner})</li>)}</ul> : <div className="muted">{uncaptured ? 'The handoff did not capture what was promised: ask them.' : 'Nothing is owed.'}</div>)}
      {goals.length > 0 && row(isNew ? 'Goals they inherit' : 'Their goals', <ul className="day-rows">{goals.map((g) => <li key={g.goal}>{g.goal}: <span className={g.status === 'Behind' ? 'warn-text' : undefined}>{g.status.toLowerCase()}</span></li>)}</ul>)}
      {row('What changed', changed.length ? <ul className="day-rows">{changed.map((x) => <li key={x.text}>{x.text}</li>)}</ul> : <div className="muted">Nothing worrying in the last 30 days.</div>)}
      {row('Ask', <ol style={{ margin: 0, paddingLeft: 20 }}>{ask.map((q) => <li key={q}>{q}</li>)}</ol>)}
    </div>
  )
}
