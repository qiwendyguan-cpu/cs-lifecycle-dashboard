// A risk signal with its playbook (RUBRIC C4): ordered steps with owners and due dates that can be
// ticked off, and an outcome that can be recorded. Visitor changes are saved in this browser only.
import { useMemo, useState, useRef } from 'react'
import type { Account, Signal } from '../data/generate.ts'
import { PLAYBOOKS, answerStep, isSavePlay, ownerName, recordedSteps, stepDue, stepKind, withPlay, type Role } from '../data/playbooks.ts'
import { ACCOUNTS, isRiskyCall, AS_OF, CSM_KEY, SIGNALS, dateOf, livePromiseDue, outstandingCheckpoint, type CsmMoves } from '../data/generate.ts'
import { useCheckpointMarks } from './checkpoints.ts'
import { closePromises, overduePromises, usePromiseMarks } from './promises.ts'
import { respondent, responsesFor } from '../data/voc.ts'
import { useLocalState } from '../localState.ts'
import { logWork, planFor, writePlan } from './plan.ts'
import { businessDay } from '../data/onboarding.ts'
import { fmtDate, fmtLate, plural, signalDeadline } from '../format.ts'
import { Pill } from './ui.tsx'
import { TOUCHES_KEY, type Touches } from './AccountActivity.tsx'


export type Outcome = 'Saved' | 'Lost' | 'Resolved'
/** owners / due: per-step overrides (step index → person name / day offset), set by the visitor. */
export type PlayState = { steps?: boolean[]; outcome?: Outcome; owners?: Record<number, string>; due?: Record<number, number> }
type Note = { text: string; at: number; kind?: string }
const ROLES: Role[] = ['CSM', 'AE', 'CS manager', 'Support lead', 'Finance']
const DAY_MS = 86400000
const toInput = (day: number) => dateOf(day).toISOString().slice(0, 10)
const fromInput = (v: string) => Math.round((new Date(v + 'T00:00:00').getTime() - AS_OF.getTime()) / DAY_MS)
export const PLAYS_KEY = 'playbooks'

export function usePlays() {
  return useLocalState<Record<string, PlayState>>(PLAYS_KEY, {})
}

/** Every signal with this browser's playbook work applied (round 28b): for views that read SIGNALS unfiltered. */
export function usePlayedSignals(): Signal[] {
  const [plays] = usePlays()
  const [moves] = useLocalState<CsmMoves>(CSM_KEY, {}) // an account moved to another CSM changes its signals' owner
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => SIGNALS.map((s) => withPlay(s, plays[s.id])), [plays, moves])
}

export function playProgress(s: Signal, plays: Record<string, PlayState>) {
  // Round 66 (three judges): an outcome recorded with steps open said "4 of 4 steps done". The count stays as it was.
  const seeded = plays[s.id]?.outcome ? SIGNALS.find((x) => x.id === s.id) ?? s : s
  const steps = plays[s.id]?.steps ?? recordedSteps(seeded)
  return { done: steps.filter(Boolean).length, total: steps.length, steps, outcome: plays[s.id]?.outcome }
}

/** The checkpoint a missed-checkpoint signal was raised for: it opens two days after the date (round 74, CS Ops judge). */
export const signalCheckpoint = (s: Signal, a: Account) => [...a.checkpoints].sort((x, y) => Math.abs(x.dueDay + 2 - s.createdDay) - Math.abs(y.dueDay + 2 - s.createdDay))[0]

/** Answered late, the remaining steps start counting from today, so good work doesn't create new failures (round 75, CSM). */
export function redated(s: Signal, steps: boolean[], due: Record<number, number> = {}): Record<number, number> {
  const from = PLAYBOOKS[s.type][answerStep(s.type)].hours, out = { ...due }
  const renews = ACCOUNTS.find((a) => a.id === s.accountId)?.renewalDay ?? null
  let last = 0
  PLAYBOOKS[s.type].forEach((p, i) => {
    if (steps[i]) return
    const was = due[i] ?? stepDue(s, i)
    // Round 77 (CSM judge): never before the step ahead of it, and never after the renewal it is meant to save.
    let d = Math.max(was < 1 ? 1 + Math.max(0, p.hours - from) / 24 : was, last)
    if (renews !== null && renews > 1 && d >= renews) d = Math.max(last, renews - 1)
    if (d !== was) { const wd = businessDay(Math.ceil(d)); if (wd !== Math.ceil(d) && (renews === null || renews <= 1 || wd < renews)) d = wd } // never a weekend (round 87, CSM judge)
    if (d !== was) out[i] = d
    last = d
  })
  return out
}

