// A first save plan (round 75): nobody should start from an empty box.
import { contractFor, priceLockOwed } from './contract.ts'
import { REQUESTS, requestsFor } from './requests.ts'
import { contactsFor, hasRole } from './relationships.ts'
import { CS_MANAGER, isRiskyCall, type Account } from './generate.ts'

export interface Suggestion { text: string; owner: string; due: number }
/** A first plan for a renewal in trouble, by the reason it is in trouble. Dates stay ahead of the notice deadline. */
export function suggestPlan(a: Account): Suggestion[] {
  const limits = [contractFor(a).noticeDay, a.renewalDay].filter((d): d is number => d !== null && d > 0)
  const end = Math.max(0, Math.min(14, ...limits.map((d) => d - 1))) // 0: the deadline is tomorrow, so all of it is for today
  const who = a.champion || 'the main contact'
  const [one, two]: [string, string] = isRiskyCall(a.forecast) ? (({
    'Champion left': [`Call ${who}: what matters to them, and who decides`, `Share what was agreed with the last champion, and reset the goals`],
    'Low usage or value': [`Call ${who}: what would make this worth renewing`, 'Agree two results to reach before the renewal'],
    'Budget cut': [`Call ${who}: what budget is left, and who holds it`, 'Offer a smaller plan that keeps the core team'],
    Competitor: [`Call ${who}: who else they are looking at, and why`, 'Show the two things they would lose by switching'],
    Pricing: [`Call ${who}: what price would work, and why`, 'Match the seats to what the team really uses'],
    'Re-org or M&A': [`Call ${who}: who owns this after the change`, 'Get an introduction to the new decision maker'],
  } as Record<string, [string, string]>)[a.forecastReason ?? ''] ?? [`Call ${who}: what would make this worth renewing`, 'Agree two results to reach before the renewal'])
    : [`Call ${who}: what is getting in the way`, 'Agree one fix and a date']
  const blocker = requestsFor(a).filter((x) => x.blocker).map((x) => REQUESTS.find((d) => d.id === x.requestId)!)[0]
  const mid = Math.min(end, Math.max(1, Math.round(end / 2))), sponsor = contactsFor(a).find((c) => hasRole(c, 'Exec sponsor'))?.name
  return [
    { text: one, owner: a.csm, due: end > 2 ? 1 : 0 },
    { text: blocker ? (blocker.status.startsWith('Shipped') ? `Show them “${blocker.title}”: they called it a blocker, and it has shipped` : `Get a date from Product for “${blocker.title}”, which they called a blocker`) : two, owner: a.csm, due: mid },
    ...(a.renewalDay !== null && a.renewalDay <= 180 ? [{ text: priceLockOwed(a) ? 'Send the renewal offer, with the price lock promised at the sale' : 'Send the renewal offer', owner: a.ae, due: end }] : [{ text: 'Check whether usage and sentiment moved', owner: a.csm, due: end }]),
    ...(a.arr >= 100_000 ? [sponsor ? { text: `Speak with ${sponsor}, leader to leader`, owner: CS_MANAGER, due: mid } : { text: `Find the executive sponsor through ${who}`, owner: a.csm, due: mid }] : []),
  ]
}
