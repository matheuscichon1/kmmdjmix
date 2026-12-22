/// <reference lib="webworker" />
import { stretch, toWav } from './render'
import type { Order } from './render'
import { splice } from './version'

export type Answer = { type: 'progress'; done: number } | { type: 'made'; file: Blob }

self.onmessage = ({ data }: MessageEvent<Order>) => {
  const { samples, sampleRate, version, tempo } = data
  const answer = (message: Answer) => self.postMessage(message)
  const spliced = splice(samples, sampleRate, version)
  const isSame = tempo === 1 && version.semitones === 0
  const sound = isSame ? spliced : stretch(spliced, data, (done) => answer({ type: 'progress', done }))
  answer({ type: 'made', file: toWav(sound, sampleRate, version.gain) })
}
