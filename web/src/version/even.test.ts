import { expect, test } from 'vitest'
import type { Track } from '../library/types'
import { evenBpm, evenTrack, playEvenly, tempoRange } from './even'

const RATE = 48_000
/** Beats that go from 126 to 129 BPM. The first is at 0.4 s. */
const beats = Array.from({ length: 60 }, () => 0)
beats.forEach((_, i) => (beats[i] = i === 0 ? 0.4 : beats[i - 1] + 60 / (126 + (3 * i) / 60)))
const seconds = beats.at(-1)! + 0.3
const track = { id: 'a', seconds, bpm: 127.3, firstBeat: 0.2, steady: false, key: 0 } as Track

test('the new tempo is the average, to the nearest half', () => {
  expect(evenBpm(beats)).toBe(127.5)
  expect(tempoRange(beats)).toEqual([expect.closeTo(126.3, 0), expect.closeTo(128.7, 0)])
})

test('every beat of the sound lands on an even grid', () => {
  const samples = new Float32Array(Math.round(seconds * RATE) * 2)
  for (const at of beats)
    for (let n = 0; n < 480; n++) {
      const i = Math.round(at * RATE) + n
      samples[i * 2] = samples[i * 2 + 1] = 0.8 * Math.exp(-n / 60) * Math.cos((n * Math.PI) / 24)
    }
  const even = { beats, bpm: 127.5 }
  const sound = playEvenly(samples, RATE, even)
  const about = evenTrack(track, even)
  expect(sound.length / 2 / RATE).toBeCloseTo(about.seconds, 3)
  expect(about).toMatchObject({ bpm: 127.5, steady: true })
  beats.forEach((_, k) => {
    const due = Math.round((about.firstBeat! + (k * 60) / 127.5) * RATE)
    let loudest = due - 200
    for (let i = due - 200; i < due + 200; i++) if (sound[i * 2] > sound[loudest * 2]) loudest = i
    expect(Math.abs(loudest - due)).toBeLessThanOrEqual(1)
  })
})

test('the sound itself does not change', () => {
  const tone = (hz: number, i: number) => 0.5 * Math.sin((2 * Math.PI * hz * i) / RATE)
  const samples = new Float32Array(RATE * 8)
  for (let i = 0; i < samples.length / 2; i++) samples[i * 2] = tone(9000, i)
  // One per cent faster all along.
  const sound = playEvenly(samples, RATE, { beats: [0, 1, 2, 3, 4], bpm: 60.6 })
  let worst = 0
  for (let i = 1000; i < sound.length / 2 - 1000; i++) worst = Math.max(worst, Math.abs(sound[i * 2] - tone(9090, i)))
  expect(worst).toBeLessThan(0.0005)
})

test('cues move with the music', () => {
  const cues = [{ name: 'Drop', position: beats[32] }, null, { name: 'Loop', position: beats[8], length: beats[16] - beats[8] }]
  const about = evenTrack({ ...track, cues }, { beats, bpm: 127.5 })
  const at = (k: number) => about.firstBeat! + (k * 60) / 127.5
  expect(about.cues![0]!.position).toBeCloseTo(at(32), 6)
  expect(about.cues![1]).toBeNull()
  expect(about.cues![2]!.length).toBeCloseTo((8 * 60) / 127.5, 6)
})
