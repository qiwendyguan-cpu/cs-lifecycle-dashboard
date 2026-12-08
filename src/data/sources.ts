// Data freshness per source (RUBRIC C11): when each feed last synced before the "as of" time, how often it
// is expected to sync, and which views lean on it, so a reader knows how far to trust each number.
export interface Source {
  name: string
  system: string // a typical tool for this feed
  lastSyncHours: number // hours before the as-of time
  expectedHours: number // sync cadence; later than this reads as late
  feeds: string
}

export const SOURCES: Source[] = [
  { name: 'CRM', system: 'Salesforce or HubSpot', lastSyncHours: 1, expectedHours: 4, feeds: 'Accounts, owners, renewal dates, ARR, handoffs' },
  { name: 'Product analytics', system: 'Pendo or Amplitude', lastSyncHours: 6, expectedHours: 24, feeds: 'Adoption, seat use, usage-drop signals, health (usage parts)' },
  { name: 'Help desk', system: 'Zendesk', lastSyncHours: 2, expectedHours: 4, feeds: 'Escalations, support part of health' },
  { name: 'Billing', system: 'Stripe or Chargebee', lastSyncHours: 20, expectedHours: 24, feeds: 'Late payments, seat reductions, expansion bookings' },
  { name: 'Surveys', system: 'NPS and CSAT tool', lastSyncHours: 12, expectedHours: 24, feeds: 'NPS, CSAT, detractor signals' },
  { name: 'Call recorder', system: 'Gong', lastSyncHours: 3, expectedHours: 24, feeds: 'Logged calls and meetings, last CSM touch' },
]

export const isLate = (s: Source) => s.lastSyncHours > s.expectedHours
export const fmtAgo = (h: number) => (h < 24 ? `${h}h ago` : `${Math.round(h / 24)}d ago`)
