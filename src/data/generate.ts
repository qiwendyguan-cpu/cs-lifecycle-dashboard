import { responsesFor } from './voc.ts'
import { contractFor } from './contract.ts'
import { readLocal } from '../localState.ts'
// Synthetic customer book for a fictional Series B, per-seat B2B workflow software company.
// Generated from a fixed seed, so every visit sees the same numbers. Dates are stored as
// day offsets from AS_OF (negative = past), and AS_OF rolls to the first of the current
// month, so the data never looks stale (SPEC §3).

export type Segment = 'Enterprise' | 'Mid-Market' | 'Commercial'
export type Region = 'North America' | 'EMEA' | 'APAC'
export type Coverage = 'High-touch' | 'Mid-touch' | 'Scaled'
export type Stage = 'Contract signed' | 'Onboarding' | 'Adopting' | 'Mature' | 'Renewal window' | 'Churned'
export type HealthBand = 'Healthy' | 'Watch' | 'Poor'
// 2026-12-10 (user): one renewal forecast, the CSM's call. 2026-12-14 (user): four bands, worded apart from the health
// bands, so "At risk" only ever means health under 50.
//   Commit: the customer confirmed, or the contract already renews. Likely: on track, no blocker, not confirmed.
//   In doubt: a real blocker. Expected to churn: the customer signalled they are leaving.
export type Forecast = 'Commit' | 'Likely' | 'In doubt' | 'Expected to churn'
/** The calls that need a reason and make work: In doubt and Expected to churn. */
export const isRiskyCall = (f: Forecast | null | undefined) => f === 'In doubt' || f === 'Expected to churn'
/** Why the CSM calls a renewal In doubt or Expected to churn: what the score can't see, or what it confirms. */
export const FORECAST_REASONS = ['Champion left', 'Low usage or value', 'Budget cut', 'Competitor', 'Pricing', 'Re-org or M&A'] as const
export type ForecastReason = (typeof FORECAST_REASONS)[number]
export type RenewalOutcome = 'Renewed' | 'Expanded' | 'Downsold' | 'Churned'

// ---------- People (SPEC §3) ----------
export const HEAD_OF_CS = 'Rachel Moore'
export const CS_MANAGER = 'Ben Alvarez'

export interface Csm {
  name: string
  segment: Segment
  coverage: Coverage
  responsiveness: number // 0–1: how reliably signals and checkpoints are handled on time
}
export const CSMS: Csm[] = [
  { name: 'Priya Shah', segment: 'Enterprise', coverage: 'High-touch', responsiveness: 0.9 },
  { name: 'Marcus Lee', segment: 'Enterprise', coverage: 'High-touch', responsiveness: 0.82 },
  { name: 'Elena Ruiz', segment: 'Enterprise', coverage: 'High-touch', responsiveness: 0.86 },
  { name: 'Tom Becker', segment: 'Mid-Market', coverage: 'Mid-touch', responsiveness: 0.74 },
  { name: 'Aisha Okafor', segment: 'Mid-Market', coverage: 'Mid-touch', responsiveness: 0.88 },
  { name: 'Daniel Kim', segment: 'Mid-Market', coverage: 'Mid-touch', responsiveness: 0.8 },
  { name: 'Sofia Rossi', segment: 'Commercial', coverage: 'Scaled', responsiveness: 0.66 },
]

export interface Sender {
  name: string
  role: 'Account Executive'
  diligence: number // 0–1: how completely this person fills in handoffs
  segment?: Segment
}
// The three senders the generator draws from. Kept as they were so the random stream (and every account) stays the
// same; each account's AE is then reassigned from the full sales team below, after generation.
const GEN_AES: Sender[] = [
  { name: 'Nora Bennett', role: 'Account Executive', diligence: 0.93 },
  { name: 'Chris Walsh', role: 'Account Executive', diligence: 0.8 },
  { name: 'Leo Park', role: 'Account Executive', diligence: 0.62 },
]
// 2026-12-11 (user: "only 3 AE but 7 CSMs, not how the real work works"): a 15-person sales team, aligned to segment
// (3 Enterprise, 6 Mid-Market, 6 Commercial), about 2 AEs per CSM. Diligence varies within each segment.
export const AES: Sender[] = [
  { name: 'Nora Bennett', role: 'Account Executive', diligence: 0.93, segment: 'Enterprise' },
  { name: 'Graham Holt', role: 'Account Executive', diligence: 0.8, segment: 'Enterprise' },
  { name: 'Ines Moreau', role: 'Account Executive', diligence: 0.64, segment: 'Enterprise' },
  { name: 'Hannah Brooks', role: 'Account Executive', diligence: 0.91, segment: 'Mid-Market' },
  { name: 'Omar Haddad', role: 'Account Executive', diligence: 0.88, segment: 'Mid-Market' },
  { name: 'Chris Walsh', role: 'Account Executive', diligence: 0.82, segment: 'Mid-Market' },
  { name: 'Julia Petrov', role: 'Account Executive', diligence: 0.77, segment: 'Mid-Market' },
  { name: 'Ryan Cole', role: 'Account Executive', diligence: 0.66, segment: 'Mid-Market' },
  { name: 'Mei Tanaka', role: 'Account Executive', diligence: 0.58, segment: 'Mid-Market' },
  { name: 'Zoe Mitchell', role: 'Account Executive', diligence: 0.9, segment: 'Commercial' },
  { name: 'Andre Silva', role: 'Account Executive', diligence: 0.86, segment: 'Commercial' },
  { name: 'Kate Doyle', role: 'Account Executive', diligence: 0.79, segment: 'Commercial' },
  { name: 'Ben Okoro', role: 'Account Executive', diligence: 0.74, segment: 'Commercial' },
  { name: 'Leo Park', role: 'Account Executive', diligence: 0.62, segment: 'Commercial' },
  { name: 'Lucy Grant', role: 'Account Executive', diligence: 0.6, segment: 'Commercial' },
]
// Round 35 (user): ONE handoff, AE → CSM at signature. The CSM runs onboarding and the rest of the post-sale
// journey; there is no onboarding team and no second handoff. The draws below that used to build the second
// handoff are still made (and thrown away) so the rest of the synthetic data stays the same.
const RETIRED_SENDERS: { name: string; diligence: number }[] = [
  { name: 'Maya Chen', diligence: 0.9 },
  { name: 'Sam Rivera', diligence: 0.72 },
]

// ---------- Handoffs (SPEC §5) ----------
export const HANDOFF_A_ITEMS = [
  'Business goals',
  'Success criteria',
  'Key stakeholders',
  'Promises made',
  'Risks and concerns',
  'Technical requirements',
] as const
const A_ITEM_EASE = [0.99, 0.9, 0.97, 0.82, 0.9, 0.93] // how often a diligent sender fills each item
const B_ITEM_EASE = [0.92, 0.98, 0.95, 0.94, 0.9, 0.93, 0.86]

export interface Handoff {
  kind: 'A' | 'B'
  sender: string
  receiver: string
  sentDay: number
  acceptedDay: number | null
  items: boolean[] // required items, in HANDOFF_x_ITEMS order
  optionalCompetitors?: boolean
  completeness: number // 0–1 at acceptance
}

export interface Promise_ {
  text: string
  dueDay: number
  status: 'Delivered' | 'Pending' | 'Overdue' | 'No longer wanted'
}

export interface Milestone {
  name: string
  plannedDay: number // days after close-won
  actualDay: number | null // days after close-won, null if not reached
  status: 'Done' | 'In progress' | 'Late' | 'Not started'
}

