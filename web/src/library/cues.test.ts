import { expect, test } from 'vitest'
import { POINTS_PER_SECOND } from '../audio/waveform'
import { atNearestBeat, putCue, SLOTS, suggestCues } from './cues'

const BAR = 2 // seconds, at 120 BPM
const grid = { bpm: 120, firstBeat: 0.5 }

/** One letter for four bars: K has kick, b has none, _ is silent. */
function wave(plan: string) {
  const points = Math.round((plan.length * 4 * BAR + grid.firstBeat) * POINTS_PER_SECOND)
  const peaks = new Float32Array(points)
  const treble = new Float32Array(points)
  for (let i = 0; i < points; i++) {
    const part = plan[Math.floor((i / POINTS_PER_SECOND - grid.firstBeat) / (4 * BAR))] ?? '_'
    peaks[i] = part === 'K' ? 0.9 : part === 'b' ? 0.5 : 0
    treble[i] = part === 'K' ? 0.3 : 0.95
  }
  return { peaks, treble }
}
const names = (plan: string) =>
  suggestCues(wave(plan), grid).map((cue) => [cue.name, (cue.position - 0.5) / (4 * BAR)])

test('finds the parts of a track', () => {
  expect(names('bKKbbKKKb')).toEqual([
    ['Intro', 0], ['Drop', 1], ['Quebra', 3], ['Drop', 5], ['Final', 8],
  ])
})

test('starts at the first sound', () => {
  expect(names('_KKbKK')[0]).toEqual(['Intro', 1])
})

test('a track without breaks only gets a start and an end', () => {
  expect(names('KKKKKKKK')).toEqual([['Intro', 0], ['Final', 4]])
})

test('silence and very short tracks get none or just the start', () => {
  expect(names('____')).toEqual([])
  expect(names('K')).toEqual([['Intro', 0]])
})

test('never more than there are slots, and the end always fits', () => {
  const cues = suggestCues(wave('bKbKbKbKbKbKb'), grid)
  expect(cues).toHaveLength(SLOTS)
  expect(cues.at(-1)!.name).toBe('Final')
})

test('cues go to the nearest beat when there is a grid', () => {
  expect(atNearestBeat(10.2, grid)).toBe(10)
  expect(atNearestBeat(0.1, grid)).toBe(0)
  expect(atNearestBeat(10.2, null)).toBe(10.2)
})

test('a slot can be filled and emptied without moving the others', () => {
  const cue = (name: string) => ({ name, position: 1 })
  const cues = putCue([cue('a')], 3, cue('b'))
  expect(cues.map((c) => c?.name)).toEqual(['a', undefined, undefined, 'b'])
  expect(putCue(cues, 0, null)[0]).toBeNull()
})
