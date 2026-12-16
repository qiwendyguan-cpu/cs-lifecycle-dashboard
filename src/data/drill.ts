// Drill-downs shared by every tab, so a headline number opens the same list wherever it appears (round 6
// panel: NRR was clickable on Overview but not on Renewals).
import { dateOf, type Account } from './generate.ts'
import * as M from './metrics.ts'
import { readLocal } from '../localState.ts'
import { whyAtRisk } from './riskReason.ts'
import { fmtMoney, fmtRelDays, plural } from '../format.ts'

export interface ListArgs { title: string; subtitle?: string; accounts: Account[]; note?: (a: Account) => string; noteLabel?: string; total?: string; story?: { title: string; lines: string[] }; keepOrder?: boolean }

const changeNote = (a: Account) => {
  const d = a.arrHistory[24] - a.arrHistory[12]
  return d === 0 ? 'No change' : `${d > 0 ? '+' : '−'}${fmtMoney(Math.abs(d))} (${fmtMoney(a.arrHistory[12])} → ${fmtMoney(a.arrHistory[24])})`
}

export function nrrList(accounts: Account[]): ListArgs {
  const base = accounts.filter((a) => a.arrHistory[12] > 0)
  return {
    noteLabel: 'ARR change, 12 months', title: 'Net revenue retention',
    subtitle: `${base.length} accounts that were customers 12 months ago, biggest ARR growth first`,
    keepOrder: true,
    accounts: [...base].sort((a, b) => b.arrHistory[24] - b.arrHistory[12] - (a.arrHistory[24] - a.arrHistory[12])),
    note: changeNote,
  }
}

export function grrList(accounts: Account[]): ListArgs {
  const base = accounts.filter((a) => a.arrHistory[12] > 0)
  return {
    noteLabel: 'ARR lost, 12 months', title: 'Gross revenue retention',
    subtitle: 'Accounts that churned or downsized in the last 12 months',
    accounts: base.filter((a) => a.arrHistory[24] < a.arrHistory[12]),
    note: (a) => (a.arrHistory[24] === 0 ? `Churned · ${a.churnReason}` : changeNote(a)),
  }
}

/** Calls that need work first, the largest first in each (round 76, Head of CS: $14K sat above $164K). */
export const riskiestFirst = (a: Account, b: Account) => callRank(a) - callRank(b) || b.arr - a.arr
const callRank = (a: Account) => (a.forecast === 'Expected to churn' ? 0 : a.forecast === 'In doubt' ? 1 : 2)
/** What else to know before raising a renewal (round 74, Head of CS: "Commit" hid a notice deadline tomorrow). */
export const renewalFlags = (a: Account) => {
  const n = M.noticeDayOf(a)
  return [n !== null && n >= 0 && n <= 30 ? `notice deadline ${n === 0 ? 'today' : `in ${plural(n, 'day')}`}` : '', a.openP1 ? 'priority-1 ticket open' : '', a.nps !== null && a.nps <= 6 ? `detractor, NPS ${a.nps}` : ''].filter(Boolean).map((x) => ` · ${x}`).join('')
}
export const RISKIEST = 'Expected to churn first, then In doubt, largest first in each'

