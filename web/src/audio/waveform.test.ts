import { expect, test } from 'vitest'
import { POINTS_PER_SECOND, WaveformBuilder } from './waveform'

const stereo = (seconds: number, at: (t: number) => number) => {
  const samples = new Float32Array(seconds * 48_000 * 2)
  for (let i = 0; i < samples.length; i++) samples[i] = at(Math.floor(i / 2) / 48_000)
  return samples
}
const sine = (hz: number, level: number) => (t: number) => level * Math.sin(2 * Math.PI * hz * t)

test('follows the loudness over time', () => {
  const builder = new WaveformBuilder(2 * 48_000)
  builder.push(stereo(1, sine(1000, 1)))
  builder.push(stereo(1, sine(1000, 0.5)))
  const { peaks } = builder.waveform
  expect(peaks.length).toBe(2 * POINTS_PER_SECOND)
  expect(peaks[50]).toBeCloseTo(1, 1)
  expect(peaks[POINTS_PER_SECOND + 50]).toBeCloseTo(0.5, 1)
})

test('tells bass from treble', () => {
  const builder = new WaveformBuilder(2 * 48_000)
  builder.push(stereo(1, sine(60, 1)))
  builder.push(stereo(1, sine(8000, 1)))
  const { treble } = builder.waveform
  expect(treble[50]).toBeLessThan(0.4)
  expect(treble[POINTS_PER_SECOND + 50]).toBeGreaterThan(0.9)
})

test('keeps the last, shorter stretch of a track', () => {
  const builder = new WaveformBuilder(330)
  builder.push(new Float32Array(660).fill(0.25))
  expect([...builder.waveform.peaks]).toEqual([0.25, 0.25])
})
