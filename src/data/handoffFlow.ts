// Handoff as a workflow, not a report: closed-won starts it, four stages each with an owner,
// a deadline (rules of engagement) and a checklist. Derived from the generated account data
// (handoff A sent/accepted, kickoff milestone), so it agrees with the metrics on the same tab.
import { HANDOFF_A_ITEMS, type Account } from './generate.ts'

/** Rules of engagement, in days after the contract is signed (closed-won). */
export const SLA = { handoff: 2, intro: 3, followUp: 1, takeover: 10 } as const

export type StageKey = 'handoff' | 'intro' | 'followUp' | 'takeover'
export interface FlowStage {
  key: StageKey
  name: string
  owner: 'AE' | 'CSM'
  person: string
  rule: string
  dueDay: number
  doneDay: number | null
  status: 'Done' | 'Done late' | 'Overdue' | 'Due soon' | 'Not started'
  checklist: string[]
}
export interface Flow {
  account: Account
  signedDay: number
  stages: FlowStage[]
  current: FlowStage | null // first stage not done; null once the CSM has taken over
  pending: boolean
  overdue: boolean
}

export const CHECKLISTS: Record<StageKey, string[]> = {
  handoff: [...HANDOFF_A_ITEMS],
  intro: ['Intro email to champion and sponsor, CSM copied', 'Why this CSM and what happens next', 'Kickoff date proposed', 'Promises made in the sale shared with the CSM'],
  followUp: ['CSM replies to the intro within a day', '15-minute review of the handoff with the AE', 'Success criteria confirmed with the champion', 'Kickoff invite sent'],
  takeover: ['Kickoff held', 'Success plan started', 'Onboarding owner and go-live date set', 'AE steps back to expansion only'],
}

const h = (s: string) => {
  let x = 2166136261
  for (let i = 0; i < s.length; i++) x = Math.imul(x ^ s.charCodeAt(i), 16777619)
  return (x >>> 0) % 1000
}

function status(due: number, done: number | null): FlowStage['status'] {
  if (done !== null) return done > due ? 'Done late' : 'Done'
  if (due < 0) return 'Overdue'
  if (due <= 1) return 'Due soon'
  return 'Not started'
}

export function flowFor(a: Account): Flow {
  const c = a.closeDay
  const A = a.handoffA
  const sent = A.sentDay <= 0 ? A.sentDay : null
  const accepted = A.acceptedDay !== null && A.acceptedDay <= 0 ? A.acceptedDay : null
  // The intro sits between the handoff and the CSM's acceptance; without an acceptance it may still be pending.
  const intro = sent === null ? null : accepted !== null ? Math.max(sent, accepted - (h(a.id) % 2)) : sent + 1 + (h(a.id) % 3) <= 0 ? sent + 1 + (h(a.id) % 3) : null
  const kick = a.onboarding.milestones.find((m) => m.name === 'Kickoff')
  const takeover = kick?.actualDay != null && c + kick.actualDay <= 0 ? c + kick.actualDay : null
  const followUp = intro === null ? null : accepted
  const mk = (key: StageKey, name: string, owner: 'AE' | 'CSM', person: string, rule: string, dueDay: number, doneDay: number | null): FlowStage => ({
    key, name, owner, person, rule, dueDay, doneDay, status: status(dueDay, doneDay), checklist: CHECKLISTS[key],
  })
  const stages = [
    mk('handoff', 'AE reviews the account and completes the handoff', 'AE', a.ae, `Within ${SLA.handoff} days of signature`, c + SLA.handoff, sent),
    mk('intro', 'AE introduces the CSM', 'AE', a.ae, `Within ${SLA.intro} days of signature`, c + SLA.intro, intro),
    mk('followUp', 'CSM follows up', 'CSM', a.csm, `Within ${SLA.followUp} day of the intro`, (intro ?? c + SLA.intro) + SLA.followUp, followUp),
    mk('takeover', 'CSM takes over: kickoff', 'CSM', a.csm, `Kickoff within ${SLA.takeover} days of signature`, c + SLA.takeover, takeover),
  ]
  const current = stages.find((s) => s.doneDay === null) ?? null
  // Stages after the current one wait on it: they are not late yet, just not started.
  if (current) for (const s of stages.slice(stages.indexOf(current) + 1)) if (s.doneDay === null) s.status = 'Not started'
  return { account: a, signedDay: c, stages, current, pending: current !== null, overdue: stages.some((s) => s.status === 'Overdue') }
}

/** Signed in the last N days: the pending ones first (overdue, then oldest), then those already taken over. */
export function recentFlows(accts: Account[], days = 30) {
  return accts
    .filter((a) => a.closeDay >= -days && a.closeDay <= 0)
    .map(flowFor)
    .sort((x, y) => Number(y.pending) - Number(x.pending) || Number(y.overdue) - Number(x.overdue) || (x.pending ? x.signedDay - y.signedDay : y.signedDay - x.signedDay))
}
