import { expect, test } from 'vitest'
import type { Track } from '../library/types'
import { makePlan, positionAt, slotAt, timeAt } from './plan'
import { newItem } from './types'
import type { DjSet, SetItem } from './types'

const track = (id: string, change: Partial<Track> = {}) =>
  ({
    id, title: id, artist: '', seconds: 300, status: 'ready', bpm: 120, firstBeat: 0.5, steady: true,
    key: 21, lufs: -14, peak: -1, energy: 3, tags: [], ...change,
  }) as Track
const plan = (tracks: Track[], items: Partial<SetItem>[] = [], set: Partial<DjSet> = {}) =>
  makePlan(
    {
      id: 's', name: '', createdAt: 0, glide: true,
      items: tracks.map(({ id }, i) => ({ ...newItem(id), ...items[i] })),
      ...set,
    },
    new Map(tracks.map((t) => [t.id, t])),
    true,
  )

test('fades over 16 bars at the ends, on bar lines', () => {
  const { slots, total } = plan([track('a'), track('b')])
  const [a, b] = slots
  // Bars last 2 s from 0.5 s, so the last bar line is at 298.5.
  expect(a.part).toMatchObject({ entry: 0.5, exit: 266.5, mixSeconds: 32, mix: 'fade', tempo: 1 })
  expect([a.start, a.mixStart, a.mixEnd]).toEqual([0, 266, 298])
  expect(b.start).toBe(266)
  expect(b.part).toMatchObject({ mix: 'end', exit: 300 })
  expect(total).toBeCloseTo(266 + 299.5)
})

test('the next track follows the tempo and then glides to its own', () => {
  const [a, b] = plan([track('a'), track('b', { bpm: 125, firstBeat: 0 })]).slots
  expect(b.part.tempo).toBeCloseTo(0.96)
  expect(b.part.finalTempo).toBe(1)
  expect(b.part.glideFrom).toBeCloseTo(32 * 0.96)
  expect(b.part.glideTo - b.part.glideFrom).toBeCloseTo(16 * 1.92)
  expect(b.bpm).toBe(125)
  // Slower on average than its own tempo, so it lasts longer.
  expect(b.end - b.start).toBeGreaterThan(300)
  expect(a.mixEnd - a.mixStart).toBe(32)
})

test('without the glide the tempo stays', () => {
  const [, b] = plan([track('a'), track('b', { bpm: 125 })], [], { glide: false }).slots
  expect(b.part.finalTempo).toBeCloseTo(0.96)
  expect(b.bpm).toBeCloseTo(120)
})

test('half and double tempos share the pulse', () => {
  const [, b] = plan([track('a', { bpm: 87 }), track('b', { bpm: 174 })]).slots
  expect(b.part.tempo).toBe(1)
})

test('an item can have its own points and tempo', () => {
  const [a, b] = plan(
    [track('a'), track('b')],
    [{ entry: 20.9, exit: 101.4, mix: { kind: 'bass', bars: 8 } }, { bpm: 126 }],
  ).slots
  expect(a.part).toMatchObject({ entry: 20.5, exit: 100.5, mixSeconds: 16, mix: 'bass' })
  expect(b.part.finalTempo).toBeCloseTo(1.05)
})

test('shortens a mix that does not fit and says so', () => {
  const [a, , c] = plan([track('a'), track('b', { seconds: 40 }), track('c')]).slots
  expect(a.bars).toBeLessThan(16)
  expect(a.warnings.join()).toMatch(/encurtada/)
  expect(c.start).toBeGreaterThan(a.mixEnd - 0.001)
})

test('times never go backwards, even with tiny tracks', () => {
  const tiny = Array.from({ length: 6 }, (_, i) => track(`t${i}`, { seconds: 1 + i, bpm: 100 + i }))
  const { slots } = plan(tiny)
  slots.forEach((slot, i) => {
    expect(slot.mixStart).toBeGreaterThanOrEqual(slot.start)
    expect(slot.part.exit + slot.part.mixSeconds).toBeLessThanOrEqual(slot.track.seconds + 1e-6)
    if (i > 0) expect(slot.mixStart).toBeGreaterThanOrEqual(slots[i - 1].mixEnd - 1e-6)
  })
})

test('a track without BPM plays as it is', () => {
  const [a, b, c] = plan([track('a'), track('b', { bpm: null, firstBeat: null }), track('c', { bpm: 128 })]).slots
  expect(b.part).toMatchObject({ tempo: 1, finalTempo: 1, barSeconds: 0, entry: 0 })
  expect(a.warnings.join()).toMatch(/BPM/)
  expect(c.part.tempo).toBe(1)
})

test('warns about distant tempos and keys, never blocks', () => {
  const [a] = plan([track('a'), track('b', { bpm: 131, key: 3 })]).slots
  expect(a.warnings).toHaveLength(2)
  expect(plan([track('a'), track('b')]).slots[0].warnings).toEqual([])
})

test('leaves out what is no longer in the library', () => {
  const set: DjSet = { id: 's', name: '', createdAt: 0, glide: true, items: [newItem('gone'), newItem('a')] }
  expect(makePlan(set, new Map([['a', track('a')]]), true).slots).toHaveLength(1)
})

test('time and position agree both ways', () => {
  const { slots } = plan([track('a'), track('b', { bpm: 126 }), track('c')])
  for (const slot of slots)
    for (let time = slot.start; time < slot.end; time += 7.3)
      expect(timeAt(slot, positionAt(slot, time))).toBeCloseTo(time, 6)
})

test('finds who leads at any time', () => {
  const all = plan([track('a'), track('b')])
  expect(slotAt(all, 0)).toBe(0)
  expect(slotAt(all, 280)).toBe(0) // still leaving
  expect(slotAt(all, 299)).toBe(1)
  expect(slotAt(all, 1e6)).toBe(1)
})
