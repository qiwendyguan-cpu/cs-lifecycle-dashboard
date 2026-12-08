// Feature requests (feedback board): each request is logged once per customer, with that customer's
// own version of the ask. Grouped by request on the board so product sees demand in ARR, not anecdotes.
// Own FNV seed per account; nothing in generate() changes.
import type { Account } from './generate.ts'

export type RoadmapStatus = 'Shipped (beta)' | 'Planned next quarter' | 'Under review' | 'Not planned'
export interface RequestDef { id: string; title: string; area: string; status: RoadmapStatus; variants: string[] }
export interface FeatureRequest { requestId: string; accountId: string; day: number; who: string; detail: string; blocker: boolean }

export const REQUESTS: RequestDef[] = [
  { id: 'sfdc-sync', title: 'Two-way Salesforce sync', area: 'Integrations', status: 'Planned next quarter', variants: ['Needs custom objects, not just Accounts and Contacts', 'Real-time, hourly is too slow for their reps', 'Only needs Opportunity fields written back', 'Wants field-level conflict rules'] },
  { id: 'sso-groups', title: 'SSO group-based provisioning', area: 'Security', status: 'Shipped (beta)', variants: ['Okta groups mapped to roles', 'Azure AD groups, nested', 'Deprovision within 1 hour for audit'] },
  { id: 'custom-reports', title: 'Custom report builder', area: 'Analytics', status: 'Under review', variants: ['Pivot by custom fields', 'Scheduled PDF to execs every Monday', 'Export to their BI tool (Snowflake)', 'Saved views per team'] },
  { id: 'audit-log', title: 'Exportable audit log', area: 'Security', status: 'Planned next quarter', variants: ['Needed for SOC 2 evidence', 'Stream to their SIEM (Splunk)', '7-year retention for regulators'] },
  { id: 'mobile-offline', title: 'Offline mode in the mobile app', area: 'Mobile', status: 'Not planned', variants: ['Field teams with no signal', 'Approvals queued offline', 'Read-only offline is enough'] },
  { id: 'ai-summaries', title: 'AI summaries of workflow runs', area: 'AI', status: 'Shipped (beta)', variants: ['Weekly digest for managers', 'Explain why a run failed', 'Summaries in their own language (German)'] },
  { id: 'sandbox', title: 'Sandbox environment', area: 'Platform', status: 'Under review', variants: ['Test changes before production', 'Copy of production data, masked', 'Separate sandbox per business unit'] },
  { id: 'api-limits', title: 'Higher API rate limits', area: 'Platform', status: 'Under review', variants: ['Nightly bulk sync hits the limit', '10x for a quarter-end load', 'Per-integration limits, not per-account'] },
  { id: 'approvals-mobile', title: 'Multi-step approvals on mobile', area: 'Mobile', status: 'Planned next quarter', variants: ['Two approvers in sequence', 'Delegate approval while on leave', 'Approve from push notification'] },
  { id: 'data-residency', title: 'EU data residency', area: 'Security', status: 'Planned next quarter', variants: ['Required by their works council', 'EU-only support access too', 'Needed before renewal'] },
]

function seeded(id: string) {
  let h = 2166136261
  for (const c of id + ':requests') h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  let a = h >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// Some requests are much more common than others (weights), and larger accounts ask for more.
const WEIGHTS = [10, 7, 8, 5, 3, 6, 4, 4, 3, 3]
const cache = new Map<string, FeatureRequest[]>()
export function requestsFor(a: Account): FeatureRequest[] {
  const hit = cache.get(a.id)
  if (hit) return hit
  const r = seeded(a.id)
  const out: FeatureRequest[] = []
  if (a.stage !== 'Contract signed') {
    const n = Math.floor(r() * (a.segment === 'Enterprise' ? 4 : a.segment === 'Mid-Market' ? 3 : 2))
    const total = WEIGHTS.reduce((x, y) => x + y, 0)
    for (let i = 0; i < n; i++) {
      let pick = r() * total
      const idx = WEIGHTS.findIndex((w) => (pick -= w) < 0)
      const def = REQUESTS[idx]
      if (out.some((x) => x.requestId === def.id)) continue
      if (def.id === 'data-residency' && a.region !== 'EMEA') continue
      out.push({
        requestId: def.id, accountId: a.id,
        day: -Math.floor(r() * 300) - 1,
        who: r() < 0.6 ? a.champion : a.admin,
        detail: def.variants[Math.floor(r() * def.variants.length)],
        blocker: r() < 0.18 + (a.health < 50 ? 0.2 : 0),
      })
    }
  }
  cache.set(a.id, out)
  return out
}

export function requestBoard(accts: Account[]) {
  const live = accts.filter((a) => a.stage !== 'Churned')
  const all = live.flatMap((a) => requestsFor(a).map((x) => ({ ...x, account: a })))
  return REQUESTS.map((def) => {
    const xs = all.filter((x) => x.requestId === def.id)
    return {
      def,
      asks: xs.sort((p, q) => q.account.arr - p.account.arr),
      accounts: xs.length,
      arr: xs.reduce((s, x) => s + x.account.arr, 0),
      blockers: xs.filter((x) => x.blocker).length,
      renewing: xs.filter((x) => x.account.renewalDay !== null && x.account.renewalDay <= 120).length,
    }
  })
    .filter((g) => g.accounts > 0)
    .sort((p, q) => q.arr - p.arr)
}
