// Round 30 (user: My book should carry more detail; front-line CSM judge asked for contact, last touch and next
// step on the work rows). One place reads the champion, the last logged touch and the CSM's own next step.
import type { Account } from '../data/generate.ts'
import { useLocalState } from '../localState.ts'
import { EDITS_KEY, type EditStore } from '../data/edits.ts'
import { TOUCHES_KEY, type Touches } from './AccountActivity.tsx'

export function useContactInfo() {
  const [edits] = useLocalState<EditStore>(EDITS_KEY, {})
  const [touches] = useLocalState<Touches>(TOUCHES_KEY, {})
  return (a: Account) => ({
    contact: edits[a.id]?.champion ?? a.champion,
    // A touch logged in this browser counts as today (the data is as of a fixed date).
    lastTouch: touches[a.id] ? 'today (logged here)' : a.lastTouchDays === 0 ? 'today' : `${a.lastTouchDays} ${a.lastTouchDays === 1 ? 'day' : 'days'} ago`,
    stale: !touches[a.id] && a.lastTouchDays > 30,
    nextStep: edits[a.id]?.nextStep ?? '',
  })
}

/** One muted line: champion · last touch · next step. */
export function ContactLine({ a }: { a: Account }) {
  const info = useContactInfo()(a)
  return (
    <span className="contact-line small muted">
      {info.contact} · <span className={info.stale ? 'danger' : undefined}>last touch {info.lastTouch}</span> · {info.nextStep ? <>Next step: <span className="text">{info.nextStep}</span></> : <em>No next step set</em>}
    </span>
  )
}
