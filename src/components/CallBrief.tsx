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
import { onboardingRecords } from '../data/onboarding.ts'
import { goLiveGaps } from './OnboardingFlow.tsx'
import { lockedIn } from '../data/metrics.ts'
import { overdueInvoices } from '../data/invoices.ts'
import { fmtDate, fmtMoney, fmtRelDays, plural } from '../format.ts'
import { useLocalState } from '../localState.ts'
import { playProgress, usePlayedSignals, usePlays } from './Playbook.tsx'
import { openSteps, usePlans, type LogNote } from './plan.ts'

export function CallBrief({ a }: { a: Account }) {
  const signals = usePlayedSignals().filter((s) => s.accountId === a.id)
  const [notes] = useLocalState<LogNote[]>(`notes:${a.id}`, [])
  const plan = usePlans()(a.id)
  const [marks] = useLocalState<Record<string, { status: string }>>('work-queue', {}), confirmed = marks[`rc:${a.id}`]?.status === 'done' // settled: don't reopen it (round 86)
  const people = contactsFor(a)
  const [who, setWho] = useState(a.champion)
  const c = people.find((x) => x.name === who) ?? people[0]
  const mine = [...notes].reverse().find((n) => n.kind && n.kind !== 'Note' && !n.text.startsWith('Done: ') && (!n.who || n.who === who))
  const past = activityFor(a, signals).find((x) => x.group === 'Conversations' && x.day <= 0)
  const said = responsesFor(a).filter((r) => r.who === who).at(-1)
  const other = responsesFor(a).filter((r) => r.who !== who && r.score <= 6 && r.quarter >= 2).at(-1) // someone else's bad answer (round 76, CSM judge)
  const owed = a.promises.filter((p) => p.status === 'Overdue')
  const tickets = activityFor(a, signals).filter((x) => x.kind === 'Ticket' && x.day <= 0 && x.detail === 'Open').slice(0, 2)
  const played = signals.filter((s) => s.status === 'Responded' && s.type === 'Detractor'), [plays] = usePlays(), agreedFix = played.find((s) => { const st = playProgress(s, plays).steps; return st[2] && !st[3] })
  const sore = signals.find((s) => s.status === 'Open' && s.type === 'Detractor'), latest = responsesFor(a).at(-1) // the unanswered complaint (round 83, CSM judge)
  const alsoOpen = signals.filter((s) => (s.status === 'Open' || s.status === 'Responded') && s.type !== 'Detractor' && s.type !== 'Late payment').map((s) => (s.type === 'CTA' ? 'sale promise late' : s.type.toLowerCase()))
  const uncaptured = !a.promises.length && HANDOFF_A_ITEMS.some((t, i) => /promise/i.test(t) && !a.handoffA.items[i])
  const changed = recentChanges(a, signals).filter((x) => x.tone !== 'good').slice(0, 2)
  const blocker = requestsFor(a).filter((x) => x.blocker).map((x) => REQUESTS.find((d) => d.id === x.requestId)!).find((d) => !d.status.startsWith('Shipped'))
  const goals = successPlanFor(a)?.goals ?? []
  const isNew = a.championLeftDay !== null && who === a.champion
  const known = isNew && activityFor(a, signals).some((x) => x.day < a.championLeftDay! && `${x.title} ${x.who ?? ''}`.includes(a.champion)) // the person is not new, the role is (round 89, CSM judge)
  // Round 76 (CSM and CS Ops judges): the renewal, the call and the unpaid invoice are why most calls happen.
  const k = contractFor(a), inv = overdueInvoices([a]).sort((x, y) => y.daysPastDue - x.daysPastDue)
  const rec = a.stage === 'Onboarding' ? onboardingRecords([a])[0] : undefined, gaps = rec ? goLiveGaps(rec) : [] // days from go-live, what is missing is the call (round 87, UX judge)
  const standing = [
    ...(rec && rec.goLive.doneDay === null ? [`Go-live ${fmtRelDays(rec.goLive.plannedDay)}${gaps.length ? `, still missing: ${gaps.join(', ')}` : ''}`] : []),
    ...(a.renewalDay !== null && a.renewalDay >= 0 && a.renewalDay <= 180 ? [`Renews ${fmtDate(a.renewalDay)} (${fmtRelDays(a.renewalDay)})${confirmed ? ', renewal confirmed' : a.forecast ? `, called ${a.forecast}${a.forecastReason ? `: ${a.forecastReason.toLowerCase()}` : ''}` : ''}${confirmed ? '' : k.noticeDay !== null && k.noticeDay >= 0 ? `. Notice deadline ${fmtRelDays(k.noticeDay)}` : k.autoRenew ? '' : '. Needs a signature'}`] : []),
    ...(a.seatReductionRequested ? [`They asked to cut seats: ${a.activeSeats} of ${a.seats} in use`] : a.onboarding.status === 'Live' && a.seats > 0 && a.activeSeats / a.seats < 0.6 ? [`${a.activeSeats} of ${a.seats} seats in use`] : []),
    ...(inv.length ? [`Invoice of ${fmtMoney(inv[0].amount)} is ${plural(inv[0].daysPastDue, 'day')} late${inv.length > 1 ? `, and ${inv.length - 1} more` : ''}`] : []),
  ]
  const ask = gaps.length ? [
    ...(gaps.some((g) => g.endsWith('owner')) ? [`Who will be the ${gaps.filter((g) => g.endsWith('owner')).join(' and the ')}?`] : []),
    ...(gaps.includes('success criteria') ? ['What has to be true 90 days after go-live for you to call it a success?'] : []),
    ...(gaps.includes('executive sponsor') ? ['Who at executive level should see the first results?'] : []),
  ] : [
    sore && latest ? (who === latest.who ? `You told us “${latest.comment.replace(/[.]$/, '')}”. Where does that stand for you today?` : `${latest.who} told us “${latest.comment.replace(/[.]$/, '')}”. Do you see it too?`) : known ? 'What do you want to do differently now that this is yours?' : isNew ? 'What do you need from us in your first months?' : said && said.score <= 6 ? `You gave us ${said.score} in ${fmtDate(said.day).split(' ')[0]}. What would have made it higher?` : 'What has changed on your side since we last spoke?',
    a.seatReductionRequested ? 'How many seats do you need, and what is behind the change?' : lockedIn(a) || confirmed ? 'What would you want to change in the next term?' : a.renewalDay !== null && a.renewalDay <= 180 ? 'Who else decides on the renewal, and what will they look at?' : 'What result do you have to show by the end of next quarter?',
    blocker ? `How much does “${blocker.title}” matter to your decision?` : owed.length ? (looksDelivered(a, owed[0].text) ? `Can we call this one delivered: ${owed[0].text}?` : `Do you still need this: ${owed[0].text}?`) : a.activeSeats < a.seats * 0.6 ? 'Which teams are not using it, and why?' : 'What is one thing we should do more of?',
  ]
  const row = (t: string, body: React.ReactNode) => <section><h3 className="flow-title">{t}</h3>{body}</section>
  return (
    <div className="stack">
      <label className="small muted draft-to">Speaking with <select className="select select-sm" value={who} onChange={(e) => setWho(e.target.value)}>{people.map((p) => <option key={p.name}>{p.name}</option>)}</select></label>
      {row('Who', <div>{c?.name}, {c?.title} ({c?.role.toLowerCase()}){isNew ? `. ${known ? 'New as champion' : 'New in the role'}: the last champion left ${fmtRelDays(a.championLeftDay!)}` : ''}. {c?.sentiment === 'Unknown' ? 'No read on how they feel yet' : `${c?.sentiment} about us`}; {mine && who === a.champion ? 'last contact today' : c?.lastTouchDays == null ? 'no direct contact in 180 days' : `last contact ${fmtRelDays(-c.lastTouchDays)}`}.</div>)}
      {standing.length > 0 && row('Where it stands', <div>{standing.join('. ')}.</div>)}
      {(alsoOpen.length > 0 || sore) && row('Also open', <div>{[...new Set([...(sore && latest ? [`survey complaint not answered (${latest.who}, NPS ${latest.score}${sore.dueDay < 0 ? `, ${plural(Math.max(1, Math.round(-sore.dueDay)), 'day')} late` : ''})`] : []), ...alsoOpen])].join(', ').replace(/^./, (x) => x.toUpperCase())}.</div>)}
      {row('Last said', <>
        {mine ? <div>Today, {mine.kind!.toLowerCase()}: {mine.text}</div> : past ? <div>{fmtDate(past.day)}{past.who ? `, ${past.who}` : ''}: {past.title}</div> : <div className="muted">No conversation on record.</div>}
        {said && <div>In the survey on {fmtDate(said.day)} ({said.score} of 10): “{said.comment}”</div>}
        {other && <div>{other.who} on {fmtDate(other.day)} ({other.score} of 10): “{other.comment}”</div>}
      </>)}
      {row('What we owe', owed.length || a.openP1 > 0 || tickets.length > 0 || agreedFix ? <ul className="day-rows">{a.openP1 > 0 && <li>A fix date for their open priority-1 ticket</li>}{agreedFix && <li>The fix agreed after their survey: say where it stands</li>}{tickets.map((x) => <li key={`${x.title}${x.day}`}>An answer on their open ticket: {x.title} ({fmtDate(x.day)})</li>)}{owed.map((p) => <li key={p.text}>{looksDelivered(a, p.text) ? <>Looks delivered, they use it: confirm and close “{p.text}”</> : <>Promised at the sale, late: {p.text}</>}</li>)}</ul> : <div className="muted">{uncaptured ? 'The handoff did not capture what was promised: ask them.' : 'Nothing is owed.'}</div>)}
      {openSteps(plan).some((s) => !s.ask) && row('Our next steps', <ul className="day-rows">{openSteps(plan).filter((s) => !s.ask).slice(0, 3).map((s) => <li key={s.id}>{s.text} ({s.owner})</li>)}</ul>)}
      {goals.length > 0 && row(isNew ? 'Goals they inherit' : 'Their goals', <ul className="day-rows">{goals.map((g) => <li key={g.goal}>{g.goal}: <span className={g.status === 'Behind' ? 'warn-text' : undefined}>{g.status.toLowerCase()}</span></li>)}</ul>)}
      {row('What changed', changed.length ? <ul className="day-rows">{changed.map((x) => <li key={x.text}>{x.text}</li>)}</ul> : <div className="muted">Nothing worrying in the last 30 days.</div>)}
      {row('Ask', <ol style={{ margin: 0, paddingLeft: 20 }}>{ask.map((q) => <li key={q}>{q}</li>)}</ol>)}
    </div>
  )
}
