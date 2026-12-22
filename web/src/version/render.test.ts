import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import type { Track } from '../library/types'
import { repeat } from './pieces'
import { stretch, toWav } from './render'
import { describe, newVersion, splice } from './version'

const RATE = 48_000
// Made by `npm run build:wasm`.
const module = new WebAssembly.Module(readFileSync('public/engine.wasm'))

/** Clicks on every beat, at 120 BPM from 0.25 s. */
function clicking(seconds: number) {
  const samples = new Float32Array(seconds * RATE * 2)
  for (let i = 0; i < samples.length; i++) {
    const t = Math.floor(i / 2) / RATE - 0.25
    const since = ((t % 0.5) + 0.5) % 0.5
    samples[i] = Math.exp(-since * 200) * Math.sin(since * 2 * Math.PI * 440)
  }
  return samples
}

function clicks(samples: Float32Array) {
  const times: number[] = []
  for (let i = 0; i < samples.length; i += 2)
    if (Math.abs(samples[i]) > 0.3 && i / 2 / RATE - (times.at(-1) ?? -1) > 0.2) times.push(i / 2 / RATE)
  return times
}

test('a version at another speed keeps every beat in place', () => {
  const track = { id: 'a', seconds: 12, bpm: 120, firstBeat: 0.25, key: 0 } as Track
  const version = { ...newVersion(track), pieces: repeat([{ from: 0, to: 12 }], 2.25, 6.25), bpm: 126 }
  const about = describe(version, track)
  const sound = stretch(splice(clicking(12), RATE, version), { module, sampleRate: RATE, version, tempo: 1.05 }, () => {})
  expect(sound.length / 2 / RATE).toBeCloseTo(about.seconds, 3)
  const times = clicks(sound)
  expect(times).toHaveLength(32)
  times.forEach((time, i) => expect(Math.abs(time - about.firstBeat! - (i * 60) / 126)).toBeLessThan(0.012))
}, 30_000)

test('changing the speed of a loud track never distorts', () => {
  // Mastered as loud as it goes: the peaks of its waves are cut flat.
  const loud = new Float32Array(6 * RATE * 2)
  for (let i = 0; i < loud.length; i++) {
    const t = Math.floor(i / 2) / RATE
    const wave = [55, 220, 331, 1270, 3400].reduce((sum, hz, n) => sum + Math.sin(2 * Math.PI * hz * t + n), 0)
    loud[i] = Math.max(-0.95, Math.min(0.95, wave * 0.6))
  }
  const version = newVersion({ id: 'a', seconds: 6 } as Track)
  const sound = stretch(loud, { module, sampleRate: RATE, version, tempo: 1.08 }, () => {})
  expect(sound.reduce((peak, sample) => Math.max(peak, Math.abs(sample)), 0)).toBeLessThanOrEqual(1)
}, 30_000)

test('raising the volume stops before it distorts', async () => {
  const peakOf = async (samples: Float32Array, gain: number) => {
    const view = new DataView(await toWav(samples, RATE, gain).arrayBuffer())
    let peak = 0
    for (let at = 44; at < view.byteLength; at += 3) peak = Math.max(peak, Math.abs(view.getInt16(at + 1, true)))
    return peak / 32768
  }
  const loud = new Float32Array(2000).fill(0.7)
  expect(await peakOf(loud, 12)).toBeCloseTo(0.891, 2)
  expect(await peakOf(loud, -6)).toBeCloseTo(0.351, 2)
  // Already louder than the limit: left as it is.
  expect(await peakOf(new Float32Array(2000).fill(0.98), 3)).toBeCloseTo(0.98, 2)
  expect(await peakOf(new Float32Array(2000), 12)).toBe(0)
})
