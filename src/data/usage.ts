// Usage-based adoption: the same accounts as if sold on committed credits (rows processed,
// pipeline runs) instead of seats. Derived deterministically from each account's seat trend, so
// an account that is quiet on seats is quiet on credits too. Own FNV-seeded numbers; generate()
// is untouched.
import type { Account } from './generate.ts'
import { contractFor } from './contract.ts'
import { featureBreadth } from './metrics.ts'

export const CREDIT_PRICE = 0.1 // $ per credit, list
export const ROWS_PER_CREDIT = 1000

const h = (s: string) => {
  let x = 2166136261
  for (let i = 0; i < s.length; i++) x = Math.imul(x ^ s.charCodeAt(i), 16777619)
  return (x >>> 0) / 4294967296
}

export interface Usage {
  commit: number // credits committed for the term
  even: number // credits per week needed to use the commit evenly over the term
  weekly: number[] // credits used, 13 weeks
  usedToDate: number
  pace: number // recent run-rate against the even pace needed to use the commit (1 = on pace)
  projected: number // credits at term end at the recent run-rate
  runOutDay: number | null // day the commit runs out, if before term end
  pipelines: number // active pipelines (scheduled jobs) in the last 30 days
  rows30d: number // rows processed, last 30 days
}

const cache = new Map<string, Usage>()
export function usageFor(a: Account): Usage {
  const hit = cache.get(a.id)
  if (hit) return hit
  const c = contractFor(a)
  const termDays = Math.max(30, (c.endDay ?? c.startDay + 365) - c.startDay)
  const commit = Math.round((a.arr / CREDIT_PRICE) * (termDays / 365))
  const even = commit / (termDays / 7) // credits per week at an even pace
  const appetite = 0.75 + h(a.id + 'u') * 0.7 // some customers run hot, some cold
  const weekly = a.activeSeatsWeekly.map((s, w) => Math.round(even * appetite * Math.min(1.3, s / a.seats) * (0.9 + h(a.id + w) * 0.2) * 1.15))
  const recent = weekly.slice(-4).reduce((x, y) => x + y, 0) / 4
  const avg = weekly.reduce((x, y) => x + y, 0) / weekly.length
  const elapsedWeeks = Math.max(0, Math.min(termDays, -c.startDay)) / 7
  const remainingWeeks = Math.max(0, (c.endDay ?? 0) / 7)
  const usedToDate = Math.round(avg * elapsedWeeks)
  const projected = Math.round(usedToDate + recent * remainingWeeks)
  const left = commit - usedToDate
  const runOutDay = recent > 0 && left > 0 && left / recent < remainingWeeks ? Math.round((left / recent) * 7) : left <= 0 ? 0 : null
  const u: Usage = {
    commit, even, weekly, usedToDate, pace: even ? recent / even : 0, projected, runOutDay,
    pipelines: Math.max(0, Math.round(featureBreadth(a) * (0.6 + h(a.id + 'p')) * (a.seats / 40) ** 0.3)),
    rows30d: Math.round(recent * 4.3 * ROWS_PER_CREDIT),
  }
  cache.set(a.id, u)
  return u
}
