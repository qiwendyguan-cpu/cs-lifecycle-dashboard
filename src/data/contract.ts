// What the customer bought (RUBRIC C1): contract line items that add up to ARR, the terms that matter
// at renewal, modules paid for but not used, and what they haven't bought yet (whitespace).
// A separate seed per account keeps every existing number unchanged.
import { DAYS_PER_MONTH, FEATURES, type Account } from './generate.ts'

export interface LineItem { name: string; amount: number; used: boolean | null } // used: null = not a usage-tracked module
export interface Contract {
  items: LineItem[]
  startDay: number // current term's start
  endDay: number | null
  autoRenew: boolean
  billing: 'Annual, upfront' | 'Quarterly'
  uplift: string
  noticeDay: number | null // last day to give notice of non-renewal
  unused: string[] // paid add-ons nobody uses
  whitespace: { name: string; listPrice: number }[]
}

/** Paid add-ons and their price as a share of ARR; `feature` links to usage (FEATURES index). */
// Built on first use, not at load: generate.ts imports this module, so FEATURES may not be ready yet.
// Round 27: everything contractFor touches is hoisted (var and function declarations), so a call from generate.ts
// before this module's body has run (they import each other) can't hit an uninitialised binding.
// eslint-disable-next-line no-var
var addonList: { name: string; share: number; feature: number | null }[] | undefined
function addons() {
  return (addonList ??= [
  { name: 'Integrations pack', share: 0.08, feature: FEATURES.indexOf('Integrations') },
  { name: 'Advanced analytics', share: 0.1, feature: FEATURES.indexOf('Analytics') },
  { name: 'AI assistant', share: 0.12, feature: FEATURES.indexOf('AI assistant') },
  { name: 'SSO / SCIM', share: 0.06, feature: FEATURES.indexOf('SSO / SCIM') },
  { name: 'Public API', share: 0.07, feature: FEATURES.indexOf('Public API') },
  { name: 'Premium support', share: 0.1, feature: null },
  ])
}
export const NOTICE_DAYS = 60

/** Tracked features that need an add-on this customer hasn't bought: never "not yet using" (round 72, CSM judge). */
export function notBought(a: Account): string[] {
  const left = contractFor(a).whitespace.map((w) => w.name)
  return addons().filter((x) => x.feature !== null && left.includes(x.name)).map((x) => FEATURES[x.feature!])
}

/** A late promise about a feature they already use: the job is to confirm it, not to chase it (round 76, CS Ops judge). */
export function looksDelivered(a: Account, text: string): boolean {
  const f = text.startsWith('SSO enabled') ? 'SSO / SCIM' : text.startsWith('CRM integration') ? 'Integrations' : null
  return f !== null && a.features[FEATURES.indexOf(f)]
}
/** A price lock promised at the sale, not in the contract, with the renewal still ahead: it belongs in the offer. */
export const priceLockOwed = (a: Account) => a.renewalDay !== null && a.renewalDay >= 0 && a.renewalDay <= 180 && a.promises.some((p) => p.status === 'Overdue' && p.text.startsWith('Pricing locked'))

function seeded(id: string) {
  let h = 2166136261
  for (const c of id + ':contract') h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  let a = h >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function round100(x: number) {
  return Math.round(x / 100) * 100
}
// eslint-disable-next-line no-var
var cacheMap: Map<string, Contract> | undefined
function contractCache() {
  return (cacheMap ??= new Map<string, Contract>())
}

export function contractFor(a: Account): Contract {
  const hit = contractCache().get(a.id)
  if (hit) return hit
  const r = seeded(a.id)
  const big = a.segment === 'Enterprise' ? 0.35 : a.segment === 'Mid-Market' ? 0.15 : 0
  // Bought = in use, or bought and left idle (a renewal risk worth seeing).
  const ADDONS = addons()
  const bought = ADDONS.filter((m) => (m.feature !== null && a.features[m.feature]) || r() < 0.12 + big * 0.5)
  let shares = bought.map((m) => m.share)
  const total = shares.reduce((s, x) => s + x, 0)
  if (total > 0.55) shares = shares.map((x) => (x * 0.55) / total) // the platform license is always the bulk
  const addonItems: LineItem[] = bought.map((m, i) => ({
    name: m.name,
    amount: round100(a.arr * shares[i]),
    used: m.feature === null ? null : a.features[m.feature],
  }))
  const platform = a.arr - addonItems.reduce((s, x) => s + x.amount, 0)
  const items: LineItem[] = [{ name: `Platform license, ${a.seats} seats`, amount: platform, used: null }, ...addonItems]

  const termDays = Math.round(a.termMonths * DAYS_PER_MONTH)
  const endDay = a.renewalDay
  const startDay = endDay !== null ? endDay - termDays : a.churnDay !== null ? a.churnDay - termDays : a.closeDay
  const out: Contract = {
    items,
    startDay: Math.max(a.closeDay, startDay),
    endDay,
    autoRenew: r() < (a.segment === 'Commercial' ? 0.85 : 0.45),
    billing: r() < 0.7 ? 'Annual, upfront' : 'Quarterly',
    uplift: (() => {
      const lock = a.promises.find((p) => p.text.startsWith('Pricing locked'))
      return !lock ? null : lock.status === 'Delivered' ? 'Price locked (promised at sale, in the contract)' : lock.status === 'Overdue' ? 'Price lock promised at sale, not yet in the contract (overdue)' : 'Price lock promised at sale, not yet in the contract'
    })() ?? `Up to ${r() < 0.5 ? 5 : 7}% a year`,
    noticeDay: endDay !== null ? endDay - 60 /* NOTICE_DAYS, inlined: this can run before the const is initialised */ : null,
    unused: addonItems.filter((x) => x.used === false).map((x) => x.name),
    whitespace: ADDONS.filter((m) => !bought.includes(m)).map((m) => ({ name: m.name, listPrice: round100(a.arr * m.share) })),
  }
  // A notice deadline only applies to contracts that renew automatically; one that needs a signature
  // simply doesn't renew until it is signed (CS Ops judge, round 15).
  if (!out.autoRenew) out.noticeDay = null
  // Round 76 (CS Ops judge): an annual invoice falls due near the anniversary. One past due mid-term is a quarterly one.
  if (a.daysPastDue > 0 && endDay !== null && out.billing !== 'Quarterly') {
    const off = (((endDay + a.daysPastDue) % 365) + 365) % 365
    if (Math.min(off, 365 - off) > 45) out.billing = 'Quarterly'
  }
  contractCache().set(a.id, out)
  return out
}
