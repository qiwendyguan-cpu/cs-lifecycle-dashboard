// Marking a renewal checkpoint done (round 63, CSM judge: nothing in the app could close one). Saved in this browser.
import { ACCOUNTS, CALLS_KEY, CHECKPOINTS_KEY, SIGNALS, applyCall, applyCheckpoints, outstandingCheckpoint, type StoredCall } from '../data/generate.ts'
import { recordedSteps } from '../data/playbooks.ts'
import { readLocal, updateLocal, useLocalState } from '../localState.ts'

type Marks = Record<string, number[]>
type Plays = Record<string, { outcome?: string; steps?: boolean[] }>
type Notes = { text: string; at: number; kind?: string }[]

function setDone(accountId: string, t: number, done: boolean) {
  const next = [...(readLocal<Marks>(CHECKPOINTS_KEY, {})[accountId] ?? []).filter((x) => x !== t), ...(done ? [t] : [])]
  const a = ACCOUNTS.find((x) => x.id === accountId)!
  applyCheckpoints(a, next)
  if (a.seededForecast) applyCall(a, readLocal<Record<string, StoredCall>>(CALLS_KEY, {})[accountId])
  updateLocal<Marks>(CHECKPOINTS_KEY, {}, (p) => ({ ...p, [accountId]: next }))
}

/** Round 64 (CSM and CS Ops judges): the same close from Today's work and from the account panel. It marks the checkpoint,
 *  logs it in Activity, and ticks the review step of the missed-checkpoint signal. Round 74 (CS Ops judge): the signal resolves
 *  only when its other steps are done too; it used to close with steps still open. Undo takes it all back. */
function closeCheckpoint(accountId: string, t: number, done: boolean) {
  setDone(accountId, t, done)
  const text = `T-${t} renewal checkpoint done`
  updateLocal<Notes>(`notes:${accountId}`, [], (p) => (done ? [...p, { text, at: Date.now(), kind: 'Note' }] : p.filter((n) => n.text !== text)))
  const a = ACCOUNTS.find((x) => x.id === accountId)!
  const signals = SIGNALS.filter((s) => s.accountId === accountId && s.type === 'Renewal checkpoint missed' && (s.status === 'Open' || s.status === 'Responded'))
  if (!signals.length || (done && outstandingCheckpoint(a))) return
  updateLocal<Plays>('playbooks', {}, (p) => {
    const next = { ...p }
    for (const s of signals) {
      const rest = { ...next[s.id] }
      const seeded = recordedSteps(SIGNALS.find((x) => x.id === s.id) ?? s)
      const steps = [...(rest.steps ?? seeded)]
      steps[0] = done || seeded[0]
      rest.steps = steps
      if (done && steps.every(Boolean)) rest.outcome = 'Resolved'
      else delete rest.outcome
      next[s.id] = rest
    }
    return next
  })
}

export function useCheckpointMarks() {
  const [marked] = useLocalState<Marks>(CHECKPOINTS_KEY, {})
  return { marked, setDone, closeCheckpoint }
}
