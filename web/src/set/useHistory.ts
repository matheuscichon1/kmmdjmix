import { useState } from 'react'

const MOST = 100

/** A value whose changes can be undone. `save` is told about every one of them. */
export function useHistory<T>(initial: T, save: (value: T) => void) {
  const [state, setState] = useState({ past: [] as T[], now: initial, future: [] as T[] })
  const go = (next: typeof state) => {
    setState(next)
    save(next.now)
  }
  const { past, now, future } = state
  return {
    now,
    change: (value: T) => go({ past: [...past, now].slice(-MOST), now: value, future: [] }),
    undo: past.length > 0 ? () => go({ past: past.slice(0, -1), now: past.at(-1)!, future: [now, ...future] }) : undefined,
    redo: future.length > 0 ? () => go({ past: [...past, now], now: future[0], future: future.slice(1) }) : undefined,
  }
}