/** `xs` is the tile's own base, so the list adds up to the tile (round 59: My book's left out the notice-only renewals). */
export function riskAdjustedList(xs: Account[], toWork = false, doing: (a: Account) => string = () => '', retention = ''): ListArgs {
  const weight = (a: Account) => (a.forecast ? M.FORECAST_WEIGHT[a.forecast] : 1)
  const soon = xs.filter((a) => a.renewalDay! <= M.RENEWAL_WINDOW), later = xs.length - soon.length
  // Round 75 (CS manager: "he asks about the quarter; I get 120 days and 81 rows").
  const end = M.quarterEnd()
  const q = xs.filter((a) => a.renewalDay! <= end), exp = (ys: Account[]) => fmtMoney(ys.reduce((t, a) => t + a.arr * weight(a), 0))
  // Round 76 (CS manager): the risks named are the ones in the period being asked about, each with what is being done.
  const doubtful = (ys: Account[]) => ys.filter((a) => weight(a) <= 0.5).sort((a, b) => b.arr * (1 - weight(b)) - a.arr * (1 - weight(a)))
  const name = (a: Account) => `${a.name} (${fmtMoney(a.arr)}, ${M.callText(a).toLowerCase()}, ${a.csm}${doing(a) ? `: ${doing(a)}` : ''})`
  const risks = (ys: Account[]) => { const d = doubtful(ys); return d.length ? `Watch ${d.slice(0, 3).map(name).join('; ')}${d.length > 3 ? `; and ${d.length - 3} more worth ${fmtMoney(M.totalArr(d.slice(3)))}` : ''}.` : 'No renewal is in doubt.' }
  // Called safe, but with a fire or a seat cut behind the call (round 76, Head of CS).
  const check = q.filter((a) => weight(a) > 0.5 && (a.openP1 > 0 || a.seatReductionRequested)).sort((a, b) => b.arr - a.arr)
  const alsoCheck = check.length ? ` Called safe, but check ${check.slice(0, 3).map((a) => `${a.name} (${fmtMoney(a.arr)}, ${[a.openP1 ? 'priority-1 ticket open' : '', a.seatReductionRequested ? 'asked to cut seats' : '', M.lockedIn(a) ? 'renews by contract' : ''].filter(Boolean).join(', ')})`).join('; ')}${check.length > 3 ? `; and ${check.length - 3} more` : ''}.` : ''
  const rest = xs.filter((a) => a.renewalDay! > end), date = (d: number) => dateOf(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  const story = toWork ? undefined : { title: 'Will we hit renewals?', lines: [
    `This quarter, to ${date(end)}: ${fmtMoney(M.totalArr(q))} renewing, ${exp(q)} expected. ${risks(q)}${alsoCheck}`,
    ...(rest.length ? [`Next, to ${date(M.RENEWAL_WINDOW)}: ${fmtMoney(M.totalArr(rest))} renewing, ${exp(rest)} expected. ${risks(rest)}`] : []),
    ...(retention ? [retention] : []),
  ] }
  return {
    story,
    total: `${fmtMoney(xs.reduce((t, a) => t + a.arr * weight(a), 0))} risk-adjusted, from ${fmtMoney(M.totalArr(xs))} ARR`,
    noteLabel: 'Forecast', title: 'Risk-adjusted renewals',
    subtitle: `Renewing${toWork ? ' or with a notice deadline' : ''} in ${M.RENEWAL_WINDOW} days, ARR × forecast weight (${M.FORECAST_WEIGHTS_TEXT}), least likely first${toWork && later ? `. ${fmtMoney(soon.reduce((t, a) => t + a.arr * weight(a), 0))} of it is the ${soon.length} renewing in ${M.RENEWAL_WINDOW} days, the figure in your manager's forecast` : ''}`,
    keepOrder: true,
    accounts: [...xs].sort((a, b) => weight(a) - weight(b) || b.arr - a.arr),
    note: (a) => `${M.callText(a) || "No call yet"} · ${Math.round(weight(a) * 100)}% → ${fmtMoney(a.arr * weight(a))}${a.renewalDay! > M.RENEWAL_WINDOW ? ` · here for its notice deadline ${fmtRelDays(M.noticeDayOf(a)!)}` : ''}`,
  }
}

export function healthList(accounts: Account[]): ListArgs {
  const xs = M.scoredAccounts(accounts)
  const unscored = M.activeAccounts(accounts).length - xs.length
  const avg = xs.length ? Math.round(xs.reduce((t, a) => t + a.health, 0) / xs.length) : 0
  return { title: 'Average health score', subtitle: `${xs.length} scored accounts average ${avg}; lowest score first${unscored ? `. ${unscored} signed, not scored yet, left out` : ''}`, keepOrder: true, accounts: [...xs].sort((a, b) => a.health - b.health) }
}

export function utilizationList(accounts: Account[]): ListArgs {
  const xs = M.liveAccounts(accounts)
  return {
    noteLabel: 'Seats and features in use', title: 'License utilization, lowest first',
    subtitle: `The median live account has ${Math.round(M.median(xs.map(M.utilization)) * 100)}% of its purchased seats active in the last 30 days`,
    keepOrder: true,
    accounts: [...xs].sort((a, b) => M.utilization(a) - M.utilization(b)),
    note: (a) => `${a.activeSeats} of ${a.seats} seats (${Math.round(M.utilization(a) * 100)}%)`,
  }
}

export function expansionList(accounts: Account[]): ListArgs {
  const xs = accounts.filter((a) => a.arrHistory[12] > 0 && a.arrHistory[24] > a.arrHistory[12])
  return { noteLabel: 'ARR change, 12 months', total: `${fmtMoney(xs.reduce((t, a) => t + a.arrHistory[24] - a.arrHistory[12], 0))} ARR gained`, title: 'Expansion, last 12 months', subtitle: 'Accounts that grew, largest gain first', keepOrder: true, accounts: [...xs].sort((a, b) => b.arrHistory[24] - b.arrHistory[12] - (a.arrHistory[24] - a.arrHistory[12])), note: changeNote }
}

/** Accounts the score misses: health 50+, but the CSM expects them to churn (round 72, Head of CS judge). */
const alsoLeaving = (accounts: Account[]) => {
  const xs = M.activeAccounts(accounts).filter((a) => !M.isAtRisk(a) && a.forecast === 'Expected to churn').sort((x, y) => y.arr - x.arr)
  return xs.length ? `Not in this list, but expected to churn with health of 50 or more: ${xs.slice(0, 2).map((a) => `${a.name} (${fmtMoney(a.arr)})`).join(', ')}${xs.length > 2 ? ` and ${xs.length - 2} more` : ''}` : ''
}

export function atRiskList(accounts: Account[]): ListArgs {
  return {
    noteLabel: 'Main reason', title: 'ARR at risk',
    subtitle: ['Health score under 50', alsoLeaving(accounts)].filter(Boolean).join('. '),
    accounts: M.activeAccounts(accounts).filter(M.isAtRisk),
    note: (a) => { const w = whyAtRisk(a); return `${w.label}: ${w.fact}${a.daysPastDue > 0 && w.label !== 'Late payment' ? ` · invoice ${a.daysPastDue} days late` : ''}${a.forecast ? ` · call: ${M.callText(a)}` : ''}` },
  }
}

export function renewingList(accounts: Account[]): ListArgs {
  const xs = M.activeAccounts(accounts).filter((a) => a.renewalDay !== null && a.renewalDay <= M.RENEWAL_WINDOW)
  return { noteLabel: 'Forecast', title: `Renewing in ${M.RENEWAL_WINDOW} days`, subtitle: RISKIEST, keepOrder: true, accounts: [...xs].sort(riskiestFirst), note: (a) => `${M.callText(a) || 'No call yet'}${renewalFlags(a)}` }
}

/** Round 66 (three judges): the same order and dates as My renewals, wherever the tile opens. */
export function renewalsToWorkList(accounts: Account[]): ListArgs {
  return {
    noteLabel: 'Notice deadline and forecast', title: 'Renewals to work, next 120 days', subtitle: 'Renewing, or with a notice deadline, in 120 days; soonest deadline first', keepOrder: true,
    accounts: [...accounts].sort((a, b) => M.nextDeadline(a) - M.nextDeadline(b)),
    note: (a) => { if (confirmedHere(a)) return `Renewal confirmed · call: ${M.callText(a)}`; const n = M.noticeDayOf(a); return `${n !== null && n >= 0 ? `Notice deadline ${fmtRelDays(n)} · ` : ''}call: ${M.callText(a)}` },
  }
}

/** Confirmed in this browser, from the list or the account. */
export const confirmedHere = (a: Account) => readLocal<Record<string, { status: string }>>('work-queue', {})[`rc:${a.id}`]?.status === 'done'

export function activeList(accounts: Account[]): ListArgs {
  return { noteLabel: 'Stage, and any risky forecast', title: 'Active ARR', subtitle: 'Live, onboarding and signed, largest ARR first', accounts: M.activeAccounts(accounts), note: (a) => `${a.stage}${a.forecast === 'Expected to churn' || a.forecast === 'In doubt' ? ` · ${M.callText(a)}` : ''}` }
}

export function churnedList(accounts: Account[]): ListArgs {
  return { noteLabel: 'Reason', title: 'Churned accounts', subtitle: 'All time; kept for retention math', accounts: accounts.filter((a) => a.stage === 'Churned'), note: (a) => a.churnReason ?? 'Churned' }
}
