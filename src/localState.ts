// Things a visitor does (mark done, snooze, tick a playbook step, log a note) are kept in this browser's
// localStorage only. The site has no backend, so nothing is shared between visitors; the UI says so
// wherever this is used. Every component using the same key sees the same value and updates together.
import { useCallback, useSyncExternalStore } from 'react'

const PREFIX = 'cs-dashboard:'
const listeners = new Set<() => void>()
const cache = new Map<string, unknown>()

function read<T>(key: string, fallback: T): T {
  if (cache.has(key)) return cache.get(key) as T
  let value = fallback
  try {
    const raw = localStorage.getItem(PREFIX + key)
    if (raw) value = JSON.parse(raw) as T
  } catch {
    // Unreadable or blocked storage: start from the fallback.
  }
  cache.set(key, value)
  return value
}

function write<T>(key: string, value: T) {
  cache.set(key, value)
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value))
  } catch {
    // Storage full or blocked (private mode): the change still applies for this visit.
  }
  listeners.forEach((l) => l())
}

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}

export function useLocalState<T>(key: string, fallback: T): [T, (next: T | ((prev: T) => T)) => void] {
  const value = useSyncExternalStore(subscribe, () => read(key, fallback))
  const set = useCallback(
    (next: T | ((prev: T) => T)) => write(key, typeof next === 'function' ? (next as (p: T) => T)(read(key, fallback)) : next),
    // fallback is a literal at each call site; only the key matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key],
  )
  return [value, set]
}

/** Read without subscribing (for plain functions such as the work-queue builder). */
export const readLocal = <T,>(key: string, fallback: T): T => read(key, fallback)

/** Change a value from a plain function; every component using the key updates. */
export const updateLocal = <T,>(key: string, fallback: T, next: (prev: T) => T) => write(key, next(read(key, fallback)))

/** Re-renders on any change here, for views that read many keys at once (round 75: the day's record). */
let version = 0
listeners.add(() => { version++ })
export const useLocalVersion = () => useSyncExternalStore(subscribe, () => version)
