/// <reference lib="webworker" />
import type { Reading } from './analyser'

type Exports = {
  memory: WebAssembly.Memory
  job_new(len: number): number
  job_samples(job: number): number
  job_run(job: number, sampleRate: number): number
  job_free(job: number): void
}

/** A track's memory never returns to the browser, so a big one costs the module. */
const MOST_MEMORY = 600e6
/** Enough for most tracks. Asking for it bit by bit makes a playing deck stutter. */
const RESERVED_PAGES = 4800 // of 64 KiB, about 300 MB
let wasm: Promise<Exports> | undefined

async function start(url: string) {
  const { instance } = await WebAssembly.instantiateStreaming(fetch(url))
  const exports = instance.exports as Exports
  exports.memory.grow(RESERVED_PAGES)
  return exports
}

export type Request = { wasmUrl: string; samples: Float32Array; sampleRate: number }

self.onmessage = ({ data }: MessageEvent<Request>) => {
  read(data).catch((error) => {
    // Only what is thrown outside a promise reaches the page's error handler.
    setTimeout(() => {
      throw error
    })
  })
}

async function read({ wasmUrl, samples, sampleRate }: Request) {
  const exports = await (wasm ??= start(wasmUrl))
  const { memory, job_new, job_samples, job_run, job_free } = exports
  const job = job_new(samples.length)
  new Float32Array(memory.buffer, job_samples(job), samples.length).set(samples)
  const at = job_run(job, sampleRate)
  const known = (value: number) => (Number.isNaN(value) ? null : value)
  const [bpm, firstBeat, steady, key, keyConfidence, lufs, peak] = new Float64Array(memory.buffer, at, 7)
  job_free(job)
  if (memory.buffer.byteLength > MOST_MEMORY) wasm = undefined
  self.postMessage({
    bpm: known(bpm),
    firstBeat,
    steady: steady === 1,
    key: known(key),
    keyConfidence,
    lufs: known(lufs),
    peak,
  } satisfies Reading)
}
