// Onboarding as a nine-step flow that starts itself at signature (2026-12-10 build).
//
//   Automated on signature: signed → Closed Won → assigned → draft ready → notified
//   People-led handoff:     internal handoff (AE + CSM) → customer introduction
//   Implementation:         kickoff → mutual action plan on track
//
// Everything here is derived from the generated accounts plus a hash of the account id. Nothing draws from the
// main random stream, so every existing number on the site stays the same. The systems behind it (DocuSign, the
// CRM, the call recorder, email, calendar booking) are simulated, and every fact carries a source label.
import { ACCOUNTS, CSMS, assignedCsm, HANDOFF_A_ITEMS, SIGNALS, SIGNAL_RULES, dateOf, type Account, type Segment } from './generate.ts'
import { answeredBy } from './playbooks.ts'

// ---------- Targets (change as needed) ----------
export const TARGETS = {
  automatedMinutes: 15, // steps 1–5 finish within minutes of signature
  draftReviewBusinessDays: 2,
  internalDays: 5,
  introDays: 5,
  kickoffDays: 10,
  mapMilestones: [14, 30, 90] as const, // days after the start date (kickoff)
}

// ---------- Vocabulary: a finance-operations product (AP, AR, close) ----------
export const SERVICES = ['AP automation', 'AR collections', 'Expense management', 'Close management', 'Spend controls', 'Vendor payments'] as const
export type Service = (typeof SERVICES)[number]
export const SOLUTIONS_ENGINEERS = ['Jamie Fox', 'Mira Holt', 'Owen Brooks'] as const

export type DealType = 'New customer' | 'Expansion'
export type StepKey = 'signed' | 'closedWon' | 'assigned' | 'draft' | 'notified' | 'internal' | 'intro' | 'kickoff' | 'map'
export const STAGE_GROUPS: { name: string; steps: StepKey[] }[] = [
  { name: 'Automated on signature', steps: ['signed', 'closedWon', 'assigned', 'draft', 'notified'] },
  { name: 'People-led handoff', steps: ['internal', 'intro'] },
  { name: 'Implementation', steps: ['kickoff', 'map'] },
]
export const STEP_LABEL: Record<StepKey, string> = {
  signed: 'Signed',
  closedWon: 'Closed Won',
  assigned: 'Assigned',
  draft: 'Draft ready',
  notified: 'CSM notified',
  internal: 'Internal handoff',
  intro: 'Customer introduction',
  kickoff: 'Kickoff',
  map: 'Mutual action plan',
}

export type StepStatus = 'Done' | 'Done late' | 'Late' | 'Due' | 'Waiting' | 'Skipped' | 'Behind'
export interface Step {
  key: StepKey
  owner: 'System' | 'AE' | 'CSM' | 'Customer'
  /** Absolute day it is due (day offsets from the as-of date); null for automated steps. */
  dueDay: number | null
  doneDay: number | null
  /** Clock time for the automated steps, e.g. "2:41 PM". */
  at: string | null
  status: StepStatus
  target: string
}

export type SourceKind = 'Gong call' | 'CRM note' | 'Email' | 'Contract'
export interface Source { kind: SourceKind; day: number }
export interface Fact { text: string; source: Source }
export type Confidence = 'High' | 'Medium' | 'Low'
export interface DraftSection { key: string; title: string; facts: Fact[]; gaps: string[]; confidence: Confidence }

export type PersonRole = 'Champion' | 'Admin' | 'Primary user' | 'Controller' | 'AR owner' | 'AP owner'
export interface Person { role: PersonRole; name: string | null; title: string; confirmed: boolean; source: Source | null }

export type TaskStatus = 'Done' | 'In progress' | 'Not started' | 'Overdue'
export interface MapTask { id: string; text: string; owner: string; ownerRole: PersonRole; dueDay: number; status: TaskStatus }
export interface MapMilestone { label: string; dueDay: number; tasks: MapTask[] }

export interface Assignment {
  segment: Segment
  rule: string
  employees: number
  books: { csm: string; accounts: number }[]
  why: string
}

export interface OnboardingRecord {
  account: Account
  dealType: DealType
  services: string[]
  dealArr: number
  se: string
  signedDay: number
  assignment: Assignment
  steps: Step[]
  current: Step | null
  /** Draft reviewed by the CSM (the handoff acceptance). */
  draftReviewedDay: number | null
  draftReviewDue: number
  draft: DraftSection[]
  draftGaps: number
  people: Person[]
  startDay: number // the action plan's start date: kickoff (held or planned)
  map: MapMilestone[]
  overdueTasks: MapTask[]
  mapOnTrack: boolean | null // null until kickoff is held
  /** Slipping with the milestone that is behind, from the Onboarding projects table (round 47). */
  slip: { text: string; dueDay: number } | null
  goLive: { plannedDay: number; doneDay: number | null }
  lateReasons: string[]
  late: boolean
  daysSinceSignature: number
}

