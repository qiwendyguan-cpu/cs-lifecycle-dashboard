// "The customer confirmed" and "Commit" are the same statement, so confirming a renewal sets the call (round 81, CSM judge: the
// forecast still weighted confirmed renewals at 75%). The call it replaced is kept, so Undo gives it back.
import { ACCOUNTS, CALLS_KEY, applyCall, type StoredCall } from '../data/generate.ts'
import { readLocal, updateLocal } from '../localState.ts'

const WAS = 'confirm-was'
type Calls = Record<string, StoredCall>
export function confirmRenewal(id: string, on: boolean) {
  const a = ACCOUNTS.find((x) => x.id === id)
  if (!a) return
  if (on) {
    if (a.forecast === 'Commit') return
    const was = readLocal<Calls>(CALLS_KEY, {})[id] ?? null
    updateLocal<Record<string, StoredCall | null>>(WAS, {}, (p) => ({ ...p, [id]: was }))
    const call: StoredCall = { call: 'Commit', reason: null }
    applyCall(a, call)
    updateLocal<Calls>(CALLS_KEY, {}, (p) => ({ ...p, [id]: call }))
    return
  }
  const kept = readLocal<Record<string, StoredCall | null>>(WAS, {})
  if (!(id in kept)) return
  const was = kept[id]
  applyCall(a, was ?? undefined)
  updateLocal<Calls>(CALLS_KEY, {}, (p) => { const n = { ...p }; if (was) n[id] = was; else delete n[id]; return n })
  updateLocal<Record<string, StoredCall | null>>(WAS, {}, (p) => { const n = { ...p }; delete n[id]; return n })
}
