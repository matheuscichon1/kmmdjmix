import { expect, test } from 'vitest'
import { toInterleavedStereo } from './decode'

function buffer(...channels: number[][]): AudioBuffer {
  return {
    numberOfChannels: channels.length,
    length: channels[0].length,
    getChannelData: (i: number) => Float32Array.from(channels[i]),
  } as unknown as AudioBuffer
}

test('mono becomes identical left and right', () => {
  expect([...toInterleavedStereo(buffer([1, 2]))]).toEqual([1, 1, 2, 2])
})

test('stereo is interleaved', () => {
  expect([...toInterleavedStereo(buffer([1, 2], [3, 4]))]).toEqual([1, 3, 2, 4])
})