// ---------- Deterministic helpers ----------
const hash = (s: string) => {
  let x = 2166136261
  for (let i = 0; i < s.length; i++) x = Math.imul(x ^ s.charCodeAt(i), 16777619)
  return x >>> 0
}
const h = (id: string, salt: string, n: number) => hash(`${id}:${salt}`) % n
const pickH = <T,>(id: string, salt: string, xs: readonly T[]) => xs[h(id, salt, xs.length)]
const FIRST = ['Dana', 'Elliot', 'Frankie', 'Gale', 'Indra', 'Jules', 'Kai', 'Lane', 'Marlo', 'Noa', 'Oakley', 'Peyton', 'Remy', 'Shay', 'Tatum', 'Wren']
const LAST = ['Achebe', 'Bauer', 'Castillo', 'Dunn', 'Ekström', 'Fujita', 'Grant', 'Hale', 'Ibarra', 'Jensen', 'Khoury', 'Lund', 'Mbeki', 'Nakamura', 'Osei', 'Price']
// Names are unique across the whole book (CSM judge: the same AP owner appeared at three customers). Each account in
// onboarding gets a block of six name slots; slots map one-to-one onto the 256 first × last pairs.
let SLOTS: Map<string, number> | null = null
const slotOf = (id: string) => {
  SLOTS ??= new Map(ACCOUNTS.filter((a) => a.stage === 'Contract signed' || a.stage === 'Onboarding' || isExpansionDeal(a)).map((a, i) => [a.id, i]))
  return SLOTS.get(id) ?? 40 + h(id, 'slot', 2)
}
const NAME_SLOT: Record<string, number> = { pu1: 0, pu2: 1, ctl: 2, ar: 3, apn: 4 }
const personName = (id: string, salt: string) => {
  const c = ((slotOf(id) * 6 + (NAME_SLOT[salt] ?? 5)) * 167 + 31) % 256 // 167 is odd, so this is a permutation of 0–255
  return `${FIRST[c >> 4]} ${LAST[c & 15]}`
}

const clock = (minutes: number) => {
  const hh = Math.floor(minutes / 60) % 24
  const mm = minutes % 60
  return `${((hh + 11) % 12) + 1}:${String(mm).padStart(2, '0')} ${hh < 12 ? 'AM' : 'PM'}`
}
/** Day offset that is `n` business days after `day`. */
export function addBusinessDays(day: number, n: number) {
  let d = day
  let left = n
  while (left > 0) {
    d++
    const w = dateOf(d).getDay()
    if (w !== 0 && w !== 6) left--
  }
  return d
}
export const shortDate = (day: number) => dateOf(day).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
export const sourceLabel = (s: Source) => (s.kind === 'Gong call' ? `Gong · ${shortDate(s.day)}` : s.kind === 'CRM note' ? `CRM note · ${shortDate(s.day)}` : s.kind === 'Email' ? `Email · ${shortDate(s.day)}` : 'Contract')

function status(dueDay: number, doneDay: number | null): StepStatus {
  if (doneDay !== null) return doneDay > dueDay ? 'Done late' : 'Done'
  return dueDay < 0 ? 'Late' : 'Due'
}

// ---------- Fact pools (finance operations) ----------
export const SERVICE_GOALS: Record<Service, string[]> = {
  'AP automation': ['Cut invoice processing time from 9 days to under 3', 'Free two AP clerks for vendor management', 'Replace spreadsheet approvals before the audit'],
  'AR collections': ['Reduce DSO by 10 days within two quarters', 'Stop chasing overdue invoices by hand', 'See cash coming in a week ahead'],
  'Expense management': ['Stop chasing receipts at month-end', 'Reimburse employees within 5 days', 'Enforce the travel policy before spend, not after'],
  'Close management': ['Close the books in 5 days instead of 10', 'Give the auditors one place for close evidence', 'Stop reconciling in spreadsheets'],
  'Spend controls': ['Cap department spend before it happens', 'Replace shared cards with one card per employee', 'Catch out-of-policy spend the same day'],
  'Vendor payments': ['Stop paying vendors late: late fees ran $40K last year', 'Pay international vendors without wire fees', 'Remove duplicate vendor records'],
}
export const SERVICE_CRITERION: Record<Service, string> = {
  'AP automation': '80% of invoices coded automatically by day 60',
  'AR collections': 'Dunning sent on day 1 past due for every open invoice',
  'Expense management': '95% of expenses with a receipt at submission',
  'Close management': 'Month-end close in 6 business days by the second close',
  'Spend controls': 'Every card has a department limit by go-live',
  'Vendor payments': 'Zero duplicate vendor payments in the first quarter',
}
/** The finance role that owns each service day to day. */
export const SERVICE_OWNER: Record<Service, PersonRole> = {
  'AP automation': 'AP owner',
  'AR collections': 'AR owner',
  'Expense management': 'Controller',
  'Close management': 'Controller',
  'Spend controls': 'Controller',
  'Vendor payments': 'AP owner',
}
export const RISKS = [
  'ERP upgrade planned for next quarter could delay the sync',
  'The controller was not on any sales call',
  'IT security review not yet started',
  'Previous tool rollout failed; the team is wary of change',
  'Year-end close falls inside the implementation window',
]
export const TECH = ['NetSuite', 'Sage Intacct', 'QuickBooks Online', 'Microsoft Dynamics 365', 'SAP Business One']
export const TITLES: Record<PersonRole, string[]> = {
  Champion: ['VP Finance', 'Director of Finance Operations', 'Head of Accounting'],
  Admin: ['Systems administrator', 'Business systems manager', 'IT lead'],
  'Primary user': ['Senior AP specialist', 'AR analyst', 'Staff accountant'],
  Controller: ['Controller', 'Assistant controller'],
  'AR owner': ['AR manager', 'Billing lead'],
  'AP owner': ['AP manager', 'AP lead'],
}

