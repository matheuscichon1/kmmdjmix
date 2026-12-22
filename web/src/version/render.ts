import { Core } from '../audio/core'
import { wavHeader } from '../audio/recording'
import { lengthOf } from './pieces'
import type { Version } from './version'

export type Order = {
  module: WebAssembly.Module
  samples: Float32Array
  sampleRate: number
  version: Version
  tempo: number
}

const BLOCK = 128
/** Leaves the engine's limiter nothing to do. */
const HEADROOM = 0.5
/** -1 dB. Raising the volume never goes beyond it. */
const HIGHEST = 10 ** (-1 / 20)
const TOP = 2 ** 23 - 1
const FRAMES_PER_BLOB = 480_000

/** Changes speed and key. */
export function stretch(
  samples: Float32Array,
  { module, sampleRate, version, tempo }: Omit<Order, 'samples'>,
  onProgress: (done: number) => void,
) {
  const core = new Core(module, sampleRate)
  core.beginTrack('A', samples.length / 2)
  const piece = sampleRate
  for (let at = 0; at < samples.length; at += piece) core.pushSamples('A', samples.subarray(at, at + piece))
  core.finishTrack('A')
  core.command({ type: 'semitones', deck: 'A', value: version.semitones })
  const seconds = lengthOf(version.pieces)
  core.conduct({
    deck: 'A', id: 0, gain: HEADROOM, entry: 0, exit: seconds, mixSeconds: 0, barSeconds: 0,
    tempo, glideFrom: 0, glideTo: 0, finalTempo: tempo, mix: 'end',
  })
  core.startSet(0)
  const result = new Float32Array(Math.round((seconds / tempo) * sampleRate) * 2)
  let at = 0
  let told = 0
  while (at < result.length) {
    const block = core.render(BLOCK)
    const { phase } = core.setState()
    if (phase === 'starting') continue // nothing sounds yet
    if (phase === 'finished') break
    result.set(block.subarray(0, result.length - at), at)
    at += block.length
    if (at - told < sampleRate * 10) continue
    told = at
    onProgress(at / result.length)
  }
  for (let i = 0; i < at && i < result.length; i++) result[i] /= HEADROOM
  return result
}

/** 24-bit file. A raise in volume stops before it distorts. */
export function toWav(samples: Float32Array, sampleRate: number, gain: number) {
  let volume = 10 ** (gain / 20)
  if (gain > 0) {
    let peak = 0
    for (const sample of samples) peak = Math.max(peak, Math.abs(sample))
    volume = Math.min(volume, Math.max(1, HIGHEST / peak))
  }
  const blobs: BlobPart[] = [wavHeader(samples.length * 3, sampleRate, 24)]
  for (let from = 0; from < samples.length; from += FRAMES_PER_BLOB * 2) {
    const part = samples.subarray(from, from + FRAMES_PER_BLOB * 2)
    const bytes = new Uint8Array(part.length * 3)
    part.forEach((sample, i) => {
      const value = Math.round(Math.max(-1, Math.min(1, sample * volume)) * TOP)
      bytes[i * 3] = value & 255
      bytes[i * 3 + 1] = (value >> 8) & 255
      bytes[i * 3 + 2] = (value >> 16) & 255
    })
    blobs.push(bytes)
  }
  return new Blob(blobs, { type: 'audio/wav' })
}
