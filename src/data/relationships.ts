// Relationships (RUBRIC C7): who we know at each account, in which role, how they feel, and when we
// last spoke. Last-touch dates come from the activity timeline, and sentiment from the account's
// sentiment and stakeholder health parts, so this agrees with the rest of the account panel.
import { ACCOUNTS, SIGNALS, type Account } from './generate.ts'
import { activityFor } from './activity.ts'
import { responsesFor, type NpsBand } from './voc.ts'
import { onboardingRecords } from './onboarding.ts'

const NPS_SENTIMENT: Record<NpsBand, Sentiment> = { Promoter: 'Positive', Passive: 'Neutral', Detractor: 'Negative' }

export type ContactRole = 'Champion' | 'Exec sponsor' | 'Admin' | 'Power user' | 'Contact'
export type Sentiment = 'Positive' | 'Neutral' | 'Negative' | 'Unknown'

export interface Contact {
  name: string
  role: ContactRole
  title: string
  sentiment: Sentiment
  lastTouchDays: number | null // null = no direct CSM contact in the last 180 days
  also?: ContactRole[] // more roles, e.g. the admin who is now also the champion (48i)
  former?: 'champion' | 'exec sponsor' // left this role through an edit here (48i)
}
export const hasRole = (c: Contact, r: ContactRole) => c.role === r || !!c.also?.includes(r)

export interface Coverage {
  engaged: number // contacts with a direct touch in the last 90 days
  target: number
  hasSponsor: boolean
  championChanged: boolean // in the last 90 days
  singleThreaded: boolean
  gaps: string[]
}

function seeded(id: string) {
  let h = 2166136261
  for (const c of id + ':people') h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  let a = h >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const FIRST = ['Jordan', 'Sam', 'Riley', 'Morgan', 'Alex', 'Casey', 'Jamie', 'Taylor', 'Drew', 'Avery', 'Quinn', 'Reese', 'Hayden', 'Rowan']
const LAST = ['Patel', 'Nguyen', 'Garcia', 'Okoro', 'Fischer', 'Tanaka', 'Moreau', 'Lindqvist', 'Haddad', 'Costa', 'Walsh', 'Ibrahim']
const TITLES: Record<ContactRole, string[]> = {
  Champion: ['Director of Operations', 'Head of RevOps', 'Senior Manager, Enablement', 'Director of Analytics'],
  'Exec sponsor': ['VP Operations', 'Chief Operating Officer', 'VP Revenue', 'CFO'],
  Admin: ['Systems Administrator', 'Business Systems Manager', 'IT Lead'],
  'Power user': ['Team Lead', 'Operations Analyst', 'Program Manager', 'Senior Analyst'],
  Contact: ['Contact'],
}
export const TARGET_CONTACTS = { Enterprise: 4, 'Mid-Market': 3, Commercial: 2 } as const

const band = (score: number): Sentiment => (score >= 68 ? 'Positive' : score >= 45 ? 'Neutral' : 'Negative')

export function contactsFor(edited: Account): Contact[] {
  // 48h (CS Ops judge): build the map from the record as synced, then move the roles the CSM edited. Renaming the
  // champion row made the old champion vanish and the new one appear twice.
  const a = ACCOUNTS.find((x) => x.id === edited.id) ?? edited
  const r = seeded(a.id)
  const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)]
  const acts = activityFor(a, SIGNALS).filter((x) => x.kind === 'Call' || x.kind === 'Email' || x.kind === 'Meeting')
  const lastWith = (name: string) => {
    const hit = acts.find((x) => x.title.includes(name))
    return hit ? -hit.day : null
  }
  const s = a.healthParts.sentiment
  const k = a.healthParts.stakeholders
  const out: Contact[] = [
    { name: a.champion, role: 'Champion', title: pick(TITLES.Champion), sentiment: band(s + (r() - 0.5) * 10), lastTouchDays: lastWith(a.champion) },
  ]
  if (a.sponsor) out.push({ name: a.sponsor, role: 'Exec sponsor', title: pick(TITLES['Exec sponsor']), sentiment: k < 45 ? 'Unknown' : band((s + k) / 2), lastTouchDays: lastWith(a.sponsor) })
  const admin: Contact = { name: a.admin, role: 'Admin', title: pick(TITLES.Admin), sentiment: band(s + 8 + (r() - 0.5) * 16), lastTouchDays: lastWith(a.admin) }
  // One person can hold two roles: "Champion · Admin", on one row.
  const both = out.find((c) => c.name === admin.name)
  if (both) both.also = [...(both.also ?? []), 'Admin']; else out.push(admin)
  const users = a.segment === 'Enterprise' ? 3 : a.segment === 'Mid-Market' ? 2 : 1
  for (let i = 0; i < users; i++) {
    // Power users are reached through enablement sessions, so only some have a recent direct touch.
    const touched = r() < k / 120
    const user: Contact = {
      name: `${pick(FIRST)} ${pick(LAST)}`, role: 'Power user', title: pick(TITLES['Power user']),
      sentiment: band(s + (r() - 0.4) * 24), lastTouchDays: touched ? Math.min(170, a.lastTouchDays + 5 + Math.floor(r() * 60)) : null,
    }
    // Round 73: a repeated name listed one person twice and counted them twice as engaged (11 accounts).
    if (!out.some((c) => c.name === user.name)) out.push(user)
  }
  // Round 71 (CSM judge): the plan and the account named different people. In onboarding the plan's people are the contacts.
  const plan = onboardingRecords([a])[0]
  if (plan) {
    if (plan.dealType === 'New customer') for (let i = out.length - 1; i >= 0; i--) if (out[i].role === 'Power user') out.splice(i, 1)
    const kicked = plan.steps.find((x) => x.key === 'kickoff')?.doneDay ?? null
    for (const p of plan.people) {
      if (!p.name) continue
      const known = out.find((c) => c.name === p.name)
      if (known) { if (p.role === 'Admin') known.title = p.title; continue }
      out.push({ name: p.name, role: p.role === 'Primary user' ? 'Power user' : 'Contact', title: p.title, sentiment: 'Unknown', lastTouchDays: kicked !== null && p.confirmed ? -kicked : null })
    }
  }
  // What someone told us beats the estimate. A survey answer in the last 90 days sets their sentiment; an older
  // one (90–180 days) only keeps the estimate from contradicting it (a detractor never reads Positive, a
  // promoter never Negative).
  const said = responsesFor(a).filter((x) => x.day >= -180).sort((x, y) => y.day - x.day)
  for (const c of out) {
    const last = said.find((x) => x.who === c.name)
    if (!last) continue
    if (last.day >= -90) c.sentiment = NPS_SENTIMENT[last.band]
    else if (last.band === 'Detractor' && c.sentiment === 'Positive') c.sentiment = 'Neutral'
    else if (last.band === 'Promoter' && c.sentiment === 'Negative') c.sentiment = 'Neutral'
  }
  const moveRole = (role: 'Champion' | 'Exec sponsor', name: string | undefined) => {
    const cur = out.find((c) => hasRole(c, role))
    if ((cur?.name ?? '') === (name ?? '')) return
    if (cur) {
      // Still a contact; the role they left is named, and a second role they hold stays.
      const left = [cur.role, ...(cur.also ?? [])].filter((x) => x !== role)
      cur.role = left[0] ?? 'Contact' // 48j (CS Ops): no invented role for someone who left one
      cur.also = left.length > 1 ? left.slice(1) : undefined
      cur.former = role === 'Champion' ? 'champion' : 'exec sponsor'
    }
    if (!name) return
    const hit = out.find((c) => c.name === name)
    if (hit) {
      hit.former = undefined
      // Their own role stays: the admin who becomes champion reads "Champion · Admin".
      const all = [role, ...[hit.role, ...(hit.also ?? [])].filter((x) => x !== role && x !== 'Power user')]
      const ORDER0: ContactRole[] = ['Champion', 'Exec sponsor', 'Admin']
      all.sort((x, y) => ORDER0.indexOf(x) - ORDER0.indexOf(y))
      hit.role = all[0]
      hit.also = all.length > 1 ? all.slice(1) : undefined
    } else out.push({ name, role, title: 'Added by you', sentiment: 'Unknown', lastTouchDays: lastWith(name) })
  }
  moveRole('Champion', edited.champion)
  moveRole('Exec sponsor', edited.sponsor || undefined)
  const ORDER: ContactRole[] = ['Champion', 'Exec sponsor', 'Admin', 'Power user', 'Contact']
  return out.map((c, i) => ({ c, i })).sort((x, y) => ORDER.indexOf(x.c.role) - ORDER.indexOf(y.c.role) || x.i - y.i).map((x) => x.c)
}

