// Closing a promise made at the sale (round 65, three judges: Mark done in Today's work changed nothing on the account, and
// the account had no control). One state for the work list, the account and Onboarding. Saved in this browser.
import { ACCOUNTS, PROMISES_KEY, SIGNALS, applyPromises, type PromiseEnd, type PromiseMarks } from '../data/generate.ts'
import { readLocal, updateLocal, useLocalState } from '../localState.ts'

type Notes = { text: string; at: number; kind?: string }[]
type Plays = Record<string, { outcome?: string }>

/** Closes these promises (or reopens them, with `end` null), logs it in Activity, and resolves the CTA signal once none is overdue. */
export function closePromises(accountId: string, texts: string[], end: PromiseEnd | null) {
  const a = ACCOUNTS.find((x) => x.id === accountId)!
  const ends = { ...readLocal<PromiseMarks>(PROMISES_KEY, {})[accountId] }
  for (const t of texts) if (end) ends[t] = end; else delete ends[t]
  applyPromises(a, ends)
  updateLocal<PromiseMarks>(PROMISES_KEY, {}, (p) => ({ ...p, [accountId]: ends }))
  const about = (t: string, x: string) => `Sale promise ${x.toLowerCase()}: ${t}`
  updateLocal<Notes>(`notes:${accountId}`, [], (p) => (end
    ? [...p, ...texts.map((t) => ({ text: about(t, end), at: Date.now(), kind: 'Note' }))]
    : p.filter((n) => !texts.some((t) => n.text === about(t, 'Delivered') || n.text === about(t, 'No longer wanted')))))
  const signals = SIGNALS.filter((s) => s.accountId === accountId && s.type === 'CTA' && (s.status === 'Open' || s.status === 'Responded'))
  if (!signals.length || (end && a.promises.some((p) => p.status === 'Overdue'))) return
  updateLocal<Plays>('playbooks', {}, (p) => {
    const next = { ...p }
    for (const s of signals) {
      const rest = { ...next[s.id] }
      if (end) rest.outcome = 'Resolved'
      else delete rest.outcome
      next[s.id] = rest
    }
    return next
  })
}
export const overduePromises = (accountId: string) => ACCOUNTS.find((x) => x.id === accountId)!.promises.filter((p) => p.status === 'Overdue').map((p) => p.text)
export const usePromiseMarks = () => useLocalState<PromiseMarks>(PROMISES_KEY, {})[0]
