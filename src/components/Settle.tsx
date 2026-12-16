// Closing work without a form (2026-12-15, user: the wrap-up, call logging and drafts were "too admin for CSM").
import { useState } from 'react'
import { ACCOUNTS, outstandingCheckpoint, type Account } from '../data/generate.ts'
import { PLAYBOOKS, answerStep, stepKind } from '../data/playbooks.ts'
import { respondent } from '../data/voc.ts'
import type { TeamItem } from '../data/workQueue.ts'
import { workId } from '../data/invoices.ts'
import { useLocalState } from '../localState.ts'
import { useCheckpointMarks } from './checkpoints.ts'
import { confirmRenewal } from './confirm.ts'
import { openStepsOf, playProgress, redated, usePlayedSignals, usePlays } from './Playbook.tsx'
import { updateLocal } from '../localState.ts'
import { MANAGER, addNote, finishStep, ownSteps, planFor, snapshot, writePlan, type LogNote, type PlanStep } from './plan.ts'
import type { PlayState } from './Playbook.tsx'
import { closePromises, overduePromises } from './promises.ts'

/** What was marked done here and closed for good, so a wrong click can be taken back after the message is gone (round 76, CSM). */
export interface DoneEntry { key: string; accountId: string; title: string; at: number; step?: string; was?: PlayState; cp?: number; sig?: string /* the survey signal this call answered */ }
const DONE_KEY = 'done-log'
export const useDoneLog = () => useLocalState<DoneEntry[]>(DONE_KEY, [])
const logDone = (i: TeamItem, more: Partial<DoneEntry> = {}) => updateLocal<DoneEntry[]>(DONE_KEY, [], (p) => [...p.filter((x) => x.key !== i.id + (more.step ?? '')), { key: i.id + (more.step ?? ''), accountId: i.accountId, title: i.title, at: Date.now(), ...more }])
export function useReopen() {
  const [, setPlays] = usePlays()
  const { closeCheckpoint } = useCheckpointMarks()
  return (e: DoneEntry) => {
    const cp = /^cp:.+:(\d+)$/.exec(e.key), play = /^(?:sig|step):(.+)$/.exec(e.key)
    if (e.key.startsWith('rc:')) { confirmRenewal(e.accountId, false); updateLocal<Record<string, unknown>>('work-queue', {}, (p) => { const n = { ...p }; delete n[e.key]; return n }) }
    if (cp) closeCheckpoint(e.accountId, +cp[1], false)
    else if (play) { if (e.cp) closeCheckpoint(e.accountId, e.cp, false); setPlays((p) => { const n = { ...p }; if (e.was) n[play[1]] = e.was; else delete n[play[1]]; return n }) }
    else if (e.step && e.sig) setPlays((p) => { const n = { ...p }; if (e.was) n[e.sig!] = e.was; else delete n[e.sig!]; return n })
    if (e.step) writePlan(e.accountId, planFor(e.accountId).map((s) => (s.id === e.step ? { ...s, doneAt: undefined, result: undefined } : s)))
    updateLocal<LogNote[]>(`notes:${e.accountId}`, [], (p) => p.filter((n) => Math.abs(n.at - e.at) > 1000))
    updateLocal<DoneEntry[]>(DONE_KEY, [], (p) => p.filter((x) => x.key !== e.key))
    updateLocal<Record<string, number>>('touches', {}, (p) => { if (Math.abs((p[e.accountId] ?? 0) - e.at) > 1000) return p; const n = { ...p }; delete n[e.accountId]; return n })
    if (play) updateLocal<Record<string, { at: number }>>('work-queue', {}, (p) => { const k = `inv:${workId(ACCOUNTS.find((a) => a.id === e.accountId)!)}`; if (!p[k] || Math.abs(p[k].at - e.at) > 1000) return p; const n = { ...p }; delete n[k]; return n })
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
    if (s?.type === 'Late payment' && ACCOUNTS.find((a) => a.id === id)!.daysPastDue <= 60) setMarks((p) => ({ ...p, [`inv:${workId(ACCOUNTS.find((a) => a.id === id)!)}`]: { status: 'done', at: Date.now() } }))
    const t = s?.type === 'Renewal checkpoint missed' ? outstandingCheckpoint(ACCOUNTS.find((a) => a.id === id)!)?.t : undefined
    if (t) closeCheckpoint(id, t, true)
    const call = s?.type === 'Detractor' ? planFor(id).find((x) => !x.doneAt && / about the NPS \d+$/.test(x.text)) : undefined
    if (call) writePlan(id, planFor(id).map((x) => (x.id === call.id ? { ...x, doneAt: Date.now() } : x)))
    if (s) {
      const answer = PLAYBOOKS[s.type][answerStep(s.type)].text, kind = stepKind(answer), a = ACCOUNTS.find((x) => x.id === id)!
      addNote(id, { text: `Done: ${i.title}`, at: Date.now(), kind, who: kind === 'Note' ? undefined : s.type === 'Detractor' ? respondent(a) ?? a.champion : /champion/i.test(answer) ? a.champion : undefined })
      logDone(i, { was: plays[s.id], cp: t }); const { steps } = playProgress(s, plays); const after = steps.map((v, j) => v || j === answerStep(s.type) || (j < answerStep(s.type) && PLAYBOOKS[s.type][j].owner === 'CSM') /* Finance ticks Finance's (round 83) */); setPlays((p) => ({ ...p, [s.id]: { ...p[s.id], steps: after, due: redated(s, after, p[s.id]?.due) } })); return t ? () => closeCheckpoint(id, t, false) : undefined }
    const late = i.id.startsWith('step:') ? signals.find((x) => x.id === i.id.slice(5)) : undefined
    if (late) { logDone(i, { was: plays[late.id] }); const at = openStepsOf(late, plays)[0]?.i, { steps } = playProgress(late, plays); setPlays((p) => ({ ...p, [late.id]: { ...p[late.id], steps: steps.map((v, j) => v || j === at) } })); return }
    if (i.id.startsWith('task:next-')) { const step = ownSteps(planFor(id))[0]; if (step) { const det = / about the NPS \d+$/.test(step.text) ? signals.find((x) => x.accountId === id && x.type === 'Detractor' && x.status === 'Open') : undefined; logDone(i, { step: step.id, title: step.text, ...(det ? { sig: det.id, was: plays[det.id] } : {}) }); finishStep(id, step.id, result) } return }
    setMarks((p) => ({ ...p, [i.id]: { status: 'done', at: Date.now() } }))
    if (i.id.startsWith('rc:')) { logDone(i, { title: /^Confirm/.test(i.title) ? `${i.title} (forecast set to Commit)` : i.title }); confirmRenewal(id, true); return () => confirmRenewal(id, false) }
  }
}

/** The manager asked where something stands: one box, and the answer goes back to them. */
export function Answer({ a, step, onClose, onSaved }: { a: Account; step: PlanStep; onClose: () => void; onSaved: (s: { text: string; undo: () => void }) => void }) {
  const [text, setText] = useState('')
  return (
    <form className="wrap-up" onSubmit={(e) => { e.preventDefault(); if (!text.trim()) return; const undo = snapshot([a.id]); finishStep(a.id, step.id, text); onSaved({ text: `${MANAGER.split(' ')[0]} will see your answer under “Asked or agreed” and in your next 1:1`, undo }) }} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }}>
      <label><span className="wrap-q">{step.text}</span><textarea className="input" rows={2} value={text} onChange={(e) => setText(e.target.value)} autoFocus placeholder="One line is enough" /></label>
      <div className="plan-actions"><button type="submit" className="btn btn-primary" disabled={!text.trim()}>Answer {MANAGER.split(' ')[0]}</button><button type="button" className="btn" onClick={onClose}>Cancel</button></div>
    </form>
  )
}
