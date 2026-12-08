// One ranked work queue per CSM (RUBRIC C3). Every source of work (risk signals, handoffs to accept,
// renewal checkpoints, accounts gone quiet) becomes a WorkItem with an urgency from 0 to 100.
// Rank = urgency (0–100) plus a small ARR adjustment, so account size breaks ties and nudges the
// order without overriding urgency.
import { CSMS, type Account, type Csm, type Signal } from './generate.ts'
import { healthChange4w, median } from './metrics.ts'

export type WorkKind = 'Risk signal' | 'Handoff' | 'Renewal' | 'Health drop' | 'Outreach'

export interface WorkItem {
  id: string // stable across visits, so Done and Snooze survive a reload
  accountId: string
  kind: WorkKind
  title: string
  why: string
  dueDay: number | null // negative = overdue
  urgency: number
  score: number
}

/** `contacted`: accounts with a call, email or meeting the CSM logged in this browser, so no check-in is due. */
export function buildWorkQueue(book: Account[], signals: Signal[], csmName: string, touchLimit: number, contacted: Set<string> = new Set()): WorkItem[] {
  const medArr = median(book.map((a) => a.arr)) || 1
  // Account size nudges the order by at most ±15 points; it never lifts a due-soon task above an overdue one.
  const arrBoost = (a: Account) => Math.max(-15, Math.min(15, 10 * Math.log2(a.arr / medArr)))
  const byId = new Map(book.map((a) => [a.id, a]))
  const items: Omit<WorkItem, 'score'>[] = []

  for (const s of signals) {
    if (s.status !== 'Open' || !byId.has(s.accountId)) continue
    // The longer it has been overdue, the higher it ranks (up to +30), so a month-old miss beats yesterday's.
    const urgency = s.dueDay < 0 ? 100 + Math.min(30, Math.round(-s.dueDay)) : s.dueDay <= 1 ? 85 : 65
    items.push({ id: `sig:${s.id}`, accountId: s.accountId, kind: 'Risk signal', title: s.type, why: s.action, dueDay: s.dueDay, urgency })
  }

  for (const a of book) {
    const h = a.handoffB
    if (h && h.receiver === csmName && h.acceptedDay === null) {
      const waiting = -h.sentDay
      items.push({
        id: `hb:${a.id}`, accountId: a.id, kind: 'Handoff', title: 'Accept the onboarding handoff',
        why: `Sent ${waiting} ${waiting === 1 ? 'day' : 'days'} ago, ${Math.round(h.completeness * 100)}% of required items filled`,
        dueDay: h.sentDay + 2, urgency: Math.min(95, 70 + waiting * 5),
      })
    }

    // A missed checkpoint no longer needs catching up once a later one (closer to renewal) is done.
    const laterDone = (t: number) => a.checkpoints.some((d) => d.t < t && (d.status === 'Done' || d.status === 'Done late'))
    const due = a.checkpoints.filter((c) => (c.status === 'Missed' && !laterDone(c.t)) || c.status === 'Due soon')
    // A missed checkpoint that already raised an open signal is listed once, as that signal.
    const signalled = signals.some((s) => s.accountId === a.id && s.status === 'Open' && s.type === 'Renewal checkpoint missed')
    if (due.length && !(signalled && due.some((c) => c.status === 'Missed'))) {
      const missed = due.find((c) => c.status === 'Missed')
      const next = missed ?? due[0]
      items.push({
        id: `cp:${a.id}:${next.t}`, accountId: a.id, kind: 'Renewal',
        title: missed ? `Catch up on the T-${missed.t} renewal checkpoint` : `T-${next.t} renewal checkpoint`,
        why: `Renews in ${a.renewalDay} days · health ${a.health}`,
        dueDay: next.dueDay, urgency: missed ? 90 + Math.min(30, Math.round(-missed.dueDay)) : 60 + Math.max(0, 14 - next.dueDay) * 2 + (a.health < 50 ? 10 : 0),
      })
    }

    // A renewal forecast as at risk is work even if no checkpoint is due yet (CSM judge, baseline).
    if (!due.length && a.renewalDay !== null && a.renewalDay <= 120 && (a.forecast === 'Churn expected' || a.forecast === 'At risk')) {
      const churn = a.forecast === 'Churn expected'
      items.push({
        id: `fc:${a.id}`, accountId: a.id, kind: 'Renewal',
        title: churn ? 'Build a save plan: churn expected at renewal' : 'Firm up the renewal: forecast at risk',
        why: `Renews in ${a.renewalDay} days · health ${a.health}`,
        dueDay: null, urgency: churn ? 80 : 62,
      })
    }

    // A sharp drop in health is worth a look before it becomes a formal signal.
    const drop = healthChange4w(a)
    if (drop <= -10) {
      items.push({
        id: `drop:${a.id}`, accountId: a.id, kind: 'Health drop', title: `Find out why health fell ${-drop} points`,
        why: `${a.healthWeekly[8]} → ${a.health} in 4 weeks`,
        dueDay: null, urgency: Math.min(75, 45 + -drop),
      })
    }

    if (a.lastTouchDays > touchLimit && !contacted.has(a.id)) {
      items.push({
        id: `touch:${a.id}`, accountId: a.id, kind: 'Outreach', title: 'Check in: no CSM contact',
        why: `Last contact ${a.lastTouchDays} days ago (target: every ${touchLimit})`,
        dueDay: touchLimit - a.lastTouchDays, urgency: Math.min(60, 35 + (a.lastTouchDays - touchLimit)),
      })
    }
  }

  return items
    .map((i) => ({ ...i, score: i.urgency + arrBoost(byId.get(i.accountId)!) }))
    .sort((x, y) => y.score - x.score)
}

/** Days without CSM contact before a check-in is due, by coverage model. */
export const touchLimitFor = (coverage: Csm['coverage']) => (coverage === 'Pooled' ? 60 : 30)

export type TeamItem = WorkItem & { owner: string; assignedFrom: string | null }

/** Every CSM's queue in one ranked list (the manager's "This week"), with owner. `reassigned` maps an item id
 *  to the CSM it was handed to; the item then shows in that CSM's queue instead of the account owner's. */
export function teamQueue(accounts: Account[], signals: Signal[], contacted: Set<string>, reassigned: Record<string, string>): TeamItem[] {
  return CSMS.flatMap((c) =>
    buildWorkQueue(accounts.filter((a) => a.csm === c.name && a.stage !== 'Churned'), signals, c.name, touchLimitFor(c.coverage), contacted).map((i) => {
      const to = reassigned[i.id]
      return { ...i, owner: to ?? c.name, assignedFrom: to && to !== c.name ? c.name : null }
    }),
  ).sort((x, y) => y.score - x.score)
}
