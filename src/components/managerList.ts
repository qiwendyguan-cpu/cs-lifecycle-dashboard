// What needs the manager, not the CSM (round 75, CS manager: "$24K accounts outrank Silverpine, and a $306K likely loss is
// hidden"). Only exceptions: big money without a moving plan, a call that doesn't fit, or a step that is the manager's own.
import type { Cover } from './WorkQueue.tsx'
import { lateStepOf } from './Playbook.tsx'
import { readLocal } from '../localState.ts'
import type { Account, Signal } from '../data/generate.ts'
import { isRiskyCall, livePromiseDue } from '../data/generate.ts'
import * as M from '../data/metrics.ts'
import { fmtRelDays, plural } from '../format.ts'
import { overdueInvoices } from '../data/invoices.ts'
import { MANAGER, addSteps, dueIn, newStep, openSteps, ownSteps, planFor, snapshot, type PlanStep } from './plan.ts'

/** An account big enough for a manager to know by name: about a tenth of the book. */
export const BIG = 100_000
export interface Need { a: Account; why: string; late: boolean; step?: PlanStep; asked?: PlanStep /* waiting for an answer */; answered?: PlanStep }

/** What is missing, without denying the work under way (round 76, Head of CS: "no plan yet" was unfair with two playbooks running). */
export function noPlanText(a: Account, signals: Signal[]): string {
  const own = planFor(a.id).filter((s) => !s.ask)
  if (own.length && own.every((s) => s.doneAt)) return 'plan done, next step needed'
  const n = signals.filter((s) => s.accountId === a.id && s.status === 'Responded').length
  return `no ${a.forecast === 'Expected to churn' ? 'save plan' : 'renewal step'} yet${n ? `, ${plural(n, 'playbook')} under way` : ''}`
}

export function managerNeeds(accounts: Account[], signals: Signal[], plan: (id: string) => PlanStep[], bigAt = BIG): Need[] {
  const out: (Need & { rank: number })[] = [], plays = readLocal<Parameters<typeof lateStepOf>[1]>('playbooks', {})
  for (const a of M.activeAccounts(accounts)) {
    const all = plan(a.id), open = ownSteps(all), next = open[0], d = next ? dueIn(next) : null
    const asked = openSteps(all).find((s) => s.ask), answered = all.find((s) => s.ask && s.doneAt && Date.now() - s.doneAt < 7 * 86_400_000)
    const mine = open.find((s) => s.owner === MANAGER)
    const big = a.arr >= bigAt, days = a.renewalDay, notice = M.noticeDayOf(a)
    const soon = notice !== null && notice >= 0 && notice <= 7
    const locked = M.lockedIn(a)
    const when = days === null ? '' : notice !== null && notice >= 0 ? `notice deadline ${fmtRelDays(notice)}, renews ${fmtRelDays(days)}` : locked ? `renews by contract ${fmtRelDays(days)}` : `renews ${fmtRelDays(days)}`
    // Round 76 (four judges: $216K, three days left and a priority-1 ticket, sat 7th): a deadline within two weeks comes first.
    const ahead = [notice, locked ? null : days].filter((x): x is number => x !== null && x >= 0), near = ahead.length > 0 && Math.min(...ahead) <= 14
    const p1 = a.openP1 > 0, inv = overdueInvoices([a]).sort((x, y) => y.daysPastDue - x.daysPastDue)[0]
    // The next most serious fact, so a calm-looking line doesn't hide a fire (Head of CS).
    const more = (why: string) => [p1 && !/riority-1/.test(why) ? ', priority-1 ticket open' : '', inv && inv.daysPastDue > 30 && !/illing|nvoice/.test(why) ? `, invoice ${inv.daysPastDue} days late` : ''].join('')
    const add = (rank: number, why: string, late = false, step?: PlanStep) => out.push({ a, why: why + (rank === 0 ? '' : more(why)), late, step, asked, answered: asked || answered?.seen ? undefined : answered, rank: asked ? 8 : answered && !answered.seen ? 0.5 : rank === 0 ? 0 : near ? (p1 ? 0.9 : 1) : a.forecast === 'Expected to churn' && a.arr >= 2 * bigAt ? 1.2 : rank === 1 || (p1 && days !== null && days <= 30) ? 1.5 : 2 }) // answers first, open questions last
    if (mine && (dueIn(mine) ?? 9) <= 7) { add(0, `Your step: ${mine.text}`, (dueIn(mine) ?? 0) < 0, mine); continue }
    const slipped = open.find((s) => (dueIn(s) ?? 0) < 0)
    if (slipped && (big || slipped.agreed)) { add(1, `Plan slipped: ${slipped.text}, ${plural(-dueIn(slipped)!, 'day')} late`, true, slipped); continue }
    // Answered this week: it comes back only when something new is due.
    if (!asked && answered?.seen) continue
    // A dated plan that is moving is the CSM's to run. One nobody has started, days from a deadline, is not moving yet.
    const own = all.filter((s) => !s.ask), idle = own.length > 0 && !own.some((s) => s.doneAt)
    if (idle && isRiskyCall(a.forecast) && soon && a.arr >= bigAt / 2) { add(1, `Called ${a.forecast}, ${when}, plan 0 of ${own.length} done`); continue }
    if (d !== null && d >= 0) continue
    // A doubtful renewal due this quarter is the CFO's question, so it is here from a smaller size (round 76, Head of CS).
    const quarter = days !== null && days >= 0 && days <= M.quarterEnd()
    if (isRiskyCall(a.forecast) && days !== null && days <= 180 && (big || (soon && a.arr >= bigAt / 2) || (quarter && a.arr >= bigAt * 0.4))) { add(soon || quarter ? 1 : 2, `Called ${a.forecast}, ${when}, ${noPlanText(a, signals)}`, soon); continue }
    const conflict = M.forecastConflict(a)
    if (conflict?.direction === 'Too optimistic?' && (big || a.arr >= bigAt / 2)) { add(quarter ? 1 : 2, a.health < 50 ? `Called ${M.callText(a)} with health ${a.health}, ${when}` : `Called ${conflict.detail}, ${when}`); continue }
    if (!big) continue
    const s = signals.filter((x) => x.accountId === a.id && x.status === 'Open' && x.dueDay <= -7 && !(x.type === 'CTA' && livePromiseDue(a) === null)).sort((x, y) => x.dueDay - y.dueDay)[0]
    if (s) { add(2, `${s.action} ${plural(Math.round(-s.dueDay), 'day')} late${M.isAtRisk(a) ? `, health ${a.health}` : ''}`, true); continue }
    const slow = signals.filter((x) => x.accountId === a.id && x.status === 'Responded').map((x) => ({ x, step: lateStepOf(x, plays) })).filter((y) => y.step && y.step.due <= -7).sort((y, z) => y.step!.due - z.step!.due)[0]
    if (slow) { add(2, `${slow.x.action}, step ${slow.step!.i + 1} ${plural(Math.round(-slow.step!.due), 'day')} late${M.isAtRisk(a) ? `, health ${a.health}` : ''}`, true); continue }
    if (a.openP1 && days !== null && days <= 30) add(2, `Priority-1 ticket open, ${when}`)
  }
  return out.sort((x, y) => x.rank - y.rank || y.a.arr - x.a.arr)
}

