// The renewal forecast (RUBRIC C6), 2026-12-10 (user): one forecast, the CSM's call, in three categories, with a
// reason when it is At risk or Will churn. It sits apart from the health band; the forecast meeting looks at the
// totals by CSM and at the renewals where the score and the call disagree.
import type { Account, Forecast } from './generate.ts'
import { FORECAST_WEIGHT, RENEWAL_WINDOW, activeAccounts, forecastMismatch, renewalToWork, sum } from './metrics.ts'

export const FORECAST_ORDER: Forecast[] = ['Will renew', 'At risk', 'Will churn']

/** Accounts renewing in the window with a forecast. In My book (toWork) the base is the renewals to work (renewing,
 *  or a notice deadline, within the window), the same base as the page's tiles (round 37, usability judge). */
export const forecastRows = (accts: Account[], toWork = false) =>
  activeAccounts(accts).filter((a) => a.forecast && (toWork ? renewalToWork(a) : a.renewalDay !== null && a.renewalDay <= RENEWAL_WINDOW))

/** Risk-adjusted renewal ARR, the count in each category, and disagreements with the score: overall and by CSM. */
export function forecastRollup(rows: Account[]) {
  const roll = (xs: Account[]) => ({
    renewing: sum(xs.map((a) => a.arr)),
    riskAdjusted: sum(xs.map((a) => a.arr * FORECAST_WEIGHT[a.forecast!])),
    count: Object.fromEntries(FORECAST_ORDER.map((f) => [f, xs.filter((a) => a.forecast === f).length])) as Record<Forecast, number>,
    mismatch: xs.filter((a) => forecastMismatch(a)).length,
    accounts: xs.length,
  })
  const byCsm = [...new Set(rows.map((a) => a.csm))].sort().map((name) => ({ name, ...roll(rows.filter((a) => a.csm === name)) }))
  return { total: roll(rows), byCsm }
}