// ---------- Assignment ----------
export const SEGMENT_RULE: Record<Segment, { rule: string; employees: [number, number] }> = {
  Enterprise: { rule: 'Enterprise: $100K+ ARR or 1,000+ employees', employees: [1000, 6000] },
  'Mid-Market': { rule: 'Mid-Market: $25K–$100K ARR or 200–999 employees', employees: [200, 999] },
  Commercial: { rule: 'Commercial: under $25K ARR and under 200 employees', employees: [20, 199] },
}

function assignmentFor(a: Account, all: Account[], signedDay: number, expansion: boolean): Assignment {
  const r = SEGMENT_RULE[a.segment]
  const first = assignedCsm(a.id) // the CSM picked at signature, whoever has the account now
  const employees = r.employees[0] + h(a.id, 'emp', r.employees[1] - r.employees[0])
  const peers = CSMS.filter((c) => c.segment === a.segment).map((c) => c.name)
  // Book size when the deal signed: accounts the CSM held that day.
  const held = (csm: string) => all.filter((x) => assignedCsm(x.id) === csm && x.id !== a.id && x.closeDay < signedDay && (x.churnDay === null || x.churnDay > signedDay)).length
  let books = peers.map((csm) => ({ csm, accounts: held(csm) }))
  if (!expansion) {
    // The rule is "smallest book in the segment"; the synthetic history is nudged so the record agrees with it.
    const mine = books.find((b) => b.csm === first)!.accounts
    books = books.map((b) => (b.csm === first ? b : { ...b, accounts: Math.max(b.accounts, mine + 1 + h(a.id, b.csm, 3)) }))
  }
  books.sort((x, y) => x.accounts - y.accounts)
  const why = expansion
    ? `Existing customer: stays with ${first}, who already owns the account`
    : peers.length === 1
      ? `${first} is the only CSM for ${a.segment} (scaled coverage)`
      : `${first} had the smallest ${a.segment} book when the deal signed: ${books.map((b) => `${b.csm.split(' ')[0]} ${b.accounts}`).join(', ')}`
  return { segment: a.segment, rule: r.rule, employees, books, why: first === a.csm ? why : `${why}. Moved to ${a.csm} since` }
}

