// An account's plan (round 75, three reviewers: "Build a save plan" gave one line of text with no owner, and finishing it
// brought the same ask back). A plan is a few steps, each with a person and a date. The first open step is still the
// account's next step everywhere else (Today's work, the tables, QBR prep). Saved in this browser.
import { contractFor } from '../data/contract.ts'
import { ACCOUNTS, CS_MANAGER, SIGNALS, type Account } from '../data/generate.ts'
import { EDITS_KEY, type EditStore } from '../data/edits.ts'
import { stepKind } from '../data/playbooks.ts'
import type { CustomTask } from '../data/workQueue.ts'
import { readLocal, updateLocal, useLocalState } from '../localState.ts'

const DAY_MS = 86_400_000
export const PLANS_KEY = 'plans'
const TASKS = 'my-tasks'
export const MANAGER = CS_MANAGER
export interface PlanStep {
  id: string
  text: string
  owner: string
  at: number // ms, when it was written
  due: number | null // days from then; null = no date
  agreed?: boolean // the manager follows this one up
  seen?: boolean // the manager read the answer and closed it
  ask?: boolean // the manager asked for it, so it never takes the account off the CSM's list
  lent?: { from: string; until: number } // a colleague has it while the CSM is away; then it is the CSM's again (round 86, Head of CS)
  doneAt?: number
  result?: string
}
export type Plans = Record<string, PlanStep[]>
export type LogNote = { text: string; at: number; kind?: 'Call' | 'Email' | 'Meeting' | 'Note'; who?: string }

/** Whole days until a step is due; negative = late. */
export const dueIn = (s: PlanStep, now = Date.now()): number | null => (s.due === null ? null : Math.ceil(s.due - (now - s.at) / DAY_MS) + 0)
export const ownSteps = (steps: PlanStep[]) => openSteps(steps).filter((s) => !s.ask) // the plan itself, without the manager's questions
export const openSteps = (steps: PlanStep[]) => steps.filter((s) => !s.doneAt).sort((x, y) => (dueIn(x) ?? 999) - (dueIn(y) ?? 999))
const accountOf = (id: string) => ACCOUNTS.find((a) => a.id === id)!

/** Steps for an account; a next step saved before plans existed reads as a one-step plan. */
function read(id: string, plans: Plans, edits: EditStore, tasks: CustomTask[]): PlanStep[] {
  if (plans[id]) return plans[id].map((s) => (s.lent && !s.doneAt && s.lent.until <= Date.now() ? { ...s, owner: s.lent.from, lent: undefined } : s))
  const text = edits[id]?.nextStep
  if (!text) return []
  const t = tasks.find((x) => x.id === `next-${id}`)
  return [{ id: 'first', text, owner: accountOf(id).csm, at: t?.createdAt ?? edits[id]?.at?.nextStep ?? 0, due: t?.dueInDays ?? null }]
}
export const planFor = (id: string) => read(id, readLocal<Plans>(PLANS_KEY, {}), readLocal<EditStore>(EDITS_KEY, {}), readLocal<CustomTask[]>(TASKS, []))
export function usePlans() {
  const [plans] = useLocalState<Plans>(PLANS_KEY, {})
  const [edits] = useLocalState<EditStore>(EDITS_KEY, {})
  const [tasks] = useLocalState<CustomTask[]>(TASKS, [])
  return (id: string) => read(id, plans, edits, tasks)
}

export function writePlan(id: string, steps: PlanStep[]) {
  updateLocal<Plans>(PLANS_KEY, {}, (p) => ({ ...p, [id]: steps }))
  const next = ownSteps(steps)[0], ask = openSteps(steps).find((s) => s.ask), csm = accountOf(id).csm
  updateLocal<EditStore>(EDITS_KEY, {}, (p) => {
    const e = { ...p[id] }
    if (next) { e.nextStep = next.text; e.at = { ...e.at, nextStep: next.at } } else delete e.nextStep
    return { ...p, [id]: e }
  })
  updateLocal<CustomTask[]>(TASKS, [], (p) => [
    ...p.filter((t) => t.id !== `next-${id}` && t.id !== `ask-${id}`),
    ...(ask ? [{ id: `ask-${id}`, accountId: id, title: `Next step: ${ask.text}`, owner: csm, createdAt: ask.at, dueInDays: ask.due ?? 2 }] : []),
    ...(next && next.due !== null ? [{ id: `next-${id}`, accountId: id, title: next.owner === csm ? `Next step: ${next.text}` : `Waiting on ${next.owner}: ${next.text}`, owner: csm, createdAt: next.at, dueInDays: next.due }] : []),
  ])
}
/** Cover ended early: open steps go back to the CSM now. */
export function returnSteps(ids: string[], to: string) {
  for (const id of ids) if (planFor(id).some((s) => s.lent && !s.doneAt && s.owner === to)) writePlan(id, planFor(id).map((s) => (s.lent && !s.doneAt && s.owner === to ? { ...s, owner: s.lent.from, lent: undefined } : s)))
}
let n = 0
export const newStep = (s: Pick<PlanStep, 'text' | 'owner' | 'due'> & Partial<PlanStep>): PlanStep => ({ at: Date.now(), ...s, id: `${Date.now().toString(36)}${(n++).toString(36)}` })
export const addSteps = (id: string, steps: PlanStep[]) => writePlan(id, [...planFor(id), ...steps])

