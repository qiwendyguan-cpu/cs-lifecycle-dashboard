// Things a visitor does (mark done, snooze) are kept in this browser's localStorage only.
// The site has no backend, so nothing is shared between visitors; the UI says so wherever this is used.
import { useCallback, useEffect, useState } from 'react'

const PREFIX = 'cs-dashboard:'

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(PREFIX + key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

export function useLocalState<T>(key: string, fallback: T): [T, (next: T | ((prev: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => read(key, fallback))
  useEffect(() => {
    try {
      localStorage.setItem(PREFIX + key, JSON.stringify(value))
    } catch {
      // Storage full or blocked (private mode): the change still applies for this visit.
    }
  }, [key, value])
  const set = useCallback((next: T | ((prev: T) => T)) => setValue(next), [])
  return [value, set]
}
