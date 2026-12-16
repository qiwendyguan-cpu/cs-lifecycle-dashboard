// A first save plan (round 75): nobody should start from an empty box.
import { contractFor, notBought, priceLockOwed } from './contract.ts'
import { responsesFor } from './voc.ts'
import { REQUESTS, requestsFor } from './requests.ts'
import { contactsFor, hasRole } from './relationships.ts'
import { lockedIn } from './metrics.ts'
import { recordedSteps } from './playbooks.ts'
import { readLocal } from '../localState.ts'
import { CS_MANAGER, SIGNALS, isRiskyCall, type Account } from './generate.ts'

/** The survey reply still waits for a call, in the record and in this browser. */
export const openDetractor = (id: string) => SIGNALS.find((s) => s.accountId === id && s.type === 'Detractor' && s.status === 'Open' && !readLocal<Record<string, { steps?: boolean[]; outcome?: string }>>('playbooks', {})[s.id]?.steps?.[1] && !readLocal<Record<string, { outcome?: string }>>('playbooks', {})[s.id]?.outcome)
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
  // Goals already reset with the new champion aren't asked for again (round 88, CSM judge).
  const left = SIGNALS.find((s) => s.accountId === a.id && s.type === 'Champion or sponsor left'), reset = !!left && (recordedSteps(left)[1] || !!readLocal<Record<string, { steps?: boolean[] }>>('playbooks', {})[left.id]?.steps?.[1])
  const second = reset && two.startsWith('Share what was agreed') ? 'Agree two results to reach before the renewal' : two
  const last = responsesFor(a).at(-1), sore = last && last.score <= 6 && last.who !== a.champion && openDetractor(a.id) ? last : undefined // the unhappy person, when it isn't the champion
  const blocker = requestsFor(a).filter((x) => x.blocker).map((x) => REQUESTS.find((d) => d.id === x.requestId)!)[0]
  const mid = Math.min(end, Math.max(1, Math.round(end / 2))), sponsor = contactsFor(a).find((c) => hasRole(c, 'Exec sponsor'))?.name
  return [
    { text: one, owner: a.csm, due: end > 2 ? 1 : 0 },
    ...(sore ? [{ text: `Call ${sore.who} about the NPS ${sore.score}`, owner: a.csm, due: Math.max(0, Math.min(end, 3, Math.floor(openDetractor(a.id)!.dueDay))) }] : []) /* never after the signal's own deadline (round 84) */,
    { text: blocker ? (blocker.status.startsWith('Shipped') ? `Show them “${blocker.title}”: they called it a blocker, now in beta${blocker.id === 'sso-groups' && notBought(a).includes('SSO / SCIM') ? ', and it needs the SSO / SCIM add-on' : ''}` : `Get a date from Product for “${blocker.title}”, which they called a blocker`) : second, owner: a.csm, due: mid },
    ...(a.renewalDay !== null && a.renewalDay <= 180 && !lockedIn(a) /* it renews by contract: no offer to send (round 85) */ ? [{ text: priceLockOwed(a) ? 'Send the renewal offer, with the price lock promised at the sale' : 'Send the renewal offer', owner: a.ae, due: end }] : [{ text: 'Check whether usage and sentiment moved', owner: a.csm, due: end }]),
    ...(a.arr >= 100_000 ? [sponsor ? { text: `Speak with ${sponsor}, leader to leader`, owner: CS_MANAGER, due: mid } : { text: `Find the executive sponsor through ${who}`, owner: a.csm, due: mid }] : []),
  ]
}
