import type { Track } from '../library/types'
import type { Version } from './version'

/** Gives a track whose tempo wanders one tempo from start to end. */
export type Even = {
  /** Seconds of each beat of the original, from a bar line on. */
  beats: number[]
  /** The tempo it gets. */
  bpm: number
}

/** Beats over which the tempo is measured. */
const SPAN = 16

export function evenBpm(beats: number[]) {
  const average = (60 * (beats.length - 1)) / (beats.at(-1)! - beats[0])
  return Math.round(average * 2) / 2
}

/** The slowest and the fastest tempo of the original. */
export function tempoRange(beats: number[]): [number, number] {
  const span = Math.min(SPAN, beats.length - 1)
  const tempos = beats.slice(span).map((at, i) => (60 * span) / (at - beats[i]))
  return [Math.min(...tempos), Math.max(...tempos)]
}

/** Seconds of the even track. Before the first beat and after the last, the nearest tempo goes on. */
function timeline({ beats, bpm }: Even) {
  const beat = 60 / bpm
  const first = (beats[0] * beat) / (beats[1] - beats[0])
  return { beat, first }
}

function toEven(even: Even, seconds: number) {
  const { beats } = even
  const { beat, first } = timeline(even)
  let low = 0
  let high = beats.length - 1
  while (high - low > 1) {
    const middle = (low + high) >> 1
    if (beats[middle] <= seconds) low = middle
    else high = middle
  }
  return first + (low + (seconds - beats[low]) / (beats[low + 1] - beats[low])) * beat
}

/** What is known about the track once its tempo is even. */
export function evenTrack(track: Track, even: Even): Track {
  const place = (seconds: number) => toEven(even, seconds)
  const bar = 4 * timeline(even).beat
  return {
    ...track,
    seconds: place(track.seconds),
    bpm: even.bpm,
    firstBeat: timeline(even).first % bar,
    steady: true,
    cues: track.cues?.map((cue) => {
      if (!cue) return null
      const position = place(cue.position)
      return { ...cue, position, ...(cue.length ? { length: place(cue.position + cue.length) - position } : {}) }
    }),
  }
}

/** What a version is cut from: its original, with an even tempo when it asks for one. */
export const baseOf = ({ even }: Version, source: Track) => (even ? evenTrack(source, even) : source)

/** Samples to each side that shape one in between. */
const REACH = 16
const STEPS = 512
let shapes: Float32Array | undefined

/** Weights for every place between two samples, a row for each. */
function getShapes() {
  if (shapes) return shapes
  const width = REACH * 2
  shapes = new Float32Array((STEPS + 1) * width)
  for (let step = 0; step <= STEPS; step++) {
    const row = shapes.subarray(step * width, (step + 1) * width)
    let sum = 0
    for (let n = 0; n < width; n++) {
      const x = n - REACH + 1 - step / STEPS
      const window = 0.42 + 0.5 * Math.cos((Math.PI * x) / REACH) + 0.08 * Math.cos((2 * Math.PI * x) / REACH)
      row[n] = Math.abs(x) >= REACH ? 0 : x === 0 ? 1 : (window * Math.sin(Math.PI * x)) / (Math.PI * x)
      sum += row[n]
    }
    for (let n = 0; n < width; n++) row[n] /= sum
  }
  return shapes
}

/** Interleaved stereo at an even tempo. Turns the record slightly faster or slower, so attacks stay as they are. */
export function playEvenly(samples: Float32Array, sampleRate: number, even: Even) {
  const { beats } = even
  const { beat, first } = timeline(even)
  const table = getShapes()
  const width = REACH * 2
  const frames = samples.length / 2
  const result = new Float32Array(Math.round(toEven(even, frames / sampleRate) * sampleRate) * 2)
  let k = 0
  for (let i = 0; i < result.length / 2; i++) {
    const time = i / sampleRate - first
    while (k < beats.length - 2 && time >= (k + 1) * beat) k++
    const from = (beats[k] + ((time - k * beat) / beat) * (beats[k + 1] - beats[k])) * sampleRate
    const whole = Math.floor(from)
    const place = (from - whole) * STEPS
    const step = Math.floor(place)
    const rest = place - step
    let left = 0
    let right = 0
    const row = step * width
    for (let n = 0; n < width; n++) {
      const at = whole + n - REACH + 1
      if (at < 0 || at >= frames) continue
      const weight = table[row + n] + rest * ((table[row + width + n] ?? 0) - table[row + n])
      left += samples[at * 2] * weight
      right += samples[at * 2 + 1] * weight
    }
    result[i * 2] = left
    result[i * 2 + 1] = right
  }
  return result
}
