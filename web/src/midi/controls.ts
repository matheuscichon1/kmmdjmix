import { useEffect, useMemo, useRef } from 'react'

/** A controller's fader must come this close to the value on the screen to take over. */
const NEAR = 0.03
const SAME = 1e-6

export type Control = {
  /** From 0 to 1. */
  move?: (value: number) => void
  press?: () => void
  turn?: (ticks: number) => void
}

type Fader = { value: number; last?: number; held: boolean; sent: number[] }

/** Where the parts of the screen offer what a controller can move, by name. */
export class Controls {
  private readonly controls = new Map<string, Control>()
  private readonly faders = new Map<string, Fader>()
  private readonly lights = new Map<string, boolean>()
  private readonly watchers = new Set<(id: string, on: boolean) => void>()

  offer(id: string, control: Control) {
    this.controls.set(id, control)
    return () => {
      if (this.controls.get(id) === control) this.controls.delete(id)
    }
  }

  press = (id: string) => this.controls.get(id)?.press?.()
  turn = (id: string, ticks: number) => this.controls.get(id)?.turn?.(ticks)

  /** Follows a fader, but only after it meets the value on the screen, so nothing jumps. */
  move(id: string, value: number) {
    const fader = this.faders.get(id)
    const control = this.controls.get(id)
    if (!fader || !control?.move) return
    const { last } = fader
    fader.last = value
    const crossed = last !== undefined && (last - fader.value) * (value - fader.value) <= 0
    fader.held ||= crossed || Math.abs(value - fader.value) <= NEAR
    if (!fader.held || Math.abs(value - fader.value) < SAME) return
    fader.value = value
    fader.sent.push(value)
    control.move(value)
  }

  /** Notes the value on the screen. One that no controller asked for makes it let go. */
  show(id: string, value: number) {
    const fader = this.faders.get(id)
    if (!fader) return void this.faders.set(id, { value, held: false, sent: [] })
    const is = (other: number) => Math.abs(other - value) < SAME
    if (is(fader.value)) return void (fader.sent = [])
    // The screen may still be catching up with a fader that moved on.
    const at = fader.sent.findLastIndex(is)
    if (at >= 0) return void fader.sent.splice(0, at + 1)
    Object.assign(fader, { value, held: false, sent: [] })
  }

  /** Controllers that come and go start from nowhere. */
  letGo() {
    for (const fader of this.faders.values()) Object.assign(fader, { held: false, last: undefined })
  }

  light(id: string, on: boolean) {
    if (this.lights.get(id) === on) return
    this.lights.set(id, on)
    for (const watch of this.watchers) watch(id, on)
  }
  isLit = (id: string) => this.lights.get(id) ?? false
  onLight(watch: (id: string, on: boolean) => void) {
    this.watchers.add(watch)
    return () => void this.watchers.delete(watch)
  }
}

export const controls = new Controls()

/** Offers a value between `min` and `max` to controllers. */
export function useFader(id: string, value: number, min: number, max: number, change: (value: number) => void) {
  const latest = useRef({ min, max, change })
  useEffect(() => {
    latest.current = { min, max, change }
  })
  useEffect(() => controls.show(id, (value - min) / (max - min)), [id, value, min, max])
  useEffect(
    () =>
      controls.offer(id, {
        move: (part) => {
          const { min, max, change } = latest.current
          change(min + part * (max - min))
        },
      }),
    [id],
  )
}

/** Offers buttons and dials to controllers. */
export function useControls(all: Record<string, Control>) {
  const latest = useRef(all)
  useEffect(() => {
    latest.current = all
  })
  const names = useMemo(() => Object.keys(all).join(' '), [all])
  useEffect(() => {
    const stops = names.split(' ').map((id) =>
      controls.offer(id, {
        press: () => latest.current[id]?.press?.(),
        turn: (ticks) => latest.current[id]?.turn?.(ticks),
      }),
    )
    return () => stops.forEach((stop) => stop())
  }, [names])
}

/** Lights the buttons of controllers, by name. */
export function useLights(all: Record<string, boolean>) {
  useEffect(() => {
    for (const [id, on] of Object.entries(all)) controls.light(id, on)
  })
}
