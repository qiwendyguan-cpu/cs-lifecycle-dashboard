// Drill-downs shared by every tab, so a headline number opens the same list wherever it appears (round 6
// panel: NRR was clickable on Overview but not on Renewals).
import type { Account } from './generate.ts'
import * as M from './metrics.ts'
import { fmtMoney, fmtRelDays } from '../format.ts'

export interface ListArgs { title: string; subtitle?: string; accounts: Account[]; note?: (a: Account) => string; keepOrder?: boolean }

const changeNote = (a: Account) => {
  const d = a.arrHistory[24] - a.arrHistory[12]
  return d === 0 ? 'No change' : `${d > 0 ? '+' : '−'}${fmtMoney(Math.abs(d))} (${fmtMoney(a.arrHistory[12])} → ${fmtMoney(a.arrHistory[24])})`
}

export function nrrList(accounts: Account[]): ListArgs {
  const base = accounts.filter((a) => a.arrHistory[12] > 0)
  return {
    title: 'Net revenue retention',
    subtitle: `${base.length} accounts that were customers 12 months ago, biggest ARR growth first`,
    keepOrder: true,
    accounts: [...base].sort((a, b) => b.arrHistory[24] - b.arrHistory[12] - (a.arrHistory[24] - a.arrHistory[12])),
    note: changeNote,
  }
}

export function grrList(accounts: Account[]): ListArgs {
  const base = accounts.filter((a) => a.arrHistory[12] > 0)
  return {
    title: 'Gross revenue lost',
    subtitle: 'Accounts that churned or downsized in the last 12 months',
    accounts: base.filter((a) => a.arrHistory[24] < a.arrHistory[12]),
    note: (a) => (a.arrHistory[24] === 0 ? `Churned · ${a.churnReason}` : changeNote(a)),
  }
}

/** `xs` is the tile's own base, so the list adds up to the tile (round 59: My book's left out the notice-only renewals). */
export function riskAdjustedList(xs: Account[], toWork = false): ListArgs {
  const weight = (a: Account) => (a.forecast ? M.FORECAST_WEIGHT[a.forecast] : 1)
  return {
    title: 'Risk-adjusted renewals',
    subtitle: `Renewing${toWork ? ' or with a notice deadline' : ''} in ${M.RENEWAL_WINDOW} days, ARR × CSM forecast weight, least likely first`,
    keepOrder: true,
    accounts: [...xs].sort((a, b) => weight(a) - weight(b) || b.arr - a.arr),
    note: (a) => `${M.callText(a) || "No call yet"} · ${Math.round(weight(a) * 100)}% → ${fmtMoney(a.arr * weight(a))}${a.renewalDay! > M.RENEWAL_WINDOW ? ` · here for its notice deadline ${fmtRelDays(M.noticeDayOf(a)!)}` : ''}`,
  }
}

export function healthList(accounts: Account[]): ListArgs {
  const xs = M.activeAccounts(accounts)
  const avg = xs.length ? Math.round(xs.reduce((t, a) => t + a.health, 0) / xs.length) : 0
  return { title: 'Average health score', subtitle: `${xs.length} active accounts average ${avg}; lowest score first`, keepOrder: true, accounts: [...xs].sort((a, b) => a.health - b.health) }
}

export function utilizationList(accounts: Account[]): ListArgs {
  const xs = M.liveAccounts(accounts)
  return {
    title: 'License utilization, lowest first',
    subtitle: 'Live accounts, share of purchased seats active in the last 30 days',
    keepOrder: true,
    accounts: [...xs].sort((a, b) => M.utilization(a) - M.utilization(b)),
    note: (a) => `${a.activeSeats} of ${a.seats} seats (${Math.round(M.utilization(a) * 100)}%)`,
  }
}

export function expansionList(accounts: Account[]): ListArgs {
  const xs = accounts.filter((a) => a.arrHistory[12] > 0 && a.arrHistory[24] > a.arrHistory[12])
  return { title: 'Expansion, last 12 months', subtitle: 'Accounts that grew, largest gain first', keepOrder: true, accounts: [...xs].sort((a, b) => b.arrHistory[24] - b.arrHistory[12] - (a.arrHistory[24] - a.arrHistory[12])), note: changeNote }
}

export function atRiskList(accounts: Account[]): ListArgs {
  return {
    title: 'ARR at risk',
    subtitle: 'Health score under 50',
    accounts: M.activeAccounts(accounts).filter(M.isAtRisk),
    note: (a) => `Health ${a.health}${a.forecast ? ` · call: ${a.forecast}` : ''}`,
  }
}

export function renewingList(accounts: Account[]): ListArgs {
  const xs = M.activeAccounts(accounts).filter((a) => a.renewalDay !== null && a.renewalDay <= M.RENEWAL_WINDOW)
  return { title: `Renewing in ${M.RENEWAL_WINDOW} days`, subtitle: 'Soonest first', keepOrder: true, accounts: [...xs].sort((a, b) => a.renewalDay! - b.renewalDay!), note: (a) => `${a.forecast ?? 'No forecast'} · ${fmtRelDays(a.renewalDay!)}` }
}

export function activeList(accounts: Account[]): ListArgs {
  return { title: 'Active customers', subtitle: 'Live and onboarding, largest ARR first', accounts: M.activeAccounts(accounts), note: (a) => a.stage }
}

export function churnedList(accounts: Account[]): ListArgs {
  return { title: 'Churned accounts', subtitle: 'All time; kept for retention math', accounts: accounts.filter((a) => a.stage === 'Churned'), note: (a) => a.churnReason ?? 'Churned' }
}
