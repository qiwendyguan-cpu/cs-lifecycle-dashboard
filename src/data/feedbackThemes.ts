// Round 29 (user): the Feedback board covers all customer feedback, not only feature requests. NPS comments
// (last two quarters) and unresolved or priority-1 support tickets (last 90 days) are grouped into themes of five other types. Feature
// requests keep their own board (requests.ts). Reads existing records only; no new data is generated.
import type { Account } from './generate.ts'
import { activeAccounts } from './metrics.ts'
import { responsesFor } from './voc.ts'
import { activityFor } from './activity.ts'

export type FeedbackType = 'Product issues' | 'Support experience' | 'Adoption & onboarding' | 'Pricing & value' | 'Praise'
export const FEEDBACK_TYPES: FeedbackType[] = ['Product issues', 'Support experience', 'Adoption & onboarding', 'Pricing & value', 'Praise']

interface ThemeDef { id: string; type: FeedbackType; title: string; nps?: string[]; tickets?: string[] }

/** Each NPS comment and ticket subject in the data belongs to exactly one theme. */
const THEMES: ThemeDef[] = [
  { id: 'bugs', type: 'Product issues', title: 'Bugs and errors', nps: ['Too many bugs since the last release.'], tickets: ['SSO login errors', 'Login errors', 'Webhook not firing'] },
  { id: 'perf', type: 'Product issues', title: 'Slow or timing out', tickets: ['Export times out', 'Dashboard loads slowly', 'Data sync delay'] },
  { id: 'integrations', type: 'Product issues', title: 'Integrations not doing what was sold', tickets: ['API rate limit questions'], nps: ['The integration we were sold still is not working.', 'Fine overall, a few gaps in integrations.'] },
  { id: 'reporting', type: 'Product issues', title: 'Reporting falls short', nps: ['Good product, reporting could be stronger.'] },
  { id: 'support-slow', type: 'Support experience', title: 'Tickets take too long', nps: ['Support tickets take too long to resolve.'] },
  { id: 'adoption', type: 'Adoption & onboarding', title: 'Hard to get teams using it', nps: ['Hard to get my team to use it.', 'Works well, onboarding new users takes time.'] },
  { id: 'value', type: 'Pricing & value', title: 'Value not yet seen', nps: ['Not seeing the value we were promised.'] },
  { id: 'price', type: 'Pricing & value', title: 'Price hard to justify', nps: ['Useful, but pricing is hard to justify for every team.'] },
  { id: 'time', type: 'Praise', title: 'Saves time, works reliably', nps: ['Saves my team hours every week.', 'Support is quick and the product just works.'] },
  { id: 'rollout', type: 'Praise', title: 'Smooth rollout, reporting leaders use', nps: ['Rollout went better than we expected.', 'Reporting finally gives leadership what they ask for.'] },
]

/** The theme a survey comment belongs to, praise left out (round 76). */
export const themeOfComment = (comment: string): { id: string; title: string } | undefined => THEMES.find((t) => t.type !== 'Praise' && t.nps?.includes(comment))

export interface FeedbackItem { account: Account; source: 'NPS' | 'Ticket'; text: string; who: string; day: number }
export interface FeedbackTheme { def: ThemeDef; items: FeedbackItem[]; accounts: Account[]; arr: number; nps: number; tickets: number; example: string }

const cache = new WeakMap<Account[], FeedbackTheme[]>()
export function feedbackThemes(accts: Account[]): FeedbackTheme[] {
  const hit = cache.get(accts)
  if (hit) return hit
  const byNps = new Map<string, ThemeDef>()
  const byTicket = new Map<string, ThemeDef>()
  for (const t of THEMES) {
    for (const c of t.nps ?? []) byNps.set(c, t)
    for (const c of t.tickets ?? []) byTicket.set(c, t)
  }
  const items = new Map<string, FeedbackItem[]>(THEMES.map((t) => [t.id, []]))
  for (const a of activeAccounts(accts)) {
    for (const r of responsesFor(a).filter((x) => x.quarter >= 2)) {
      const t = byNps.get(r.comment)
      if (t) items.get(t.id)!.push({ account: a, source: 'NPS', text: `NPS ${r.score}: "${r.comment}"`, who: r.who, day: r.day })
    }
    // Only tickets that are still a problem (open, or priority 1) in the last 90 days: solved routine tickets are
    // support volume, not feedback. Admin tickets (billing contact, permissions) map to no theme.
    for (const x of activityFor(a, []).filter((x) => x.kind === 'Ticket' && x.day >= -90 && (x.detail !== 'Solved' || x.title.startsWith('P1:')))) {
      const t = byTicket.get(x.title.replace(/^P1: /, ''))
      if (t) items.get(t.id)!.push({ account: a, source: 'Ticket', text: `Ticket: ${x.title}${x.detail ? ` (${x.detail.toLowerCase()})` : ''}`, who: 'Support', day: x.day })
    }
  }
  const out = THEMES.map((def) => {
    const xs = items.get(def.id)!.sort((p, q) => q.day - p.day)
    const accounts = [...new Map(xs.map((x) => [x.account.id, x.account])).values()].sort((p, q) => q.arr - p.arr)
    // The example is the most common thing said under this theme, so it reads as typical (round 29 judges).
    const key = (x: FeedbackItem) => x.source === 'NPS' ? x.text.replace(/^NPS \d+: /, 'NPS: ') : x.text.replace(/ \(.*\)$/, '').replace('Ticket: P1: ', 'Ticket: ')
    const n = new Map<string, number>()
    for (const x of xs) n.set(key(x), (n.get(key(x)) ?? 0) + 1)
    const example = [...n].sort((p, q) => q[1] - p[1])[0]?.[0] ?? ''
    return { example, def, items: xs, accounts, arr: accounts.reduce((s, a) => s + a.arr, 0), nps: xs.filter((x) => x.source === 'NPS').length, tickets: xs.filter((x) => x.source === 'Ticket').length }
  }).filter((t) => t.items.length > 0)
  cache.set(accts, out)
  return out
}
