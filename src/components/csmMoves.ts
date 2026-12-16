// Passing accounts from one CSM to another: one account (the pop-in's dropdown) or a whole book (Book of business).
// Everything open goes along: signals, work items, next steps and handoffs not accepted yet. Saved in this browser.
import { ACCOUNTS, CSM_KEY, applyCsm, assignedCsm, type CsmMoves } from '../data/generate.ts'
import type { CustomTask } from '../data/workQueue.ts'
import { PLANS_KEY, type Plans } from './plan.ts'
import { readLocal, updateLocal, useLocalState } from '../localState.ts'

type Notes = { text: string; at: number; kind?: string }[]
type Reassigned = Record<string, string>
const LOG = 'CSM changed: '
const TASKS = 'my-tasks', ITEMS = 'reassigned', LAST = 'csm-book-move'

function moveAccounts(to: Record<string, string>) {
  const from: Record<string, string> = {}
  for (const a of ACCOUNTS) {
    if (!to[a.id] || to[a.id] === a.csm) continue
    from[a.id] = a.csm
    applyCsm(a, to[a.id])
  }
  const ids = Object.keys(from)
  if (!ids.length) return
  updateLocal<CustomTask[]>(TASKS, [], (p) => p.map((t) => (from[t.accountId] === t.owner ? { ...t, owner: to[t.accountId] } : t)))
  updateLocal<Plans>(PLANS_KEY, {}, (p) => Object.fromEntries(Object.entries(p).map(([id, steps]) => [id, from[id] ? steps.map((s) => (s.owner === from[id] ? { ...s, owner: to[id] } : s)) : steps])))
  for (const id of ids) {
    const first = assignedCsm(id)
    updateLocal<Notes>(`notes:${id}`, [], (p) => [...p.filter((n) => !n.text.startsWith(LOG)), ...(to[id] === first ? [] : [{ text: `${LOG}${first} → ${to[id]}`, at: Date.now(), kind: 'Note' }])])
  }
  updateLocal<CsmMoves>(CSM_KEY, {}, (p) => {
    const next = { ...p }
    for (const id of ids) if (to[id] === assignedCsm(id)) delete next[id]; else next[id] = to[id]
    return next
  })
}
export const moveAccount = (id: string, to: string) => moveAccounts({ [id]: to })

/** The last whole-book move, kept so Undo still works after the pop-in closes. */
interface BookMove { from: string; to: string; accounts: string[]; tasks: string[]; items: string[] }
export const useLastBookMove = () => useLocalState<BookMove | null>(LAST, null)[0]

/** Active accounts only: churned accounts stay with the CSM who had them. */
export const bookOf = (csm: string) => ACCOUNTS.filter((a) => a.csm === csm && a.stage !== 'Churned')

export function moveBook(from: string, to: string) {
  const accounts = bookOf(from).map((a) => a.id)
  // Work on other CSMs' accounts that had been handed to the one leaving.
  const items = Object.entries(readLocal<Reassigned>(ITEMS, {})).filter(([, who]) => who === from).map(([id]) => id)
  const tasks = readLocal<CustomTask[]>(TASKS, []).filter((t) => t.owner === from).map((t) => t.id)
  moveAccounts(Object.fromEntries(accounts.map((id) => [id, to])))
  hand(tasks, items, from, to)
  updateLocal<BookMove | null>(LAST, null, () => ({ from, to, accounts, tasks, items }))
}

export function undoBookMove() {
  const m = readLocal<BookMove | null>(LAST, null)
  if (!m) return
  // An account moved on to someone else since then stays where it is.
  moveAccounts(Object.fromEntries(m.accounts.filter((id) => ACCOUNTS.find((a) => a.id === id)?.csm === m.to).map((id) => [id, m.from])))
  hand(m.tasks, m.items, m.to, m.from)
  updateLocal<BookMove | null>(LAST, null, () => null)
}

function hand(tasks: string[], items: string[], from: string, to: string) {
  updateLocal<CustomTask[]>(TASKS, [], (p) => p.map((t) => (tasks.includes(t.id) && t.owner === from ? { ...t, owner: to } : t)))
  updateLocal<Reassigned>(ITEMS, {}, (p) => Object.fromEntries(Object.entries(p).map(([id, who]) => [id, items.includes(id) && who === from ? to : who])))
}
