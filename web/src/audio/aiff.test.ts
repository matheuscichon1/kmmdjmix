import { expect, test } from 'vitest'
import { readAiff } from './aiff'

function aiff(kind: 'AIFF' | 'AIFC', bits: number, samples: number[], codec = '') {
  const width = bits / 8
  const comm = 18 + (codec ? 6 : 0)
  const view = new DataView(new ArrayBuffer(12 + 8 + comm + 16 + samples.length * width))
  const text = (at: number, value: string) =>
    [...value].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)))
  text(0, 'FORM'); view.setUint32(4, view.byteLength - 8); text(8, kind)
  text(12, 'COMM'); view.setUint32(16, comm)
  view.setUint16(20, 2); view.setUint32(22, samples.length / 2); view.setUint16(26, bits)
  // 44100 as an 80-bit float.
  view.setUint16(28, 0x400e); view.setUint32(30, 0xac440000)
  if (codec) text(38, codec)
  const at = 20 + comm
  text(at, 'SSND'); view.setUint32(at + 4, 8 + samples.length * width)
  samples.forEach((value, i) => {
    const where = at + 16 + i * width
    if (bits === 16) view.setInt16(where, value * 32768, codec === 'sowt')
    else if (bits === 24) { view.setInt16(where, value * 32768); view.setUint8(where + 2, 0) }
    else view.setFloat32(where, value)
  })
  return view.buffer
}

test.each([
  ['16 bits', aiff('AIFF', 16, [0.5, -0.5, 0.25, 0])],
  ['24 bits', aiff('AIFF', 24, [0.5, -0.5, 0.25, 0])],
  ['little-endian', aiff('AIFC', 16, [0.5, -0.5, 0.25, 0], 'sowt')],
  ['float', aiff('AIFC', 32, [0.5, -0.5, 0.25, 0], 'fl32')],
])('reads %s', (_, file) => {
  const sound = readAiff(file)!
  expect(sound.sampleRate).toBe(44100)
  expect([...sound.channels[0]]).toEqual([0.5, 0.25])
  expect([...sound.channels[1]]).toEqual([-0.5, 0])
})

test('refuses what it cannot read', () => {
  expect(readAiff(new ArrayBuffer(4))).toBeNull()
  expect(readAiff(aiff('AIFC', 16, [0, 0], 'ima4'))).toBeNull()
  expect(readAiff(aiff('AIFF', 16, [0.5, 0.5]).slice(0, 30))).toBeNull()
})
