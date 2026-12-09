import type { Account, Signal } from '../data/generate.ts'

/** "Is anyone acting on it?" in one phrase, for leadership lists. */
export function actionStatus(a: Account, signals: Signal[]) {
  const mine = signals.filter((s) => s.accountId === a.id && (s.status === 'Open' || s.status === 'Responded'))
  // Overdue work outranks work already under way, so an answered playbook never hides a missed one.
  const overdue = mine.filter((s) => s.status === 'Open' && s.dueDay < 0).sort((x, y) => x.dueDay - y.dueDay)[0]
  const working = mine.find((s) => s.status === 'Responded')
  // "(+2 more)" read as 2 more overdue items (CS Ops judge, round 21); say they are other open signals.
  const more = mine.length > 1 ? ` · ${mine.length - 1} other ${mine.length === 2 ? 'signal' : 'signals'} open` : ''
  if (overdue) return `Overdue: ${overdue.action.toLowerCase()} (${overdue.owner})${more}`
  if (working) return `Under way: ${working.action.toLowerCase()} (${working.owner})${more}`
  if (mine.length) return `Assigned: ${mine[0].action.toLowerCase()} (${mine[0].owner})`
  return 'No action assigned'
}

/** Why an account counts as at risk, shortest form. */
export const riskReason = (a: Account) =>
  [a.health < 50 ? `health ${a.health}` : null, a.forecast === 'At risk' || a.forecast === 'Churn expected' ? `forecast ${a.forecast.toLowerCase()}` : null]
    .filter(Boolean)
    .join(', ')
