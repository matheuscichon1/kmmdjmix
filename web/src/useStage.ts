import { useEffect, useState } from 'react'

/** Large letters, the whole screen, and a screen that stays awake. */
export function useStage() {
  const [on, setOn] = useState(false)
  const [locked, setLocked] = useState(true)

  useEffect(() => {
    if (!on) return
    let lock: WakeLockSentinel | undefined
    let ended = false
    // The browser lets go whenever the page is hidden. Without it, all else still works.
    const stayAwake = async () => {
      if (document.visibilityState !== 'visible') return
      lock = await navigator.wakeLock?.request('screen').catch(() => undefined)
      if (ended) void lock?.release()
    }
    void stayAwake()
    document.addEventListener('visibilitychange', stayAwake)
    return () => {
      ended = true
      document.removeEventListener('visibilitychange', stayAwake)
      void lock?.release()
    }
  }, [on])

  function toggle() {
    setOn(!on)
    setLocked(true)
    const change = on
      ? document.fullscreenElement && document.exitFullscreen()
      : document.documentElement.requestFullscreen?.()
    if (change) void change.catch(() => {}) // embedded pages may not go full screen
  }

  return { on, locked: on && locked, setLocked, toggle }
}
