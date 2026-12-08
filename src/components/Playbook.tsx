// A risk signal with its playbook (RUBRIC C4): ordered steps with owners and due dates that can be
// ticked off, and an outcome that can be recorded. Visitor changes are saved in this browser only.
import { useState } from 'react'
import type { Account, Signal } from '../data/generate.ts'
import { PLAYBOOKS, isSavePlay, ownerName, recordedSteps } from '../data/playbooks.ts'
import { responsesFor } from '../data/voc.ts'
import { useLocalState } from '../localState.ts'
import { fmtDate, signalDeadline } from '../format.ts'
import { Pill } from './ui.tsx'

export type Outcome = 'Saved' | 'Lost' | 'Resolved'
export type PlayState = { steps?: boolean[]; outcome?: Outcome }
export const PLAYS_KEY = 'playbooks'

export function usePlays() {
  return useLocalState<Record<string, PlayState>>(PLAYS_KEY, {})
}

export function playProgress(s: Signal, plays: Record<string, PlayState>) {
  const steps = plays[s.id]?.steps ?? recordedSteps(s)
  return { done: steps.filter(Boolean).length, total: steps.length, steps, outcome: plays[s.id]?.outcome }
}

/** The evidence behind a Detractor signal: the latest survey reply, so "read the comment" has a comment to read. */
function DetractorComment({ a }: { a: Account }) {
  const latest = responsesFor(a).at(-1)
  if (!latest) return null
  return (
    <blockquote className="evidence small">
      NPS {latest.score} from {latest.who}, {fmtDate(latest.day)}: “{latest.comment}”
    </blockquote>
  )
}

export function SignalPlaybook({ s, a }: { s: Signal; a: Account }) {
  const [plays, setPlays] = usePlays()
  const [open, setOpen] = useState(s.status === 'Open')
  const { done, total, steps, outcome } = playProgress(s, plays)
  const d = signalDeadline(s)
  const save = isSavePlay(s.type)

  const update = (next: PlayState) => setPlays((prev) => ({ ...prev, [s.id]: { ...prev[s.id], ...next } }))
  const toggle = (i: number) => update({ steps: steps.map((v, j) => (j === i ? !v : v)) })
  const clearOutcome = () =>
    setPlays((prev) => {
      const rest = { ...prev[s.id] }
      delete rest.outcome
      return { ...prev, [s.id]: rest }
    })

  return (
    <div className="play">
      <div className="row">
        <div className="row-main">
          <div className="row-title">{s.type}</div>
          <div className="row-meta">Playbook: {s.action.toLowerCase()} · {done} of {total} steps done</div>
        </div>
        {outcome ? <Pill tone={outcome === 'Lost' ? 'critical' : 'good'}>{outcome}</Pill> : <Pill tone={d.tone}>{d.text}</Pill>}
      </div>
      {s.type === 'Detractor' && <DetractorComment a={a} />}
      <button className="link-btn" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        {open ? 'Hide playbook' : 'Show playbook'}
      </button>
      {open && (
        <div className="play-body">
          <ol className="play-steps">
            {PLAYBOOKS[s.type].map((p, i) => {
              const due = s.createdDay + p.hours / 24
              const late = !steps[i] && due < 0
              const id = `step-${s.id}-${i}`
              return (
                <li key={p.text} className={steps[i] ? 'is-done' : ''}>
                  <input type="checkbox" id={id} checked={steps[i]} onChange={() => toggle(i)} />
                  <label htmlFor={id}>
                    <span className="play-step-text">{p.text}</span>
                    <span className="small muted">
                      {ownerName(p.owner, a)} ({p.owner}) · due {fmtDate(Math.floor(due))}
                      {late && <span className="danger-text"> · late</span>}
                    </span>
                  </label>
                </li>
              )
            })}
          </ol>
          <div className="play-outcome">
            {outcome ? (
              <>
                <span className="small">Outcome recorded: <strong>{outcome}</strong></span>
                <button className="link-btn" onClick={clearOutcome}>Undo</button>
              </>
            ) : (
              <>
                <span className="small muted">Record the outcome:</span>
                {save ? (
                  <>
                    <button className="btn" onClick={() => update({ outcome: 'Saved' })}>Saved</button>
                    <button className="btn" onClick={() => update({ outcome: 'Lost' })}>Lost</button>
                  </>
                ) : (
                  <button className="btn" onClick={() => update({ outcome: 'Resolved' })}>Resolved</button>
                )}
              </>
            )}
          </div>
          <div className="small muted">Ticks and outcomes are saved in this browser only.</div>
        </div>
      )}
    </div>
  )
}
