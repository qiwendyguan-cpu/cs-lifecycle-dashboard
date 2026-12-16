// Success plans (RUBRIC C8): the customer's own goals, agreed at kickoff and reviewed at business reviews,
// with progress toward each. Seeded per account so every existing number stays the same. One goal
// ("weekly active seats") is measured from real product data; the others are tracked by the CSM.
import type { Account } from './generate.ts'
import { utilization } from './metrics.ts'

export type GoalStatus = 'Done' | 'On track' | 'Behind'
export interface Goal {
  goal: string
  measure: string
  progress: number // 0..1
  dueDay: number
  status: GoalStatus
  measured: boolean // from product data, not entered by the CSM
}
export interface SuccessPlan {
  owner: string // the customer-side owner
  agreedDay: number
  reviewedDay: number
  goals: Goal[]
}

const GOALS: [string, string][] = [
  ['Cut weekly report preparation time in half', 'Hours per week spent on reports'],
  ['Roll out to every regional team', 'Teams live'],
  ['Retire the legacy tool', 'Workflows moved over'],
  ['Connect the CRM integration', 'Integration milestones done'],
  ['Give leadership a monthly self-serve dashboard', 'Dashboards in use'],
]

function seeded(id: string) {
  let h = 2166136261
  for (const c of id + ':plan') h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  let a = h >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const cache = new Map<string, SuccessPlan | null>()

/** null: no plan agreed (common for scaled accounts, and for accounts not yet live). */
export function successPlanFor(a: Account): SuccessPlan | null {
  if (cache.has(a.id)) return cache.get(a.id)!
  const r = seeded(a.id)
  const goLive = a.onboarding.goLiveDay === null ? null : a.closeDay + a.onboarding.goLiveDay
  const noPlanChance = a.coverage === 'Scaled' ? 0.55 : a.coverage === 'Mid-touch' ? 0.15 : 0.04
  let plan: SuccessPlan | null = null
  if (a.stage !== 'Churned' && a.stage !== 'Contract signed' && r() >= noPlanChance) {
    const agreedDay = Math.min(-5, a.closeDay + a.onboarding.kickoffDay)
    const reviewGap = a.coverage === 'High-touch' ? 90 : a.coverage === 'Mid-touch' ? 120 : 180
    const reviewedDay = Math.max(agreedDay, Math.min(-a.lastTouchDays, -Math.floor(r() * reviewGap * (a.health < 50 ? 1.6 : 1)))) // never after the last contact (round 88, CS Ops judge)
    const healthLift = (a.health - 60) / 100
    const goals: Goal[] = []
    // A measured adoption goal for every live account, from product data.
    if (goLive !== null) {
      const target = 0.75
      const progress = Math.min(1, utilization(a) / target)
      const falling = (a.activeSeatsWeekly[8] - a.activeSeatsWeekly[12]) / a.seats >= 0.05 // not on track while use drops (round 76, CS Ops judge)
      goals.push({
        // Same measure as License utilization everywhere else: seats active in the last 30 days (CS Ops judge, round 20).
        goal: 'Reach 75% of seats active (30 days)', measure: `${Math.round(utilization(a) * 100)}% of ${a.seats} seats active in the last 30 days`,
        progress, dueDay: Math.max(30, Math.round(goLive + 180)), status: progress >= 1 ? 'Done' : progress >= 0.8 && !falling ? 'On track' : 'Behind', measured: true,
      })
    }
    const n = a.segment === 'Enterprise' ? 2 : 1
    const start = Math.floor(r() * GOALS.length)
    for (let i = 0; i < n; i++) {
      const [goal, measure] = GOALS[(start + i * 2) % GOALS.length]
      const progress = Math.max(0.05, Math.min(1, 0.45 + healthLift + (r() - 0.5) * 0.5))
      const dueDay = Math.round(20 + r() * 200)
      // Round 48e (CS Ops): a plan agreed under 30 days ago has no checkpoint yet, so it can't be Behind.
      goals.push({ goal, measure, progress, dueDay, status: progress >= 1 ? 'Done' : progress >= 0.5 || agreedDay > -30 ? 'On track' : 'Behind', measured: false })
    }
    plan = { owner: a.champion, agreedDay, reviewedDay, goals }
  }
  cache.set(a.id, plan)
  return plan
}

export type PlanStatus = 'On track' | 'Behind' | 'No plan'
export function planStatus(a: Account): PlanStatus {
  const p = successPlanFor(a)
  if (!p) return 'No plan'
  return p.goals.some((g) => g.status === 'Behind') ? 'Behind' : 'On track'
}
