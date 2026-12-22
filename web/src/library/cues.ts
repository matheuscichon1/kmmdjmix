import type { Grid } from '../audio/protocol'
import { POINTS_PER_SECOND } from '../audio/waveform'
import type { Waveform } from '../audio/waveform'

/** In seconds. One with a length is a loop. */
export type Cue = { position: number; name: string; length?: number }
/** By slot. An empty slot is null, or beyond the end. */
export type Cues = (Cue | null)[]

export const SLOTS = 8
const BEATS_PER_BAR = 4
/** Shorter changes are fills, not parts. */
const SHORTEST_PART_BARS = 4
/** Bars before the end where mixing out usually starts. */
const OUTRO_BARS = 16

/** Suggests the start, breaks, drops and end from where the bass comes and goes. */
export function suggestCues(wave: Waveform, grid: Grid): Cue[] {
  const bar = (BEATS_PER_BAR * 60) / grid.bpm
  const first = grid.firstBeat % bar
  const points = wave.peaks.length
  const bars: { bass: number; peak: number }[] = []
  for (let n = 0; ; n++) {
    const from = Math.round((first + n * bar) * POINTS_PER_SECOND)
    const to = Math.round((first + (n + 1) * bar) * POINTS_PER_SECOND)
    if (to > points + 1) break
    let bass = 0
    let peak = 0
    for (let i = from; i < Math.min(to, points); i++) {
      bass += wave.peaks[i] * (1 - wave.treble[i])
      peak = Math.max(peak, wave.peaks[i])
    }
    bars.push({ bass: bass / (to - from), peak })
  }

  const start = bars.findIndex(({ peak }) => peak > 0.02)
  if (start < 0) return []
  const end = bars.findLastIndex(({ peak }) => peak > 0.02) + 1
  const position = (n: number) => first + n * bar
  const loud = bars.map(({ bass }) => bass).sort((a, b) => a - b)[Math.floor(bars.length * 0.8)]

  const parts: { bass: boolean; from: number }[] = []
  for (let n = start; n < end; n++) {
    const bass = bars[n].bass > loud * 0.5
    if (parts.at(-1)?.bass === bass) continue
    const run = bars.slice(n, end).findIndex((next) => next.bass > loud * 0.5 !== bass)
    const lasts = run < 0 ? end - n : run
    if (parts.length === 0 || lasts >= SHORTEST_PART_BARS) parts.push({ bass, from: n })
  }

  const cues: Cue[] = [{ name: 'Intro', position: position(start) }]
  const last = parts.at(-1)!
  const fades = parts.length > 1 && !last.bass
  for (const part of parts.slice(1, fades ? -1 : undefined))
    cues.push({ name: part.bass ? 'Drop' : 'Quebra', position: position(part.from) })
  const outro = fades ? last.from : end - OUTRO_BARS
  const free = outro > (fades || parts.length === 1 ? start : last.from)
  if (!free) return cues.slice(0, SLOTS)
  return [...cues.slice(0, SLOTS - 1), { name: 'Final', position: position(outro) }]
}

export function atNearestBeat(seconds: number, grid: Grid | null) {
  if (!grid) return seconds
  const beat = 60 / grid.bpm
  return Math.max(0, grid.firstBeat + Math.round((seconds - grid.firstBeat) / beat) * beat)
}

export const putCue = (cues: Cues, slot: number, cue: Cue | null): Cues =>
  Array.from({ length: Math.max(cues.length, slot + 1) }, (_, i) =>
    i === slot ? cue : (cues[i] ?? null),
  )
