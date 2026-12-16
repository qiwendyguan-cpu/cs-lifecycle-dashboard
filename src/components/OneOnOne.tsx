// The manager's two-minute brief before a 1:1 (round 75), and the Copy button it shares with the list summaries.
import { useState } from 'react'
import { CSMS, type Account } from '../data/generate.ts'
import * as M from '../data/metrics.ts'
import { fmtMoney, fmtRelDays, plural } from '../format.ts'
import { readLocal, useLocalVersion } from '../localState.ts'
import { useAppState } from '../state.tsx'
import { agreements, managerNeeds } from './managerList.ts'
import { dueWords } from './NextStep.tsx'
import { usePlayedSignals } from './Playbook.tsx'
import { MANAGER, dueIn, openSteps, planFor, type LogNote, type PlanStep } from './plan.ts'
import { Pill } from './ui.tsx'

/** This week, from the accounts' own record: how many were worked, and which planned steps are late. */
function weekOf(accounts: Account[]) {
  const from = Date.now() - 7 * 86_400_000
  return {
    done: accounts.filter((a) => readLocal<LogNote[]>(`notes:${a.id}`, []).some((n) => n.at >= from && !n.text.startsWith('CSM changed'))),
    late: accounts.flatMap((a) => openSteps(planFor(a.id)).filter((s) => (dueIn(s) ?? 0) < 0)),
  }
}

const asText = (title: string, parts: [string, string[]][]) => [title, ...parts.filter(([, xs]) => xs.length).map(([t, xs]) => `\n${t}\n${xs.map((x) => `- ${x}`).join('\n')}`)].join('\n')

