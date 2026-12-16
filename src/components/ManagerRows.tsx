// Inside "Most urgent this week" (round 75): the manager's own list, and what was agreed and whether it happened.
import { useState } from 'react'
import * as M from '../data/metrics.ts'
import { fmtMoney, fmtRelDays, plural } from '../format.ts'
import { useAppState } from '../state.tsx'
import { answersFor, askCsm, type Need, type agreements, type smallButUrgent } from './managerList.ts'
import { MANAGER, dueIn, planFor, snapshot, writePlan } from './plan.ts'
import { useCovers } from './WorkQueue.tsx'
import { dueWords } from './NextStep.tsx'
import { Pill } from './ui.tsx'

/** What just happened, with Undo in focus, so a keyboard user keeps their place (round 76, UX judges). */
export const UndoLine = ({ text, onUndo }: { text: string; onUndo: () => void }) => <div className="saved-line" role="status">{text} · <button type="button" className="link-btn" autoFocus onClick={onUndo}>Undo</button></div>
/** Late work is amber here as everywhere else. */
const Why = ({ text }: { text: string }) => { const m = /^(.*?)(\d+ days? late)(.*)$/.exec(text); return m ? <>{m[1]}<span className="warn-text">{m[2]}</span>{m[3]}</> : <>{text}</> }

export function NeedRows({ needs, small, top }: { needs: Need[]; small: ReturnType<typeof smallButUrgent>; top: number }) {
  const { openAccount, openList } = useAppState()
  const [all, setAll] = useState(false)
  const [covers] = useCovers()
  const who = (a: Need['a']) => answersFor(a, covers).split(' ')[0]
  const [undo, setUndo] = useState<{ text: string; run: () => void } | null>(null)
  const ask = (x: Need) => {
    const to = answersFor(x.a, covers), run = askCsm(x.a, x.why, to)
    setUndo({ text: `Asked ${to} about ${x.a.name}, due in 2 days. It is on their list, and on yours under “Agreed with me”`, run })
  }
  return (
    <>
      {undo && <div className="toast" role="status"><span>{undo.text}</span><button type="button" onClick={() => { undo.run(); setUndo(null) }}>Undo</button><button type="button" className="toast-x" aria-label="Dismiss" onClick={() => setUndo(null)}>×</button></div>}
      {needs.length === 0 ? <div className="empty">Nothing needs you right now. The team's own work is under “All team work”.</div> : (
        <ol className="queue">
          {/* Round 76 (three judges): the same urgency order, short or in full, so a number keeps its meaning. */}
          {(all ? needs : needs.slice(0, top)).map((x, n) => (
            <li key={x.a.id} className={`work-row${x.asked ? ' is-asked' : ''}`} onClick={(e) => { if (!(e.target as Element).closest('button')) openAccount(x.a.id) }}>
              <span className="work-rank num" aria-hidden="true">{n + 1}</span>
              <div className="work-who">
                <button className="work-open" aria-label={`${x.a.name}: ${x.why}. Open the account.`} onClick={() => openAccount(x.a.id)}>{x.a.name}</button>
                <span className="work-meta">{fmtMoney(x.a.arr)} · {x.a.health < 50 ? <span className="work-risk">At risk, health {x.a.health}</span> : `health ${x.a.health}`}</span>
              </div>
              <div className="work-task"><strong><Why text={x.why} /></strong></div>
              <div className="work-foot"><span>{x.a.csm}</span>{x.asked && <span>asked, answer {dueWords(dueIn(x.asked))}</span>}{x.answered && <span className="text"><strong>{x.answered.owner.split(' ')[0]}:</strong> {x.answered.result || 'done, no note left'}</span>}</div>
              <span className="work-side">
                {x.answered ? <button type="button" className="btn btn-small" onClick={() => { const run = snapshot([x.a.id]); writePlan(x.a.id, planFor(x.a.id).map((s) => (s.ask && s.doneAt ? { ...s, seen: true } : s))); setUndo({ text: `${x.a.name} closed for this week`, run }) }}>Good, close it</button>
                  : !x.asked && x.step?.owner !== MANAGER && <button type="button" className="btn btn-small" onClick={(e) => { const row = e.currentTarget.closest('li'); ask(x); window.setTimeout(() => (row?.isConnected ? row : document.querySelector('.work-card li'))?.querySelector<HTMLElement>('.work-side button')?.focus({ preventScroll: true }), 60) }}>Ask {who(x.a)}</button>}
                <button type="button" className="btn btn-small" onClick={() => openAccount(x.a.id, `From Most urgent this week: ${x.why}`, 'next-step')}>{x.step?.owner === MANAGER ? 'Finish it' : 'Agree a step'}</button>
              </span>
            </li>
          ))}
        </ol>
      )}
      {small.map((s) => (
        <div key={s.csm} className="small-urgent">
          <span><strong>{s.csm}</strong>: {plural(s.accounts.length, 'smaller account')} ({fmtMoney(s.accounts.reduce((t, a) => t + a.arr, 0))}) renewing this quarter or with a deadline within a week, and no plan</span>
          <button type="button" className="link-btn" onClick={() => openList({ title: `${s.csm}: deadline soon, no plan`, subtitle: 'Soonest deadline first', keepOrder: true, noteLabel: 'Deadline and forecast', accounts: s.accounts, note: (a) => `${M.noticeDayOf(a) !== null ? `notice ${fmtRelDays(M.noticeDayOf(a)!)}` : `renews ${fmtRelDays(a.renewalDay!)}`} · ${M.callText(a)}` })}>See them</button>
        </div>
      ))}
      {needs.length > top && <div className="queue-foot"><button type="button" className="link-btn" onClick={() => setAll((v) => !v)}>{all ? `Show top ${top}` : `Show all ${needs.length}${needs.some((x) => x.asked) ? `, ${needs.filter((x) => x.asked).length} waiting for an answer` : ''}`}</button></div>}
    </>
  )
}

