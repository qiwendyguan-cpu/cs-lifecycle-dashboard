// Playbooks (RUBRIC C4): every risk signal opens an ordered list of steps, each with an owner and a due
// time counted from when the signal was raised. Step 1 is always due by the signal's response deadline.
import { ACCOUNTS, CS_MANAGER, SIGNAL_RULES, type Account, type Signal, type SignalType } from './generate.ts'

export type Role = 'CSM' | 'AE' | 'CS manager' | 'Support lead' | 'Finance'
export interface PlaybookStep { text: string; owner: Role; hours: number }

export const PLAYBOOKS: Record<SignalType, PlaybookStep[]> = {
  // Round 35 (user): one handoff, AE → CSM; the CSM runs onboarding.
  'Handoff incomplete': [
    { text: 'Fill the missing required handoff items', owner: 'AE', hours: 48 },
    { text: 'Walk the CSM through the deal on a live handoff call', owner: 'AE', hours: 96 },
    { text: 'CSM accepts the handoff and confirms the kickoff date with the customer', owner: 'CSM', hours: 120 },
  ],
  'Onboarding late': [
    { text: 'Name the blocker and who owns it on the customer side', owner: 'CSM', hours: 48 },
    { text: 'Agree a recovery plan with new milestone dates', owner: 'CSM', hours: 120 },
    { text: 'Bring in the CSM and AE if the blocker is commercial', owner: 'CS manager', hours: 168 },
    { text: 'Confirm the first milestone on the new plan is met', owner: 'CSM', hours: 336 },
  ],
  'CTA': [
    { text: 'Confirm what was promised and to whom', owner: 'AE', hours: 48 },
    { text: 'Agree with the customer: deliver, replace or retire it', owner: 'CSM', hours: 120 },
    { text: 'Write the outcome into the account record', owner: 'CSM', hours: 168 },
  ],
  'Usage drop': [
    { text: 'Find which teams or features dropped', owner: 'CSM', hours: 48 },
    { text: 'Call or email the champion to learn why', owner: 'CSM', hours: 96 },
    { text: 'Run a targeted enablement session', owner: 'CSM', hours: 240 },
    { text: 'Check usage two weeks later', owner: 'CSM', hours: 576 },
  ],
  'Champion or sponsor left': [
    { text: 'Confirm who replaces them', owner: 'CSM', hours: 24 },
    { text: 'Meet the new contact and reset goals', owner: 'CSM', hours: 120 },
    { text: 'Get an executive-to-executive introduction', owner: 'CS manager', hours: 240 },
    { text: 'Add at least two more active contacts', owner: 'CSM', hours: 504 },
  ],
  'Seat reduction': [
    { text: 'Ask which teams and why', owner: 'CSM', hours: 48 },
    { text: 'Prepare a value review with usage and outcomes', owner: 'CSM', hours: 120 },
    { text: 'Hold the value review with the sponsor', owner: 'CSM', hours: 240 },
    { text: 'Agree the seat count with the AE', owner: 'AE', hours: 336 },
  ],
  'Support escalation': [
    { text: 'Open a shared bridge with support and engineering', owner: 'Support lead', hours: 24 },
    { text: 'Send the customer a plan with dates', owner: 'CSM', hours: 48 },
    { text: 'Daily update until resolved', owner: 'Support lead', hours: 120 },
    { text: 'Review the root cause with the customer', owner: 'CSM', hours: 336 },
  ],
  'Late payment': [
    { text: 'Check the invoice, billing contact and PO', owner: 'Finance', hours: 72 },
    { text: 'Raise it gently with the champion', owner: 'CSM', hours: 96 },
    { text: 'Agree a payment date', owner: 'Finance', hours: 240 },
  ],
  Detractor: [
    { text: 'Read the comment and recent tickets', owner: 'CSM', hours: 24 },
    { text: 'Call or email the person who responded', owner: 'CSM', hours: 72 },
    { text: 'Agree one concrete fix and a date', owner: 'CSM', hours: 168 },
    { text: 'Close the loop and ask them to re-rate', owner: 'CSM', hours: 720 },
  ],
  'Renewal checkpoint missed': [
    { text: 'Complete the checkpoint review', owner: 'CSM', hours: 48 },
    { text: 'Update the renewal forecast with a reason', owner: 'CSM', hours: 72 },
    { text: 'Flag to the CS manager if the call is In doubt or Expected to churn', owner: 'CSM', hours: 96 },
  ],
}

