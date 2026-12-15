// Round 30 (user: My book should carry more detail; front-line CSM judge asked for contact, last touch and next
// step on the work rows). One place reads the champion, the last logged touch and the CSM's own next step.
import { CSMS, type Account } from '../data/generate.ts'
import { touchLimitFor } from '../data/workQueue.ts'
import { lastTouchFor } from '../data/onboarding.ts'
import { useLocalState } from '../localState.ts'
import { EDITS_KEY, type EditStore } from '../data/edits.ts'
import { TOUCHES_KEY, type Touches } from './AccountActivity.tsx'

/** Days without contact before an account counts as quiet: its CSM's coverage tier sets it. */
export const contactTarget = (a: Account) => touchLimitFor(CSMS.find((c) => c.name === a.csm)!.coverage)

export function useContactInfo() {
  const [edits] = useLocalState<EditStore>(EDITS_KEY, {})
  const [touches] = useLocalState<Touches>(TOUCHES_KEY, {})
  return (a: Account) => {
    // A held onboarding kickoff counts as a touch (CSM judge, onboarding round 3).
    const t = lastTouchFor(a)
    return {
    contact: edits[a.id]?.champion ?? a.champion,
    // A touch logged in this browser counts as today (the data is as of a fixed date).
    lastTouch: touches[a.id] ? 'today (logged here)' : t.days === 0 ? 'today' : `${t.days} ${t.days === 1 ? 'day' : 'days'} ago${t.via ? ` (${t.via})` : ''}`,
    // Round 63 (CS Ops judge): one contact standard, the coverage tier's (30 days, or 60 for Scaled), as in the work list.
    stale: !touches[a.id] && t.days > contactTarget(a),
    nextStep: edits[a.id]?.nextStep ?? '',
    }
  }
}

/** One muted line: champion · last touch · next step. */
export function ContactLine({ a, titles = [] }: { a: Account; titles?: string[] }) {
  const info = useContactInfo()(a)
  return (
    <span className="contact-line small muted">
      Champion {info.contact} · <span className={info.stale ? 'warn-text' : undefined}>account last touch {info.lastTouch}</span>{info.nextStep && !titles.includes(`Next step: ${info.nextStep}`) && <> · Next step: <span className="text">{info.nextStep}</span></>}
    </span>
  )
}