export interface Onboarding {
  plannedGoLiveDay: number // days after close-won
  goLiveDay: number | null // days after close-won (actual or null)
  kickoffDay: number // days after close-won
  milestones: Milestone[]
  stalled: boolean
  stallReason: string | null
  status: 'On track' | 'Slipping' | 'Stalled' | 'Live'
  csat: number | null
}

export interface HealthParts {
  usage: number
  stakeholders: number
  support: number
  commercial: number
  sentiment: number
  promises: number
}
/** The default (Mid-Market) weights. Each account's own weights come from healthWeights(): what predicts
 *  churn differs by segment and stage, so the weights do too. */
export const HEALTH_WEIGHTS: Record<keyof HealthParts, number> = {
  usage: 0.3,
  stakeholders: 0.2,
  support: 0.15,
  commercial: 0.15,
  sentiment: 0.1,
  promises: 0.1,
}
export const SEGMENT_WEIGHTS: Record<Segment, Record<keyof HealthParts, number>> = {
  // Enterprise renewals are decided by people: a lost champion or no sponsor matters more than a usage dip.
  Enterprise: { usage: 0.25, stakeholders: 0.25, support: 0.15, commercial: 0.15, sentiment: 0.1, promises: 0.1 },
  'Mid-Market': HEALTH_WEIGHTS,
  // Scaled Commercial accounts have little human contact, so usage is the best early signal.
  Commercial: { usage: 0.4, stakeholders: 0.1, support: 0.15, commercial: 0.15, sentiment: 0.1, promises: 0.1 },
}
/** Before go-live, usage is still ramping and says little; whether onboarding keeps its promises says more. */
export const ONBOARDING_SHIFT = 0.1
export function healthWeights(segment: Segment, live: boolean): Record<keyof HealthParts, number> {
  const w = SEGMENT_WEIGHTS[segment]
  return live ? w : { ...w, usage: +(w.usage - ONBOARDING_SHIFT).toFixed(2), promises: +(w.promises + ONBOARDING_SHIFT).toFixed(2) }
}
/** Older events count for less: the effect halves every HALF_LIFE_DAYS days. */
export const HALF_LIFE_DAYS = 60
export const fade = (daysAgo: number) => 0.5 ** (daysAgo / HALF_LIFE_DAYS)
export const HEALTH_PART_LABELS: Record<keyof HealthParts, string> = {
  usage: 'Usage depth and trend',
  stakeholders: 'Stakeholder engagement',
  support: 'Support',
  commercial: 'Commercial',
  sentiment: 'Sentiment',
  promises: 'Promises kept',
}

// ---------- Risk signals (SPEC §8) ----------
export const SIGNAL_RULES = [
  { type: 'Handoff incomplete', owner: 'AE', hours: 48, action: 'Complete handoff', save: false },
  { type: 'Onboarding late', owner: 'CSM', hours: 48, action: 'Unblock implementation', save: true },
  // 2026-12-11 (user): renamed from "Promise overdue" to CTA, everywhere.
  { type: 'CTA', owner: 'CSM + AE', hours: 120, action: 'Commitment review', save: true },
  { type: 'Usage drop', owner: 'CSM', hours: 48, action: 'Adoption recovery', save: true },
  { type: 'Champion or sponsor left', owner: 'CSM', hours: 24, action: 'Multi-thread to exec', save: true },
  { type: 'Seat reduction', owner: 'CSM', hours: 48, action: 'Value review', save: true },
  { type: 'Support escalation', owner: 'CSM + Support lead', hours: 24, action: 'Escalation bridge', save: true },
  { type: 'Late payment', owner: 'CSM + Finance', hours: 72, action: 'Billing check-in', save: true },
  { type: 'Detractor', owner: 'CSM', hours: 72, action: 'Detractor follow-up', save: true },
  { type: 'Renewal checkpoint missed', owner: 'CSM', hours: 48, action: 'Complete checkpoint', save: false },
] as const
export type SignalType = (typeof SIGNAL_RULES)[number]['type']

export interface Signal {
  recordedHere?: boolean // outcome recorded today in this browser: the save rate waits 60 days for it (round 66)
  id: string
  accountId: string
  type: SignalType
  owner: string // a person's name
  action: string
  createdDay: number
  dueDay: number // createdDay + SLA, in fractional days
  respondedDay: number | null
  status: 'Open' | 'Responded' | 'Saved' | 'Lost' | 'Resolved'
}

export interface Checkpoint {
  t: 120 | 90 | 60 | 30
  dueDay: number
  status: 'Done' | 'Done late' | 'Missed' | 'Due soon' | 'Upcoming'
}

export interface RenewalEvent {
  day: number
  outcome: RenewalOutcome
  first: boolean // first renewal of the contract
  arrBefore: number
  arrAfter: number
  redAt90: string[] // back-test: signals that were red 90 days before this renewal
  scoreAt90: number | null // back-test: the composite health score 90 days before (last 12 months only)
}

export interface Opportunity {
  id: string
  accountId: string
  type: 'Seat expansion' | 'Cross-sell module' | 'Tier upgrade'
  amount: number
  stage: 'Identified' | 'Qualified' | 'Proposal' | 'Negotiation'
  source: 'CSM-sourced' | 'Product signal' | 'Customer request'
  closeDay: number
}

export interface Account {
  id: string
  name: string
  industry: string
  segment: Segment
  region: Region
  coverage: Coverage
  csm: string
  ae: string
  closeDay: number // contract signature (close-won)
  termMonths: number
  renewalDay: number | null
  arr: number
  arrHistory: number[] // 25 monthly points; index 24 = current month
  seats: number
  activeSeats: number
  activeSeatsWeekly: number[] // 13 weekly points; last = now
  features: boolean[]
  health: number
  healthParts: HealthParts
  healthWeights: Record<keyof HealthParts, number> // by segment and stage (healthWeights())
  healthWeekly: number[] // 13 weekly points; last = now
  healthAt90: number | null // health 90 days after go-live
  partialData: boolean
  stage: Stage
  handoffA: Handoff
  handoffB: Handoff | null
  promises: Promise_[]
  onboarding: Onboarding
  champion: string
  sponsor: string | null
  admin: string
  championLeftDay: number | null
  openP1: number
  tickets30d: number
  ticketBaseline: number
  daysPastDue: number
  seatReductionRequested: boolean
  nps: number | null
  lastTouchDays: number
  /** The CSM's renewal forecast call (renewals within 180 days), editable in the account panel. */
  forecast: Forecast | null
  /** Required when the call is In doubt or Expected to churn. */
  forecastReason: ForecastReason | null
  /** The call as entered at the last forecast meeting, before any change made in this browser. */
  seededForecast: Forecast | null
  seededReason: ForecastReason | null
  /** Set when the forecast was raised to Commit because the notice deadline passed on an auto-renewal. */
  renewsByContract?: boolean
  checkpoints: Checkpoint[]
  renewals: RenewalEvent[]
  churnDay: number | null
  churnReason: string | null
  opportunities: Opportunity[]
}

// ---------- Calendar ----------
export const AS_OF: Date = (() => {
  const n = new Date()
  return new Date(n.getFullYear(), n.getMonth(), 1)
})()
export const dateOf = (day: number) => new Date(AS_OF.getTime() + Math.round(day) * 86400000)
export const MONTHS = 25
export const DAYS_PER_MONTH = 30.44
/** Day offset at the start of history month m (m = 24 is the current month). */
export const monthStartDay = (m: number) => Math.round((m - 24) * DAYS_PER_MONTH)
export const MONTH_LABELS: string[] = Array.from({ length: MONTHS }, (_, m) =>
  new Date(AS_OF.getFullYear(), AS_OF.getMonth() + m - 24, 1).toLocaleString('en-US', { month: 'short', year: '2-digit' }),
)
export const WEEK_LABELS: string[] = Array.from({ length: 13 }, (_, w) =>
  dateOf((w - 12) * 7).toLocaleString('en-US', { month: 'short', day: 'numeric' }),
)

