import { expect, test } from 'vitest'
import type { Track } from '../library/types'
import { cut, jumps, keep, lengthOf, placeOf, repeat } from './pieces'
import { describe, firstBar, newVersion, splice } from './version'

const track = {
  id: 'a', seconds: 100, bpm: 120, firstBeat: 0.5, key: 21, cues: [{ name: 'Drop', position: 40.5 }, null],
} as Track
const whole = [{ from: 0, to: 100 }]

test('cuts, repeats and keeps parts', () => {
  expect(cut(whole, 10, 30)).toEqual([{ from: 0, to: 10 }, { from: 30, to: 100 }])
  expect(cut(whole, 0, 30)).toEqual([{ from: 30, to: 100 }])
  expect(repeat(whole, 10, 30)).toEqual([{ from: 0, to: 30 }, { from: 10, to: 100 }])
  expect(keep(whole, 10, 30)).toEqual([{ from: 10, to: 30 }])
  expect(cut(whole, 0, 100)).toEqual([])
})

test('changes a version that was changed before', () => {
  const twice = repeat(whole, 10, 30)
  // The second time through 10 to 30 is at 30 to 50.
  expect(cut(twice, 30, 50)).toEqual(whole)
  expect(keep(twice, 20, 40)).toEqual([{ from: 20, to: 30 }, { from: 10, to: 20 }])
  expect(lengthOf(twice)).toBe(120)
  expect(jumps(twice)).toEqual([30])
  expect(placeOf(twice, 35)).toBe(55)
  expect(placeOf(cut(whole, 10, 30), 20)).toBeNull()
})

test('knows bars, cues, key and length of the version', () => {
  const version = { ...newVersion(track), pieces: cut(whole, 0.5, 32.5), bpm: 126, semitones: 2 }
  const made = describe(version, track)
  expect(made.seconds).toBeCloseTo(68 / 1.05)
  expect(made.firstBeat).toBeCloseTo(0.5 / 1.05)
  expect(made.bpm).toBe(126)
  expect(made.key).not.toBe(21)
  expect(made.cues![0]!.position).toBeCloseTo(8.5 / 1.05)
  expect(made.cues![1]).toBeNull()
  expect(firstBar({ ...version, pieces: [{ from: 32.5, to: 100 }] }, track)).toBe(0)
})

test('keeps loops that were not cut', () => {
  const looped = { ...track, cues: [{ name: 'Volta', position: 40.5, length: 8 }] }
  const loopIn = (pieces: { from: number; to: number }[]) =>
    describe({ ...newVersion(looped), pieces, bpm: 60 }, looped).cues![0]
  expect(loopIn(cut(whole, 0, 10.5))).toEqual({ name: 'Volta', position: 60, length: 16 })
  expect(loopIn(cut(whole, 44.5, 46.5))).toEqual({ name: 'Volta', position: 81 })
})

test('joins without a click, and fades', () => {
  const rate = 1000
  // Goes up by one per frame, so every sample says where it came from.
  const samples = Float32Array.from({ length: 200 }, (_, i) => Math.floor(i / 2) + 1)
  const base = { ...newVersion({ ...track, seconds: 0.1 }) }
  const joined = splice(samples, rate, { ...base, pieces: [{ from: 0, to: 0.02 }, { from: 0.05, to: 0.1 }] })
  expect(joined.length).toBe(140)
  expect(joined[38]).toBe(20)
  expect(joined[40]).toBe(21) // still the old part
  expect(joined[50]).toBe(56) // five frames later, only the new one
  const faded = splice(samples.fill(1), rate, { ...base, fadeIn: 0.05, fadeOut: 0.02 })
  expect(faded[0]).toBe(0)
  expect(faded[50]).toBeCloseTo(Math.SQRT1_2)
  expect(faded[120]).toBe(1)
  expect(faded[199]).toBeLessThan(0.1)
  // Fades longer than the version still end in silence.
  const both = splice(samples.fill(1), rate, { ...base, fadeIn: 0.1, fadeOut: 0.1 })
  expect(both[199]).toBeLessThan(0.05)
})
