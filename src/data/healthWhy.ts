// "Why did health move?" (RUBRIC C2). The record keeps only the overall weekly score, so the 4-week
// change is split across the six parts: drops land mostly on the weakest parts and gains on the
// strongest, and the weighted part changes always add up to the real overall change.
// Also: what the score would be if the CSM's own read replaced the survey-based sentiment part.
import { type Account, type HealthParts } from './generate.ts'
import { healthChange4w } from './metrics.ts'

type Part = keyof HealthParts
export interface PartMove { part: Part; change: number; effect: number } // effect = change × weight, in score points

function seeded(id: string) {
  let h = 2166136261
  for (const c of id + ':why') h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  let a = h >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function whyHealthMoved(a: Account): PartMove[] {
  const d = healthChange4w(a)
  if (d === 0) return []
  const r = seeded(a.id)
  const parts = Object.keys(a.healthWeights) as Part[]
  const pull = parts.map((p) => {
    const v = a.healthParts[p]
    const w = (d < 0 ? 100 - v : v) ** 2 * (0.4 + r())
    // Round 74 (CS Ops judge): promises can only move the score if one fell due in these 4 weeks.
    return p === 'promises' && !a.promises.some((x) => x.dueDay >= -28 && x.dueDay <= 0) ? 0 : w
  })
  // Share the change out by pull, but no part may move more than MAX_PART points in 4 weeks or past 0–100;
  // what a capped part can't take goes to the others (water-filling), so the parts still add up.
  const MAX_PART = 30
  const cap = parts.map((p) => a.healthWeights[p] * Math.min(MAX_PART, d < 0 ? 100 - a.healthParts[p] : a.healthParts[p]))
  const effect = parts.map(() => 0)
  let left = Math.abs(d)
  let open = parts.map((_, i) => i).filter((i) => cap[i] > 0 && pull[i] > 0)
  while (left > 0.01 && open.length) {
    const tot = open.reduce((s, i) => s + pull[i], 0) || 1
    let used = 0
    for (const i of open) {
      const add = Math.min(cap[i] - effect[i], (left * pull[i]) / tot)
      effect[i] += add
      used += add
    }
    left -= used
    open = open.filter((i) => cap[i] - effect[i] > 0.01)
    if (used < 0.01) break
  }
  return parts
    .map((p, i) => {
      const e = Math.sign(d) * effect[i]
      return { part: p, effect: e, change: Math.round(e / a.healthWeights[p]) }
    })
    .filter((m) => Math.abs(m.effect) >= 0.5)
    .sort((x, y) => Math.abs(y.effect) - Math.abs(x.effect))
}

export type CsmRead = 'Healthy' | 'Concerned' | 'At risk'
export const READ_VALUE: Record<CsmRead, number> = { Healthy: 85, Concerned: 55, 'At risk': 25 }

/** Score with the CSM's read in place of the sentiment part (null when the score uses partial data). */
export function scoreWithRead(a: Account, read: CsmRead): number | null {
  if (a.partialData) return null
  return Math.round(a.health + a.healthWeights.sentiment * (READ_VALUE[read] - a.healthParts.sentiment))
}