/** Day the handoff forms started requiring every item (about 6 months ago). */
export const REQUIRED_FIELDS_DAY = -182

export const FEATURES = ['Workflows', 'Approvals', 'Integrations', 'Analytics', 'Mobile app', 'AI assistant', 'SSO / SCIM', 'Public API']

export function healthBand(score: number): HealthBand {
  if (score >= 70) return 'Healthy'
  if (score >= 50) return 'Watch'
  return 'Poor'
}

// ---------- Random helpers ----------
function mulberry32(seed: number) {
  let a = seed
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const rand = mulberry32(20261204)
const between = (lo: number, hi: number) => lo + rand() * (hi - lo)
const int = (lo: number, hi: number) => Math.floor(between(lo, hi + 1))
const pick = <T,>(xs: readonly T[]) => xs[Math.floor(rand() * xs.length)]
const chance = (p: number) => rand() < p
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x))
const round500 = (x: number) => Math.max(500, Math.round(x / 500) * 500)
const gauss = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand())
const score = (x: number) => clamp(Math.round(x), 3, 99)
/** Fisher–Yates: always uses the same number of random draws, so results match in every browser. */
const shuffle = <T,>(xs: readonly T[]) => {
  const out = [...xs]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

// ---------- Name pools ----------
const PREFIX = [
  'Aster', 'Bluefin', 'Cobalt', 'Driftwood', 'Emberly', 'Fernway', 'Granite', 'Harborline', 'Ironleaf', 'Juniper',
  'Kestrel', 'Lumenfield', 'Meridia', 'Nimbus', 'Orchard', 'Pinecrest', 'Quarrystone', 'Redwing', 'Saltmarsh',
  'Tidewater', 'Umberly', 'Vantor', 'Willowby', 'Yarrow', 'Zephyrine', 'Alderbank', 'Birchway', 'Canyonite',
  'Deltaview', 'Evergrove', 'Foxglove', 'Glimmer', 'Hollowell', 'Indigo Bay', 'Jasperline', 'Kilnworth', 'Larkspur',
  'Mossgate', 'Northfold', 'Oakhurst', 'Pebblecreek', 'Quillon', 'Rivermark', 'Silverpine', 'Thornbury',
]
const SUFFIX: [string, string][] = [
  ['Health', 'Healthcare'], ['Logistics', 'Logistics'], ['Financial', 'Financial services'], ['Labs', 'Life sciences'],
  ['Retail', 'Retail'], ['Energy', 'Energy'], ['Systems', 'Technology'], ['Foods', 'Consumer goods'], ['Media', 'Media'],
  ['Robotics', 'Manufacturing'], ['Insurance', 'Insurance'], ['Manufacturing', 'Manufacturing'], ['Analytics', 'Technology'],
  ['Mobility', 'Transportation'],
]
const FIRST = ['Jordan', 'Avery', 'Morgan', 'Riley', 'Casey', 'Quinn', 'Taylor', 'Reese', 'Drew', 'Skyler', 'Harper', 'Rowan', 'Sage', 'Emerson', 'Blake', 'Kendall', 'Parker', 'Hayden']
const LAST = ['Nguyen', 'Patel', 'Garcia', 'Schmidt', 'Okoye', 'Tanaka', 'Haddad', 'Larsen', 'Moreau', 'Silva', 'Novak', 'Brennan', 'Iyer', 'Kowalski', 'Mensah', 'Ortiz', 'Lindqvist', 'Abara']
const person = () => `${pick(FIRST)} ${pick(LAST)}`
const PROMISES = [
  'CRM integration live', // 48g: its due date isn't tied to go-live, so the text doesn't claim it
  'Custom approval routing for finance team',
  'Dedicated onboarding for 3 regional teams',
  'SSO enabled before rollout',
  'Quarterly executive business reviews',
  'Data migration from legacy tool included',
  'Pricing locked for 2 renewals',
  'Analytics dashboard for leadership in month 1',
]
const CHURN_REASONS = ['Low adoption', 'Champion left', 'Budget cuts', 'Moved to competitor', 'Acquired or merged', 'Product gaps', 'Never fully adopted']

// ---------- Segment settings ----------
interface SegmentConfig {
  n: number
  arr: [number, number]
  pricePerSeat: number
  planDays: [number, number]
  integrationStallDay: number
  terms: number[]
  baseChurn: number // annual churn probability at renewal for an average account
}
const SEGMENTS: Record<Segment, SegmentConfig> = {
  Enterprise: { n: 32, arr: [100_000, 290_000], pricePerSeat: 540, planDays: [80, 105], integrationStallDay: 30, terms: [12, 24, 36], baseChurn: 0.025 },
  'Mid-Market': { n: 108, arr: [26_000, 95_000], pricePerSeat: 480, planDays: [50, 70], integrationStallDay: 14, terms: [12], baseChurn: 0.05 },
  Commercial: { n: 162, arr: [7_000, 24_000], pricePerSeat: 420, planDays: [25, 35], integrationStallDay: 14, terms: [12], baseChurn: 0.09 },
}

// ---------- Builders ----------
function buildHandoff(kind: 'A' | 'B', sender: Sender, receiver: string, sentDay: number, ease: number[], noPromises = false): Handoff {
  const items = ease.map((e, i) => {
    if (kind === 'B' && i === 5 && noPromises) return true // no promises to report on
    // Required handoff fields were introduced 6 months ago (day -182): completeness improves after that
    const required = sentDay > REQUIRED_FIELDS_DAY ? 0.1 : -0.06
    return chance(clamp(e * (0.55 + 0.5 * sender.diligence + required), 0.05, 0.995))
  })
  const accept = sentDay + (kind === 'A' ? int(0, 4) : int(0, 5))
  return {
    kind,
    sender: sender.name,
    receiver,
    sentDay,
    acceptedDay: accept <= 0 ? accept : null,
    items,
    optionalCompetitors: kind === 'A' ? chance(0.4 + 0.4 * sender.diligence) : undefined,
    completeness: items.filter(Boolean).length / items.length,
  }
}

const MILESTONES: [string, number][] = [
  ['Kickoff', 0],
  ['Technical setup', 0.3],
  ['Integration live', 0.55],
  ['Admin and user training', 0.82],
  ['Go-live', 1],
]

function generate(): { accounts: Account[]; signals: Signal[] } {
  const accounts: Account[] = []
  const signals: Signal[] = []
  const usedNames = new Set<string>()
  let seq = 1001
  let oppSeq = 1
  let sigSeq = 1

  const addSignal = (
    acct: Account,
    type: SignalType,
    createdDay: number,
    opts: { closed?: boolean; churned?: boolean } = {},
  ) => {
    const rule = SIGNAL_RULES.find((r) => r.type === type)!
    const owner =
      rule.owner === 'AE' ? acct.ae : acct.csm
    const resp = CSMS.find((c) => c.name === acct.csm)!.responsiveness
    const slaDays = rule.hours / 24
    const due = createdDay + slaDays
    const onTime = chance(rule.owner === 'AE' ? 0.7 : rule.type === 'Onboarding late' ? 0.8 : resp)
    let respondedDay: number | null = createdDay + (onTime ? between(0.1, slaDays) : between(slaDays, slaDays * 2.5))
    let status: Signal['status'] = 'Responded'
    if (respondedDay > 0) respondedDay = null
    // Some current signals simply have not been picked up yet
    if (!opts.closed && chance(0.04 + 0.22 * (1 - resp))) respondedDay = null
    if (respondedDay === null) status = 'Open'
    else if (opts.closed) {
      if (!rule.save) status = 'Resolved'
      else if (opts.churned) status = 'Lost'
      else {
        const base: Record<string, number> = {
          'Adoption recovery': 0.72, 'Escalation bridge': 0.68, 'Value review': 0.55, 'Multi-thread to exec': 0.46,
          'Billing check-in': 0.82, 'Detractor follow-up': 0.6, 'Unblock implementation': 0.74, 'Commitment review': 0.58,
        }
        status = chance((base[rule.action] ?? 0.6) * (onTime ? 1.15 : 0.8)) ? 'Saved' : 'Lost'
      }
    }
    signals.push({
      id: `SIG-${String(sigSeq++).padStart(5, '0')}`,
      accountId: acct.id,
      type,
      owner,
      action: rule.action,
      createdDay,
      dueDay: due,
      respondedDay: respondedDay === null ? null : Math.round(respondedDay * 10) / 10,
      status,
    })
  }

  for (const segment of Object.keys(SEGMENTS) as Segment[]) {
    const cfg = SEGMENTS[segment]
    const segCsms = CSMS.filter((c) => c.segment === segment)
    for (let i = 0; i < cfg.n; i++) {
      let name: string
      let industry: string
      do {
        const [suf, ind] = pick(SUFFIX)
        name = `${pick(PREFIX)} ${suf}`
        industry = ind
      } while (usedNames.has(name))
      usedNames.add(name)

      const id = `ACC-${seq++}`
      const csm = segCsms[i % segCsms.length]
      const ae = pick(GEN_AES)
      const os = pick(RETIRED_SENDERS) // retired draw, see RETIRED_SENDERS
      const region: Region = pick(['North America', 'North America', 'North America', 'EMEA', 'EMEA', 'APAC'] as const)
      const q = gauss() // latent account quality
      const monthsAgo = chance(0.1) ? between(0, 3.5) : between(0, 48)
      const closeDay = -Math.round(monthsAgo * DAYS_PER_MONTH)
      const termMonths = pick(cfg.terms)
      const arr0 = round500(cfg.arr[0] * Math.pow(cfg.arr[1] / cfg.arr[0], clamp(0.5 + 0.28 * gauss(), 0, 1)))

      // --- The handoff (at close): AE → CSM ---
      const handoffA = buildHandoff('A', ae, csm.name, closeDay + int(0, 5), A_ITEM_EASE)
      const aComplete = handoffA.completeness === 1
      const promisesCaptured = handoffA.items[3]
      const techCaptured = handoffA.items[5]
      const nPromises = segment === 'Enterprise' ? int(1, 3) : segment === 'Mid-Market' ? int(0, 2) : int(0, 1)

      // --- Onboarding ---
      const planned = int(cfg.planDays[0], cfg.planDays[1])
      const kickoffDay = clamp(Math.round(handoffA.sentDay - closeDay + int(2, 7) + (aComplete ? 0 : int(1, 5))), 2, 30)
      const slipFrac = Math.max(0, -0.08 - 0.08 * q + gauss() * 0.1 + (techCaptured ? 0 : 0.22) + (aComplete ? 0 : 0.08))
      const actualGoLive = Math.round(planned * (1 + slipFrac))
      const elapsed = -closeDay
      const live = elapsed >= actualGoLive
      const milestones: Milestone[] = MILESTONES.map(([mName, frac]) => {
        const plannedDay = Math.round(kickoffDay + (planned - kickoffDay) * frac)
        const actual = Math.round(kickoffDay + (actualGoLive - kickoffDay) * frac)
        let status: Milestone['status']
        if (live || elapsed >= actual) status = 'Done'
        else if (elapsed > plannedDay) status = 'Late'
        else if (elapsed >= plannedDay - 14) status = 'In progress'
        else status = 'Not started'
        return { name: mName, plannedDay, actualDay: status === 'Done' ? actual : null, status }
      })
      let stalled = false
      let stallReason: string | null = null
      if (!live) {
        const integ = milestones[2]
        const late14 = milestones.find((m) => m.status === 'Late' && elapsed - m.plannedDay >= 14)
        if (integ.status !== 'Done' && elapsed - kickoffDay >= cfg.integrationStallDay) {
          stalled = true
          stallReason = `No integration live by day ${cfg.integrationStallDay}`
        } else if (late14) {
          stalled = true
          stallReason = `${late14.name} ${elapsed - late14.plannedDay} days late`
        }
      }
      const onboarding: Onboarding = {
        plannedGoLiveDay: planned,
        goLiveDay: live ? actualGoLive : null,
        kickoffDay,
        milestones,
        stalled,
        stallReason,
        status: live ? 'Live' : stalled ? 'Stalled' : slipFrac > 0.15 ? 'Slipping' : 'On track',
        csat: live ? clamp(Math.round((4.35 + 0.3 * q - slipFrac * 1.5 + gauss() * 0.25) * 10) / 10, 2.4, 5) : null,
      }
      const goLiveAbs = live ? closeDay + actualGoLive : null

      // Retired second handoff: draws made and discarded (see RETIRED_SENDERS). The CSM has owned the account since signature.
      if (live) buildHandoff('B', { ...os, role: 'Account Executive' }, csm.name, goLiveAbs! + int(0, 7), B_ITEM_EASE, nPromises === 0 || !promisesCaptured)
      const handoffB: Handoff | null = null

      // Handoff quality shifts outcomes: lost context = worse start, more churn
      const handoffPenalty = (aComplete ? 0 : 0.35) + (nPromises > 0 && !promisesCaptured ? 0.25 : 0)
      const qEff = q - handoffPenalty

      // --- Promises (only captured ones can be tracked) ---
      const promises: Promise_[] = []
      if (promisesCaptured) {
        const texts = shuffle(PROMISES).slice(0, nPromises)
        for (const text of texts) {
          const dueDay = closeDay + int(30, 200)
          let status: Promise_['status'] = 'Pending'
          if (dueDay < 0) status = chance(clamp(0.78 + 0.1 * q, 0.4, 0.97)) ? 'Delivered' : 'Overdue'
          promises.push({ text, dueDay, status })
        }
      }

      // --- ARR history and renewal events ---
      const history: number[] = []
      const renewals: RenewalEvent[] = []
      let arr = 0
      let churnDay: number | null = null
      let churnReason: string | null = null
      const startM = 24 - Math.floor(monthsAgo) // may be negative: the account existed before history begins
      for (let m = 0; m < MONTHS; m++) {
        if (m < startM) {
          history.push(0)
          continue
        }
        if (arr === 0 && churnDay === null) arr = arr0
        const monthsIn = m - startM
        if (churnDay === null && monthsIn > 0) {
          if (monthsIn % termMonths === 0) {
            const before = arr
            const pChurn = clamp(cfg.baseChurn * Math.exp(-0.75 * qEff) * (termMonths / 12) ** 0.5, 0.004, 0.6)
            const pDown = clamp(0.13 * Math.exp(-0.45 * qEff), 0.03, 0.4)
            const r = rand()
            let outcome: RenewalOutcome = 'Renewed'
            if (r < pChurn) {
              outcome = 'Churned'
              arr = 0
              churnDay = monthStartDay(m)
              churnReason =
                !aComplete && chance(0.35) ? 'Never fully adopted' : qEff < -0.8 ? pick(['Low adoption', 'Champion left', 'Product gaps', 'Moved to competitor']) : pick(CHURN_REASONS)
            } else if (r < pChurn + pDown) {
              outcome = 'Downsold'
              arr = round500(arr * between(0.65, 0.88))
            } else if (chance(clamp(0.55 + 0.16 * qEff, 0.1, 0.9))) {
              outcome = 'Expanded'
              arr = round500(arr * between(1.1, 1.5))
            }
            if (m >= 12) {
              // back-test record for renewals in the last 12 months (SPEC §7)
              const churned = outcome === 'Churned' || outcome === 'Downsold'
              const red: string[] = []
              const p = churned
                ? { 'Usage drop >25%': 0.68, 'Champion change': 0.44, 'Late payment': 0.27, 'Open P1 escalation': 0.33, 'Utilization <40%': 0.52, 'Logins down (logins only)': 0.34 }
                : { 'Usage drop >25%': 0.11, 'Champion change': 0.08, 'Late payment': 0.06, 'Open P1 escalation': 0.09, 'Utilization <40%': 0.14, 'Logins down (logins only)': 0.26 }
              for (const [k, v] of Object.entries(p)) if (chance(v)) red.push(k)
              // The composite score 90 days out, rebuilt from the same red signals and account quality (no new draws).
              const PENALTY: Record<string, number> = { 'Usage drop >25%': 14, 'Utilization <40%': 9, 'Champion change': 10, 'Open P1 escalation': 8, 'Late payment': 7, 'Logins down (logins only)': 2 }
              // Plus a fixed per-account spread of ±14 points: real scores are noisy, so the bands overlap.
              const spread = ((Math.round(arr0) * 7 + m * 13 + Math.round(before)) % 29) - 14
              const scoreAt90 = clamp(Math.round(74 + 7 * qEff + spread - red.reduce((s, k) => s + PENALTY[k], 0) * 0.8), 5, 98)
              renewals.push({ day: monthStartDay(m), outcome, first: monthsIn === termMonths, arrBefore: before, arrAfter: arr, redAt90: red, scoreAt90 })
            } else if (monthsIn === termMonths) {
              renewals.push({ day: monthStartDay(m), outcome, first: true, arrBefore: before, arrAfter: arr, redAt90: [], scoreAt90: null })
            }
          } else if (chance(clamp(0.034 + 0.015 * qEff, 0, 0.08))) {
            arr = round500(arr * between(1.06, 1.22)) // mid-term expansion
          }
        }
        history.push(arr)
      }
      // First renewals that happened before the history window (needed for first-renewal churn by handoff quality)
      if (startM < 0 && -startM >= termMonths && !renewals.some((r) => r.first)) {
        // The account is still in the book inside the window, so its first renewal was kept
        renewals.unshift({ day: closeDay + Math.round(termMonths * DAYS_PER_MONTH), outcome: 'Renewed', first: true, arrBefore: arr0, arrAfter: arr0, redAt90: [], scoreAt90: null })
      }
      const churned = churnDay !== null
      const current = history[24]
      const pricePerSeat = cfg.pricePerSeat
      const seats = Math.max(5, Math.round(Math.max(current, arr0) / pricePerSeat))

      // --- Usage ---
      const util = clamp(0.66 + 0.13 * qEff + gauss() * 0.1, 0.12, 1.03)
      const activeSeats = churned ? 0 : Math.round(seats * util)
      const usageDrop = !churned && live && chance(clamp(0.07 - 0.04 * qEff, 0.02, 0.25))
      const weekly: number[] = new Array(13)
      weekly[12] = activeSeats
      for (let w = 11; w >= 0; w--) {
        const step = usageDrop && w >= 8 ? 1 / (1 - between(0.07, 0.12)) : 1 + gauss() * 0.025
        weekly[w] = Math.max(0, Math.round(weekly[w + 1] * step))
      }
      const features = FEATURES.map((_, fi) => {
        const base = [0.97, 0.84, 0.7, 0.62, 0.45, 0.32, segment === 'Commercial' ? 0.18 : 0.66, segment === 'Enterprise' ? 0.58 : 0.24][fi]
        return live && !churned && chance(clamp(base + 0.14 * qEff, 0.03, 0.99))
      })

      // --- Stakeholders, support, billing ---
      const championLeft = !churned && live && chance(clamp(0.055 - 0.02 * q, 0.02, 0.12))
      const championLeftDay = championLeft ? -int(2, 75) : null
      const sponsor = chance(clamp(0.78 + 0.12 * qEff, 0.3, 0.97)) ? person() : null
      const openP1 = !churned && chance(clamp(0.06 - 0.03 * qEff, 0.01, 0.2)) ? 1 : 0
      const ticketBaseline = segment === 'Enterprise' ? int(6, 14) : segment === 'Mid-Market' ? int(3, 8) : int(1, 3)
      const tickets30d = churned ? 0 : Math.round(ticketBaseline * clamp(1 - 0.2 * qEff + gauss() * 0.3 + (chance(0.04) ? 2.2 : 0), 0.2, 4))
      const daysPastDue = !churned && chance(clamp(0.05 - 0.02 * qEff, 0.01, 0.15)) ? int(31, 75) : !churned && chance(0.12) ? int(1, 25) : 0
      const seatReductionRequested = !churned && live && chance(clamp(0.03 - 0.02 * qEff, 0.005, 0.1))
      const nps = churned || !live ? null : clamp(Math.round(7.4 + 1.6 * qEff + gauss() * 1.4), 0, 10)

      // --- Health (SPEC §7) ---
      const overdue = promises.filter((p) => p.status === 'Overdue').length
      const parts: HealthParts = {
        usage: score(31 + 55 * util + 13 * qEff + gauss() * 6 - (usageDrop ? 22 : 0) - (live ? 0 : 10)),
        stakeholders: score(68 + 15 * qEff + gauss() * 8 - (championLeftDay !== null ? 32 * fade(-championLeftDay) : 0) - (sponsor ? 0 : 18)),
        support: score(82 + 9 * qEff + gauss() * 7 - 30 * openP1 - Math.max(0, tickets30d / ticketBaseline - 1.5) * 15),
        commercial: score(85 + 8 * qEff + gauss() * 6 - (daysPastDue > 30 ? 35 : daysPastDue > 0 ? 8 : 0) - (seatReductionRequested ? 25 : 0)),
        sentiment: score(nps === null ? 66 + 8 * qEff + gauss() * 8 : 18 + nps * 8 + gauss() * 5),
        promises: score(promises.length === 0 ? 88 : 100 - overdue * 38 - promises.filter((p) => p.status === 'Pending').length * 3),
      }
      const weights = healthWeights(segment, live)
      let health = Math.round(
        (Object.keys(parts) as (keyof HealthParts)[]).reduce((s, k) => s + parts[k] * weights[k], 0),
      )
      if (churned) health = clamp(health - 22, 5, 55)
      const healthWeekly: number[] = new Array(13)
      healthWeekly[12] = health
      // Weekly history = current score + a gentle slope + event effects + small week-to-week noise.
      // (No accumulated random walk, which would spread scores artificially in the past.)
      const slope = gauss() * 0.5 // points per week
      for (let w = 11; w >= 0; w--) {
        const weeksAgo = 12 - w
        const dropEffect = usageDrop ? Math.min(weeksAgo, 4) * between(2.5, 4) : 0
        const champEffect = championLeftDay !== null && championLeftDay > -weeksAgo * 7 ? 10 : 0
        healthWeekly[w] = score(health - slope * weeksAgo + dropEffect + champEffect + gauss() * 1.5)
      }
      // No history from before the contract was signed: earlier weeks repeat the first week as a customer.
      // (A post-process with no random draws, so every other number stays the same.)
      const weeksIn = Math.floor(elapsed / 7)
      if (weeksIn < 12) for (let w = 0; w < 12 - weeksIn; w++) healthWeekly[w] = healthWeekly[12 - weeksIn]
      const healthAt90 =
        live && -closeDay - actualGoLive >= 90 ? score(68 + 13 * q - 16 * handoffPenalty / 0.8 + gauss() * 9) : null

      // --- Renewal date, stage, forecast, checkpoints ---
      let renewalDay: number | null = null
      if (!churned) {
        let k = 1
        while (closeDay + Math.round(k * termMonths * DAYS_PER_MONTH) <= 0) k++
        renewalDay = closeDay + Math.round(k * termMonths * DAYS_PER_MONTH)
      }
      let stage: Stage
      if (churned) stage = 'Churned'
      else if (handoffA.acceptedDay === null) stage = 'Contract signed'
      else if (!live) stage = 'Onboarding'
      else if (renewalDay !== null && renewalDay <= 120) stage = 'Renewal window'
      else if (-closeDay - actualGoLive < 182) stage = 'Adopting'
      else stage = 'Mature'

      let forecast: Forecast | null = null
      if (renewalDay !== null && renewalDay <= 180) {
        const s = health + gauss() * 6 - (championLeft ? 8 : 0)
        forecast = s >= 60 ? 'Likely' : s >= 47 ? 'In doubt' : 'Expected to churn'
      }
      const checkpoints: Checkpoint[] = []
      if (renewalDay !== null && renewalDay <= 120) {
        for (const t of [120, 90, 60, 30] as const) {
          const dueDay = renewalDay - t
          let status: Checkpoint['status']
          if (dueDay > 14) status = 'Upcoming'
          else if (dueDay > 0) status = 'Due soon'
          else {
            const r = rand()
            const p = csm.responsiveness * (0.85 + 0.1 * clamp(qEff, -1, 1))
            status = r < p ? 'Done' : r < p + (1 - p) * 0.55 ? 'Done late' : 'Missed'
          }
          checkpoints.push({ t, dueDay, status })
        }
      }

      // --- Opportunities ---
      const opportunities: Opportunity[] = []
      if (!churned && live && chance(clamp(0.34 + 0.16 * qEff + (util > 0.9 ? 0.35 : 0), 0.05, 0.9))) {
        const productSignal = util > 0.92
        opportunities.push({
          id: `OPP-${String(oppSeq++).padStart(4, '0')}`,
          accountId: id,
          type: productSignal ? 'Seat expansion' : pick(['Seat expansion', 'Cross-sell module', 'Cross-sell module', 'Tier upgrade'] as const),
          amount: round500(current * between(0.25, 0.6)),
          stage: pick(['Identified', 'Identified', 'Qualified', 'Qualified', 'Proposal', 'Negotiation'] as const),
          source: productSignal ? 'Product signal' : pick(['CSM-sourced', 'CSM-sourced', 'Customer request', 'Product signal'] as const),
          closeDay: int(10, 180),
        })
      }

      const touchDraw = churned
        ? int(40, 200)
        : clamp(Math.round((csm.coverage === 'Scaled' ? 24 : csm.coverage === 'Mid-touch' ? 12 : 7) - 5 * qEff + Math.abs(gauss()) * 10), 1, 120)

      // A customer can't have been contacted before signing.
      const lastTouchDays = churned ? touchDraw : Math.min(touchDraw, Math.max(1, elapsed))
      // Before go-live only a pilot group is using the product, ramping up from zero at signing.
      let shownSeats = activeSeats
      if (!live && !churned) {
        const ramp = clamp(0.1 + 0.4 * (elapsed / Math.max(1, actualGoLive)), 0.1, 0.5)
        shownSeats = Math.round(activeSeats * ramp)
        const ratio = activeSeats > 0 ? shownSeats / activeSeats : 0
        for (let w = 0; w < 13; w++) weekly[w] = (12 - w) * 7 > elapsed ? 0 : Math.round(weekly[w] * ratio)
        weekly[12] = shownSeats
      }
      const acct: Account = {
        id, name, industry, segment, region,
        coverage: csm.coverage,
        csm: csm.name,
        ae: ae.name,
        closeDay, termMonths, renewalDay,
        arr: current,
        arrHistory: history,
        seats, activeSeats: shownSeats,
        activeSeatsWeekly: weekly,
        features,
        health,
        healthParts: parts,
        healthWeights: weights,
        healthWeekly,
        healthAt90,
        partialData: chance(0.05),
        stage, handoffA, handoffB, promises, onboarding,
        champion: person(), sponsor, admin: person(),
        championLeftDay,
        openP1, tickets30d, ticketBaseline, daysPastDue, seatReductionRequested, nps,
        lastTouchDays, forecast, forecastReason: null, seededForecast: null, seededReason: null, checkpoints, renewals,
        churnDay, churnReason, opportunities,
      }
      accounts.push(acct)

      // --- Signals: current state (SPEC §8) ---
      if (!churned) {
        if (!aComplete && handoffA.sentDay >= -45) addSignal(acct, 'Handoff incomplete', Math.min(-0.5, closeDay + 3))
        if (stalled) addSignal(acct, 'Onboarding late', -int(1, 10))
        if (overdue > 0) addSignal(acct, 'CTA', -int(1, 20))
        if (usageDrop) addSignal(acct, 'Usage drop', -between(0.5, 6))
        if (championLeftDay !== null && championLeftDay > -30) addSignal(acct, 'Champion or sponsor left', championLeftDay)
        if (seatReductionRequested || (live && util < 0.4 && chance(0.4))) addSignal(acct, 'Seat reduction', -between(1, 14))
        if (openP1 && current >= 50_000) addSignal(acct, 'Support escalation', -between(0.2, 4))
        if (daysPastDue > 30) addSignal(acct, 'Late payment', 30 - daysPastDue)
        if (nps !== null && nps <= 6 && chance(0.5)) addSignal(acct, 'Detractor', -int(1, 25))
        const missed = checkpoints.find((c) => c.status === 'Missed')
        if (missed) addSignal(acct, 'Renewal checkpoint missed', missed.dueDay + 2)
      }
      // --- Signals: history over the last 180 days, now closed ---
      const histTypes: SignalType[] = ['Usage drop', 'Champion or sponsor left', 'Seat reduction', 'Support escalation', 'Late payment', 'Detractor', 'CTA', 'Renewal checkpoint missed']
      const lambda = clamp(0.8 - 0.45 * qEff, 0.05, 1.6) * (churned ? 1.4 : 1)
      const nHist = Math.floor(lambda + rand() * 1.2 - 0.3)
      const firstDay = Math.max(closeDay + (live ? actualGoLive : 30), -365)
      const lastDay = churnDay !== null ? Math.min(-30, churnDay) : -30
      for (let k = 0; k < nHist && firstDay < lastDay; k++) {
        addSignal(acct, pick(histTypes), between(firstDay, lastDay), { closed: true, churned })
      }
    }
  }
  // A checkpoint due today is not missed yet. Post-process with no random draws, so every other number stays the same.
  for (const a of accounts) {
    const today = a.checkpoints.filter((c) => c.dueDay === 0 && c.status === 'Missed')
    if (!today.length) continue
    for (const c of today) c.status = 'Due soon'
    if (!a.checkpoints.some((c) => c.status === 'Missed')) {
      for (let i = signals.length - 1; i >= 0; i--) {
        const s = signals[i]
        if (s.accountId === a.id && s.type === 'Renewal checkpoint missed' && s.status === 'Open') signals.splice(i, 1)
      }
    }
  }
  // Round 59 (CS Ops judge): a missed checkpoint is caught up once a later one is done, the same rule as the work list, so
  // its signal doesn't stay open beside "T-60 Done".
  for (const a of accounts) {
    const stillMissed = a.checkpoints.some((c) => c.status === 'Missed' && !a.checkpoints.some((d) => d.t < c.t && (d.status === 'Done' || d.status === 'Done late')))
    if (stillMissed) continue
    for (let i = signals.length - 1; i >= 0; i--) {
      const s = signals[i]
      if (s.accountId === a.id && s.type === 'Renewal checkpoint missed' && (s.status === 'Open' || s.status === 'Responded')) signals.splice(i, 1)
    }
  }
  // Round 63 (CSM judge): a checkpoint signal that was answered had its review done, so the checkpoint reads Done late, not Missed.
  for (const s of signals) {
    if (s.type !== 'Renewal checkpoint missed' || s.status !== 'Responded') continue
    const c = outstandingCheckpoint(accounts.find((a) => a.id === s.accountId)!)
    if (c) c.status = 'Done late'
  }
  // Round 66 (both UX judges: Glimmer's signal was raised before its promise was due): a CTA signal starts when the promise falls due.
  for (const s of signals) {
    if (s.type !== 'CTA' || (s.status !== 'Open' && s.status !== 'Responded')) continue
    const due = livePromiseDue(accounts.find((a) => a.id === s.accountId)!)
    if (due !== null && due > s.createdDay) {
      s.dueDay += due - s.createdDay; s.createdDay = due
      if (s.respondedDay !== null) s.respondedDay = Math.min(0, Math.max(s.respondedDay, due))
    }
  }
  return { accounts, signals }
}

const generated = generate()
export const ACCOUNTS: Account[] = generated.accounts

// Round 51 (CS Ops judge): the first invoice is due 30 days after signature, so nothing is overdue sooner.
// Applied after generation so the rest of the sample data stays the same.
for (const a of ACCOUNTS) {
  const cap = Math.max(0, -a.closeDay - 30)
  if (a.daysPastDue <= cap) continue
  a.daysPastDue = cap
  for (let i = generated.signals.length - 1; i >= 0; i--) {
    const x = generated.signals[i]
    if (x.accountId !== a.id || x.type !== 'Late payment') continue
    if (cap <= 30) generated.signals.splice(i, 1)
    else if (x.createdDay < 30 - cap) { x.dueDay += 30 - cap - x.createdDay; x.createdDay = 30 - cap }
  }
}

// 2026-12-11 (user): each account's AE comes from the 15-person, segment-aligned sales team. The handoff was drawn
// with one of three senders; it goes to an AE in the account's own segment with a similar diligence (top, middle or
// bottom third of that segment), so handoff quality still follows the person. A hash per account, no random draws.
{
  const tierOf = (name: string) => (name === 'Nora Bennett' ? 0 : name === 'Chris Walsh' ? 1 : 2)
  const pickHash = (id: string, n: number) => { let h = 2166136261; for (const c of id + ':ae') h = Math.imul(h ^ c.charCodeAt(0), 16777619); return (h >>> 0) % n }
  for (const a of ACCOUNTS) {
    const team = AES.filter((x) => x.segment === a.segment).sort((x, y) => y.diligence - x.diligence)
    const per = team.length / 3
    const tier = team.slice(Math.round(tierOf(a.ae) * per), Math.round((tierOf(a.ae) + 1) * per))
    const next = tier[pickHash(a.id, tier.length)].name
    const old = a.ae
    if (next === old) continue
    a.ae = next
    if (a.handoffA.sender === old) a.handoffA.sender = next
    for (const x of generated.signals) if (x.accountId === a.id && x.owner === old) x.owner = next
  }
}

// An auto-renewing contract whose notice deadline passed with no notice renews by contract, so the system can't
// forecast churn for it (CS Ops judge, round 22: Yarrow Robotics). It becomes Commit; the panel says why.
for (const a of ACCOUNTS) {
  if (a.forecast !== 'Expected to churn') continue
  const c = contractFor(a)
  if (c.autoRenew && c.noticeDay !== null && c.noticeDay < 0) {
    a.forecast = 'Commit'
    a.renewsByContract = true
  }
}

// 2026-12-10 (user): the forecast is the CSM's call, with a reason when it is In doubt or Expected to churn. Starts from the
// score, then adds what only the CSM hears (budget, competitor, re-org): some healthy accounts are called In doubt.
// A hash per account, not the main random stream, so the rest of the data is unchanged.
const hashRand = (id: string) => {
  let h = 2166136261
  for (const c of id + ':csm-call') h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  let s = h >>> 0
  return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}
const HIDDEN: ForecastReason[] = ['Budget cut', 'Competitor', 'Re-org or M&A', 'Pricing']
for (const a of ACCOUNTS) {
  if (!a.forecast) continue
  const r = hashRand(a.id)
  if (a.forecast === 'Likely' && a.health >= 60 && !a.renewsByContract && r() < 0.1) {
    a.forecast = 'In doubt'
    a.forecastReason = HIDDEN[Math.floor(r() * HIDDEN.length)]
  } else if (isRiskyCall(a.forecast)) {
    a.forecastReason = a.championLeftDay !== null ? 'Champion left'
      : a.healthParts.usage < 55 ? 'Low usage or value'
      : a.seatReductionRequested ? 'Pricing'
      : a.healthParts.commercial < 55 ? 'Budget cut'
      : HIDDEN[Math.floor(r() * HIDDEN.length)]
  }
  // 2026-12-14: Likely becomes Commit once the T-60 proposal or T-30 signature checkpoint is done.
  if (a.forecast === 'Likely' && a.checkpoints.some((c) => c.t <= 60 && (c.status === 'Done' || c.status === 'Done late'))) a.forecast = 'Commit'
  // Round 61 (CS Ops judge): the same for every call. Once the notice date on an auto-renewing contract has passed, it renews
  // by contract, so In doubt and Likely become Commit too, as the definition on the page says.
  const c = contractFor(a)
  if (a.forecast !== 'Commit' && c.autoRenew && c.noticeDay !== null && c.noticeDay < 0) { a.forecast = 'Commit'; a.forecastReason = null }
  // Round 76 (CS Ops judge: 14 locked renewals, $1.1M, read as open): every one past its notice date is marked, whatever it was called before.
  if (c.autoRenew && c.noticeDay !== null && c.noticeDay < 0 && a.renewalDay !== null && a.renewalDay >= 0) a.renewsByContract = true
  a.seededForecast = a.forecast
  a.seededReason = a.forecastReason
}
/** Due day of the oldest overdue sale promise still in play (not over a year late), or null. */
export function livePromiseDue(a: Account): number | null {
  const xs = a.promises.filter((p) => p.status === 'Overdue' && p.dueDay >= -365).map((p) => p.dueDay)
  return xs.length ? Math.min(...xs) : null
}
/** The missed checkpoint still worth catching up: none once a later one (closer to renewal) is done. */
/** Missed, but a later one was done since: nothing left to do (round 74, CS Ops judge). */
export const passedCheckpoint = (a: Account, c: Checkpoint) => c.status === 'Missed' && a.checkpoints.some((d) => d.t < c.t && (d.status === 'Done' || d.status === 'Done late'))
export function outstandingCheckpoint(a: Account): Checkpoint | undefined {
  return a.checkpoints.find((c) => c.status === 'Missed' && !a.checkpoints.some((d) => d.t < c.t && (d.status === 'Done' || d.status === 'Done late')))
}
/** Checkpoints marked done in this browser (round 63): account id → the T- numbers. The same pattern as the calls below. */
export const CHECKPOINTS_KEY = 'checkpoints'
const seededCheckpoints = new Map(ACCOUNTS.map((a) => [a.id, a.checkpoints.map((c) => c.status)]))
export function applyCheckpoints(a: Account, done: number[] = []) {
  a.checkpoints.forEach((c, i) => { c.status = done.includes(c.t) ? (c.dueDay < 0 ? 'Done late' : 'Done') : seededCheckpoints.get(a.id)![i] })
}
for (const [id, done] of Object.entries(readLocal<Record<string, number[]>>(CHECKPOINTS_KEY, {}))) {
  const a = ACCOUNTS.find((x) => x.id === id)
  if (a) applyCheckpoints(a, done)
}
/** Sale promises closed in this browser (round 65): account id → promise text → how it ended. */
export const PROMISES_KEY = 'promises'
export type PromiseEnd = 'Delivered' | 'No longer wanted'
export type PromiseMarks = Record<string, Record<string, PromiseEnd>>
const seededPromises = new Map(ACCOUNTS.map((a) => [a.id, a.promises.map((p) => p.status)]))
export function applyPromises(a: Account, ends: Record<string, PromiseEnd> = {}) {
  a.promises.forEach((p, i) => { p.status = ends[p.text] ?? seededPromises.get(a.id)![i] })
}
for (const [id, ends] of Object.entries(readLocal<PromiseMarks>(PROMISES_KEY, {}))) {
  const a = ACCOUNTS.find((x) => x.id === id)
  if (a) applyPromises(a, ends)
}
/** Calls changed in this browser (account panel), applied on load; ForecastCall.tsx applies later changes. */
export const CALLS_KEY = 'csm-forecast'
export type StoredCall = { call: Forecast; reason: ForecastReason | null }
export function applyCall(a: Account, c: StoredCall | undefined) {
  // Round 76 (CSM judge): ticking a checkpoint no longer turns Likely into Commit. Only the CSM changes the call.
  a.forecast = c ? c.call : a.seededForecast
  a.forecastReason = c ? (isRiskyCall(c.call) ? c.reason : null) : a.seededReason
}
// Calls saved under the three older names carry over. An old Will renew becomes Likely: it never said the customer confirmed.
for (const id of Object.keys(readLocal<Record<string, number[]>>(CHECKPOINTS_KEY, {}))) {
  const a = ACCOUNTS.find((x) => x.id === id)
  if (a?.seededForecast) applyCall(a, undefined)
}
const OLD_CALLS: Record<string, Forecast> = { 'Will renew': 'Likely', 'At risk': 'In doubt', 'Will churn': 'Expected to churn' }
for (const [id, c] of Object.entries(readLocal<Record<string, StoredCall>>(CALLS_KEY, {}))) {
  c.call = OLD_CALLS[c.call] ?? c.call
  const a = ACCOUNTS.find((x) => x.id === id)
  if (a?.seededForecast) applyCall(a, c)
}

// Round 27 (CS Ops judge: a $108K seat expansion on an account using 63% of its seats): a customer below 80% seat use
// isn't buying more seats, so that deal is a module cross-sell. A post-process with no random draws, so the rest of
// the data is unchanged.
for (const a of ACCOUNTS) {
  if (a.seats <= 0 || a.activeSeats / a.seats >= 0.8) continue
  for (const o of a.opportunities) if (o.type === 'Seat expansion') {
    o.type = 'Cross-sell module'
    if (o.source === 'Product signal') o.source = 'CSM-sourced'
  }
}

// Round 76 (CS Ops judge: 41 cross-sell deals were larger than any module the customer had left to buy).
for (const a of ACCOUNTS) for (const o of a.opportunities) if (o.type === 'Cross-sell module') {
  const left = contractFor(a).whitespace.map((w) => w.listPrice)
  if (!left.length) o.type = 'Tier upgrade'
  else o.amount = Math.min(o.amount, Math.max(...left))
}

// The spec rule: every detractor survey answer (NPS 0–6) raises a Detractor signal with a 72-hour deadline.
// The generator above raises one for about half; the rest are raised here from the latest survey answer,
// so every count (tiles, Team table, Risk signals, the queue) sees the same open follow-ups.
// A signal raised for an earlier survey does not cover a newer detractor answer (CS Ops judge, round 21);
// the Health page's NPS card matches a follow-up to its response the same way (created at most 3 days before).
// Round 72 (CS Ops judge): one reply raised two signals on two accounts. An answered detractor signal with no reply of its
// own belongs to the latest one, so it takes that reply's date and no second signal is raised.
for (const s of generated.signals) {
  if (s.type !== 'Detractor' || (s.status !== 'Open' && s.status !== 'Responded')) continue
  const replies = responsesFor(generated.accounts.find((a) => a.id === s.accountId)!)
  const r = replies.at(-1)
  if (!r || r.band !== 'Detractor' || s.createdDay >= r.day - 3 || replies.some((x) => Math.abs(x.day - s.createdDay) <= 3)) continue
  const by = r.day - s.createdDay
  s.createdDay += by; s.dueDay += by
  if (s.respondedDay !== null) s.respondedDay = Math.min(0, s.respondedDay + by)
}
const untriaged: Signal[] = generated.accounts
  .filter((a) => a.stage !== 'Churned')
  .flatMap((a) => {
    const r = responsesFor(a).at(-1)
    if (!r || r.band !== 'Detractor') return []
    if (generated.signals.some((s) => s.accountId === a.id && s.type === 'Detractor' && s.createdDay >= r.day - 3)) return []
    return [{ id: `det-${a.id}`, accountId: a.id, type: 'Detractor' as const, owner: a.csm, action: 'Detractor follow-up', createdDay: r.day, dueDay: r.day + 3, respondedDay: null, status: 'Open' as const }]
  })
export const SIGNALS: Signal[] = [...generated.signals, ...untriaged]

/** Accounts moved to another CSM in this browser (user, 2026-12-15): account id → CSM. The account's open signals move too. */
export const CSM_KEY = 'csm-moves'
export type CsmMoves = Record<string, string>
const firstCsm = new Map(ACCOUNTS.map((a) => [a.id, a.csm]))
/** The CSM before any move made here: who ran the past meetings and took the handoff. */
export const assignedCsm = (id: string) => firstCsm.get(id)!
export function applyCsm(a: Account, to: string) {
  for (const s of SIGNALS) if (s.accountId === a.id && s.owner === a.csm && (s.status === 'Open' || s.status === 'Responded')) s.owner = to
  a.csm = to
  if (a.handoffA.acceptedDay === null) a.handoffA.receiver = to // a handoff not accepted yet goes to the new CSM
}
for (const [id, to] of Object.entries(readLocal<CsmMoves>(CSM_KEY, {}))) {
  const a = ACCOUNTS.find((x) => x.id === id)
  if (a && CSMS.some((c) => c.name === to)) applyCsm(a, to)
}
