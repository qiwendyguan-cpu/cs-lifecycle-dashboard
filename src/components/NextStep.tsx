// The account's plan (round 75): a few steps, each with a person and a date, under Needs attention. It replaces the single
// next-step line. The first open step is what Today's work and the tables show as the next step.
import { useEffect, useRef, useState } from 'react'
import { contractFor } from '../data/contract.ts'
import { suggestPlan } from '../data/suggestPlan.ts'
import { dateOf, isRiskyCall, type Account } from '../data/generate.ts'
import { SF_FIELD } from '../data/edits.ts'
import { isAtRisk } from '../data/metrics.ts'
import { fmtRelDays, plural } from '../format.ts'
import { useAppState } from '../state.tsx'
import { MANAGER, addSteps, dueIn, finishStep, newStep, openSteps, planFor, snapshot, usePlans, writePlan, type PlanStep } from './plan.ts'

const dayToInput = (d: number) => dateOf(d).toISOString().slice(0, 10)
const inputToDay = (v: string) => Math.round((Date.parse(v) - Date.parse(dayToInput(0))) / 86_400_000)
const DUE = [
  { days: 0, label: 'Today' },
  { days: 1, label: 'Tomorrow' },
  { days: 3, label: 'In 3 days' },
  { days: 7, label: 'In a week' },
  { days: 14, label: 'In 2 weeks' },
  { days: -1, label: 'No date' },
]
export const dueWords = (d: number | null) => (d === null ? 'no date' : d === 1 ? 'due tomorrow' : d < 0 ? `${plural(-d, 'day')} late` : `due ${fmtRelDays(d)}`)

/** A week out, on a weekday, and always before the notice deadline or renewal. */
export function defaultDue(a: Account) {
  const caps = [contractFor(a).noticeDay, a.renewalDay].filter((x): x is number => x !== null && x >= 1)
  let d = Math.max(1, Math.min(7, ...caps.map((x) => x - 1))) // tomorrow at the earliest: what is next is not today
  while (d > 1 && [0, 6].includes(dateOf(d).getUTCDay())) d--
  return d
}

/** What, who and by when: the same three fields wherever a step is written. */
export function StepFields({ a, id, text, owner, due, set, autoFocus, placeholder = 'e.g. Send the renewal quote to the sponsor' }: {
  a: Account; id: string; text: string; owner: string; due: number; autoFocus?: boolean; placeholder?: string
  set: (v: { text?: string; owner?: string; due?: number }) => void
}) {
  return (
    <>
      <input id={id} className="input" aria-label="Step" value={text} placeholder={placeholder} onChange={(e) => set({ text: e.target.value })} autoFocus={autoFocus} />
      <select className="select" aria-label="Owner" value={owner} onChange={(e) => set({ owner: e.target.value })}>
        {[[a.csm, 'CSM'], [a.ae, 'AE'], [MANAGER, 'CS manager'], [a.champion, 'customer'], ...(a.sponsor && a.sponsor !== a.champion ? [[a.sponsor, 'customer']] : [])].filter(([n]) => n).map(([n, role]) => <option key={n} value={n}>{n} ({role})</option>)}
      </select>
      <select className="select" aria-label="Due" value={due} onChange={(e) => set({ due: Number(e.target.value) })}>
        {!DUE.some((o) => o.days === due) && <option value={due}>In {due} days</option>}
        {DUE.map((o) => <option key={o.days} value={o.days}>{o.label}</option>)}
      </select>
      <input type="date" className="input" aria-label="Or pick a date" title="Or pick a date" min={dayToInput(0)} value={due >= 0 ? dayToInput(due) : ''} onChange={(e) => e.target.value && set({ due: Math.max(0, inputToDay(e.target.value)) })} />
    </>
  )
}

/** Text typed but not saved survives opening another panel and coming back. */
const drafts = new Map<string, { text: string; owner: string; due: number }>()

