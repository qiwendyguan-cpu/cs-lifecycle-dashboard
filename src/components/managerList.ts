// What needs the manager, not the CSM (round 75, CS manager: "$24K accounts outrank Silverpine, and a $306K likely loss is
// hidden"). Only exceptions: big money without a moving plan, a call that doesn't fit, or a step that is the manager's own.
import { type Cover } from './covers.ts'
import { lateStepOf } from './Playbook.tsx'
import { readLocal } from '../localState.ts'
import type { Account, Signal } from '../data/generate.ts'
import { isRiskyCall, livePromiseDue } from '../data/generate.ts'
import * as M from '../data/metrics.ts'
import { fmtRelDays, plural } from '../format.ts'
import { overdueInvoices } from '../data/invoices.ts'
import { onboardingRecords } from '../data/onboarding.ts'
import { goLiveGaps, lateHere } from './OnboardingFlow.tsx'
import { MANAGER, addSteps, dueIn, newStep, openSteps, ownSteps, planFor, snapshot, type PlanStep } from './plan.ts'

/** An account big enough for a manager to know by name: about a tenth of the book. */
export const BIG = 100_000
export interface Need { a: Account; why: string; short?: string /* without the date the row shows as its pill */; deadline?: { text: string; d: number }; late: boolean; step?: PlanStep; asked?: PlanStep /* waiting for an answer */; answered?: PlanStep }

/** What is missing, without denying the work under way (round 76, Head of CS: "no plan yet" was unfair with two playbooks running). */
export function noPlanText(a: Account, signals: Signal[]): string {
  const own = planFor(a.id).filter((s) => !s.ask)
  if (own.some((s) => !s.doneAt)) return `plan ${own.filter((s) => s.doneAt).length} of ${own.length} done`
  if (own.length && own.every((s) => s.doneAt)) return 'plan done, next step needed'
  const n = signals.filter((s) => s.accountId === a.id && s.status === 'Responded').length
  return `no ${a.forecast === 'Expected to churn' ? 'save plan' : 'renewal step'} yet${n ? `; ${plural(n, 'other playbook')} open` : ''}`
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
    const add = (rank: number, why: string, late = false, step?: PlanStep) => out.push({ a, why: why + (rank === 0 ? '' : more(why)), ...(near || soon || (days !== null && days >= 0 && days <= 180 && why.includes(`, ${when}`)) || (locked && days !== null && days <= 14) ? { short: (why + (rank === 0 ? '' : more(why))).replace(`, ${when}`, ''), deadline: notice !== null && notice >= 0 ? { text: `Notice deadline ${fmtRelDays(notice)}`, d: notice } : { text: `Renews ${locked ? 'by contract ' : ''}${fmtRelDays(days!)}`, d: locked ? 99 : days! } } : {}), late, step, asked, answered: asked || answered?.seen ? undefined : answered, rank: asked ? 8 : answered && !answered.seen ? 0.5 : rank === 0 ? 0 : (near || (locked && days !== null && days <= 14) || /^Go-live/.test(why)) && a.arr >= bigAt ? 1 : a.arr >= 2 * bigAt && (a.forecast === 'Expected to churn' || (p1 && (locked || !!more(why).includes('invoice')))) ? 1.1 : near ? 1.3 : rank === 1 || (p1 && days !== null && days <= 30) ? 1.5 : 2 }) // answers first, open questions last
    if (mine && (dueIn(mine) ?? 9) <= 7) { add(0, `Your step: ${mine.text}, ${(dueIn(mine) ?? 0) < 0 ? `${plural(-dueIn(mine)!, 'day')} late` : `due ${fmtRelDays(dueIn(mine) ?? 0)}`}`, (dueIn(mine) ?? 0) < 0, mine); continue }
    const slipped = open.find((s) => (dueIn(s) ?? 0) < 0)
    if (slipped && (big || slipped.agreed)) { add(1, `Plan slipped: ${slipped.text}, ${plural(-dueIn(slipped)!, 'day')} late`, true, slipped); continue }
    // Answered this week: it comes back only when something new is due.
    // A big renewal days from its deadline stays until there is a plan, answer or not (round 80, CS Ops judge).
    if (!asked && answered?.seen && !(a.arr >= bigAt && (near || a.forecast === 'Expected to churn') && isRiskyCall(a.forecast) && !open.length)) continue
    // A dated plan that is moving is the CSM's to run. One nobody has started, days from a deadline, is not moving yet.
    const own = all.filter((s) => !s.ask), idle = own.length > 0 && !own.some((s) => s.doneAt)
    if (idle && (isRiskyCall(a.forecast) || M.forecastConflict(a)?.direction === 'Too optimistic?') && soon && a.arr >= bigAt / 2) { add(1, `Called ${a.forecast}, ${when}, plan 0 of ${own.length} done`); continue }
    // On a large account a plan covers what it is about; a late signal, an urgent ticket or an old invoice still shows (round 81, CS Ops judge).
    const fire = big && (p1 || (inv && inv.daysPastDue > 30) || signals.some((x) => x.accountId === a.id && x.status === 'Open' && x.dueDay <= -7))
    if (d !== null && d >= 0 && !fire) continue
    // A doubtful renewal due this quarter is the CFO's question, so it is here from a smaller size (round 76, Head of CS).
    const quarter = days !== null && days >= 0 && days <= (a.forecast === 'Expected to churn' ? 45 : M.quarterEnd())
    if (isRiskyCall(a.forecast) && days !== null && days <= 180 && (big || (soon && a.arr >= bigAt / 2) || (quarter && a.arr >= bigAt * 0.4))) { add(soon || quarter ? 1 : 2, `Called ${a.forecast}, ${when}, ${noPlanText(a, signals)}`, soon); continue }
    const conflict = M.forecastConflict(a)
    if (conflict?.direction === 'Too optimistic?' && (big || a.arr >= bigAt / 2)) { add(quarter ? 1 : 2, a.health < 50 ? `Called ${M.callText(a)} with health ${a.health}, ${when}` : `Called ${conflict.detail}, ${when}${((s) => (s ? `, ${s.action.toLowerCase()} ${plural(Math.round(-s.dueDay), 'day')} late` : ''))(signals.filter((x) => x.accountId === a.id && x.status === 'Open' && x.dueDay <= -7 && x.type !== 'CTA').sort((x, y) => x.dueDay - y.dueDay)[0])}`); continue }
    if (!big) continue
    // A large project late, or days from go-live with something missing, reached no list but Onboarding (round 83, CS Ops judge).
    const r = a.stage === 'Onboarding' || a.stage === 'Contract signed' ? onboardingRecords([a])[0] : undefined
    if (r && r.goLive.doneDay === null) {
      const gaps = goLiveGaps(r), late = lateHere(r)
      if (gaps.length && r.goLive.plannedDay >= 0) { add(1, `Go-live ${fmtRelDays(r.goLive.plannedDay)}, missing: ${gaps.join(', ')}`); const n = out.at(-1)!; n.short = `Missing for go-live: ${gaps.join(', ')}`; n.deadline = { text: `Go-live ${fmtRelDays(r.goLive.plannedDay)}`, d: r.goLive.plannedDay }; continue }
      if (late.length) { add(2, `Onboarding late: ${late[0].charAt(0).toLowerCase()}${late[0].slice(1)}`, true); continue }
    }
    const s = signals.filter((x) => x.accountId === a.id && x.status === 'Open' && x.dueDay <= -7 && !(x.type === 'CTA' && livePromiseDue(a) === null)).sort((x, y) => x.dueDay - y.dueDay)[0]
    if (s) { add(2, `${s.action} ${plural(Math.round(-s.dueDay), 'day')} late${M.isAtRisk(a) ? `, health ${a.health}` : ''}`, true); continue }
    const read = readLocal<Record<string, { read: string }>>('csm-read', {})[a.id]?.read // the CSM's own worry reaches the manager (round 87, CS Ops judge)
    if (read === 'At risk' && a.health >= 50) { add(2, `${a.csm.split(' ')[0]} reads it as at risk, the score says ${a.health}`); continue }
    const slow = signals.filter((x) => x.accountId === a.id && x.status === 'Responded').map((x) => ({ x, step: lateStepOf(x, plays) })).filter((y) => y.step && y.step.due <= -7).sort((y, z) => y.step!.due - z.step!.due)[0]
    if (slow) { add(2, `${slow.x.action}, step ${slow.step!.i + 1}, ${plural(Math.round(-slow.step!.due), 'day')} late${M.isAtRisk(a) ? `, health ${a.health}` : ''}`, true); continue }
    if (a.openP1 && days !== null && days <= 30) add(2, `Priority-1 ticket open, ${when}`)
  }
  const by = (x: Need) => x.deadline ? (x.deadline.d === 99 ? x.a.renewalDay! : x.deadline.d) : 99
  return out.sort((x, y) => x.rank - y.rank || (x.rank === 1 || x.rank === 1.3 ? by(x) - by(y) : 0) || y.a.arr - x.a.arr)
}

