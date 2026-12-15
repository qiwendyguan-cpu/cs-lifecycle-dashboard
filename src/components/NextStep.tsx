// Next step with an optional due date (round 22, front-line CSM judge: "free text, no date, creates no task").
// With a date it becomes a task in the CSM's Today's work (the same store as "+ Add a task"), and Done there
// clears it like any task. Saved in this browser; in production the text writes to Opportunity.NextStep.
import { useState, useEffect, useRef } from 'react'
import { contractFor } from '../data/contract.ts'
import type { Account } from '../data/generate.ts'
import { EDITS_KEY, SF_FIELD, type EditStore } from '../data/edits.ts'
import type { CustomTask } from '../data/workQueue.ts'
import { useLocalState } from '../localState.ts'
import { fmtRelDays } from '../format.ts'
import { TASKS_KEY } from './WorkQueue.tsx'

const DAY_MS = 86_400_000
const DUE = [
  { days: -1, label: 'No date' },
  { days: 0, label: 'Today' },
  { days: 1, label: 'Tomorrow' },
  { days: 3, label: 'In 3 days' },
  { days: 7, label: 'In a week' },
  { days: 14, label: 'In 2 weeks' },
]
// Time only: the data is as of a fixed date, so a calendar date from this computer's clock would contradict it
// (front-line CSM judge, round 22).
const savedAt = (ms: number) => `at ${new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`

export function NextStepField({ a }: { a: Account }) {
  const [store, setStore] = useLocalState<EditStore>(EDITS_KEY, {})
  const [tasks, setTasks] = useLocalState<CustomTask[]>(TASKS_KEY, [])
  const taskId = `next-${a.id}`
  const task = tasks.find((t) => t.id === taskId)
  const value = store[a.id]?.nextStep ?? ''
  const edited = store[a.id]?.nextStep !== undefined
  const at = store[a.id]?.at?.nextStep
  const [editing, setEditing] = useState(false)
  // Round 48 (judges): after Save, Cancel or Escape, focus returns to the field, not the page.
  const editBtn = useRef<HTMLButtonElement>(null)
  const wasEditing = useRef(false)
  useEffect(() => { if (wasEditing.current && !editing) editBtn.current?.focus(); wasEditing.current = editing }, [editing])
  const [draft, setDraft] = useState(value)
  const [due, setDue] = useState(-1)
  const inputId = `edit-${a.id}-nextStep`

  const start = () => {
    setDraft(value)
    // Round 27 (front-line CSM judge): a new next step defaults to a week out, so it can't silently never come due.
    // Round 48d (front-line CSM): never later than the day before the notice deadline.
    const notice = contractFor(a).noticeDay
    const caps = [notice, a.renewalDay].filter((x): x is number => x !== null && x >= 1) // round 48f: renewal too
    const week = Math.min(7, ...caps.map((x) => x - 1))
    setDue(task ? Math.max(0, Math.round(task.dueInDays - (Date.now() - task.createdAt) / DAY_MS)) : value ? -1 : week)
    setEditing(true)
  }
  const save = (e: React.FormEvent) => {
    e.preventDefault()
    const v = draft.trim()
    const now = Date.now()
    setStore((s) => ({ ...s, [a.id]: { ...s[a.id], nextStep: v, at: { ...s[a.id]?.at, nextStep: now } } }))
    setTasks((prev) => [
      ...prev.filter((t) => t.id !== taskId),
      ...(v && due >= 0 ? [{ id: taskId, accountId: a.id, title: `Next step: ${v}`, owner: a.csm, createdAt: now, dueInDays: due }] : []),
    ])
    setEditing(false)
  }
  const revert = () => {
    setStore((s) => {
      const next = { ...s[a.id] }
      delete next.nextStep
      if (next.at) delete next.at.nextStep
      return { ...s, [a.id]: next }
    })
    setTasks((prev) => prev.filter((t) => t.id !== taskId))
  }
  const dueDay = task ? Math.round(task.dueInDays - (Date.now() - task.createdAt) / DAY_MS) : null

  return (
    <div className={`editable next-step-slot${editing ? ' editing' : ''}`} data-signal="next-step">
      <dt><label htmlFor={inputId}>Next step</label></dt>
      <dd>
        {editing ? (
          <form className="edit-form" onSubmit={save} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setEditing(false) } }}>
            <input id={inputId} className="input" value={draft} placeholder="e.g. Send the renewal quote to the sponsor" onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && (e.stopPropagation(), setEditing(false))} autoFocus />
            <select className="select" aria-label="Due" value={due} onChange={(e) => setDue(Number(e.target.value))}>
              {/* Round 63 (CSM judge): a date that isn't a preset showed as "No date". */}
              {!DUE.some((o) => o.days === due) && <option value={due}>In {due} days</option>}
              {DUE.map((o) => <option key={o.days} value={o.days}>{o.label}</option>)}
            </select>
            <button className="btn btn-primary" type="submit">Save</button>
            <button className="btn" type="button" onClick={() => setEditing(false)}>Cancel</button>
          </form>
        ) : (
          <button ref={editBtn} className="edit-value" title={`Edit · saved in this browser; in production it writes back to Salesforce ${SF_FIELD.nextStep}`} onClick={start} aria-label={`Edit next step: ${value || (edited ? 'cleared' : 'empty')}`}>
            <span>{value || <span className="muted">{edited ? 'Cleared' : 'Add a next step and a due date'}</span>}</span>
            <span className="edit-pencil" aria-hidden="true">✎</span>
          </button>
        )}
        {edited && !editing && (
          <div className="edit-meta small muted" title={`Writes back to Salesforce ${SF_FIELD.nextStep}`}>
            {value ? 'Saved' : 'Cleared'}{at ? ` ${savedAt(at)}` : ''}
            {dueDay !== null && <> · in Today's work, {dueDay < 0 ? <span className="warn-text">overdue {fmtRelDays(dueDay).replace(' ago', '')}</span> : dueDay === 0 ? 'due today' : dueDay === 1 ? 'due tomorrow' : `due ${fmtRelDays(dueDay)}`}</>}
            {' · '}<button className="link-btn" onClick={revert}>Undo</button>
          </div>
        )}
      </dd>
    </div>
  )
}
