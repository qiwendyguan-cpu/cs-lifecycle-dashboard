// Inside "Most urgent this week" (round 75): the manager's own list, and what was agreed and whether it happened.
import { useState } from 'react'
import { fmtMoney } from '../format.ts'
import { useAppState } from '../state.tsx'
import { askCsm, type Need, type agreements } from './managerList.ts'
import { MANAGER, dueIn, planFor, snapshot, writePlan } from './plan.ts'
import { useCover } from './WorkQueue.tsx'
import { dueWords } from './NextStep.tsx'
import { Pill } from './ui.tsx'

export function NeedRows({ needs, top }: { needs: Need[]; top: number }) {
  const { openAccount } = useAppState()
  const [all, setAll] = useState(false)
  const cover = useCover()
  const who = (a: Need['a']) => (cover && cover.from === a.csm && cover.accounts.includes(a.id) ? cover.to : a.csm).split(' ')[0]
  const [undo, setUndo] = useState<{ text: string; run: () => void } | null>(null)
  const ask = (x: Need) => {
    const run = askCsm(x.a, x.why)
    setUndo({ text: `Asked ${x.a.csm} about ${x.a.name}, due in 2 days. It is on their list, and on yours under “Agreed with me”`, run })
  }
  return (
    <>
      {undo && <div className="saved-line" role="status">{undo.text} · <button type="button" className="link-btn" onClick={() => { undo.run(); setUndo(null) }}>Undo</button></div>}
      {needs.length === 0 ? <div className="empty">Nothing needs you right now. The team's own work is under “All team work”.</div> : (
        <ol className="queue">
          {(all ? needs : needs.slice(0, top)).map((x, n) => (
            <li key={x.a.id} className={`work-row${x.asked ? ' is-asked' : ''}`} onClick={(e) => { if (!(e.target as Element).closest('button')) openAccount(x.a.id) }}>
              <span className="work-rank num" aria-hidden="true">{n + 1}</span>
              <div className="work-who">
                <button className="work-open" aria-label={`${x.a.name}: ${x.why}. Open the account.`} onClick={() => openAccount(x.a.id)}>{x.a.name}</button>
                <span className="work-meta">{fmtMoney(x.a.arr)} · {x.a.health < 50 ? <span className="work-risk">At risk, health {x.a.health}</span> : `health ${x.a.health}`}</span>
              </div>
              <div className="work-task"><strong>{x.why}</strong></div>
              <div className="work-foot"><span>{x.a.csm}</span>{x.asked && <span>asked, answer {dueWords(dueIn(x.asked))}</span>}{x.answered && <span className="text"><strong>{x.answered.owner.split(' ')[0]}:</strong> {x.answered.result || 'done, no note left'}</span>}</div>
              <span className="work-side">
                {x.answered ? <button type="button" className="btn btn-small" onClick={() => { const run = snapshot([x.a.id]); writePlan(x.a.id, planFor(x.a.id).map((s) => (s.ask && s.doneAt ? { ...s, seen: true } : s))); setUndo({ text: `${x.a.name} closed for this week`, run }) }}>Good, close it</button>
                  : !x.asked && x.step?.owner !== MANAGER && <button type="button" className="btn btn-small" onClick={() => ask(x)}>Ask {who(x.a)}</button>}
                <button type="button" className="btn btn-small" onClick={() => openAccount(x.a.id, `From Most urgent this week: ${x.why}`, 'next-step')}>{x.step?.owner === MANAGER ? 'Finish it' : 'Agree a step'}</button>
              </span>
            </li>
          ))}
        </ol>
      )}
      {needs.length > top && <div className="queue-foot"><button type="button" className="link-btn" onClick={() => setAll((v) => !v)}>{all ? `Show top ${top}` : `Show all ${needs.length}`}</button></div>}
    </>
  )
}

export function AgreedRows({ rows }: { rows: ReturnType<typeof agreements> }) {
  const { openAccount } = useAppState()
  if (!rows.length) return <div className="empty">Nothing agreed yet. Use “Ask” or “Agree a step” on an account, and it shows here until you have seen it done.</div>
  return (
    <ul className="queue">
      {rows.map(({ a, s, due }) => (
        <li key={s.id} className="work-row" onClick={(e) => { if (!(e.target as Element).closest('button')) openAccount(a.id, undefined, 'next-step') }}>
          <span className="work-rank" aria-hidden="true">{s.doneAt ? '✓' : ''}</span>
          <div className="work-who"><button className="work-open" aria-label={`${a.name}: ${s.text}. Open the account.`} onClick={() => openAccount(a.id, undefined, 'next-step')}>{a.name}</button></div>
          <div className="work-task"><strong>{s.text}</strong></div>
          <div className="work-foot"><span>{s.owner}</span>{s.doneAt && <span className="text">{s.result || 'done, no note left'}</span>}</div>
          <span className="work-side"><Pill tone={s.doneAt ? 'good' : (due ?? 0) < 0 ? 'warning' : 'neutral'} dot={false}>{s.doneAt ? 'Done' : dueWords(due)}</Pill></span>
        </li>
      ))}
    </ul>
  )
}
