import type { Track } from '../library/types'
import { tempoOf } from './version'
import type { Version } from './version'
import type { Order } from './render'
import type { Answer } from './version.worker'
import type { EvenAnswer, EvenOrder } from './even.worker'

/** Renders the version away from the page. Rejects with the signal's reason when stopped. */
export async function makeVersion(
  samples: Float32Array,
  sampleRate: number,
  version: Version,
  source: Track,
  onProgress: (done: number) => void,
  signal: AbortSignal,
): Promise<Blob> {
  const module = await WebAssembly.compileStreaming(fetch(`${import.meta.env.BASE_URL}engine.wasm`))
  signal.throwIfAborted()
  const worker = new Worker(new URL('./version.worker.ts', import.meta.url), { type: 'module' })
  try {
    return await new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason))
      worker.onerror = (event) => reject(new Error(event.message))
      worker.onmessage = ({ data }: MessageEvent<Answer>) =>
        data.type === 'made' ? resolve(data.file) : onProgress(data.done)
      const order: Order = { module, samples, sampleRate, version, tempo: tempoOf(version, source) }
      worker.postMessage(order)
    })
  } finally {
    worker.terminate()
  }
}

/** Finds the beat and evens the tempo, away from the page. Null when there is no clear beat. */
export async function makeEven(order: Omit<EvenOrder, 'wasmUrl'>, signal: AbortSignal): Promise<EvenAnswer> {
  const worker = new Worker(new URL('./even.worker.ts', import.meta.url), { type: 'module' })
  try {
    return await new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason))
      worker.onerror = (event) => reject(new Error(event.message))
      worker.onmessage = ({ data }: MessageEvent<EvenAnswer>) => resolve(data)
      const wasmUrl = new URL(`${import.meta.env.BASE_URL}analysis.wasm`, document.baseURI).href
      worker.postMessage({ ...order, wasmUrl } satisfies EvenOrder)
    })
  } finally {
    worker.terminate()
  }
}