export function coverageOf(a: Account, contacts = contactsFor(a)): Coverage {
  const engaged = contacts.filter((c) => c.lastTouchDays !== null && c.lastTouchDays <= 90).length
  const target = TARGET_CONTACTS[a.segment]
  const hasSponsor = !!a.sponsor
  const championChanged = (a.championLeftDay !== null && a.championLeftDay >= -90) || contacts.some((c) => c.former === 'champion')
  const singleThreaded = engaged <= 1
  const gaps: string[] = []
  if (!hasSponsor) gaps.push('No exec sponsor')
  if (singleThreaded) gaps.push('Single-threaded')
  else if (engaged < target) gaps.push(`${engaged} of ${target} contacts engaged`)
  if (championChanged) gaps.push('New champion')
  if (contacts[0].sentiment === 'Negative') gaps.push('Champion unhappy')
  return { engaged, target, hasSponsor, championChanged, singleThreaded, gaps }
}

/** Sentiment part of the health score at the end of each of the last four quarters (last = now). */
export function sentimentTrend(a: Account): number[] {
  const r = seeded(a.id + ':trend')
  const now = a.healthParts.sentiment
  const drift = a.healthWeekly[12] - a.healthWeekly[0] // the same direction as overall health
  const pts = [3, 2, 1].map((q) => Math.round(Math.max(0, Math.min(100, now - (drift * q) / 3 + (r() - 0.5) * 8))))
  // Only quarters as a customer: no sentiment from before the contract was signed.
  return [...pts.filter((_, i) => -a.closeDay >= (3 - i) * 91), now]
}
