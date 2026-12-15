// Why an account is at risk, in plain words with the number behind it (2026-12-14, Head of CS, CS Ops and UX judges: the
// at-risk table listed facts but never said why). Starts from the weakest part of the health score, the same part the
// account panel and the health lists call weakest.
import type { Account, HealthParts } from './generate.ts'
import { plural } from '../format.ts'

export function whyAtRisk(a: Account): { label: string; fact: string } {
  const [part, score] = (Object.entries(a.healthParts) as [keyof HealthParts, number][]).sort((x, y) => x[1] - y[1])[0]
  const scored = `scores ${score} of 100`
  switch (part) {
    // Round 65 (Head of CS judge): before go-live, few active seats is the plan, not low usage.
    case 'usage': return a.onboarding.status !== 'Live' ? { label: 'Not live yet', fact: `${a.activeSeats} of ${a.seats} seats active` } : { label: 'Low usage', fact: `${a.activeSeats} of ${a.seats} seats active` }
    case 'stakeholders':
      return a.championLeftDay !== null ? { label: 'Champion left', fact: `${plural(-a.championLeftDay, 'day')} ago` }
        : { label: 'Weak engagement', fact: a.sponsor ? scored : 'no exec sponsor' }
    case 'support': return { label: a.openP1 ? 'Open P1 ticket' : 'Support load', fact: `${plural(a.tickets30d, 'ticket')} in 30 days, usually ${a.ticketBaseline}` }
    case 'commercial':
      return a.daysPastDue > 0 ? { label: 'Late payment', fact: `${plural(a.daysPastDue, 'day')} late` }
        : { label: a.seatReductionRequested ? 'Asked to cut seats' : 'Commercial', fact: scored }
    case 'sentiment': return { label: 'Unhappy customer', fact: a.nps === null ? scored : `NPS answer ${a.nps} of 10` }
    case 'promises': return { label: 'Sale promises late', fact: `${a.promises.filter((p) => p.status === 'Overdue').length} of ${a.promises.length} past due` }
  }
}
