// The renewal forecast (RUBRIC C6), 2026-12-10 (user): one forecast, the CSM's call, in four bands, with a
// reason when it is In doubt or Expected to churn. It sits apart from the health band; the forecast meeting looks at the
// totals by CSM and at the renewals where the score and the call disagree.
import { ACCOUNTS, healthBand, type Account, type Forecast } from './generate.ts'
import { FORECAST_WEIGHT, RENEWAL_WINDOW, activeAccounts, forecastConflict, healthBandBacktest, lockedIn, renewalToWork, sum } from './metrics.ts'

export const FORECAST_ORDER: Forecast[] = ['Commit', 'Likely', 'In doubt', 'Expected to churn']
/** The forecast has its own colours: never the red and green of the health bands. */
export const FORECAST_COLOR: Record<Forecast, string> = { Commit: 'var(--fc-commit)', Likely: 'var(--fc-likely)', 'In doubt': 'var(--fc-doubt)', 'Expected to churn': 'var(--fc-churn)' }

/** Accounts renewing in the window with a forecast. In My book (toWork) the base is the renewals to work (renewing,
 *  or a notice deadline, within the window), the same base as the page's tiles (round 37, usability judge). */
export const forecastRows = (accts: Account[], toWork = false) =>
  activeAccounts(accts).filter((a) => a.forecast && (toWork ? renewalToWork(a) : a.renewalDay !== null && a.renewalDay <= RENEWAL_WINDOW))

let kept: Record<string, number> | undefined
const scoreWeight = (a: Account) => (kept ??= Object.fromEntries(healthBandBacktest(ACCOUNTS).map((b) => [b.band, b.grr])))[healthBand(a.health)]
/** Risk-adjusted renewal ARR, the count in each category, and conflicts with the health score: overall and by CSM. */
export function forecastRollup(rows: Account[]) {
  const roll = (xs: Account[]) => ({
    renewing: sum(xs.map((a) => a.arr)),
    riskAdjusted: sum(xs.map((a) => a.arr * FORECAST_WEIGHT[a.forecast!])),
    // What the health score alone would expect: each band kept this share of renewal ARR in the 12-month back-test (round 78; by ARR since round 83, so a smaller renewal isn't a loss).
    byScore: sum(xs.map((a) => a.arr * (lockedIn(a) ? FORECAST_WEIGHT.Commit : scoreWeight(a)))),
    count: Object.fromEntries(FORECAST_ORDER.map((f) => [f, xs.filter((a) => a.forecast === f).length])) as Record<Forecast, number>,
    conflicts: xs.filter((a) => forecastConflict(a)).length,
    conflictArr: sum(xs.filter((a) => forecastConflict(a)).map((a) => a.arr)),
    accounts: xs.length,
  })
  const byCsm = [...new Set(rows.map((a) => a.csm))].sort().map((name) => ({ name, ...roll(rows.filter((a) => a.csm === name)) }))
  return { total: roll(rows), byCsm }
}
