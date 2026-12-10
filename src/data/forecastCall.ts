// The CSM's renewal forecast call next to the system's (RUBRIC C6). The system call is the account's
// forecast, from health and champion status. The CSM call is what the CSM entered at the last forecast
// meeting: seeded per account (CSMs tend to call a little more optimistically than the score), and the
// visitor can change it in the account panel. The forecast meeting looks at where the two disagree.
import type { Account, Forecast } from './generate.ts'
import { FORECAST_WEIGHT, RENEWAL_WINDOW, activeAccounts, sum } from './metrics.ts'
import { FORECAST_ORDER } from './csmCall.ts'
export { FORECAST_ORDER, seededCall, csmCall } from './csmCall.ts'
import { seededCall } from './csmCall.ts'

/** Accounts renewing in the window with a forecast, each with both calls. */
export function forecastCalls(accts: Account[], overrides: Record<string, Forecast>) {
  return activeAccounts(accts)
    .filter((a) => a.renewalDay !== null && a.renewalDay <= RENEWAL_WINDOW && a.forecast)
    .map((a) => {
      const csm = overrides[a.id] ?? seededCall(a)!
      return { a, system: a.forecast!, csm, gap: FORECAST_ORDER.indexOf(a.forecast!) - FORECAST_ORDER.indexOf(csm) } // gap > 0: CSM more optimistic
    })
}

/** Risk-adjusted renewal ARR under each call, overall and by CSM. */
export function forecastRollup(rows: ReturnType<typeof forecastCalls>) {
  const roll = (xs: typeof rows) => ({
    renewing: sum(xs.map((x) => x.a.arr)),
    system: sum(xs.map((x) => x.a.arr * FORECAST_WEIGHT[x.system])),
    csm: sum(xs.map((x) => x.a.arr * FORECAST_WEIGHT[x.csm])),
    disagree: xs.filter((x) => x.gap !== 0).length,
    accounts: xs.length,
  })
  const byCsm = [...new Set(rows.map((x) => x.a.csm))].sort().map((name) => ({ name, ...roll(rows.filter((x) => x.a.csm === name)) }))
  return { total: roll(rows), byCsm }
}
