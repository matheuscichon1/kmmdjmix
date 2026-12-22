/// <reference lib="webworker" />
import { Core } from '../audio/core'
import type { DeckId, Part, SetState } from '../audio/protocol'

export type Job =
  | { type: 'open'; module: WebAssembly.Module; sampleRate: number; bits: 16 | 24 }
  | { type: 'load'; deck: DeckId; samples: Float32Array }
  | { type: 'conduct'; part: Part }
  /** Seconds of the first track. */
  | { type: 'start'; position: number }
  | { type: 'render' }
export type Rendered = SetState & { sound: Uint8Array<ArrayBuffer>; seconds: number }

/** The same block as in the preview, so that both sound the same. */
const BLOCK = 128
/** About a second. Then the page can stop the work or show how far it is. */
const BLOCKS_PER_JOB = 375
/** The most the engine takes at once. */
const PIECE = 48_000

let core: Core
let rate = 48_000
let bits: 16 | 24 = 16

self.onmessage = ({ data }: MessageEvent<Job>) => {
  switch (data.type) {
    case 'open':
      rate = data.sampleRate
      bits = data.bits
      core = new Core(data.module, rate)
      break
    case 'load':
      core.beginTrack(data.deck, data.samples.length / 2)
      for (let at = 0; at < data.samples.length; at += PIECE)
        core.pushSamples(data.deck, data.samples.subarray(at, at + PIECE))
      core.finishTrack(data.deck)
      break
    case 'conduct':
      core.conduct(data.part)
      break
    case 'start':
      core.startSet(data.position)
      break
    case 'render': {
      const result = render()
      return self.postMessage(result, [result.sound.buffer])
    }
  }
  self.postMessage(null)
}

/** Stops early when a deck becomes free, so the next track arrives exactly on time. */
function render(): Rendered {
  const bytes = bits / 8
  const sound = new Uint8Array(BLOCKS_PER_JOB * BLOCK * 2 * bytes)
  const view = new DataView(sound.buffer)
  const top = 2 ** (bits - 1) - 1
  const { part } = core.setState()
  let at = 0
  let state = core.setState()
  while (at < sound.length && state.part === part && state.phase !== 'finished') {
    const samples = core.render(BLOCK)
    state = core.setState()
    if (state.phase === 'starting') continue // nothing sounds yet
    for (const sample of samples) {
      const value = Math.round(Math.max(-1, Math.min(1, sample)) * top)
      if (bits === 16) view.setInt16(at, value, true)
      else {
        view.setUint8(at, value & 255)
        view.setInt16(at + 1, value >> 8, true)
      }
      at += bytes
    }
  }
  return { ...state, sound: sound.slice(0, at), seconds: at / bytes / 2 / rate }
}
