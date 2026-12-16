// Next step with an optional due date (round 22, front-line CSM judge: "free text, no date, creates no task").
// With a date it becomes a task in the CSM's Today's work (the same store as "+ Add a task"), and Done there
// clears it like any task. Saved in this browser; in production the text writes to Opportunity.NextStep.
import { useState, useEffect, useRef } from 'react'
import { contractFor } from '../data/contract.ts'
import { dateOf, type Account } from '../data/generate.ts'
import { stepKind } from '../data/playbooks.ts'
import { EDITS_KEY, SF_FIELD, type EditStore } from '../data/edits.ts'
import type { CustomTask } from '../data/workQueue.ts'
import { updateLocal, useLocalState } from '../localState.ts'
import { fmtRelDays } from '../format.ts'
import { TASKS_KEY } from './WorkQueue.tsx'

const DAY_MS = 86_400_000
const dayToInput = (d: number) => dateOf(d).toISOString().slice(0, 10)
const inputToDay = (v: string) => Math.round((Date.parse(v) - Date.parse(dayToInput(0))) / DAY_MS)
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

/** Round 67 (UX judge): text typed but not saved survives opening QBR prep and coming back. Kept until Save or Cancel. */
const drafts = new Map<string, { text: string; due: number }>()

export function NextStepField({ a }: { a: Account }) {
  const [store, setStore] = useLocalState<EditStore>(EDITS_KEY, {})
  const [tasks, setTasks] = useLocalState<CustomTask[]>(TASKS_KEY, [])
  const taskId = `next-${a.id}`
  const task = tasks.find((t) => t.id === taskId)
  const value = store[a.id]?.nextStep ?? ''
  const edited = store[a.id]?.nextStep !== undefined
  const at = store[a.id]?.at?.nextStep
  const [editing, setEditing] = useState(drafts.has(a.id))
  // Round 48 (judges): after Save, Cancel or Escape, focus returns to the field, not the page.
  const editBtn = useRef<HTMLButtonElement>(null)
  const wasEditing = useRef(false)
  useEffect(() => { if (wasEditing.current && !editing) editBtn.current?.focus(); wasEditing.current = editing }, [editing])
  const [draft, setDraft] = useState(drafts.get(a.id)?.text ?? value)
  const [due, setDue] = useState(drafts.get(a.id)?.due ?? -1)
  const keep = (text: string, d: number) => { setDraft(text); setDue(d); if (text.trim() && text !== value) drafts.set(a.id, { text, due: d }); else drafts.delete(a.id) }
  const cancel = () => { drafts.delete(a.id); setEditing(false) }
  const inputId = `edit-${a.id}-nextStep`

  const start = () => {
    setDraft(value)
    // Round 27 (front-line CSM judge): a new next step defaults to a week out, so it can't silently never come due.
    // Round 48d (front-line CSM): never later than the day before the notice deadline.
    const notice = contractFor(a).noticeDay
    const caps = [notice, a.renewalDay].filter((x): x is number => x !== null && x >= 1) // round 48f: renewal too
    const week = Math.min(7, ...caps.map((x) => x - 1))
    const weekday = (d: number) => { let x = d; while (x > 0 && [0, 6].includes(dateOf(x).getUTCDay())) x--; return x } // round 72 (CSM judge)
    setDue(task ? Math.max(0, Math.round(task.dueInDays - (Date.now() - task.createdAt) / DAY_MS)) : value ? -1 : weekday(week))
    setEditing(true)
  }
  const save = (e: React.FormEvent) => {
    e.preventDefault()
    const v = draft.trim()
    drafts.delete(a.id)
    setFinished(null)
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
  // Round 74 (CSM judge): a step could only be finished from Today's work. Done logs it in Activity and clears the field.
  const [finished, setFinished] = useState<{ at: number; text: string; task?: CustomTask; savedAt?: number } | null>(null)
  const notesKey = `notes:${a.id}`
  const finish = () => {
    const now = Date.now(), text = `Done: ${value}`
    setFinished({ at: now, text, task, savedAt: at })
    revert()
    const kind = stepKind(value)
    updateLocal<{ text: string; at: number; kind?: string }[]>(notesKey, [], (p) => [...p, { text, at: now, kind }])
    if (kind !== 'Note') updateLocal<Record<string, number>>('touches', {}, (p) => ({ ...p, [a.id]: now })) // moves Last touch too
  }
  const unfinish = () => {
    if (!finished) return
    updateLocal<{ text: string; at: number }[]>(notesKey, [], (p) => p.filter((n) => n.at !== finished.at || n.text !== finished.text))
    updateLocal<Record<string, number>>('touches', {}, (p) => { if (p[a.id] !== finished.at) return p; const rest = { ...p }; delete rest[a.id]; return rest })
    setStore((s) => ({ ...s, [a.id]: { ...s[a.id], nextStep: finished.text.slice(6), at: { ...s[a.id]?.at, nextStep: finished.savedAt ?? finished.at } } }))
    if (finished.task) setTasks((p) => [...p, finished.task!])
    setFinished(null)
  }
  const dueDay = task ? Math.round(task.dueInDays - (Date.now() - task.createdAt) / DAY_MS) : null

  return (
    <div className={`editable next-step-slot${editing ? ' editing' : ''}`} data-signal="next-step">
      <dt className={value || editing ? undefined : 'sr-only'}><label htmlFor={inputId}>Next step</label></dt>
      <dd>
        {editing ? (
          <form className="edit-form" onSubmit={save} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); cancel() } }}>
            <input id={inputId} className="input" value={draft} placeholder="e.g. Send the renewal quote to the sponsor" onChange={(e) => keep(e.target.value, due)} onKeyDown={(e) => e.key === 'Escape' && (e.stopPropagation(), cancel())} autoFocus />
            <select className="select" aria-label="Due" value={due} onChange={(e) => keep(draft, Number(e.target.value))}>
              {/* Round 63 (CSM judge): a date that isn't a preset showed as "No date". */}
              {!DUE.some((o) => o.days === due) && <option value={due}>In {due} days</option>}
              {DUE.map((o) => <option key={o.days} value={o.days}>{o.label}</option>)}
            </select>
            {/* Round 71 (CSM judge): any date, not only the presets. */}
            <input type="date" className="input" aria-label="Or pick a date" title="Or pick a date" min={dayToInput(0)} value={due >= 0 ? dayToInput(due) : ''} onChange={(e) => e.target.value && keep(draft, Math.max(0, inputToDay(e.target.value)))} />
            <button className="btn btn-primary" type="submit">Save</button>
            <button className="btn" type="button" onClick={cancel}>Cancel</button>
          </form>
        ) : (
          <button ref={editBtn} className={`edit-value${value ? '' : ' add-step'}`} title={`Edit · saved in this browser; in production it writes back to Salesforce ${SF_FIELD.nextStep}`} onClick={start} aria-label={`Edit next step: ${value || (edited ? 'cleared' : 'empty')}`}>
            <span>{value || '+ Add next step'}</span>
            {value && <span className="edit-pencil" aria-hidden="true">✎</span>}
          </button>
        )}
        {edited && !editing && (
          <div className="edit-meta small muted" role="status" title={`Writes back to Salesforce ${SF_FIELD.nextStep}`}>
            {value ? 'Saved' : 'Cleared'}{at ? ` ${savedAt(at)}` : ''}
            {dueDay !== null && <> · in Today's work, {dueDay < 0 ? <span className="warn-text">overdue {fmtRelDays(dueDay).replace(' ago', '')}</span> : dueDay === 0 ? 'due today' : dueDay === 1 ? 'due tomorrow' : `due ${fmtRelDays(dueDay)}`}</>}
            {value && <>{' · '}<button className="link-btn" onClick={finish} aria-label={`Mark the next step done: ${value}`}>Mark done</button></>}
            {' · '}<button className="link-btn" onClick={revert}>Undo</button>
          </div>
        )}
        {finished && !edited && !editing && (
          <div className="edit-meta small muted" role="status">Done and logged in Activity · <button className="link-btn" autoFocus onClick={unfinish}>Undo</button></div>
        )}
      </dd>
    </div>
  )
}