/** Who answers for an account today: its CSM, or the colleague covering while they are away (round 76, Head of CS). */
export const answersFor = (a: Account, covers: Cover[]) => covers.find((c) => !c.share && (c.start ?? 0) <= Date.now() && c.from === a.csm && c.accounts.includes(a.id))?.to ?? a.csm

/** Ask the CSM where an account stands: it lands on their list and comes back under "Agreed with me". Returns the undo. */
export function askCsm(a: Account, why: string, to = a.csm) {
  const undo = snapshot([a.id])
  addSteps(a.id, [newStep({ text: `Tell ${MANAGER.split(' ')[0]} where this stands: ${why.charAt(0).toLowerCase()}${why.slice(1)}`, owner: to, due: 2, agreed: true, ask: true })])
  return undo
}

/** Steps the manager agreed with a CSM, open and done in the last two weeks: late first, then by date. */
export function agreements(accounts: Account[], plan: (id: string) => PlanStep[], now = Date.now()) {
  return accounts.flatMap((a) => plan(a.id).filter((s) => s.agreed && (!s.doneAt || now - s.doneAt < 14 * 86_400_000)).map((s) => ({ a, s, due: dueIn(s, now) })))
    .sort((x, y) => Number(!!x.s.doneAt) - Number(!!y.s.doneAt) || (x.due ?? 999) - (y.due ?? 999))
}

/** Small accounts with a deadline within a week or a renewal this quarter, a shaky call and no plan: one line per CSM, not a row each (round 76). */
export function smallButUrgent(accounts: Account[], needs: Need[], plan: (id: string) => PlanStep[]) {
  const by = new Map<string, Account[]>()
  for (const a of M.activeAccounts(accounts)) {
    const n = M.noticeDayOf(a), left = n !== null && n >= 0 ? n : a.renewalDay
    if (!isRiskyCall(a.forecast) || left === null || left < 0 || (left > 7 && (a.renewalDay ?? 999) > M.quarterEnd()) || ownSteps(plan(a.id)).length || needs.some((x) => x.a === a)) continue
    by.set(a.csm, [...(by.get(a.csm) ?? []), a])
  }
  return [...by].map(([csm, xs]) => ({ csm, accounts: xs.sort((x, y) => M.nextDeadline(x) - M.nextDeadline(y)) })).sort((x, y) => M.totalArr(y.accounts) - M.totalArr(x.accounts))
}