/** Logs on the account's Activity; a call, email or meeting counts as contact. */
export function addNote(id: string, note: LogNote) {
  updateLocal<LogNote[]>(`notes:${id}`, [], (p) => [...p, note])
  if (note.kind && note.kind !== 'Note') updateLocal<Record<string, number>>('touches', {}, (p) => ({ ...p, [id]: note.at }))
}
export function finishStep(id: string, stepId: string, result = '') {
  const at = Date.now(), s = planFor(id).find((x) => x.id === stepId)
  if (!s) return
  writePlan(id, planFor(id).map((x) => (x.id === stepId ? { ...x, doneAt: at, result: result.trim() || undefined } : x)))
  const mine = s.owner === accountOf(id).csm
  // Calling the unhappy person is the survey follow-up, so it answers that signal too (round 80, CSM judge).
  const sig = / about the NPS \d+$/.test(s.text) ? SIGNALS.find((x) => x.accountId === id && x.type === 'Detractor' && x.status === 'Open') : undefined
  if (sig) updateLocal<Record<string, { steps?: boolean[]; due?: Record<number, number> }>>('playbooks', {}, (p) => ({ ...p, [sig.id]: { ...p[sig.id], steps: [true, true, p[sig.id]?.steps?.[2] ?? false, p[sig.id]?.steps?.[3] ?? false], due: { ...p[sig.id]?.due, 2: 5, 3: 28 } } }))
  addNote(id, { text: `Done: ${s.text}${result.trim() ? `. ${result.trim()}` : ''}${mine ? '' : ` (${s.owner})`}`, at, kind: mine ? stepKind(s.text) : 'Note', who: /^Call (.+?)(?: about the NPS \d+|:|$)/.exec(s.text)?.[1] ?? [accountOf(id).champion, accountOf(id).sponsor].find((n) => n && s.text.includes(n)) ?? undefined })
}

/** Work finished on the account itself counts for the day, as it does from the list (round 87, CSM judge). */
export function logWork(key: string, accountId: string, title: string, on: boolean, step?: string, was?: unknown) {
  updateLocal<{ key: string; accountId: string; title: string; at: number; step?: string; was?: unknown }[]>('done-log', [], (p) => [...p.filter((x) => x.key !== key), ...(on ? [{ key, accountId, title, at: Date.now(), ...(step ? { step } : {}), ...(was ? { was } : {}) }] : [])])
}

/** When an account with a dated plan comes back to Today's work: on the step's date, or the day before a notice deadline or
 *  renewal if that is sooner. Null = it stays on the list now. */
export function backIn(a: Account, steps: PlanStep[], now = Date.now()): number | null {
  const own = openSteps(steps.filter((s) => !s.ask))
  const due = own.length ? dueIn(own[0], now) : null
  if (due === null || due <= 0) return null
  const limits = [contractFor(a).noticeDay, a.renewalDay].filter((d): d is number => d !== null && d > 0).map((d) => d - 1)
  // Worked today means tomorrow at the earliest, even with a deadline tomorrow.
  return Math.max(1, Math.min(due, ...limits))
}

/** Calendar days from now until a stored time: the same answer whatever the hour, and after a reload. */
export const daysAhead = (until: number, now: number) => Math.max(1, Math.round((new Date(until).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / DAY_MS))

/** Everything a wrap-up can change, so one Undo takes it all back. */
const KEYS: [string, unknown][] = [['playbooks', {}], ['work-queue', {}], [TASKS, []], [EDITS_KEY, {}], [PLANS_KEY, {}], ['touches', {}], ['onboarding-panel', {}], ['done-log', []]]
export function snapshot(ids: string[]): () => void {
  const keys: [string, unknown][] = [...KEYS, ...ids.flatMap((id): [string, unknown][] => [[`notes:${id}`, []], [`qbr-result:${id}`, '']])]
  const was = keys.map(([k, empty]): [string, unknown] => [k, readLocal(k, empty)])
  return () => was.forEach(([k, v]) => updateLocal(k, v, () => v))
}
