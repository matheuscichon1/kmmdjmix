import { expect, test, vi } from 'vitest'
import { Recording, tracklist } from './recording'

test('makes a WAV file that holds what was recorded', async () => {
  const recording = new Recording()
  recording.push(new Float32Array([0, 0.5, -1, 1]))
  recording.push(new Float32Array([2, -2]))
  expect(recording.seconds).toBe(3 / 48_000)
  const view = new DataView(await recording.toWav().arrayBuffer())
  const text = (at: number) => String.fromCharCode(...new Uint8Array(view.buffer, at, 4))
  expect([text(0), text(8), text(36)]).toEqual(['RIFF', 'WAVE', 'data'])
  expect(view.getUint32(4, true)).toBe(view.byteLength - 8)
  expect(view.getUint32(24, true)).toBe(48_000)
  expect(view.getUint32(40, true)).toBe(12)
  const samples = [0, 1, 2, 3, 4, 5].map((i) => view.getInt16(44 + i * 2, true))
  expect(samples).toEqual([0, 16384, -32767, 32767, 32767, -32767])
})

test('keeps everything over many pieces', async () => {
  const recording = new Recording()
  for (let i = 0; i < 100; i++) recording.push(new Float32Array(1000).fill(i / 100))
  const view = new DataView(await recording.toWav().arrayBuffer())
  expect(view.byteLength).toBe(44 + 200_000)
  expect(view.getInt16(44 + 99_999 * 2, true)).toBe(Math.round(0.99 * 32767))
})

test('writes the tracklist in order', () => {
  expect(
    tracklist([
      { seconds: 3725, title: 'Maré', artist: '' },
      { seconds: 0, title: 'Noite Alta', artist: 'Lia' },
    ]),
  ).toBe('00:00:00 Noite Alta – Lia\n01:02:05 Maré\n')
})

test('lets go of a piece once it is kept elsewhere, and holds on to one that is not', async () => {
  const elsewhere = new Blob([new Uint8Array(20).fill(7)])
  const keep = vi.fn<(blob: Blob) => Promise<Blob>>()
    .mockResolvedValueOnce(elsewhere)
    .mockRejectedValueOnce(new Error('disk full'))
  const recording = new Recording([], keep)
  for (let i = 0; i < 20; i++) recording.push(new Float32Array([1]))
  await Promise.resolve()
  const wav = new Uint8Array(await recording.toWav().arrayBuffer())
  expect([...wav.slice(44, 64)]).toEqual(Array(20).fill(7))
  expect([...wav.slice(64, 66)]).toEqual([0xff, 0x7f])
  expect(wav.length).toBe(44 + 40)
})