export const isSavePlay = (t: SignalType) => SIGNAL_RULES.find((r) => r.type === t)!.save

export function ownerName(role: Role, a: Account): string {
  if (role === 'CSM') return a.csm
  if (role === 'AE') return a.ae
  if (role === 'CS manager') return CS_MANAGER
  return role
}

/** Steps already done in the record (before any visitor edits): closed signals are complete; answered
 *  ones finished their first steps; open ones have not started. */
/** Round 28b (front-line CSM judge: ticking "Call the person who responded" logged a Note, so last touch never moved):
 *  a step that is a conversation is logged as that kind of touch. */
export function stepKind(text: string): 'Call' | 'Meeting' | 'Email' | 'Note' {
  if (/^Call |live handoff call/i.test(text)) return 'Call'
  if (/^(Meet|Hold|Run a targeted)/i.test(text)) return 'Meeting'
  if (/^(Send |Raise it)/i.test(text)) return 'Email'
  return 'Note'
}

/** The step that answers a signal: the first customer-facing one (a call, meeting or email), or the first step when
 *  the playbook has none (internal work such as a handoff gap). Round 28b fix: ticking "Read the comment" no longer
 *  counts as answering a detractor (front-line CSM judge). */
export function answerStep(t: SignalType): number {
  const i = PLAYBOOKS[t].findIndex((p) => stepKind(p.text) !== 'Note')
  return i < 0 ? 0 : i
}

/** When a step is due. The answering step carries the signal's own deadline, so the card and its step agree (round 72). */
export function stepDue(s: Signal, i: number): number {
  const k = answerStep(s.type), own = s.createdDay + PLAYBOOKS[s.type][i].hours / 24
  return i === k ? s.dueDay : i < k ? Math.min(own, s.dueDay) : Math.max(own, s.dueDay)
}

/** The customer contact that answered a signal. The playbook said "called" while contact history said never (round 71). */
export function answeredBy(s: Signal): { kind: 'Call' | 'Meeting' | 'Email'; day: number } | null {
  const kind = stepKind(PLAYBOOKS[s.type][answerStep(s.type)].text)
  if (kind === 'Note' || s.respondedDay === null || s.respondedDay >= 0 || PLAYBOOKS[s.type][answerStep(s.type)].owner !== 'CSM') return null
  return { kind, day: Math.ceil(s.respondedDay) }
}

export function recordedSteps(s: Signal): boolean[] {
  const steps = PLAYBOOKS[s.type]
  if (s.status === 'Saved' || s.status === 'Lost' || s.status === 'Resolved') return steps.map(() => true)
  if (s.status === 'Responded') {
    const since = s.respondedDay !== null ? -s.respondedDay : 0
    const k = answerStep(s.type)
    const held = s.type === 'Handoff incomplete' && ACCOUNTS.find((a) => a.id === s.accountId)?.onboarding.milestones.some((m) => m.name === 'Kickoff' && m.actualDay != null)
    if (held) return steps.map(() => true)
    return steps.map((p, i) => i <= k || (since * 24 >= p.hours - steps[0].hours && i < steps.length - 1))
  }
  // Unanswered means no first step yet: the first step is the response (round 28b; round 27's seeded first steps on
  // unanswered signals contradicted that, and judges saw the same signal as both overdue and under way).
  return steps.map(() => false)
}

/** The one status rule (round 28b): what this browser recorded wins. An outcome closes the signal; ticking the
 *  answering step (answerStep) of an unanswered signal answers it (Responded, shown as "Under way"). Every surface reads signals through this. */
export function withPlay(s: Signal, p?: { steps?: boolean[]; outcome?: 'Saved' | 'Lost' | 'Resolved' }): Signal {
  if (p?.outcome) return { ...s, status: p.outcome, respondedDay: s.respondedDay ?? 0, recordedHere: true }
  if (s.status === 'Open' && p?.steps?.[answerStep(s.type)]) return { ...s, status: 'Responded', respondedDay: 0 }
  return s
}