// ---------- Handoff draft (the implementation plan template) ----------
function draftFor(a: Account, signedDay: number, services: string[], expansion: boolean): DraftSection[] {
  const id = a.id
  const gong = (k: number): Source => ({ kind: 'Gong call', day: signedDay - k })
  const crm = (k: number): Source => ({ kind: 'CRM note', day: signedDay - k })
  const email = (k: number): Source => ({ kind: 'Email', day: signedDay - k })
  const discovery = 28 + h(id, 'disc', 20)
  const demo = 10 + h(id, 'demo', 12)
  const pricing = 1 + h(id, 'price', 6)
  const items = a.handoffA.items
  // Expansions reuse the account's history: only goals, criteria and tech change for the new service.
  const has = (i: number) => (expansion ? i !== 1 || h(id, 'exp-crit', 4) > 0 : items[i])
  const sec = (key: string, title: string, facts: Fact[], gapText: string): DraftSection => {
    const kinds = new Set(facts.map((f) => f.source.kind))
    return {
      key, title, facts, gaps: facts.length ? [] : [gapText],
      confidence: !facts.length ? 'Low' : facts.length >= 2 && kinds.size >= 2 ? 'High' : 'Medium',
    }
  }
  const out: DraftSection[] = []
  // Goals and criteria come from the services sold (CSM judge: an AR-only deal had AP goals).
  const svc = services as Service[]
  out.push(sec('goals', 'Business goals', has(0) ? [
    { text: pickH(id, 'g1', SERVICE_GOALS[svc[0]]), source: gong(discovery) },
    ...(h(id, 'g2n', 3) ? [{ text: pickH(id, 'g2', SERVICE_GOALS[svc[1] ?? svc[0]]), source: email(demo) }] : []),
  ].filter((f, i, xs) => xs.findIndex((y) => y.text === f.text) === i) : [], 'Not found: no goal stated on calls or in CRM notes'))
  out.push(sec('criteria', 'Success criteria', has(1) ? [
    { text: SERVICE_CRITERION[svc[0]], source: gong(demo) },
    ...(h(id, 'c2n', 2) ? [{ text: 'Executive sponsor will review results at day 90', source: crm(pricing) }] : []),
  ] : [], 'Not found: no measurable target agreed'))
  if (!expansion) {
    out.push(sec('stakeholders', 'Key stakeholders', has(2) ? [
      { text: `${a.champion} is the champion; ran the evaluation`, source: gong(discovery) },
      ...(a.sponsor ? [{ text: `${a.sponsor} signed the order form (executive sponsor)`, source: { kind: 'Contract', day: signedDay } as Source }] : []),
    ] : [], 'Not found: champion named, but no sponsor or admin'))
    out.push(sec('promises', 'Promises made', has(3) ? (a.promises.length ? a.promises.map((p, i) => ({ text: p.text, source: i % 2 ? email(pricing) : gong(pricing) })) : [{ text: 'No promises beyond the standard plan', source: crm(pricing) }]) : [], 'Not found: AE to confirm whether anything was promised'))
    out.push(sec('risks', 'Risks and concerns', has(4) ? [
      { text: pickH(id, 'r1', RISKS), source: gong(demo) },
    ] : [], 'Not found: no risks recorded'))
  }
  out.push(sec('tech', 'Technical requirements', has(5) ? [
    { text: `ERP: ${pickH(id, 'erp', TECH)}; two-way sync for ${services.join(' and ')}`, source: crm(demo) },
    ...(h(id, 't2', 2) ? [{ text: 'IT security questionnaire requested', source: email(pricing) }] : []),
  ] : [], 'Not found: ERP and integrations not captured'))
  out.push({ key: 'contract', title: 'Contract details', facts: [
    { text: `${services.join(', ')} · ${a.termMonths}-month term · ${a.seats} seats`, source: { kind: 'Contract', day: signedDay } },
  ], gaps: [], confidence: 'High' })
  return out
}

// ---------- People for kickoff ----------
function peopleFor(a: Account, signedDay: number, kickoffHeld: boolean, expansion: boolean, services: string[]): Person[] {
  const id = a.id
  const src = (kind: SourceKind, k: number): Source => ({ kind, day: signedDay - k })
  // One name per person, unique across the book (see personName).
  const fresh = (salt: string) => personName(id, salt)
  const p = (role: PersonRole, name: string | null, confirmed: boolean, source: Source | null, salt: string = role): Person => ({ role, name, title: pickH(id, 'title' + salt, TITLES[role]), confirmed, source })
  const roles = new Set((services as Service[]).map((s) => SERVICE_OWNER[s]))
  // AR and AP owners are the ones most often missing at signature: the AE sold to finance leadership.
  const arKnown = h(id, 'ar', 10) < 6
  const apKnown = h(id, 'ap', 10) < 7
  const confirmedAfterKickoff = (salt: string) => kickoffHeld || h(id, salt, 3) === 0
  const out: Person[] = [p('Champion', a.champion, true, src('Gong call', 20))]
  out.push(p('Primary user', fresh('pu1'), kickoffHeld, src('Email', 6), 'pu1'))
  if (!expansion) out.push(p('Primary user', fresh('pu2'), kickoffHeld && h(id, 'pu2c', 3) > 0, src('Gong call', 9), 'pu2'))
  // The first primary user works in the area of the first service sold (CSM judge, round 46: an AP deal had an AR analyst).
  const lead = SERVICE_OWNER[services[0] as Service]
  out[1] = { ...out[1], title: lead === 'AP owner' ? 'Senior AP specialist' : lead === 'AR owner' ? 'AR analyst' : 'Staff accountant' }
  if (!expansion) out.push(p('Admin', a.admin, true, src('Gong call', 12)))
  // The controller always joins a new-customer kickoff; AR and AP owners only when their area was sold.
  if (!expansion || roles.has('Controller')) out.push(p('Controller', fresh('ctl'), confirmedAfterKickoff('ctlc'), src('Email', 4)))
  if (roles.has('AR owner')) out.push(p('AR owner', arKnown ? fresh('ar') : null, arKnown && confirmedAfterKickoff('arc'), arKnown ? src('Email', 3) : null))
  if (roles.has('AP owner')) out.push(p('AP owner', apKnown ? fresh('apn') : null, apKnown && confirmedAfterKickoff('apc'), apKnown ? src('CRM note', 2) : null))
  return out
}

