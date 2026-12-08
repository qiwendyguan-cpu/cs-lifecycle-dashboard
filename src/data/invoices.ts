// Billing and collections: one open invoice per account that is past due (daysPastDue in the
// generated data, which already feeds health and the Late payment signal). Finance owns the outreach;
// this is the CS view of it. Amount follows the contract's billing terms.
import type { Account } from './generate.ts'
import { contractFor } from './contract.ts'

export const FINANCE = ['Hannah Cole', 'Ravi Menon'] as const
export type Bucket = '1–30 days' | '31–60 days' | '61–90 days' | '90+ days'
export const BUCKETS: Bucket[] = ['1–30 days', '31–60 days', '61–90 days', '90+ days']

export interface Invoice {
  number: string
  account: Account
  amount: number
  dueDay: number
  daysPastDue: number
  bucket: Bucket
  owner: string
  stage: string // where Finance's outreach is
  csmNeeded: boolean // past 30 days, Finance asks the CSM to help
}

const h = (s: string) => {
  let x = 2166136261
  for (let i = 0; i < s.length; i++) x = Math.imul(x ^ s.charCodeAt(i), 16777619)
  return x >>> 0
}
const bucketOf = (d: number): Bucket => (d <= 30 ? '1–30 days' : d <= 60 ? '31–60 days' : d <= 90 ? '61–90 days' : '90+ days')
const stageOf = (d: number) => (d <= 14 ? 'Reminder emailed' : d <= 30 ? 'Second reminder sent' : d <= 60 ? 'Finance called accounts payable' : 'Escalated: CSM and AE looped in')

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
        dueDay: -a.daysPastDue,
        daysPastDue: a.daysPastDue,
        bucket: bucketOf(a.daysPastDue),
        owner: FINANCE[n % FINANCE.length],
        stage: stageOf(a.daysPastDue),
        csmNeeded: a.daysPastDue > 30,
      }
    })
    .sort((x, y) => y.daysPastDue - x.daysPastDue || y.amount - x.amount)
}