async function copyText(text: string) { try { await navigator.clipboard.writeText(text); return true } catch { return false } }
export function CopyButton({ text, label }: { text: () => string; label: string }) {
  const [state, setState] = useState<'' | 'ok' | 'no'>('')
  return <>
    <button type="button" className="btn btn-primary" onClick={async () => setState((await copyText(text())) ? 'ok' : 'no')}>{state === 'ok' ? 'Copied' : label}</button>
    {state === 'no' && <textarea className="input" readOnly rows={8} aria-label="Select and copy" value={text()} ref={(e) => e?.select()} />}
  </>
}
/** Before a 1:1: what to praise, what slipped, three accounts to discuss, and what was agreed last time. */
export function OneOnOne({ csmName }: { csmName: string }) {
  useLocalVersion()
  const { accounts, openAccount, setFilters, closeDrawer } = useAppState()
  const signals = usePlayedSignals()
  const book = M.activeAccounts(accounts).filter((a) => a.csm === csmName)
  const ids = new Set(book.map((a) => a.id))
  const mine = signals.filter((s) => ids.has(s.accountId))
  const up = book.filter((a) => M.healthChange4w(a) >= 5).sort((x, y) => y.arr - x.arr)
  const kept = accounts.filter((a) => a.csm === csmName).flatMap((a) => a.renewals.filter((r) => r.day >= -30 && (r.outcome === 'Renewed' || r.outcome === 'Expanded')).map((r) => ({ a, r })))
  const saved = mine.filter((s) => s.status === 'Saved' && (s.respondedDay ?? -999) >= -30)
  const week = weekOf(book)
  const well = [
    ...(up.length ? [`Health is up on ${plural(up.length, 'account')}: ${up.slice(0, 2).map((a) => `${a.name} (+${M.healthChange4w(a)})`).join(', ')}`] : []),
    ...(kept.length ? [`Kept ${plural(kept.length, 'renewal')} in 30 days: ${kept.slice(0, 2).map((x) => `${x.a.name} (${x.r.outcome.toLowerCase()})`).join(', ')}`] : []),
    ...(saved.length ? [`Closed ${plural(saved.length, 'risk')} as saved in 30 days`] : []),
    ...(week.done.length ? [`Worked ${plural(week.done.length, 'account')} this week`] : []),
  ]
  const late = mine.filter(M.isOverdue).sort((x, y) => x.dueDay - y.dueDay)
  const byType = [...late.reduce((m, s) => m.set(s.type, (m.get(s.type) ?? 0) + 1), new Map<string, number>())].sort((x, y) => y[1] - x[1])[0]
  const onTime = M.checkpointOnTime(book), kr = M.retentionAt(accounts.filter((a) => a.csm === csmName), 24)
  const slipping = [
    ...(late.length ? [`${plural(late.length, 'risk signal')} past deadline, the oldest ${plural(Math.round(-late[0].dueDay), 'day')}${byType && late.length > 2 ? `; ${byType[1]} are ${byType[0].toLowerCase()}s` : ''}`] : []),
    ...(byType && byType[0] === 'Detractor' && byType[1] >= 5 ? [`One cause, not ${late.length} talks: agree how to clear the survey follow-ups together, or share some with a CSM who has room`] : []),
    ...(kr.grr < 0.9 ? [`GRR ${M.fmtPct(kr.grr, 1)} over 12 months (target 90%)`] : []),
    ...(Number.isFinite(onTime) && onTime < 0.7 ? [`${Math.round(onTime * 100)}% of renewal checkpoints on time (target 70%)`] : []),
    ...(week.late.length ? [`${plural(week.late.length, 'planned step')} late`] : []),
  ]
  const needs = managerNeeds(book, signals, planFor, Math.min(100_000, 2 * M.median(book.map((a) => a.arr)))) // big for this book
  const extra = book.filter((a) => !needs.some((x) => x.a === a) && M.isAtRisk(a)).sort((x, y) => y.arr - x.arr).map((a) => ({ a, why: `Health ${a.health}${a.renewalDay !== null ? `, renews ${fmtRelDays(a.renewalDay)}` : ''}` }))
  const discuss = [...needs, ...extra].slice(0, 3)
  const agreed = agreements(book, planFor)
  const c = CSMS.find((x) => x.name === csmName)
  const status = (s: PlanStep, due: number | null) => (s.doneAt ? `done${s.result ? `: ${s.result}` : ''}` : dueWords(due))
  const list = (xs: string[], none: string) => (xs.length ? <ul className="day-rows">{xs.map((x) => <li key={x}>{x}</li>)}</ul> : <p className="small muted" style={{ margin: 0 }}>{none}</p>)
  return (
    <div className="stack">
      <section><h3 className="flow-title">Going well</h3>{list(well, 'Nothing stands out in the last 30 days.')}</section>
      <section><h3 className="flow-title">Slipping</h3>{list(slipping, 'Nothing is past its deadline.')}</section>
      <section>
        <h3 className="flow-title">Discuss</h3>
        {discuss.length ? <ul className="day-rows">{discuss.map((x) => <li key={x.a.id}><button type="button" className="link-btn" onClick={() => openAccount(x.a.id, `1:1 with ${csmName}: ${x.why}`)}>{x.a.name}</button> <span>{fmtMoney(x.a.arr)} · {x.why}</span></li>)}</ul> : <p className="small muted" style={{ margin: 0 }}>No account needs you right now.</p>}
      </section>
      <section>
        <h3 className="flow-title">Agreed last time</h3>
        {agreed.length ? <ul className="day-rows">{agreed.map(({ a, s, due }) => <li key={s.id}><button type="button" className="link-btn" onClick={() => openAccount(a.id)}>{a.name}</button> <span>{s.text}</span> <Pill tone={s.doneAt ? 'good' : (due ?? 0) < 0 ? 'warning' : 'neutral'} dot={false}>{status(s, due)}</Pill></li>)}</ul> : <p className="small muted" style={{ margin: 0 }}>Nothing yet. Open an account above and add a step: it comes back here next time.</p>}
      </section>
      <div className="plan-actions">
        <CopyButton label="Copy this brief" text={() => asText(`1:1 with ${csmName}`, [['Going well', well], ['Slipping', slipping], ['Discuss', discuss.map((x) => `${x.a.name} (${fmtMoney(x.a.arr)}): ${x.why}`)], ['Agreed last time', agreed.map(({ a, s, due }) => `${a.name}: ${s.text}, ${status(s, due)}`)]])} />
        <button type="button" className="btn" onClick={() => { closeDrawer(); setFilters({ persona: 'csm', csm: csmName }) }}>Open {csmName.split(' ')[0]}'s book</button>
      </div>
      {c && <div className="small muted">{plural(book.length, 'account')} · {fmtMoney(M.totalArr(book))} ARR · {c.coverage.toLowerCase()} coverage. Steps {MANAGER} adds on an account are kept as agreed.</div>}
    </div>
  )
}
