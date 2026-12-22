/// <reference lib="webworker" />
import { evenBpm, playEvenly } from './even'
import type { Even } from './even'

export type EvenOrder = {
  wasmUrl: string
  samples: Float32Array
  sampleRate: number
  bpm: number
  /** Known when the version is made again. */
  even: Even | undefined
}
/** Null when there is no clear beat. */
export type EvenAnswer = { even: Even; samples: Float32Array } | null

type Exports = {
  memory: WebAssembly.Memory
  job_new(len: number): number
  job_samples(job: number): number
  job_follow(job: number, sampleRate: number, bpm: number): number
  job_beats(job: number): number
}

async function follow({ wasmUrl, samples, sampleRate, bpm }: EvenOrder): Promise<Even | null> {
  const { instance } = await WebAssembly.instantiateStreaming(fetch(wasmUrl))
  // The worker ends after this, so nothing is freed.
  const { memory, job_new, job_samples, job_follow, job_beats } = instance.exports as Exports
  const job = job_new(samples.length)
  new Float32Array(memory.buffer, job_samples(job), samples.length).set(samples)
  const count = job_follow(job, sampleRate, bpm)
  if (count < 2) return null
  // A tenth of a millisecond is enough, and keeps backups small.
  const beats = Array.from(new Float64Array(memory.buffer, job_beats(job), count), (at) => Math.round(at * 1e4) / 1e4)
  return { beats, bpm: evenBpm(beats) }
}

self.onmessage = ({ data }: MessageEvent<EvenOrder>) => {
  const work = async () => {
    const even = data.even ?? (await follow(data))
    if (!even) return self.postMessage(null satisfies EvenAnswer)
    const samples = playEvenly(data.samples, data.sampleRate, even)
    self.postMessage({ even, samples } satisfies EvenAnswer, [samples.buffer])
  }
  work().catch((error) => {
    // Only what is thrown outside a promise reaches the page's error handler.
    setTimeout(() => {
      throw error
    })
  })
}