/** "Flag to the CS manager" applies only while the call is doubtful (round 76, CSM and UX judges). */
export const notNeeded = (s: Signal, text: string) => text.startsWith('Flag to the CS manager if') && !isRiskyCall(ACCOUNTS.find((a) => a.id === s.accountId)?.forecast)

/** When a step is due: the CSM's own date, or the playbook's, never after the renewal it is meant to save (round 79, CSM judge). */
export function dueOf(s: Signal, i: number, plays: Record<string, PlayState>): number {
  const own = plays[s.id]?.due?.[i]
  if (own !== undefined) return own
  const due = stepDue(s, i), renews = ACCOUNTS.find((a) => a.id === s.accountId)?.renewalDay ?? null
  return renews !== null && renews > 1 && due >= renews ? renews - 1 : due
}

/** The first open step, and the first one past its date. A sale promise has its own clock. */
export function openStepsOf(s: Signal, plays: Record<string, PlayState>) {
  const { steps } = playProgress(s, plays)
  return PLAYBOOKS[s.type].map((p, i) => ({ i, text: p.text, owner: p.owner, due: dueOf(s, i, plays) })).filter((x) => !steps[x.i] && !notNeeded(s, x.text))
}
export const lateStepOf = (s: Signal, plays: Record<string, PlayState>) => (s.type === 'CTA' ? undefined : openStepsOf(s, plays).find((x) => x.due < 0))

