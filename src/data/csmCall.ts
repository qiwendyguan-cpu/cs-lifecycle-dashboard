// The CSM's renewal forecast call (RUBRIC C6), kept apart from forecastCall.ts so the at-risk rule in
// metrics.ts can read it without a circular import. The call is what the CSM entered at the last forecast
// meeting: seeded per account (CSMs tend to call a little more optimistically than the score), and the visitor
// can change it in the account panel (saved in this browser under 'forecast-call').
import type { Account, Forecast } from './generate.ts'
import { readLocal } from '../localState.ts'

export const FORECAST_ORDER: Forecast[] = ['Committed', 'Likely', 'At risk', 'Churn expected']
export const CALLS_KEY = 'forecast-call'

function seeded(id: string) {
  let h = 2166136261
  for (const c of id + ':call') h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  let a = h >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** The CSM's call as last entered (before any change made in this browser). */
export function seededCall(a: Account): Forecast | null {
  if (!a.forecast) return null
  const r = seeded(a.id)
  const i = FORECAST_ORDER.indexOf(a.forecast)
  const x = r()
  // About 70% agree; of the rest, most are a step more optimistic than the system.
  const step = x < 0.7 ? 0 : x < 0.92 ? -1 : 1
  return FORECAST_ORDER[Math.max(0, Math.min(3, i + step))]
}

/** The CSM's current call: a change made in this browser, else the seeded one. */
export function csmCall(a: Account): Forecast | null {
  if (!a.forecast) return null
  return readLocal<Record<string, Forecast>>(CALLS_KEY, {})[a.id] ?? seededCall(a)
}

/** Round 37 (user): a CSM call of At risk or Churn expected makes the account at risk, in every view. */
export const csmCallsRisk = (a: Account) => {
  const c = csmCall(a)
  return c === 'At risk' || c === 'Churn expected'
}
