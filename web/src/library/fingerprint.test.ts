import { expect, test } from 'vitest'
import { fingerprint } from './fingerprint'

/** Starts with 0xff, as every MP3 frame does. */
const sound = (seed: number, length = 3_000_000) =>
  Uint8Array.from({ length }, (_, i) => (255 + i * 31 + (i >> 8) * seed) & 255)
const tag = (size: number) =>
  Uint8Array.from([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, size >> 7, size & 127, ...Array(size).fill(7)])
const wav = (list: number, data: Uint8Array<ArrayBuffer>) => {
  const head = new Uint8Array(12 + 8 + list + 8)
  const view = new DataView(head.buffer)
  const text = (at: number, s: string) => [...s].forEach((c, i) => (head[at + i] = c.charCodeAt(0)))
  text(0, 'RIFF'); text(8, 'WAVE'); text(12, 'LIST'); view.setUint32(16, list, true)
  text(20 + list, 'data'); view.setUint32(24 + list, data.length, true)
  return new Blob([head, data])
}

test('the same sound keeps its identity when tags change', async () => {
  const music = sound(1)
  const plain = await fingerprint(new Blob([music]))
  expect(await fingerprint(new Blob([tag(300), music]))).toBe(plain)
  expect(await fingerprint(new Blob([tag(90), music]))).toBe(plain)
  expect(await fingerprint(wav(10, music))).toBe(await fingerprint(wav(44, music)))
})

test('tags at the end do not matter either', async () => {
  const music = sound(1)
  const text = (value: string, size: number) =>
    Uint8Array.from({ length: size }, (_, i) => value.charCodeAt(i) || 0)
  const id3v1 = text('TAG', 128)
  const ape = text('', 100 + 32)
  ape.set(text('APETAGEX', 8), 100)
  new DataView(ape.buffer).setUint32(100 + 12, 132, true)
  const plain = await fingerprint(new Blob([music]))
  expect(await fingerprint(new Blob([music, id3v1]))).toBe(plain)
  expect(await fingerprint(new Blob([music, ape, id3v1]))).toBe(plain)
})

test('a longer version of the same start is another track', async () => {
  const music = sound(1, 12_000_000)
  const longer = new Blob([music, sound(5, 400_000)])
  expect(await fingerprint(longer)).not.toBe(await fingerprint(new Blob([music])))
})

test('different sounds differ, even with the same start', async () => {
  const one = sound(1)
  const two = one.slice()
  two.set(sound(9, 200_000), 1_000_000)
  expect(await fingerprint(new Blob([one]))).not.toBe(await fingerprint(new Blob([two])))
  expect(await fingerprint(new Blob([]))).not.toBe(await fingerprint(new Blob([one])))
})