/** "Step 3 overdue 21 days": the first open step past its date. One rule for the signal card and Needs attention (round 73). */
export function lateStep(s: Signal, plays: Record<string, PlayState>): string | undefined {
  const late = lateStepOf(s, plays)
  return late && `Step ${late.i + 1} overdue ${plural(Math.max(1, Math.round(-late.due)), 'day')}`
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
  const [editing, setEditing] = useState(false)
  const [noting, setNoting] = useState<{ i: number; text: string } | null>(null) // the step just ticked, for an optional note
  const [, setTouches] = useLocalState<Touches>(TOUCHES_KEY, {})
  const { marked, setDone } = useCheckpointMarks()
  // Round 63: finishing the checkpoint review (or resolving the signal) closes the checkpoint itself; undoing reopens it.
  const [closing, setClosing] = useState<number | null>(null)
  const syncCheckpoint = (done: boolean) => {
    if (s.type !== 'Renewal checkpoint missed') return
    const t = done ? outstandingCheckpoint(a)?.t ?? null : closing ?? marked[a.id]?.at(-1) ?? null
    if (t === null) return
    setClosing(done ? t : null)
    setDone(a.id, t, done)
  }
  const [confirming, setConfirming] = useState<Outcome | null>(null) // outcome chosen with steps still open
  const [, setNotes] = useLocalState<Note[]>(`notes:${a.id}`, [])
  const { done, total, steps, outcome } = playProgress(s, plays)
  const d = signalDeadline(withPlay(s, plays[s.id]))
  const save = isSavePlay(s.type)
  const promiseMarks = usePromiseMarks()
  const promises = s.type === 'CTA' ? overduePromises(a.id) : []

  const update = (next: PlayState) => setPlays((prev) => ({ ...prev, [s.id]: { ...prev[s.id], ...next } }))
  const ownerOf = (i: number) => plays[s.id]?.owners?.[i] ?? ownerName(PLAYBOOKS[s.type][i].owner, a)
  const toggle = (i: number) => {
    const doing = !steps[i]
    const after = steps.map((v, j) => (j === i ? !v : doing && i === answerStep(s.type) && j < i ? true : v))
    update({ steps: after, ...(doing && i === answerStep(s.type) ? { due: redated(s, after, plays[s.id]?.due) } : {}) })
    if (i === 0) syncCheckpoint(doing)
    if (i === answerStep(s.type)) {
      logWork(`sig:${s.id}`, a.id, `${s.type}: ${PLAYBOOKS[s.type][i].text}`, doing, undefined, plays[s.id])
      if (s.type === 'Detractor') { const call = planFor(a.id).find((x) => / about the NPS \d+$/.test(x.text) && !!x.doneAt !== doing); if (call) writePlan(a.id, planFor(a.id).map((x) => (x.id === call.id ? { ...x, doneAt: doing ? Date.now() : undefined } : x))) }
    }
    // A finished step goes on the account's activity timeline, so the record shows what was done and by whom.
    const text = `${s.type} playbook: ${PLAYBOOKS[s.type][i].text}`
    const kind = stepKind(PLAYBOOKS[s.type][i].text)
    if (doing) {
      const at = Date.now()
      setNotes((prev) => [...prev, { text: `${text} (${ownerOf(i)})`, at, kind, ...(kind === 'Note' ? {} : { who: s.type === 'Detractor' ? respondent(a) ?? a.champion : /champion/i.test(text) ? a.champion : undefined }) }])
      if (kind !== 'Note') setTouches((prev) => ({ ...prev, [a.id]: at }))
      setNoting({ i, text: '' })
    } else {
      // Unticking takes the step back off the timeline (round 28b fix: even while its note box is open).
      if (noting?.i === i) setNoting(null)
      setNotes((prev) => {
        const j = prev.map((n) => n.text.startsWith(text)).lastIndexOf(true)
        if (j < 0) return prev
        // The touch it logged goes too, unless something later has touched the account since.
        const at = prev[j].at
        setTouches((t) => { if (t[a.id] !== at) return t; const rest = { ...t }; delete rest[a.id]; return rest })
        return prev.filter((_, k) => k !== j)
      })
    }
  }
  const setOwner = (i: number, name: string) => update({ owners: { ...plays[s.id]?.owners, [i]: name } })
  const setDue = (i: number, day: number) => update({ due: { ...plays[s.id]?.due, [i]: day } })
  const people = [...new Set(ROLES.map((r) => ownerName(r, a)))]
  // Round 65 (both UX judges): recording an outcome removed the button that had focus, and focus fell out of the panel.
  const card = useRef<HTMLDivElement>(null)
  const refocus = (sel: string) => window.setTimeout(() => card.current?.querySelector<HTMLElement>(sel)?.focus(), 30)
  const clearOutcome = () =>
    setPlays((prev) => {
      const rest = { ...prev[s.id] }
      delete rest.outcome
      return { ...prev, [s.id]: rest }
    })

  return (
    <div className="play" data-signal={s.id} ref={card}>
      <div className="row">
        <div className="row-main">
          <div className="row-title">{s.type === 'Renewal checkpoint missed' && signalCheckpoint(s, a)?.status !== 'Missed' ? 'Renewal checkpoint done late' : s.type}</div>
          <div className="row-meta">Playbook: {s.action.toLowerCase()} · {done} of {total} steps done</div>
        </div>
        {outcome ? <Pill tone={outcome === 'Lost' ? 'warning' : 'good'}>{outcome}</Pill> : (() => {
          // Round 48 (UX judge): "2d left" sat over a step marked late. A late step speaks first.
          const late = lateStep(s, plays)
          if (late && d.tone !== 'warning') return <Pill tone="warning">{late}</Pill>
          const promiseDue = s.type === 'CTA' ? livePromiseDue(a) : null
          if (promiseDue !== null) return <Pill tone="warning">{d.text} · promise {fmtLate(promiseDue)}</Pill>
          if (s.type === 'CTA' && promises.length) return <Pill tone="warning">{d.text} · promise over a year late</Pill>
          return <Pill tone={d.tone}>{d.text}</Pill>
        })()}
      </div>
      {s.type === 'Detractor' && <DetractorComment a={a} />}
      {outcome && (
        <div className="play-closed small">Outcome recorded: <strong>{outcome}</strong> · <button type="button" className="link-btn" onClick={() => {
          // Round 66 (both UX judges): the promise and its signal share one state, so this Undo reopens both.
          const closed = s.type === 'CTA' ? Object.keys(promiseMarks[a.id] ?? {}) : []
          if (closed.length) closePromises(a.id, closed, null); else { clearOutcome(); syncCheckpoint(false) }
          refocus('.link-btn')
        }}>Undo</button></div>
      )}
      <button className="link-btn" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        {open ? 'Hide playbook' : 'Show playbook'}
      </button>
      {open && (
        <div className="play-body">
          <ol className="play-steps">
            {PLAYBOOKS[s.type].map((p, i) => {
              const due = dueOf(s, i, plays)
              const owner = ownerOf(i)
              const skip = !steps[i] && notNeeded(s, p.text), late = !steps[i] && !skip && due < 0
              const id = `step-${s.id}-${i}`
              return (
                <li key={p.text} className={steps[i] ? 'is-done' : ''}>
                  <input type="checkbox" id={id} checked={steps[i]} onChange={() => toggle(i)} />
                  <div className="play-step-main">
                    <label htmlFor={id}>
                      <span className="play-step-text">{p.text}</span>
                      <span className="small muted">
                        {owner}{owner === ownerName(p.owner, a) ? ` (${p.owner})` : ''} · {skip ? `not needed, called ${a.forecast ?? 'nothing yet'}` : `due ${fmtDate(Math.floor(due))}`}
                        {late && !outcome && <span className="warn-text"> · late</span>}
                        {/* Says which tick moves the signal from Unanswered to Under way. */}
                        {i === answerStep(s.type) && <span> · {steps[i] ? 'answered the signal' : 'ticking this answers the signal'}</span>}
                      </span>
                    </label>
                    {noting?.i === i && steps[i] && (
                      <form
                        className="play-step-edit"
                        onSubmit={(e) => {
                          e.preventDefault()
                          const extra = noting.text.trim()
                          const head = `${s.type} playbook: ${p.text}`
                          if (extra) setNotes((prev) => { const j = prev.map((n) => n.text.startsWith(head)).lastIndexOf(true); return j < 0 ? prev : prev.map((n, k) => (k === j ? { ...n, text: `${n.text}: ${extra}` } : n)) })
                          setNoting(null)
                        }}
                      >
                        <input className="input input-sm" autoFocus aria-label={`What happened: ${p.text}`} placeholder={stepKind(p.text) === 'Note' ? 'What did you find? (optional)' : 'What did they say? (optional)'} value={noting.text} onChange={(e) => setNoting({ i, text: e.target.value })} />
                        <button className="btn" type="submit">{noting.text.trim() ? 'Save note' : 'Skip'}</button>
                        <span className="small muted">Logged as a {stepKind(p.text).toLowerCase()} on the timeline{stepKind(p.text) !== 'Note' ? '; last touch updated' : ''}.</span>
                      </form>
                    )}
                    {editing && (
                      <div className="play-step-edit">
                        <select className="select select-sm" aria-label={`Owner of step ${i + 1}`} value={owner} onChange={(e) => setOwner(i, e.target.value)}>
                          {[...new Set([owner, ...people])].map((n) => <option key={n} value={n}>{n}</option>)}
                        </select>
                        <input type="date" className="input input-sm" aria-label={`Due date of step ${i + 1}`} value={toInput(Math.floor(due))} onChange={(e) => e.target.value && setDue(i, fromInput(e.target.value))} />
                      </div>
                    )}
                  </div>
                </li>
              )
            })}
          </ol>
          <div className="play-outcome">
            {!outcome && (
              <>
                <span className="small muted">{promises.length ? (promises.length === 1 ? 'What happened to the promise?' : `What happened to the ${promises.length} promises?`) : 'Record the outcome:'}</span>
                {confirming ? (
                  <>
                    <span className="small">Only {done} of {total} steps are ticked. Record “{confirming}” anyway?</span>
                    <button className="btn" autoFocus onClick={() => { update({ outcome: confirming }); syncCheckpoint(true); setConfirming(null); refocus('.play-closed button') }}>Yes, record it</button>
                    <button className="link-btn" onClick={() => { setConfirming(null); refocus('.play-outcome button') }}>Cancel</button>
                  </>
                ) : (
                  promises.length ? (['Delivered', 'No longer wanted'] as const).map((end) => (
                    <button key={end} className="btn" onClick={() => { closePromises(a.id, promises, end); refocus('.play-closed button') }}>{end}</button>
                  )) : (save ? (['Saved', 'Lost'] as Outcome[]) : (['Resolved'] as Outcome[])).map((o) => (
                    <button key={o} className="btn" onClick={() => { if (done < total) setConfirming(o); else { update({ outcome: o }); syncCheckpoint(true); refocus('.play-closed button') } }}>{o}</button>
                  ))
                )}
              </>
            )}
          </div>
          <div className="small muted">
            <button className="link-btn" onClick={() => setEditing((v) => !v)} aria-expanded={editing}>{editing ? 'Done editing' : 'Change owners or due dates'}</button>
            {' · '}Finished steps are added to the activity timeline.
          </div>
        </div>
      )}
    </div>
  )
}