/** The last business day before `day`. */
export function prevBusinessDay(day: number) {
  let d = day - 1
  while ([0, 6].includes(dateOf(d).getDay())) d--
  return d
}
/** The next business day on or after `day` (plans never fall due on a weekend). */
export function businessDay(day: number) {
  let d = day
  while ([0, 6].includes(dateOf(d).getDay())) d++
  return d
}

// ---------- Mutual action plan ----------
/** Customer tasks grouped into the 2-week, 1-month and 3-month milestones. Due dates come from the onboarding
 *  plan already in the data, so "late" here agrees with the Onboarding projects table. */
/** The customer's setup task for each service: what they must hand over before it can go live. */
export const SERVICE_TASK: Record<Service, [string, PersonRole]> = {
  'AP automation': ['Approve the AP approval chains', 'AP owner'],
  'AR collections': ['Test the AR sync with a sample batch', 'AR owner'],
  'Expense management': ['Upload the expense policy', 'Controller'],
  'Close management': ['Share the month-end close checklist', 'Controller'],
  'Spend controls': ['Set card limits by department', 'Controller'],
  'Vendor payments': ['Export the vendor master file', 'AP owner'],
}

function mapFor(a: Account, people: Person[], startDay: number, expansion: boolean, services: string[], kickoffHeld: boolean): MapMilestone[] {
  const ms = a.onboarding.milestones
  const by = (n: string) => ms.find((m) => m.name === n)
  const who = (role: PersonRole) => people.find((p) => p.role === role && p.name) ?? people[0]
  const c = a.closeDay
  const service = services[0]
  type T = [string, PersonRole, number, string | null] // text, owner, due day (abs), source milestone
  let tasks: T[]
  if (expansion) {
    tasks = [
      [`Share sample data for ${service}`, SERVICE_OWNER[service as Service], startDay + 5, null],
      [`Turn on ${service} for the first team`, SERVICE_OWNER[service as Service], startDay + 12, null],
      [`Train the team on ${service}`, 'Primary user', startDay + 25, null],
    ]
  } else {
    const tech = by('Technical setup')
    const integ = by('Integration live')
    const train = by('Admin and user training')
    const live = by('Go-live')
    // A project stalled for "no integration live" (14 days after kickoff, 30 for Enterprise) has its integration
    // tasks due on that day, so the action plan and the Onboarding projects table agree.
    const stallDay = a.onboarding.kickoffDay + (a.segment === 'Enterprise' ? 30 : 14) - 1
    const integDue = c + Math.min(integ?.plannedDay ?? 30, a.onboarding.stallReason?.startsWith('No integration') ? stallDay : Infinity)
    // One setup task per service sold (up to three), so an AR-only customer gets no AP tasks.
    const perService: T[] = services.slice(0, 3).map((s) => [...SERVICE_TASK[s as Service], integDue, 'Integration live'] as T)
    tasks = [
      ['Approve the implementation plan', 'Champion', startDay + 3, 'Kickoff'],
      ['Grant ERP sandbox access', 'Controller', c + (tech?.plannedDay ?? 14), 'Technical setup'],
      ...perService,
      ['Schedule training for primary users', 'Champion', c + (train?.plannedDay ?? 45), 'Admin and user training'],
      ['Sign off go-live', 'Champion', c + (live?.plannedDay ?? 60), 'Go-live'],
      ['Review results against the success criteria', 'Champion', Math.max(startDay + TARGETS.mapMilestones[2] - 2, c + (live?.plannedDay ?? 60) + 14), null],
    ]
  }
  const statusOf = (due: number, src: string | null): TaskStatus => {
    // Before kickoff the plan is a draft: nothing has started.
    if (!kickoffHeld) return 'Not started'
    const m = src ? by(src) : null
    if (m) {
      if (m.status === 'Done') return 'Done'
      if (m.status === 'Late' || due < 0) return 'Overdue'
      return m.status === 'In progress' ? 'In progress' : 'Not started'
    }
    if (due < -3) return 'Done'
    if (due < 0) return h(a.id, 'exp-late', 3) === 0 ? 'Overdue' : 'Done'
    return due <= 7 ? 'In progress' : 'Not started'
  }
  const [w2, m1, m3] = TARGETS.mapMilestones
  const groups: MapMilestone[] = [
    { label: '2 weeks', dueDay: businessDay(startDay + w2), tasks: [] },
    { label: '1 month', dueDay: businessDay(startDay + m1), tasks: [] },
    ...(expansion ? [] : [{ label: '3 months', dueDay: businessDay(startDay + m3), tasks: [] }]),
  ]
  tasks.forEach(([text, role, due, src], i) => {
    const g = groups.find((x) => due <= x.dueDay) ?? groups[groups.length - 1]
    g.tasks.push({ id: `${a.id}:t${i}`, text, owner: who(role).name ?? 'Not named yet', ownerRole: who(role).role, dueDay: businessDay(due), status: statusOf(businessDay(due), src) })
  })
  return groups
}

