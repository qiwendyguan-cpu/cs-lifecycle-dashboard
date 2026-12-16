// Who covers for whom while a CSM is away. Its own file, so the account panel and the work list can both use it without
// importing each other (round 86: that circle kept the preview reloading after an edit).
import { useState } from 'react'
import { useLocalState } from '../localState.ts'

export interface Cover { from: string; to: string; start?: number; until: number; accounts: string[]; share?: boolean /* lends a backlog; nobody is away (round 76) */ }
export const COVER_KEY = 'cover'
/** Covers in force or planned. One saved before there could be several is still read. */
export function useCovers(): [Cover[], (next: (p: Cover[]) => Cover[]) => void] {
  const [stored, setStored] = useLocalState<Cover[] | Cover | null>(COVER_KEY, null)
  const [now] = useState(() => Date.now())
  const list = (s: Cover[] | Cover | null) => (Array.isArray(s) ? s : s ? [s] : [])
  return [list(stored).filter((c) => c.until > now), (next) => setStored((p) => next(list(p)))]
}
