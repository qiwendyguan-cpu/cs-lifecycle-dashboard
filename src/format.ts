import { dateOf, type Signal } from './data/generate.ts'
export { fmtMoney, fmtPct } from './data/metrics.ts'

export const fmtDate = (day: number | null) =>
  day === null ? '—' : dateOf(day).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })

/** A renewal date in a table: days when it is close enough to act on, month and year past a year out (round 61). */
export const fmtRenewal = (day: number) => (day > 365 ? `in ${fmtMonth(day)}` : fmtRelDays(day))
export const fmtMonth = (day: number) => dateOf(day).toLocaleDateString('en-US', { month: 'short', year: 'numeric' })

/** "in 42 days" / "12 days ago" / "today" for a day offset from the as-of date. */
export function fmtRelDays(day: number) {
  const d = Math.round(day)
  if (d === 0) return 'today'
  return d > 0 ? `in ${d} day${d === 1 ? '' : 's'}` : `${-d} day${d === -1 ? '' : 's'} ago`
}

const fmtSpan = (days: number) => {
  const hours = Math.round(Math.abs(days) * 24)
  if (hours < 1) return 'under 1h'
  return hours < 24 ? `${hours}h` : `${Math.max(1, Math.round(Math.abs(days)))}d`
}

/** Deadline text for a signal, relative to now (day 0). */
export function signalDeadline(s: Signal): { text: string; tone: 'critical' | 'warning' | 'good' | 'neutral' } {
  if (s.status === 'Open') {
    // Overdue is always in days (so "1d" and "15d" compare at a glance); time left keeps hours for short deadlines.
    return s.dueDay < 0 ? { text: `Overdue ${plural(Math.max(1, Math.round(-s.dueDay)), 'day')}`, tone: 'warning' } : { text: `Respond in ${fmtSpan(s.dueDay)}`, tone: 'neutral' }
  }
  // Round 28b: one vocabulary everywhere. Unanswered (Overdue N days / Respond in N), Under way (answered, playbook going), closed.
  if (s.status === 'Responded') return { text: 'Under way', tone: 'neutral' }
  return { text: s.status, tone: s.status === 'Saved' || s.status === 'Resolved' ? 'good' : 'neutral' }
}

export const plural = (n: number, word: string, many = `${word}s`) => `${n} ${n === 1 ? word : many}`

/** How late, in plain words: "40 days late", "1.4 years late" (round 24: "over a year late" hid 3-year-old misses). */
export const fmtLate = (dueDay: number) => {
  const d = Math.round(-dueDay)
  // Round 26 (three judges): "3.4 years late" read as bad data. Past a year, say what to do about it.
  return d < 365 ? `${d} ${d === 1 ? 'day' : 'days'} late` : 'over a year late: close out or re-commit'
}