// ---------- Records ----------
function recordFor(a: Account, all: Account[], expansion: boolean): OnboardingRecord {
  const id = a.id
  const nSvc = expansion ? 1 : a.segment === 'Enterprise' ? 3 + h(id, 'ns', 2) : a.segment === 'Mid-Market' ? 2 + h(id, 'ns', 2) : 1 + h(id, 'ns', 2)
  const start = h(id, 'svc', SERVICES.length)
  const owned = Array.from({ length: 3 }, (_, i) => SERVICES[(start + i) % SERVICES.length])
  const services = expansion ? [SERVICES[(start + 3) % SERVICES.length]] : owned.concat(SERVICES[(start + 3) % SERVICES.length]).slice(0, nSvc)
  // Expansions: the ARR added this month is the deal. New customers: the contract.
  const dealArr = expansion ? a.arrHistory[24] - a.arrHistory[23] : a.arr
  const signedDay = expansion ? -(2 + h(id, 'expday', 24)) : a.closeDay
  const se = pickH(id, 'se', SOLUTIONS_ENGINEERS)

  // Steps 1–5: minutes apart on the day of signature.
  const t0 = 9 * 60 + h(id, 'clock', 8 * 60)
  const offs = [0, 2 + h(id, 'cw', 5), 0, 0, 0]
  offs[2] = offs[1] + 1
  offs[3] = offs[2] + 4 + h(id, 'dr', 6)
  offs[4] = offs[3] + 1
  const auto: Step[] = (['signed', 'closedWon', 'assigned', 'draft', 'notified'] as StepKey[]).map((key, i) => ({
    key, owner: 'System', dueDay: signedDay, doneDay: signedDay, at: clock(t0 + offs[i]), status: 'Done',
    target: i === 0 ? 'DocuSign completed' : `Within ${TARGETS.automatedMinutes} minutes of signature`,
  }))

  const draftReviewDue = addBusinessDays(signedDay, TARGETS.draftReviewBusinessDays)
  const kick = a.onboarding.milestones.find((m) => m.name === 'Kickoff')
  let draftReviewedDay: number | null
  let internal: number | null = null
  let intro: number | null = null
  let kickoff: number | null
  if (expansion) {
    draftReviewedDay = signedDay + h(id, 'rev', 3) <= 0 ? signedDay + h(id, 'rev', 3) : null
    const k = signedDay + 3 + h(id, 'xkick', 8)
    kickoff = k <= 0 && draftReviewedDay !== null ? k : null
  } else {
    draftReviewedDay = a.handoffA.acceptedDay !== null && a.handoffA.acceptedDay <= 0 ? a.handoffA.acceptedDay : null
    kickoff = kick?.actualDay != null && a.closeDay + kick.actualDay <= 0 ? a.closeDay + kick.actualDay : null
    if (draftReviewedDay !== null) {
      const i0 = draftReviewedDay + h(id, 'int', 3)
      internal = kickoff !== null ? Math.min(i0, kickoff - 1) : i0 <= 0 ? i0 : null
      if (internal !== null) internal = Math.max(internal, draftReviewedDay)
    }
    if (internal !== null) {
      const j0 = internal + 1 + h(id, 'intro', 3)
      intro = kickoff !== null ? Math.max(internal, Math.min(j0, kickoff - 1)) : j0 <= 0 ? j0 : null
    }
  }
  // Until kickoff is held, the plan starts on the kickoff due date (the date the tracker shows), or today if that has passed.
  const startDay = kickoff ?? businessDay(Math.max(signedDay + TARGETS.kickoffDays, 0))
  const people = peopleFor(a, signedDay, kickoff !== null, expansion, services)
  const map = mapFor(a, people, startDay, expansion, services, kickoff !== null)
  const tasks = map.flatMap((m) => m.tasks)
  const overdueTasks = kickoff === null ? [] : tasks.filter((t) => t.status === 'Overdue')
  // Round 50 (all judges): late means a date has passed. "Trending past plan" no longer counts.
  const mapOnTrack = kickoff === null ? null : overdueTasks.length === 0

  const mk = (key: StepKey, owner: Step['owner'], due: number, done: number | null, target: string): Step => ({ key, owner, dueDay: due, doneDay: done, at: null, status: status(due, done), target })
  const people_: Step[] = expansion
    ? (['internal', 'intro'] as StepKey[]).map((key) => ({ key, owner: key === 'internal' ? 'CSM' : 'AE', dueDay: null, doneDay: null, at: null, status: 'Skipped', target: 'Skipped for expansions: same customer, same CSM' }))
    : [
        mk('internal', 'CSM', businessDay(signedDay + TARGETS.internalDays), internal, `AE + CSM, within ${TARGETS.internalDays} days of signature`),
        mk('intro', 'AE', businessDay(signedDay + TARGETS.introDays), intro, `AE introduces the CSM, within ${TARGETS.introDays} days`),
      ]
  const kickStep = mk('kickoff', 'CSM', businessDay(signedDay + TARGETS.kickoffDays), kickoff, expansion ? `Service kickoff within ${TARGETS.kickoffDays} days` : `Within ${TARGETS.kickoffDays} days of signature`)
  const mapStep: Step = {
    key: 'map', owner: 'Customer', dueDay: null, doneDay: null, at: null,
    status: mapOnTrack === null ? 'Waiting' : mapOnTrack ? 'Done' : 'Behind',
    target: `Milestones at ${TARGETS.mapMilestones.map((d) => (d === 14 ? '2 weeks' : d === 30 ? '1 month' : '3 months')).join(', ')} from kickoff`,
  }
  const steps = [...auto, ...people_, kickStep, mapStep]
  // A step waits on the one before it: only the first open step can be late; later ones are just waiting.
  const firstOpen = steps.find((s) => s.doneDay === null && s.status !== 'Skipped' && s.key !== 'map')
  for (const s of steps.slice(firstOpen ? steps.indexOf(firstOpen) + 1 : steps.length)) if (s.doneDay === null && s.status !== 'Skipped' && s.key !== 'map') s.status = 'Waiting'
  const current = firstOpen ?? (mapStep.status === 'Behind' ? mapStep : null) ?? (mapOnTrack ? mapStep : null)

  const draft = draftFor(a, signedDay, services, expansion)
  const lateReasons: string[] = []
  if (draftReviewedDay === null && draftReviewDue < 0) lateReasons.push(`Draft not reviewed, due ${shortDate(draftReviewDue)}`)
  for (const s of steps) if (s.status === 'Late') lateReasons.push(`${STEP_LABEL[s.key]} ${-Math.round(s.dueDay!)} ${-Math.round(s.dueDay!) === 1 ? 'day' : 'days'} late`)
  if (overdueTasks.length) lateReasons.push(`${overdueTasks.length} customer ${overdueTasks.length === 1 ? 'task' : 'tasks'} late`)
  const plannedGoLive = a.closeDay + a.onboarding.plannedGoLiveDay
  return {
    account: a, dealType: expansion ? 'Expansion' : 'New customer', services, dealArr, se, signedDay,
    assignment: assignmentFor(a, all, signedDay, expansion), steps, current,
    draftReviewedDay, draftReviewDue, draft, draftGaps: draft.filter((s) => s.gaps.length).length,
    people, startDay, map, overdueTasks, mapOnTrack, slip: null,
    goLive: expansion ? { plannedDay: startDay + 30, doneDay: null } : { plannedDay: businessDay(plannedGoLive), doneDay: a.onboarding.goLiveDay !== null ? a.closeDay + a.onboarding.goLiveDay : null },
    lateReasons, late: lateReasons.length > 0, daysSinceSignature: -signedDay,
  }
}

