// Closing work without a form (2026-12-15, user: the wrap-up, call logging and drafts were "too admin for CSM").
import { useState } from 'react'
import type { Account } from '../data/generate.ts'
import { answerStep } from '../data/playbooks.ts'
import type { TeamItem } from '../data/workQueue.ts'
import { useLocalState } from '../localState.ts'
import { useCheckpointMarks } from './checkpoints.ts'
import { playProgress, redated, usePlayedSignals, usePlays } from './Playbook.tsx'
import { MANAGER, finishStep, openSteps, planFor, snapshot, type PlanStep } from './plan.ts'
import { closePromises, overduePromises } from './promises.ts'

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
    if (cp) { closeCheckpoint(id, +cp[1], true); return () => closeCheckpoint(id, +cp[1], false) }
    const s = i.id.startsWith('sig:') ? signals.find((x) => x.id === i.id.slice(4)) : undefined
    if (i.id.startsWith('promise:') || s?.type === 'CTA') { const texts = overduePromises(id); closePromises(id, texts, 'Delivered'); return () => closePromises(id, texts, null) }
    if (s) { const { steps } = playProgress(s, plays); const after = steps.map((v, j) => v || j <= answerStep(s.type)); setPlays((p) => ({ ...p, [s.id]: { ...p[s.id], steps: after, due: redated(s, after, p[s.id]?.due) } })); return }
    if (i.id.startsWith('task:next-')) { const step = openSteps(planFor(id))[0]; if (step) finishStep(id, step.id, result); return }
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
