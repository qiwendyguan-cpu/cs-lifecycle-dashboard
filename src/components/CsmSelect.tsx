// The account's CSM, as a dropdown (user, 2026-12-15: when a CSM leaves, the account passes to another CSM here).
// One change moves the account everywhere: books, counts, open signals, work items and next steps. Saved in this browser.
import { useRef } from 'react'
import { CSMS, CSM_KEY, assignedCsm, type Account, type CsmMoves, type Segment } from '../data/generate.ts'
import { useLocalState } from '../localState.ts'
import { moveAccount } from './csmMoves.ts'

export function CsmSelect({ a }: { a: Account }) {
  const [moves] = useLocalState<CsmMoves>(CSM_KEY, {})
  const ref = useRef<HTMLSelectElement>(null)
  const csm = moves[a.id] ?? assignedCsm(a.id)
  if (a.stage === 'Churned') return <div className="csm-pick">CSM {csm}</div>
  // The account's own segment first: those CSMs already run accounts like it.
  const segments = [...new Set<Segment>([a.segment, ...CSMS.map((c) => c.segment)])]
  return (
    <div className="csm-pick">
      <label className="nowrap">CSM <select ref={ref} className="select select-sm" value={csm} title="Change the CSM: the account and its open work move to them" onChange={(e) => moveAccount(a.id, e.target.value)}>
        {segments.map((s) => <optgroup key={s} label={s}>{CSMS.filter((c) => c.segment === s).map((c) => <option key={c.name}>{c.name}</option>)}</optgroup>)}
      </select></label>
      {moves[a.id] && <span className="nowrap" role="status">Moved from {assignedCsm(a.id)} · <button type="button" className="link-btn" onClick={() => { moveAccount(a.id, assignedCsm(a.id)); ref.current?.focus() }}>Undo</button></span>}
    </div>
  )
}