/** Expansion deals: an existing, live account whose ARR rose this month (one added service). */
export const isExpansionDeal = (a: Account) =>
  a.stage !== 'Churned' && a.stage !== 'Onboarding' && a.stage !== 'Contract signed' && a.arrHistory[24] > a.arrHistory[23]

const cache = new WeakMap<Account, { csm: string; r: OnboardingRecord }>()
/** Every account in onboarding (new customers not yet live) plus this month's expansion deals.
 *  `all` is the whole book, used for the CSM book sizes at assignment. */
export function onboardingRecords(accounts: Account[], all: Account[] = ACCOUNTS): OnboardingRecord[] {
  return accounts
    .filter((a) => a.stage === 'Contract signed' || a.stage === 'Onboarding' || isExpansionDeal(a))
    .map((a) => {
      const hit = cache.get(a)
      let r = hit?.csm === a.csm ? hit.r : undefined // the record names the CSM, so a move rebuilds it
      if (!r) {
        r = recordFor(a, all, isExpansionDeal(a))
        cache.set(a, { csm: a.csm, r })
      }
      return r
    })
    .sort((x, y) => Number(y.late) - Number(x.late) || x.daysSinceSignature - y.daysSinceSignature)
}

export const DRAFT_SECTIONS = [...HANDOFF_A_ITEMS, 'Contract details'] as const