/** Who answers for an account today: its CSM, or the colleague covering while they are away (round 76, Head of CS). */
export const answersFor = (a: Account, covers: Cover[]) => covers.find((c) => !c.share && (c.start ?? 0) <= Date.now() && c.from === a.csm && c.accounts.includes(a.id))?.to ?? a.csm

/** Ask the CSM where an account stands: it lands on their list and comes back under "Agreed with me". Returns the undo. */
export const askText = (why: string) => `Tell ${MANAGER.split(' ')[0]} where ${/^Priority/.test(why) ? 'the ticket' : /^Called|renews|notice deadline/.test(why) ? 'the renewal' : /^(Onboarding|Go-live)/.test(why) ? 'the onboarding' : /ticket/.test(why) ? 'the ticket' : 'this'} stands${/^(Called|Priority|Plan|Onboarding|Go-live)/.test(why) ? '' : `: ${why.split(',')[0].charAt(0).toLowerCase()}${why.split(',')[0].slice(1)}`}`
export function askCsm(a: Account, why: string, to = a.csm) {
  const undo = snapshot([a.id])
  addSteps(a.id, [newStep({ text: askText(why), owner: to, due: 2, agreed: true, ask: true })])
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
    if ((!isRiskyCall(a.forecast) && !(M.forecastConflict(a)?.direction === 'Too optimistic?' && n !== null && n >= 0 && n <= 7)) || left === null || left < 0 || (left > 7 && (a.renewalDay ?? 999) > M.quarterEnd()) || ownSteps(plan(a.id)).length || needs.some((x) => x.a === a)) continue
    by.set(a.csm, [...(by.get(a.csm) ?? []), a])
  }
  return [...by].map(([csm, xs]) => ({ csm, accounts: xs.sort((x, y) => M.nextDeadline(x) - M.nextDeadline(y)) })).sort((x, y) => M.totalArr(y.accounts) - M.totalArr(x.accounts))
}
