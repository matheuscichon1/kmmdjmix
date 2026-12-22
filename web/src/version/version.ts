import { POINTS_PER_SECOND } from '../audio/waveform'
import type { Waveform } from '../audio/waveform'
import { shiftKey } from '../library/camelot'
import type { Track } from '../library/types'
import { lengthOf, placeOf } from './pieces'
import type { Piece } from './pieces'
import type { Even } from './even'

/** How a version is made from its original, which is only read. */
export type Version = {
  /** The original track. */
  source: string
  /** Evens the tempo first. The rest is then in seconds of the even track. */
  even?: Even
  pieces: Piece[]
  /** Seconds, before any change of speed. */
  fadeIn: number
  fadeOut: number
  /** Decibels. */
  gain: number
  /** Null keeps the speed of the original. */
  bpm: number | null
  semitones: number
}

/** So that a jump does not click. */
const JOIN_SECONDS = 0.005
/** Bar length for tracks without tempo. */
const NO_TEMPO_BAR = 1
/** What the engine can do. */
export const SLOWEST = 0.5
export const FASTEST = 1.5
export const MOST_SEMITONES = 12

export const newVersion = ({ id, seconds }: Track): Version => ({
  source: id, pieces: [{ from: 0, to: seconds }], fadeIn: 0, fadeOut: 0, gain: 0, bpm: null, semitones: 0,
})

export const tempoOf = ({ bpm }: Version, source: Track) => (bpm && source.bpm ? bpm / source.bpm : 1)
export const barOf = ({ bpm }: Track) => (bpm ? 240 / bpm : NO_TEMPO_BAR)

/** Seconds of the first bar line of the version, before any change of speed. */
export function firstBar({ pieces }: Version, source: Track) {
  if (!source.bpm || pieces.length === 0) return 0
  const bar = barOf(source)
  const phase = ((source.firstBeat ?? 0) - pieces[0].from) % bar
  const first = phase < 0 ? phase + bar : phase
  // A cut on a bar line may be a hair off it.
  return bar - first < 0.001 ? 0 : first + 0 // never minus zero
}

const rise = (way: number) => Math.sin((Math.max(0, Math.min(1, way)) * Math.PI) / 2)
/** Loudness at a moment, from 0 to 1. */
function fade({ fadeIn, fadeOut }: Version, at: number, length: number) {
  return (fadeIn > 0 ? rise(at / fadeIn) : 1) * (fadeOut > 0 ? rise((length - at) / fadeOut) : 1)
}

/** Interleaved stereo of the version at its original speed and volume. */
export function splice(samples: Float32Array, sampleRate: number, version: Version) {
  const frameOf = (seconds: number) => Math.min(samples.length / 2, Math.round(seconds * sampleRate))
  const pieces = version.pieces.map(({ from, to }) => ({ from: frameOf(from), to: frameOf(to) }))
  const frames = pieces.reduce((sum, { from, to }) => sum + to - from, 0)
  const result = new Float32Array(frames * 2)
  let at = 0
  pieces.forEach(({ from, to }, i) => {
    result.set(samples.subarray(from * 2, to * 2), at * 2)
    if (i > 0) {
      // What came before goes on for a moment under what comes now.
      const before = pieces[i - 1].to
      const join = Math.min(Math.round(JOIN_SECONDS * sampleRate), to - from)
      for (let n = 0; n < join * 2; n++) {
        const way = Math.floor(n / 2) / join
        const old = samples[before * 2 + n] ?? 0
        result[at * 2 + n] = result[at * 2 + n] * way + old * (1 - way)
      }
    }
    at += to - from
  })
  const length = frames / sampleRate
  const change = (from: number, to: number) => {
    for (let frame = Math.max(0, from); frame < Math.min(frames, to); frame++) {
      const level = fade(version, frame / sampleRate, length)
      result[frame * 2] *= level
      result[frame * 2 + 1] *= level
    }
  }
  const fadeIn = Math.ceil(version.fadeIn * sampleRate)
  change(0, fadeIn)
  change(Math.max(fadeIn, Math.floor(frames - version.fadeOut * sampleRate)), frames)
  return result
}

/** What the version looks like, from what the original does. */
export function spliceWave({ peaks, treble }: Waveform, version: Version): Waveform {
  const length = lengthOf(version.pieces)
  const points = Math.ceil(length * POINTS_PER_SECOND)
  const result = { peaks: new Float32Array(points), treble: new Float32Array(points) }
  const volume = 10 ** (version.gain / 20)
  let start = 0
  for (const { from, to } of version.pieces) {
    const end = start + to - from
    for (let i = Math.ceil(start * POINTS_PER_SECOND); i < Math.min(points, end * POINTS_PER_SECOND); i++) {
      const at = i / POINTS_PER_SECOND
      const old = Math.round((from + at - start) * POINTS_PER_SECOND)
      result.peaks[i] = Math.min(1, (peaks[old] ?? 0) * volume * fade(version, at, length))
      result.treble[i] = treble[old] ?? 0
    }
    start = end
  }
  return result
}

/** What is known about the version without listening to it. */
export function describe(version: Version, source: Track) {
  const tempo = tempoOf(version, source)
  return {
    seconds: lengthOf(version.pieces) / tempo,
    bpm: source.bpm && (version.bpm ?? source.bpm),
    firstBeat: source.bpm && firstBar(version, source) / tempo,
    key: source.key === null ? null : shiftKey(source.key, version.semitones),
    cues: source.cues?.map((cue) => {
      const place = cue && placeOf(version.pieces, cue.position)
      if (!cue || place === null) return null
      const { name, position, length } = cue
      // A loop that was cut in two is only a cue.
      const last = length && placeOf(version.pieces, position + length - 0.01)
      const isWhole = last && length && Math.abs(last - place - length + 0.01) < 0.001
      return { name, position: place / tempo, ...(isWhole ? { length: length / tempo } : {}) }
    }),
  }
}
