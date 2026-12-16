// What needs the manager, not the CSM (round 75, CS manager: "$24K accounts outrank Silverpine, and a $306K likely loss is
// hidden"). Only exceptions: big money without a moving plan, a call that doesn't fit, or a step that is the manager's own.
import type { Account, Signal } from '../data/generate.ts'
import { isRiskyCall, livePromiseDue } from '../data/generate.ts'
import * as M from '../data/metrics.ts'
import { fmtRelDays, plural } from '../format.ts'
import { MANAGER, addSteps, dueIn, newStep, openSteps, ownSteps, snapshot, type PlanStep } from './plan.ts'

/** An account big enough for a manager to know by name: about a tenth of the book. */
export const BIG = 100_000
export interface Need { a: Account; why: string; late: boolean; step?: PlanStep; asked?: PlanStep /* waiting for an answer */; answered?: PlanStep }

export function managerNeeds(accounts: Account[], signals: Signal[], plan: (id: string) => PlanStep[], bigAt = BIG): Need[] {
  const out: (Need & { rank: number })[] = []
  for (const a of M.activeAccounts(accounts)) {
    const all = plan(a.id), open = ownSteps(all), next = open[0], d = next ? dueIn(next) : null
    const asked = openSteps(all).find((s) => s.ask), answered = all.find((s) => s.ask && s.doneAt && Date.now() - s.doneAt < 7 * 86_400_000)
    const mine = open.find((s) => s.owner === MANAGER)
    const big = a.arr >= bigAt, days = a.renewalDay, notice = M.noticeDayOf(a)
    const soon = notice !== null && notice >= 0 && notice <= 7
    const when = soon ? `notice deadline ${fmtRelDays(notice)}` : days !== null ? `renews ${fmtRelDays(days)}` : ''
    const add = (rank: number, why: string, late = false, step?: PlanStep) => out.push({ a, why, late, step, asked, answered: asked || answered?.seen ? undefined : answered, rank: asked ? 8 : answered && !answered.seen ? 0.5 : rank }) // answers first, open questions last
    if (mine && (dueIn(mine) ?? 9) <= 7) { add(0, `Your step: ${mine.text}`, (dueIn(mine) ?? 0) < 0, mine); continue }
    const slipped = open.find((s) => (dueIn(s) ?? 0) < 0)
    if (slipped && (big || slipped.agreed)) { add(1, `Plan slipped: ${slipped.text}, ${plural(-dueIn(slipped)!, 'day')} late`, true, slipped); continue }
    // Answered this week: it comes back only when something new is due.
    if (!asked && answered?.seen) continue
    // A dated plan that is moving is the CSM's to run.
    if (d !== null && d >= 0) continue
    if (isRiskyCall(a.forecast) && days !== null && days <= 180 && (big || (soon && a.arr >= bigAt / 2))) { add(soon ? 1 : 2, `Called ${a.forecast}, ${when}, no plan yet`, soon); continue }
    const conflict = M.forecastConflict(a)
    if (conflict?.direction === 'Too optimistic?' && (big || a.arr >= bigAt / 2)) { add(2, `Called ${M.callText(a)} with health ${a.health}, ${when}`); continue }
    if (!big) continue
    const s = signals.filter((x) => x.accountId === a.id && x.status === 'Open' && x.dueDay <= -7 && !(x.type === 'CTA' && livePromiseDue(a) === null)).sort((x, y) => x.dueDay - y.dueDay)[0]
    if (s) { add(2, `${s.action} ${plural(Math.round(-s.dueDay), 'day')} late${M.isAtRisk(a) ? `, health ${a.health}` : ''}`, true); continue }
    if (a.openP1 && days !== null && days <= 30) add(2, `Priority-1 ticket open, ${when}`)
  }
  return out.sort((x, y) => x.rank - y.rank || y.a.arr - x.a.arr)
}

/** Ask the CSM where an account stands: it lands on their list and comes back under "Agreed with me". Returns the undo. */
export function askCsm(a: Account, why: string) {
  const undo = snapshot([a.id])
  addSteps(a.id, [newStep({ text: `Tell ${MANAGER.split(' ')[0]} where this stands: ${why.charAt(0).toLowerCase()}${why.slice(1)}`, owner: a.csm, due: 2, agreed: true, ask: true })])
  return undo
}

/** Steps the manager agreed with a CSM, open and done in the last two weeks: late first, then by date. */
export function agreements(accounts: Account[], plan: (id: string) => PlanStep[], now = Date.now()) {
  return accounts.flatMap((a) => plan(a.id).filter((s) => s.agreed && (!s.doneAt || now - s.doneAt < 14 * 86_400_000)).map((s) => ({ a, s, due: dueIn(s, now) })))
    .sort((x, y) => Number(!!x.s.doneAt) - Number(!!y.s.doneAt) || (x.due ?? 999) - (y.due ?? 999))
}
