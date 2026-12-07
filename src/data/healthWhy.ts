// "Why did health move?" (RUBRIC C2). The record keeps only the overall weekly score, so the 4-week
// change is split across the six parts: drops land mostly on the weakest parts and gains on the
// strongest, and the weighted part changes always add up to the real overall change.
// Also: what the score would be if the CSM's own read replaced the survey-based sentiment part.
import { HEALTH_WEIGHTS, type Account, type HealthParts } from './generate.ts'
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
  const parts = Object.keys(HEALTH_WEIGHTS) as Part[]
  const pull = parts.map((p) => {
    const v = a.healthParts[p]
    return (d < 0 ? 100 - v : v) ** 2 * (0.4 + r())
  })
  const total = pull.reduce((s, x) => s + x, 0) || 1
  return parts
    .map((p, i) => {
      const effect = (d * pull[i]) / total
      return { part: p, effect, change: Math.round(effect / HEALTH_WEIGHTS[p]) }
    })
    .filter((m) => Math.abs(m.effect) >= 0.5)
    .sort((x, y) => Math.abs(y.effect) - Math.abs(x.effect))
}

export type CsmRead = 'Healthy' | 'Concerned' | 'At risk'
export const READ_VALUE: Record<CsmRead, number> = { Healthy: 85, Concerned: 55, 'At risk': 25 }

/** Score with the CSM's read in place of the sentiment part (null when the score uses partial data). */
export function scoreWithRead(a: Account, read: CsmRead): number | null {
  if (a.partialData) return null
  return Math.round(a.health + HEALTH_WEIGHTS.sentiment * (READ_VALUE[read] - a.healthParts.sentiment))
}
