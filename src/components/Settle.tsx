// Closing work without a form (2026-12-15, user: the wrap-up, call logging and drafts were "too admin for CSM").
import { useState } from 'react'
import { ACCOUNTS, outstandingCheckpoint, type Account } from '../data/generate.ts'
import { answerStep } from '../data/playbooks.ts'
import type { TeamItem } from '../data/workQueue.ts'
import { useLocalState } from '../localState.ts'
import { useCheckpointMarks } from './checkpoints.ts'
import { lateStepOf, playProgress, redated, usePlayedSignals, usePlays } from './Playbook.tsx'
import { updateLocal } from '../localState.ts'
import { MANAGER, finishStep, openSteps, planFor, snapshot, writePlan, type LogNote, type PlanStep } from './plan.ts'
import type { PlayState } from './Playbook.tsx'
import { closePromises, overduePromises } from './promises.ts'

/** What was marked done here and closed for good, so a wrong click can be taken back after the message is gone (round 76, CSM). */
export interface DoneEntry { key: string; accountId: string; title: string; at: number; step?: string; was?: PlayState; cp?: number }
const DONE_KEY = 'done-log'
export const useDoneLog = () => useLocalState<DoneEntry[]>(DONE_KEY, [])
const logDone = (i: TeamItem, more: Partial<DoneEntry> = {}) => updateLocal<DoneEntry[]>(DONE_KEY, [], (p) => [...p.filter((x) => x.key !== i.id), { key: i.id, accountId: i.accountId, title: i.title, at: Date.now(), ...more }])
export function useReopen() {
  const [, setPlays] = usePlays()
  const { closeCheckpoint } = useCheckpointMarks()
  return (e: DoneEntry) => {
    const cp = /^cp:.+:(\d+)$/.exec(e.key), play = /^(?:sig|step):(.+)$/.exec(e.key)
    if (cp) closeCheckpoint(e.accountId, +cp[1], false)
    else if (play) { if (e.cp) closeCheckpoint(e.accountId, e.cp, false); setPlays((p) => { const n = { ...p }; if (e.was) n[play[1]] = e.was; else delete n[play[1]]; return n }) }
    else if (e.step) writePlan(e.accountId, planFor(e.accountId).map((s) => (s.id === e.step ? { ...s, doneAt: undefined, result: undefined } : s)))
    updateLocal<LogNote[]>(`notes:${e.accountId}`, [], (p) => p.filter((n) => Math.abs(n.at - e.at) > 1000))
    updateLocal<DoneEntry[]>(DONE_KEY, [], (p) => p.filter((x) => x.key !== e.key))
    // Whatever was put off with it comes back too.
    updateLocal<Record<string, { status: string; at: number }>>('work-queue', {}, (p) => Object.fromEntries(Object.entries(p).filter(([, m]) => !(m.status === 'snoozed' && Math.abs(m.at - e.at) < 1000))))
  }
}

/** Closes one work item as far as a conversation can: a signal is answered (its playbook carries on), a checkpoint is done,
 *  a plan step is finished. `undo` takes back what lives outside the browser store. */
export function useSettle() {
  const [plays, setPlays] = usePlays()
  const signals = usePlayedSignals()
  const [, setMarks] = useLocalState<Record<string, { status: 'done' | 'snoozed'; until?: number; at: number }>>('work-queue', {})
  const { closeCheckpoint } = useCheckpointMarks()
  return (i: TeamItem, result = ''): (() => void) | undefined => {
    const id = i.accountId
    const cp = /^cp:.+:(\d+)$/.exec(i.id)
    if (cp) { logDone(i); closeCheckpoint(id, +cp[1], true); return () => closeCheckpoint(id, +cp[1], false) }
    const s = i.id.startsWith('sig:') ? signals.find((x) => x.id === i.id.slice(4)) : undefined
    if (i.id.startsWith('promise:') || s?.type === 'CTA') { const texts = overduePromises(id); closePromises(id, texts, 'Delivered'); return () => closePromises(id, texts, null) }
    const t = s?.type === 'Renewal checkpoint missed' ? outstandingCheckpoint(ACCOUNTS.find((a) => a.id === id)!)?.t : undefined
    if (t) closeCheckpoint(id, t, true)
    if (s) { logDone(i, { was: plays[s.id], cp: t }); const { steps } = playProgress(s, plays); const after = steps.map((v, j) => v || j <= answerStep(s.type)); setPlays((p) => ({ ...p, [s.id]: { ...p[s.id], steps: after, due: redated(s, after, p[s.id]?.due) } })); return t ? () => closeCheckpoint(id, t, false) : undefined }
    const late = i.id.startsWith('step:') ? signals.find((x) => x.id === i.id.slice(5)) : undefined
    if (late) { logDone(i, { was: plays[late.id] }); const at = lateStepOf(late, plays)?.i, { steps } = playProgress(late, plays); setPlays((p) => ({ ...p, [late.id]: { ...p[late.id], steps: steps.map((v, j) => v || j === at) } })); return }
    if (i.id.startsWith('task:next-')) { const step = openSteps(planFor(id))[0]; if (step) { logDone(i, { step: step.id, title: step.text }); finishStep(id, step.id, result) } return }
    setMarks((p) => ({ ...p, [i.id]: { status: 'done', at: Date.now() } }))
  }
}

/** The manager asked where something stands: one box, and the answer goes back to them. */
export function Answer({ a, step, onClose, onSaved }: { a: Account; step: PlanStep; onClose: () => void; onSaved: (s: { text: string; undo: () => void }) => void }) {
  const [text, setText] = useState('')
  return (
    <form className="wrap-up" onSubmit={(e) => { e.preventDefault(); if (!text.trim()) return; const undo = snapshot([a.id]); finishStep(a.id, step.id, text); onSaved({ text: `${MANAGER.split(' ')[0]} will see your answer under “Agreed with me” and in your next 1:1`, undo }) }} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }}>
      <label><span className="wrap-q">{step.text}</span><textarea className="input" rows={2} value={text} onChange={(e) => setText(e.target.value)} autoFocus placeholder="One line is enough" /></label>
      <div className="plan-actions"><button type="submit" className="btn btn-primary" disabled={!text.trim()}>Answer {MANAGER.split(' ')[0]}</button><button type="button" className="btn" onClick={onClose}>Cancel</button></div>
    </form>
  )
}
