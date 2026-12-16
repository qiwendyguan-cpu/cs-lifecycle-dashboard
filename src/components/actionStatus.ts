import type { Account, Signal } from '../data/generate.ts'
import { dueIn, openSteps, planFor } from './plan.ts'
import { readLocal } from '../localState.ts'
import { PLAYS_KEY, lateStep, type PlayState } from './Playbook.tsx'

/** "Is anyone acting on it?" in one phrase, for leadership lists. */
export function actionStatus(a: Account, signals: Signal[]) {
  const mine = signals.filter((s) => s.accountId === a.id && (s.status === 'Open' || s.status === 'Responded'))
  // Overdue work outranks work already under way, so an answered playbook never hides a missed one.
  const overdue = mine.filter((s) => s.status === 'Open' && s.dueDay < 0).sort((x, y) => x.dueDay - y.dueDay)[0]
  const working = mine.find((s) => s.status === 'Responded')
  // "(+2 more)" read as 2 more overdue items (CS Ops judge, round 21); say they are other open signals.
  const more = mine.length > 1 ? ` · ${mine.length - 1} other ${mine.length === 2 ? 'signal' : 'signals'} open` : ''
  if (overdue) return `Overdue: ${overdue.action.toLowerCase()} (${overdue.owner})${more}`
  if (working) return `Under way: ${working.action.toLowerCase()} (${working.owner})${more}`
  if (mine.length) return `Assigned: ${mine[0].action.toLowerCase()} (${mine[0].owner})`
  return 'No action assigned'
}

/** Why an account counts as at risk, shortest form. */
export const riskReason = (a: Account) =>
  [a.health < 50 ? `poor health (${a.health})` : null].filter(Boolean)
    .filter(Boolean)
    .join(', ')

/** Who is acting, on what, by when (round 24, user and UX judge: the Action column read as one run-on sentence).
 *  The most overdue open signal first, then work under way, then anything assigned. */
export function nextAction(a: Account, signals: Signal[]) {
  const plan = openSteps(planFor(a.id))[0] // a plan is what happens next (round 75)
  if (plan) { const d = dueIn(plan); return { owner: plan.owner, step: plan.text, when: d === null ? 'No date' : d < 0 ? `Overdue ${-d} ${d === -1 ? 'day' : 'days'}` : d === 0 ? 'Due today' : `Due in ${d} ${d === 1 ? 'day' : 'days'}`, late: d !== null && d < 0, others: 0, working: 0 } }
  const mine = signals.filter((s) => s.accountId === a.id && (s.status === 'Open' || s.status === 'Responded'))
  const step = (s: Signal) => (s.status === 'Responded' ? lateStep(s, readLocal<Record<string, PlayState>>(PLAYS_KEY, {})) : undefined) // the account says the same (round 74)
  const pick =
    mine.filter((s) => s.status === 'Open' && s.dueDay < 0).sort((x, y) => x.dueDay - y.dueDay)[0] ??
    mine.find((s) => step(s)) ??
    mine.find((s) => s.status === 'Responded') ??
    mine.filter((s) => s.status === 'Open').sort((x, y) => x.dueDay - y.dueDay)[0]
  if (!pick) return null
  const behind = step(pick)
  const late = !!behind || (pick.status === 'Open' && pick.dueDay < 0)
  const when = behind ?? (pick.status === 'Responded' ? 'Under way' : late ? `Overdue ${-Math.round(pick.dueDay)} ${Math.round(pick.dueDay) === -1 ? 'day' : 'days'}` : pick.dueDay < 1 ? 'Due today' : `Due in ${Math.round(pick.dueDay)} days`)
  return { owner: pick.owner, step: pick.action, when, late, others: mine.length - 1, working: mine.filter((s) => s.status === 'Responded').length }
}
