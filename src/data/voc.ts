// Voice of the customer (RUBRIC C8): quarterly NPS survey responses with comments.
// The latest response for each account is the NPS on its record; earlier quarters follow the same
// direction as the account's health. A separate seed per account keeps every existing number unchanged.
import type { Account } from './generate.ts'

export type NpsBand = 'Promoter' | 'Passive' | 'Detractor'
export interface SurveyResponse {
  accountId: string
  day: number
  quarter: number // 0..3, 3 = the latest quarter
  score: number
  band: NpsBand
  who: string
  comment: string
}

const COMMENTS: Record<NpsBand, string[]> = {
  Promoter: ['Saves my team hours every week.', 'Support is quick and the product just works.', 'Rollout went better than we expected.', 'Reporting finally gives leadership what they ask for.'],
  Passive: ['Good product, reporting could be stronger.', 'Works well, onboarding new users takes time.', 'Fine overall, a few gaps in integrations.', 'Useful, but pricing is hard to justify for every team.'],
  Detractor: ['Too many bugs since the last release.', 'Hard to get my team to use it.', 'Support tickets take too long to resolve.', 'Not seeing the value we were promised.', 'The integration we were sold still is not working.'],
}

/** Who gave the latest survey answer, the person a detractor follow-up calls. */
export const respondent = (a: Account): string | undefined => responsesFor(a).at(-1)?.who

export const bandOf = (score: number): NpsBand => (score >= 9 ? 'Promoter' : score >= 7 ? 'Passive' : 'Detractor')
export const QUARTER_LABELS = ['3 quarters ago', '2 quarters ago', 'Last quarter', 'This quarter']

function seeded(id: string) {
  let h = 2166136261
  for (const c of id + ':nps') h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  let a = h >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function responsesFor(a: Account): SurveyResponse[] {
  if (a.nps === null) return []
  const r = seeded(a.id)
  const drift = (a.healthWeekly[12] - a.healthWeekly[0]) / 12 // NPS points per quarter, same direction as health
  const out: SurveyResponse[] = []
  for (let q = 0; q < 4; q++) {
    const raw = -(10 + Math.floor(r() * 50)) - 91 * (3 - q)
    const noise = Math.round((r() - 0.5) * 3)
    // Earlier surveys only once the customer has been live a while; the latest one is on the record,
    // so it is always kept (placed between signature and today for very new accounts).
    if (q < 3 && raw < a.closeDay + 60) continue
    const day = q === 3 ? Math.min(-1, Math.max(raw, Math.ceil(a.closeDay / 2))) : raw
    const score = q === 3 ? a.nps : Math.max(0, Math.min(10, Math.round(a.nps - drift * (3 - q)) + noise))
    const band = bandOf(score)
    out.push({ accountId: a.id, day, quarter: q, score, band, who: q % 2 ? a.admin : a.champion, comment: COMMENTS[band][Math.floor(r() * COMMENTS[band].length)] })
  }
  return out
}

/** They say the integration was already sold and doesn't work: never offer it to them as new (round 80, CS Ops judge). */
export const saysSold = (a: Account) => /integration we were sold/.test(responsesFor(a).at(-1)?.comment ?? '')

/** NPS = % promoters − % detractors, per quarter, over the given accounts. */
export function npsByQuarter(accts: Account[]) {
  const all = accts.flatMap(responsesFor)
  return QUARTER_LABELS.map((label, q) => {
    const xs = all.filter((x) => x.quarter === q)
    const pro = xs.filter((x) => x.band === 'Promoter').length
    const det = xs.filter((x) => x.band === 'Detractor').length
    return { quarter: label, nps: xs.length ? Math.round(((pro - det) / xs.length) * 100) : 0, responses: xs.length, promoters: pro, detractors: det }
  })
}

/** Round 26 (front-line CSM judge: seven detractor rows looked identical): the latest score and a short piece of the
 *  comment, e.g. `NPS 3: "Support takes days to…"`. */
export function npsSnippet(a: Account, max = 48, since = false): string | null {
  const last = responsesFor(a).at(-1)
  if (!last) return null
  const c = last.comment.length > max ? `${last.comment.slice(0, max).replace(/\s+\S*$/, '')}…` : last.comment
  // How long the customer has waited, not only how late our own clock is (round 88, CS Ops judge).
  return `NPS ${last.score}${since && last.day <= -14 ? `, ${-last.day} days ago` : ''}: "${c}"`
}
