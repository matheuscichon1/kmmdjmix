import { decodeFile } from '../audio/decode'
import type { Request } from './worker'

const SAMPLE_RATE = 48_000

export type Reading = {
  bpm: number | null
  firstBeat: number
  steady: boolean
  key: number | null
  keyConfidence: number
  lufs: number | null
  peak: number
}

/** Reads one track at a time, away from the page and the audio. */
export class Analyser {
  private worker: Worker | undefined

  /** Rejects with `DecodeError` when the file cannot be opened. */
  async read(file: File): Promise<Reading> {
    const context = new OfflineAudioContext(2, 1, SAMPLE_RATE)
    const samples = await decodeFile(context, file)
    const worker = (this.worker ??= new Worker(new URL('./worker.ts', import.meta.url), {
      type: 'module',
    }))
    return new Promise((resolve, reject) => {
      worker.onmessage = ({ data }: MessageEvent<Reading>) => resolve(data)
      worker.onerror = (event) => {
        // It may have run out of memory, so the next track gets a new one.
        worker.terminate()
        this.worker = undefined
        reject(new Error(event.message))
      }
      // A worker resolves addresses from its own, which moves when the app is built.
      const wasmUrl = new URL(`${import.meta.env.BASE_URL}analysis.wasm`, document.baseURI).href
      const request: Request = { wasmUrl, samples, sampleRate: SAMPLE_RATE }
      worker.postMessage(request, [samples.buffer])
    })
  }
}
