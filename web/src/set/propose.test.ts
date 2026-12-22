import { expect, test } from 'vitest'
import type { Track } from '../library/types'
import { planB, proposeSet } from './propose'

const track = (id: string, change: Partial<Track> = {}) =>
  ({
    id, title: id, artist: '', seconds: 300, status: 'ready', bpm: 124, firstBeat: 0, steady: true,
    key: 21, energy: 3, tags: [], ...change,
  }) as Track

const many = Array.from({ length: 60 }, (_, i) =>
  track(`t${i}`, { bpm: 118 + (i % 13), key: [21, 16, 14, 9][i % 4], energy: 1 + (i % 5) }),
)

test('fills the time asked for, rising in tempo, with no repeats', () => {
  const { ids, seconds } = proposeSet(many, { minutes: 60, from: 122, to: 128 })
  expect(Math.abs(seconds - 3600)).toBeLessThan(200)
  expect(new Set(ids).size).toBe(ids.length)
  const bpms = ids.map((id) => many.find((t) => t.id === id)!.bpm!)
  expect(bpms[0]).toBeLessThan(124)
  expect(bpms.at(-1)).toBeGreaterThan(126)
  expect(Math.min(...bpms)).toBeGreaterThan(118)
})

test('can begin with a chosen track', () => {
  expect(proposeSet(many, { minutes: 30, from: 122, to: 124, first: 't9' }).ids[0]).toBe('t9')
})

test('offers what it can when there is too little music', () => {
  const { ids, seconds } = proposeSet([track('a'), track('b')], { minutes: 60, from: 122, to: 126 })
  expect(ids).toHaveLength(2)
  expect(seconds).toBeLessThan(700)
  expect(proposeSet([], { minutes: 60, from: 122, to: 126 }).ids).toEqual([])
})

test('is quick with a large library', () => {
  const large = Array.from({ length: 5000 }, (_, i) => ({ ...many[i % 60], id: `x${i}` }))
  const start = performance.now()
  proposeSet(large, { minutes: 120, from: 118, to: 130 })
  expect(performance.now() - start).toBeLessThan(3000)
})

test('plan B fits both neighbours and is not in the set', () => {
  const options = planB(
    { id: 'p', bpm: 124, key: 21, energy: 3 },
    { id: 'n', bpm: 124, key: 21, energy: 3 },
    [track('p'), track('n'), track('used'), track('fits'), track('clash', { key: 3 }), track('fast', { bpm: 150 })],
    new Set(['p', 'n', 'used']),
  )
  expect(options.map(({ track }) => track.id)).toEqual(['fits'])
  expect(options[0].reason).toMatch(/Mesmo tom/)
})