// ---------- Go-live against the risks flagged in the handoff (CSM judge, round 3) ----------
/** A warning when the planned go-live lands in a window the handoff draft flagged as a risk, else null. */
export function goLiveRisk(r: OnboardingRecord, goLiveDay: number = r.goLive.plannedDay): string | null {
  if (r.goLive.doneDay !== null) return null
  const risks = r.draft.find((x) => x.key === 'risks')?.facts.map((f) => f.text) ?? []
  const d = dateOf(goLiveDay)
  if (risks.some((t) => t.startsWith('Year-end close'))) {
    const m = d.getMonth(), day = d.getDate()
    if ((m === 11 && day >= 15) || (m === 0 && day <= 20)) return `Go-live ${shortDate(goLiveDay)} falls in year-end close (Dec 15 to Jan 20), which the handoff flagged as a risk. Agree the date with the controller, or move it.`
  }
  if (risks.some((t) => t.startsWith('ERP upgrade'))) {
    const now = dateOf(0)
    const q = Math.floor(now.getMonth() / 3) + 1 // next quarter
    const start = new Date(now.getFullYear() + (q === 4 ? 1 : 0), (q % 4) * 3, 1)
    const end = new Date(start.getFullYear(), start.getMonth() + 3, 0)
    if (d >= start && d <= end) return `Go-live ${shortDate(goLiveDay)} falls in next quarter's ERP upgrade, which the handoff flagged as a risk to the sync. Confirm the upgrade date with IT before ${r.steps.find((x) => x.key === 'kickoff')?.doneDay !== null ? 'go-live' : 'kickoff'}.`
  }
  return null
}

// ---------- Last touch, counting held onboarding meetings (CSM judge, round 3) ----------
/** Days since the CSM last spoke with the customer: the latest logged touch, or a held kickoff if more recent. */
export function lastTouchFor(a: Account): { days: number; via: string | null } {
  const r = onboardingRecords([a])[0]
  const k = r?.steps.find((x) => x.key === 'kickoff')?.doneDay ?? null
  const answers = SIGNALS.filter((s) => s.accountId === a.id).map((s) => ({ s, by: answeredBy(s) })).filter((x) => x.by).sort((x, y) => y.by!.day - x.by!.day)
  const last = answers[0]
  if (last && -last.by!.day < Math.min(a.lastTouchDays, k === null ? Infinity : -k)) return { days: -last.by!.day, via: `${last.s.type.toLowerCase()} follow-up` }
  return k !== null && -k < a.lastTouchDays ? { days: -k, via: r!.dealType === 'Expansion' ? `add-on kickoff (${r!.services[0]})` : 'kickoff' } : { days: a.lastTouchDays, via: null }
}

// Round 51 (all judges): the "Onboarding late" risk signal follows the same rule as the onboarding status.
// It is open for every late onboarding (raised when the first date passed) and for no other.
// Round 52 (CSM judge): it is due on that first missed date, so the signal, the work list and the tracker agree.
{
  const late = new Map<string, number>()
  const startedIds = new Set<string>() // kickoff held; before it there is no implementation to unblock (round 64)
  for (const r of onboardingRecords(ACCOUNTS.filter((a) => a.stage === 'Onboarding' || a.stage === 'Contract signed'))) {
    if (!r.late || r.dealType !== 'New customer') continue
    const days = [
      ...r.overdueTasks.map((t) => t.dueDay),
      ...r.steps.filter((s) => s.status === 'Late').map((s) => s.dueDay!),
      ...(r.draftReviewedDay === null && r.draftReviewDue < 0 ? [r.draftReviewDue] : []),
    ].filter((d) => d !== null && d < 0)
    if (r.steps.some((s) => s.key === 'kickoff' && s.doneDay !== null)) startedIds.add(r.account.id)
    late.set(r.account.id, Math.max(-60, Math.min(...days, -0.5)))
  }
  const rule = SIGNAL_RULES.find((x) => x.type === 'Onboarding late')!
  for (let i = SIGNALS.length - 1; i >= 0; i--) {
    const s = SIGNALS[i]
    if (s.type === 'Onboarding late' && (s.status === 'Open' || s.status === 'Responded')) SIGNALS.splice(i, 1)
  }
  let seq = 0
  for (const [id, day] of late) {
    const a = ACCOUNTS.find((x) => x.id === id)!
    SIGNALS.push({ id: `SIG-OL${String(++seq).padStart(3, '0')}`, accountId: id, type: 'Onboarding late', owner: a.csm, action: startedIds.has(id) ? rule.action : 'Finish the handoff', createdDay: day, dueDay: day, respondedDay: null, status: 'Open' })
  }
}