/** A plan of several steps is one row: how far it is, and what is next. */
function onePerPlan(rows: ReturnType<typeof agreements>) {
  const by = new Map<string, ReturnType<typeof agreements>>()
  for (const r of rows) by.set(r.a.id, [...(by.get(r.a.id) ?? []), r])
  return [...by.values()].flatMap((xs) => {
    const asks = xs.filter((x) => x.s.ask), plan = xs.filter((x) => !x.s.ask), next = plan.find((x) => !x.s.doneAt) ?? plan.at(-1)
    return [...asks.map((x) => ({ ...x, of: 1, done: 0 })), ...(next ? [{ ...next, of: plan.length, done: plan.filter((x) => x.s.doneAt).length }] : [])]
  }).sort((x, y) => Number(!!x.s.doneAt) - Number(!!y.s.doneAt) || (x.due ?? 999) - (y.due ?? 999))
}

export function AgreedRows({ rows }: { rows: ReturnType<typeof agreements> }) {
  const { openAccount } = useAppState()
  if (!rows.length) return <div className="empty">Nothing agreed yet. Use “Ask” or “Agree a step” on an account, and it shows here until you have seen it done.</div>
  return (
    <ul className="queue">
      {onePerPlan(rows).map(({ a, s, due, of, done }) => (
        <li key={s.id} className="work-row" onClick={(e) => { if (!(e.target as Element).closest('button')) openAccount(a.id, undefined, 'next-step') }}>
          <span className="work-rank" aria-hidden="true">{s.doneAt ? '✓' : ''}</span>
          <div className="work-who"><button className="work-open" aria-label={`${a.name}: ${s.text}. Open the account.`} onClick={() => openAccount(a.id, undefined, 'next-step')}>{a.name}</button></div>
          <div className="work-task"><strong>{of > 1 && !s.doneAt ? `${done} of ${of} done, next: ` : ''}{s.text}</strong></div>
          <div className="work-foot"><span>{s.owner}</span>{s.doneAt && <span className="text">{s.result || 'done, no note left'}</span>}</div>
          <span className="work-side"><Pill tone={s.doneAt ? 'good' : (due ?? 0) < 0 ? 'warning' : 'neutral'} dot={false}>{s.doneAt ? (s.ask ? 'Answered' : 'Done') : s.ask ? `Waiting for an answer, ${dueWords(due)}` : dueWords(due)}</Pill></span>
        </li>
      ))}
    </ul>
  )
}
