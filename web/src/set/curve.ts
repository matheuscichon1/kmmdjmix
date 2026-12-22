import { nearBpm } from '../library/suggest'
import type { Plan, Slot } from './plan'
import { positionAt, slotAt, timeAt } from './plan'

export type Point = { time: number; value: number }

/** Tempo of what leads, kept in one octave so that 87 next to 174 is not a cliff. */
export function bpmAt(slot: Slot, time: number): number | null {
  if (!slot.track.bpm) return null
  const { tempo, glideFrom, glideTo, finalTempo } = slot.part
  const way = (positionAt(slot, time) - glideFrom) / (glideTo - glideFrom || 1)
  return slot.track.bpm * (tempo + (finalTempo - tempo) * Math.max(0, Math.min(1, way)))
}

/** Lines, broken where a track has no value. */
export function bpmLines({ slots }: Plan): Point[][] {
  const lines: Point[][] = []
  let last: number | undefined
  let broken = true
  slots.forEach((slot, i) => {
    if (!slot.track.bpm) return void (broken = true)
    const from = i === 0 ? slot.start : slots[i - 1].mixEnd
    const times = [from, timeAt(slot, slot.part.glideFrom), timeAt(slot, slot.part.glideTo), slot.end]
    if (broken) lines.push([])
    broken = false
    for (const time of times) {
      if (time < from) continue
      const value = nearBpm(bpmAt(slot, time)!, last ?? bpmAt(slot, time)!)
      last = value
      lines.at(-1)!.push({ time, value })
    }
  })
  return lines
}

export function energyLines({ slots }: Plan): Point[][] {
  const lines: Point[][] = []
  let broken = true
  slots.forEach(({ track, mixStart }, i) => {
    if (track.energy === null) return void (broken = true)
    if (broken) lines.push([])
    broken = false
    const from = i === 0 ? 0 : slots[i - 1].mixEnd
    lines.at(-1)!.push({ time: from, value: track.energy }, { time: Math.max(from, mixStart), value: track.energy })
  })
  return lines
}

export function valuesAt(plan: Plan, time: number) {
  const slot = plan.slots[slotAt(plan, time)]
  return { slot, bpm: bpmAt(slot, time), energy: slot.track.energy }
}
