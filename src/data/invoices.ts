// Billing and collections: one open invoice per account that is past due (daysPastDue in the
// generated data, which already feeds health and the Late payment signal). Finance owns the outreach;
// this is the CS view of it. Amount follows the contract's billing terms.
import { SIGNALS, type Account } from './generate.ts'
import { recordedSteps, stepDue } from './playbooks.ts'
import { contractFor } from './contract.ts'
import { readLocal } from '../localState.ts'

export const FINANCE = ['Hannah Cole', 'Ravi Menon'] as const
// Round 29 (user): four collection levels, and the age buckets follow them, so Billing has one scale.
export type Bucket = '1–14 days' | '15–30 days' | '31–60 days' | '61+ days'
export const BUCKETS: Bucket[] = ['1–14 days', '15–30 days', '31–60 days', '61+ days']
export interface Level { n: 1 | 2 | 3 | 4; bucket: Bucket; who: string; todo: string; tone: 'accent' | 'warning' | 'serious' | 'critical' }
export const LEVELS: Level[] = [
  { n: 1, bucket: '1–14 days', who: 'Finance', todo: 'Automated reminder', tone: 'accent' },
  { n: 2, bucket: '15–30 days', who: 'Finance', todo: 'Second reminder; check PO and billing contact', tone: 'warning' },
  { n: 3, bucket: '31–60 days', who: 'Finance + CSM', todo: 'Call accounts payable; CSM asks the champion', tone: 'serious' },
  { n: 4, bucket: '61+ days', who: 'Finance, CSM, AE', todo: 'Escalate; hold new orders and expansion', tone: 'serious' },
]
export const levelOf = (x: { bucket: Bucket }) => LEVELS.find((l) => l.bucket === x.bucket)!

export interface Invoice {
  number: string
  account: Account
  amount: number
  dueDay: number
  daysPastDue: number
  bucket: Bucket
  owner: string
  stage: string // where Finance's outreach is
  csmNeeded: boolean // the next step is the CSM's: see csmActs
  chased: boolean // over 30 days late and back with Finance, because the CSM did their part
  billing: string // round 31: says why an annual invoice equals the account's ARR
}

const h = (s: string) => {
  let x = 2166136261
  for (let i = 0; i < s.length; i++) x = Math.imul(x ^ s.charCodeAt(i), 16777619)
  return x >>> 0
}
/** The invoice number as the work list knows it (one account at a time, so never bumped). */
export const workId = (a: Account) => `INV-${String(24000 + (h(a.id) % 9000)).padStart(5, '0')}`
/** "Raise it gently with the champion" is ticked, so what is left is Finance's (round 80, CSM judge). */
export function chasedByPlay(a: Account): boolean {
  const s = SIGNALS.find((x) => x.accountId === a.id && x.type === 'Late payment' && (x.status === 'Open' || x.status === 'Responded'))
  return !!s && !!(readLocal<Record<string, { steps?: boolean[] }>>('playbooks', {})[s.id]?.steps ?? recordedSteps(s))[1]
}
/** The one rule for every page: from day 31 the CSM asks the champion, then it is Finance's; from day 61 the CSM escalates with the
 *  AE. Marking that done hands it back to Finance. */
export const csmJob = (a: Account) => a.daysPastDue > 60 || (a.daysPastDue > 30 && !chasedByPlay(a))
export const csmActs = (a: Account) => csmJob(a) && readLocal<Record<string, { status: string }>>('work-queue', {})[`inv:${workId(a)}`]?.status !== 'done'
/** Days Finance's "Agree a payment date" is past due, once the CSM has done their part; 0 when it isn't. */
export function financeLate(a: Account): number {
  const s = SIGNALS.find((x) => x.accountId === a.id && x.type === 'Late payment' && (x.status === 'Open' || x.status === 'Responded'))
  if (!s || !chasedByPlay(a)) return 0
  const mine = readLocal<Record<string, { steps?: boolean[]; due?: Record<number, number> }>>('playbooks', {})[s.id]
  if ((mine?.steps ?? recordedSteps(s))[2]) return 0
  return Math.max(0, Math.round(-(mine?.due?.[2] ?? stepDue(s, 2))))
}
const bucketOf = (d: number): Bucket => (d <= 14 ? '1–14 days' : d <= 30 ? '15–30 days' : d <= 60 ? '31–60 days' : '61+ days')
const stageOf = (d: number) => (d <= 14 ? 'Reminder emailed' : d <= 30 ? 'Second reminder sent' : d <= 60 ? 'Finance called accounts payable' : 'Escalated, CSM and AE looped in')

export function overdueInvoices(accts: Account[]): Invoice[] {
  // Invoice numbers come from a hash of the account, so two accounts can collide: bump the later one.
  const seen = new Set<string>()
  const unique = (n: number) => {
    let k = n % 9000
    while (seen.has(String(k))) k = (k + 1) % 9000
    seen.add(String(k))
    return `INV-${String(24000 + k).padStart(5, '0')}`
  }
  return [...accts].sort((x, y) => (x.id < y.id ? -1 : 1))
    .filter((a) => a.stage !== 'Churned' && a.daysPastDue > 0)
    .map((a) => {
      const c = contractFor(a)
      const amount = Math.round(c.billing === 'Quarterly' ? a.arr / 4 : a.arr)
      const n = h(a.id)
      return {
        number: unique(n),
        account: a,
        amount,
        billing: c.billing === 'Quarterly' ? 'Quarterly invoice' : 'Annual invoice, upfront',
        dueDay: -a.daysPastDue,
        daysPastDue: a.daysPastDue,
        bucket: bucketOf(a.daysPastDue),
        owner: FINANCE[n % FINANCE.length],
        stage: stageOf(a.daysPastDue),
        csmNeeded: csmActs(a),
        chased: a.daysPastDue > 30 && !csmActs(a),
      }
    })
    .sort((x, y) => (y.daysPastDue > 60 ? 4 : y.daysPastDue > 30 ? 3 : y.daysPastDue > 14 ? 2 : 1) - (x.daysPastDue > 60 ? 4 : x.daysPastDue > 30 ? 3 : x.daysPastDue > 14 ? 2 : 1) || y.amount - x.amount) // round 30: highest level first, then largest amount
}