export function NextStepField({ a }: { a: Account }) {
  const { filters } = useAppState()
  const manager = filters.persona !== 'csm'
  const steps = usePlans()(a.id)
  const open = openSteps(steps), done = steps.filter((s) => s.doneAt).sort((x, y) => y.doneAt! - x.doneAt!)
  const [adding, setAddingState] = useState(drafts.has(a.id))
  const [draft, setDraft] = useState(drafts.get(a.id) ?? { text: '', owner: a.csm, due: defaultDue(a) })
  const [follow, setFollow] = useState(true) // the manager's steps come back to them
  const [finishing, setFinishing] = useState<{ id: string; result: string } | null>(null)
  const [undo, setUndo] = useState<{ text: string; run: () => void } | null>(null)
  const [showDone, setShowDone] = useState(false)
  const addBtn = useRef<HTMLButtonElement>(null)
  const was = useRef(false)
  useEffect(() => { if (was.current && !adding) addBtn.current?.focus(); was.current = adding }, [adding])
  const keep = (v: Partial<typeof draft>) => { const next = { ...draft, ...v }; setDraft(next); if (next.text.trim()) drafts.set(a.id, next); else drafts.delete(a.id) }
  const reset = () => { drafts.delete(a.id); setDraft({ text: '', owner: a.csm, due: defaultDue(a) }); setAddingState(false) }
  const change = (text: string, run: () => void) => { const back = snapshot([a.id]); run(); setUndo({ text, run: back }) }
  const save = (e: React.FormEvent) => {
    e.preventDefault()
    if (!draft.text.trim()) return
    change('Step added', () => addSteps(a.id, [newStep({ text: draft.text.trim(), owner: draft.owner, due: draft.due < 0 ? null : draft.due, agreed: manager && follow })]))
    reset()
  }
  const suggest = () => change('Plan added: change anything that does not fit', () => { addSteps(a.id, suggestPlan(a).map((s) => newStep({ ...s, agreed: manager }))); window.setTimeout(() => document.querySelector<HTMLElement>('.drawer .plan li input')?.focus(), 60) })
  const line = (s: PlanStep) => {
    const d = dueIn(s)
    if (finishing?.id === s.id) return (
      <form className="edit-form" onSubmit={(e) => { e.preventDefault(); change('Done and logged', () => finishStep(a.id, s.id, finishing.result)); setFinishing(null) }} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setFinishing(null) } }}>
        <label className="small" htmlFor={`result-${s.id}`} style={{ flexBasis: '100%' }}>{s.text}: what happened?</label>
        <input id={`result-${s.id}`} className="input" autoFocus value={finishing.result} placeholder="One line (optional)" onChange={(e) => setFinishing({ id: s.id, result: e.target.value })} />
        <button className="btn btn-primary" type="submit">Done</button>
        <button className="btn" type="button" onClick={() => setFinishing(null)}>Cancel</button>
      </form>
    )
    return (
      <>
        <input type="checkbox" id={`step-${s.id}`} checked={false} onChange={() => (s.agreed ? setFinishing({ id: s.id, result: '' }) : change('Done', () => finishStep(a.id, s.id)))} />
        <label htmlFor={`step-${s.id}`}>
          <span>{s.text}</span>
          <span className="small muted">{s.owner} · <span className={d !== null && d < 0 ? 'warn-text' : undefined}>{dueWords(d)}</span>{s.agreed ? ` · agreed with ${MANAGER.split(' ')[0]}` : ''}</span>
        </label>
        <button type="button" className="icon-btn plan-x" aria-label={`Remove: ${s.text}`} title="Remove" onClick={() => change('Step removed', () => writePlan(a.id, planFor(a.id).filter((x) => x.id !== s.id)))}>×</button>
      </>
    )
  }
  const trouble = isRiskyCall(a.forecast) || isAtRisk(a)
  return (
    <div className="plan" data-signal="next-step" title={`Saved in this browser; in production the next step writes back to Salesforce ${SF_FIELD.nextStep}`}>
      {steps.length > 0 && <h4>Plan <span className="small muted">{done.length} of {steps.length} done</span></h4>}
      {open.length > 0 && <ul>{open.map((s) => <li key={s.id}>{line(s)}</li>)}</ul>}
      {!open.some((s) => !s.ask) && trouble && !adding && !done.some((s) => !s.ask) ? (
        <div className="plan-offer">
          <h4>Suggested plan</h4>
          <ul className="small">{suggestPlan(a).map((s) => <li key={s.text}>{s.text} <span className="muted">({s.owner}, {dueWords(s.due)})</span></li>)}</ul>
          <div className="plan-actions"><button type="button" className="btn btn-primary" onClick={suggest}>Use this plan</button><button ref={addBtn} type="button" className="link-btn add-step" onClick={() => { setUndo(null); setAddingState(true) }}>Write my own</button></div>
        </div>
      ) : adding ? (
        <form className="edit-form" onSubmit={save} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); reset() } }}>
          <StepFields a={a} id={`edit-${a.id}-nextStep`} {...draft} set={keep} autoFocus />
          {manager && <label className="small plan-follow"><input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} /> Follow up with me</label>}
          <button className="btn btn-primary" type="submit">Save</button>
          <button className="btn" type="button" onClick={reset}>Cancel</button>
        </form>
      ) : (
        <div className="plan-actions">
          <button ref={addBtn} type="button" className="link-btn edit-value add-step" onClick={() => { setUndo(null); setAddingState(true) }}>{open.length ? '+ Add a step' : '+ Add next step'}</button>
          {!open.some((s) => !s.ask) && trouble && <button type="button" className="link-btn" onClick={suggest}>Suggest a plan</button>}
          {done.length > 0 && <button type="button" className="link-btn" aria-expanded={showDone} onClick={() => setShowDone((x) => !x)}>{showDone ? 'Hide' : 'Show'} {done.length} done</button>}
        </div>
      )}
      {showDone && <ul className="small muted plan-done">{done.map((s) => <li key={s.id}>✓ {s.text}{s.result ? `: ${s.result}` : ''} ({s.owner})</li>)}</ul>}
      {undo && <div className="edit-meta small muted" role="status">{undo.text} · <button type="button" className="link-btn" onClick={() => { undo.run(); setUndo(null) }}>Undo</button></div>}
    </div>
  )
}
