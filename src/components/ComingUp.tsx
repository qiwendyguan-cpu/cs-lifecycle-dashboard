// Inside Today's work (round 76, both CSMs: "a big account must never vanish because I did one thing"): what comes back and
// when, and the follow-ups that share one cause. Nothing here asks the CSM to type.
import { useState } from 'react'
import type { Account } from '../data/generate.ts'
import { dateOf, isRiskyCall } from '../data/generate.ts'
import { themeOfComment } from '../data/feedbackThemes.ts'
import * as M from '../data/metrics.ts'
import { responsesFor } from '../data/voc.ts'
import type { TeamItem } from '../data/workQueue.ts'
import { fmtMoney, plural } from '../format.ts'
import { useLocalState } from '../localState.ts'
import { ACCOUNT_BY_ID, useAppState } from '../state.tsx'
import { daysAhead, dueIn, ownSteps, snapshot, type PlanStep } from './plan.ts'
import { useSettle } from './Settle.tsx'

export interface Coming { a: Account; text: string; day: number; warn?: boolean }
type Marks = Record<string, { status: 'done' | 'snoozed' | 'back'; until?: number; at: number }>

/** Dated plan steps and snoozed work, one line per account, soonest first. */
export function comingUp(book: Account[], plan: (id: string) => PlanStep[], snoozed: { item: TeamItem; until: number }[], now: number, steps: Coming[] = [] /* playbook steps that follow what was done here */): Coming[] {
  const out: Coming[] = []
  for (const a of book) {
    const next = ownSteps(plan(a.id))[0], due = next ? dueIn(next) : null
    if (next && due !== null && due > 0) { out.push({ a, text: next.text, day: due }); continue }
    const s = snoozed.filter((x) => x.item.accountId === a.id).sort((x, y) => Number(y.item.id.startsWith('fc:')) - Number(x.item.id.startsWith('fc:')) || y.item.score - x.item.score)[0]
    if (!s) { const p = steps.filter((x) => x.a.id === a.id).sort((x, y) => x.day - y.day)[0]; if (p) out.push(p); continue }
    const n = M.noticeDayOf(a), day = Math.max(daysAhead(s.until, now), s.item.dueDay !== null && s.item.dueDay > 1 ? Math.floor(s.item.dueDay) : 0)
    const step = steps.filter((x) => x.a.id === a.id).sort((x, y) => x.day - y.day)[0]
    if (step && step.day < day) { out.push(step); continue }
    const bare = isRiskyCall(a.forecast) && !next, planned = plan(a.id).some((x) => x.doneAt && !x.ask) // a finished plan needs its next step, not a first one
    out.push({ a, text: `${s.item.title.split(':')[0]}${planned && bare ? ', add the next step' : bare ? ', no plan yet' : ''}${bare && n !== null && n >= 0 && n <= 7 ? `, notice deadline ${n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`}` : ''}`, day: n !== null && n > 0 ? Math.min(day, n) : day, warn: bare && n !== null && n >= 0 && n <= 7 })
  }
  return out.sort((x, y) => x.day - y.day || Number(!!y.warn) - Number(!!x.warn) || y.a.arr - x.a.arr)
}

const when = (d: number) => (d === 1 ? 'Tomorrow' : d <= 7 ? 'Next 7 days' : 'Later')
export function ComingList({ rows }: { rows: Coming[] }) {
  const { openAccount } = useAppState()
  return (
    <div className="coming">
      {(['Tomorrow', 'Next 7 days', 'Later'] as const).map((g) => {
        const xs = rows.filter((r) => when(r.day) === g)
        return xs.length > 0 && (
          <section key={g}>
            <h3>{g}</h3>
            <ul>{xs.map((r) => (
              <li key={r.a.id}>
                <button type="button" className="work-open" onClick={() => openAccount(r.a.id)}>{r.a.name}</button>
                <span className={r.warn ? 'warn-text' : undefined}>{r.text}</span>
                {g !== 'Tomorrow' && <span className="muted">{dateOf(r.day).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</span>}
              </li>
            ))}</ul>
          </section>
        )
      })}
    </div>
  )
}

export interface Issue { id: string; title: string; items: TeamItem[]; elsewhere?: string[] /* same complaint, worked on their own row */ }
/** Survey follow-ups that share a cause, three customers or more. Anything with a renewal, an invoice or a shaky forecast in
 *  play keeps its own row. */
export function sameIssue(leads: TeamItem[], othersOf: (i: TeamItem) => TeamItem[], isDetractor: (i: TeamItem) => boolean, all: TeamItem[] = leads): Issue[] {
  const by = new Map<string, Issue>()
  for (const i of leads) {
    const a = ACCOUNT_BY_ID.get(i.accountId)!
    if (!isDetractor(i) || isRiskyCall(a.forecast) || a.health < 50 || a.openP1 > 0 || (a.renewalDay !== null && a.renewalDay >= 0 && a.renewalDay <= 30) || othersOf(i).some((x) => (x.kind === 'Renewal' && !(x.id.startsWith('cp:') && (x.dueDay ?? 0) > 7)) /* a checkpoint over a week out can wait */ || x.kind === 'Billing' || x.kind === 'Onboarding')) continue
    const t = themeOfComment(responsesFor(a).at(-1)?.comment ?? '')
    if (!t) continue
    if (!by.has(t.id)) by.set(t.id, { id: t.id, title: t.title, items: [] })
    by.get(t.id)!.items.push(i)
  }
  for (const i of all) {
    const t = isDetractor(i) ? themeOfComment(responsesFor(ACCOUNT_BY_ID.get(i.accountId)!).at(-1)?.comment ?? '') : undefined, g = t && by.get(t.id)
    if (g && !g.items.some((x) => x.accountId === i.accountId)) g.elsewhere = [...(g.elsewhere ?? []), ACCOUNT_BY_ID.get(i.accountId)!.name]
  }
  return [...by.values()].filter((x) => x.items.length >= 3).sort((x, y) => y.items.length - x.items.length)
}

export function IssueRows({ issues, othersOf }: { issues: Issue[]; othersOf: (i: TeamItem) => TeamItem[] }) {
  const { openView } = useAppState()
  const open = (x: Issue) => openView({ title: x.title, subtitle: `${plural(x.items.length, 'customer')} said the same thing in their last survey`, body: () => <IssueGroup issue={x} othersOf={othersOf} /> })
  return (
    <div className="issues">
      <h3>Same issue, several customers</h3>
      <ul className="queue">
        {issues.map((x) => (
          <li key={x.id} className="work-row" onClick={(e) => { if (!(e.target as Element).closest('button')) open(x) }}>
            <span className="work-rank" aria-hidden="true" />
            <div className="work-who"><button type="button" className="work-open" onClick={() => open(x)}>{x.title}</button><span className="work-meta">{plural(x.items.length, 'customer')} · {fmtMoney(x.items.reduce((s, i) => s + ACCOUNT_BY_ID.get(i.accountId)!.arr, 0))}</span></div>
            <div className="work-side"><button type="button" className="btn btn-small" aria-label={`Handle together: ${x.title}`} onClick={() => open(x)}>Handle together</button></div>
            <div className="work-task"><span className="cat cat-risk">Detractor</span><span className="work-detail">{x.items.slice(0, 3).map((i) => ACCOUNT_BY_ID.get(i.accountId)!.name).join(', ')}{x.items.length > 3 ? `, and ${x.items.length - 3} more` : ''}{x.elsewhere?.length ? `. ${x.elsewhere.length} more said it and ${x.elsewhere.length === 1 ? 'is' : 'are'} handled separately` : ''}</span></div>
          </li>
        ))}
      </ul>
    </div>
  )
}

function IssueGroup({ issue, othersOf }: { issue: Issue; othersOf: (i: TeamItem) => TeamItem[] }) {
  const settle = useSettle()
  const { openAccount, closeDrawer } = useAppState()
  const [, setMarks] = useLocalState<Marks>('work-queue', {})
  const [off, setOff] = useState<Set<string>>(() => new Set(issue.items.filter((i) => (ACCOUNT_BY_ID.get(i.accountId)!.renewalDay ?? 999) <= 60).map((i) => i.id))) // a renewal this close deserves its own call (round 84)
  const [saved, setSaved] = useState<{ text: string; undo: () => void } | null>(null)
  const picked = issue.items.filter((i) => !off.has(i.id))
  const run = (later: boolean) => {
    const back = snapshot(picked.map((i) => i.accountId)), at = Date.now()
    const snooze = (xs: TeamItem[], days: number) => setMarks((p) => ({ ...p, ...Object.fromEntries(xs.map((x) => [x.id, { status: 'snoozed' as const, at, until: new Date(at).setHours(24 * days, 0, 0, 0) }])) }))
    for (const i of picked) {
      if (later) snooze([i, ...othersOf(i)], 3)
      else { settle(i); if (othersOf(i).length) snooze(othersOf(i), 1) }
    }
    const held = issue.items.filter((i) => off.has(i.id)) // held back for their own call, so that call is for today (round 89, CSM judge)
    if (!later && held.length) setMarks((p) => ({ ...p, ...Object.fromEntries(held.map((i) => [i.id, { status: 'back' as const, at }])) }))
    setSaved({ text: later ? `${plural(picked.length, 'customer')} will come back in 3 days` : `Done for ${plural(picked.length, 'customer')}. Next for each: agree one fix and a date, with its date on each account${off.size ? `. ${issue.items.filter((i) => off.has(i.id)).map((i) => ACCOUNT_BY_ID.get(i.accountId)!.name).join(', ')} ${off.size === 1 ? 'stays' : 'stay'} in today's list for a call of their own` : ''}`, undo: back })
  }
  if (saved) return <div className="stack" role="status"><div><strong>{saved.text}.</strong></div><div className="plan-actions"><button type="button" className="btn btn-primary" autoFocus onClick={closeDrawer}>Back to Today's work</button><button type="button" className="btn" onClick={() => { saved.undo(); setSaved(null) }}>Undo</button></div></div>
  return (
    <div className="stack">
      <ul className="issue-list">
        {issue.items.map((i) => {
          const a = ACCOUNT_BY_ID.get(i.accountId)!, said = responsesFor(a).at(-1)!
          return (
            <li key={i.id}>
              <input type="checkbox" id={`issue-${i.id}`} checked={!off.has(i.id)} onChange={(e) => setOff((p) => { const n = new Set(p); if (e.target.checked) n.delete(i.id); else n.add(i.id); return n })} />
              <label htmlFor={`issue-${i.id}`}><strong>{a.name}</strong> <span className="small muted">{fmtMoney(a.arr)} · {said.who}, NPS {said.score}{a.renewalDay !== null && a.renewalDay <= 120 ? ` · renews in ${a.renewalDay} days` : ''}{(a.renewalDay ?? 999) <= 60 && off.has(i.id) ? ', so it deserves its own call' : ''}</span><span className="small issue-said">“{said.comment}”</span></label>
              <button type="button" className="link-btn small" onClick={() => openAccount(a.id)}>Open</button>
            </li>
          )
        })}
      </ul>
      {issue.elsewhere && <div className="small muted">Same complaint, with a renewal or a risk to handle on their own row: {issue.elsewhere.join(', ')}.</div>}
      <div className="small muted">This logs a call with each person today and answers their survey. Untick anyone you have not reached.</div>
      <div className="plan-actions">
        <button type="button" className="btn btn-primary" disabled={!picked.length} onClick={() => run(false)}>Mark {picked.length} as contacted</button>
        <button type="button" className="btn" disabled={!picked.length} onClick={() => run(true)}>Bring back in 3 days</button>
      </div>
    </div>
  )
}
