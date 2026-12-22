import { useEffect, useRef } from 'react'

const EVERY_MS = 50
/** Tempo change for each tick heard in one step, and the most of it. */
const PUSH = 0.004
const MOST_PUSH = 0.1
/** Seconds that each tick moves a paused track. */
const STEP = 0.005

type Deck = {
  loaded: boolean
  playing: boolean
  position: number
  duration: number
  bend: (factor: number) => void
  seek: (seconds: number) => void
}

/** Pushes or holds back a playing track, and winds a paused one. */
export function useJog(deck: Deck) {
  const latest = useRef(deck)
  useEffect(() => {
    latest.current = deck
  })
  const turned = useRef(0)
  const timer = useRef<ReturnType<typeof setInterval>>(undefined)
  const bending = useRef(false)
  /** Where a paused track is going, because its state arrives late. */
  const at = useRef<number>(undefined)
  useEffect(() => () => clearInterval(timer.current), [])

  function step() {
    const { loaded, playing, position, duration, bend, seek } = latest.current
    const ticks = turned.current
    turned.current = 0
    if (ticks !== 0 && loaded && playing) {
      bend(1 + Math.max(-MOST_PUSH, Math.min(MOST_PUSH, ticks * PUSH)))
      bending.current = true
      return
    }
    if (bending.current) bend(1)
    bending.current = false
    if (ticks !== 0 && loaded) {
      at.current = Math.max(0, Math.min(duration, (at.current ?? position) + ticks * STEP))
      seek(at.current)
      return
    }
    clearInterval(timer.current)
    timer.current = at.current = undefined
  }

  return (ticks: number) => {
    turned.current += ticks
    if (timer.current !== undefined) return
    timer.current = setInterval(step, EVERY_MS)
    step()
  }
}
