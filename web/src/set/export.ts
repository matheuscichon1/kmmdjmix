import { decodeFile } from '../audio/decode'
import { HEADER_BYTES, wavHeader } from '../audio/recording'
import type { Track } from '../library/types'
import type { Job, Rendered } from './export.worker'
import type { Plan } from './plan'

export type Format = { sampleRate: 44_100 | 48_000; bits: 16 | 24 }

/** Where the file goes. Nothing looks finished before `finish`. */
export type Sink = {
  isOnDisk: boolean
  write(bytes: Uint8Array<ArrayBuffer>): Promise<void>
  finish(header: DataView<ArrayBuffer>): Promise<void>
  cancel(): Promise<void>
}

/** The most a WAV file can say it holds. */
const LARGEST = 2 ** 32 - 1 - HEADER_BYTES

export const bytesOf = (seconds: number, { sampleRate, bits }: Format) =>
  seconds * sampleRate * 2 * (bits / 8)
export const fits = (plan: Plan, format: Format) => bytesOf(plan.total + 1, format) <= LARGEST

export class MissingFile extends Error {
  constructor(readonly track: Track) {
    super(track.title)
  }
}

/** Renders the set faster than it plays. Rejects with the signal's reason when stopped. */
export async function exportSet(
  plan: Plan,
  open: (track: Track) => Promise<File | null>,
  format: Format,
  sink: Sink,
  onProgress: (seconds: number) => void,
  signal: AbortSignal,
) {
  const worker = new Worker(new URL('./export.worker.ts', import.meta.url), { type: 'module' })
  const ask = <T>(job: Job, transfer: Transferable[] = []) =>
    new Promise<T>((resolve, reject) => {
      worker.onmessage = ({ data }: MessageEvent<T>) => resolve(data)
      worker.onerror = (event) => reject(new Error(event.message))
      worker.postMessage(job, transfer)
    })
  const context = new OfflineAudioContext(2, 1, format.sampleRate)
  const decode = async (index: number) => {
    const { track } = plan.slots[index]
    const file = await open(track)
    if (!file) throw new MissingFile(track)
    return decodeFile(context, file)
  }
  const load = async (index: number, decoded: Promise<Float32Array>) => {
    const samples = await decoded
    const { part } = plan.slots[index]
    await ask({ type: 'load', deck: part.deck, samples }, [samples.buffer])
    await ask({ type: 'conduct', part })
  }
  /** Decoded while the one before renders. */
  let ahead: Promise<Float32Array> | undefined
  const lookAhead = (index: number) => {
    ahead = index < plan.slots.length ? decode(index) : undefined
    ahead?.catch(() => {}) // reported when it is needed
  }

  try {
    const module = await WebAssembly.compileStreaming(fetch(`${import.meta.env.BASE_URL}engine.wasm`))
    await ask({ type: 'open', module, ...format })
    await load(0, decode(0))
    if (plan.slots.length > 1) await load(1, decode(1))
    lookAhead(2)
    await ask({ type: 'start', position: plan.slots[0].part.entry })
    let bytes = 0
    let seconds = 0
    let part = 0
    for (;;) {
      signal.throwIfAborted()
      const done = await ask<Rendered>({ type: 'render' })
      await sink.write(done.sound)
      bytes += done.sound.length
      seconds += done.seconds
      onProgress(seconds)
      if (done.phase === 'finished') break
      if (done.part !== part) {
        part = done.part
        if (ahead) {
          await load(part + 1, ahead)
          lookAhead(part + 2)
        }
      }
    }
    signal.throwIfAborted()
    await sink.finish(wavHeader(bytes, format.sampleRate, format.bits))
  } catch (error) {
    await sink.cancel().catch(() => {})
    throw error
  } finally {
    worker.terminate()
  }
}

/** Straight to the disk. The browser keeps it out of sight until it is closed. */
export async function fileSink(handle: FileSystemFileHandle): Promise<Sink> {
  const file = await handle.createWritable()
  await file.write(new Uint8Array(HEADER_BYTES))
  return {
    isOnDisk: true,
    write: (bytes) => file.write(bytes),
    async finish(header) {
      await file.write({ type: 'write', position: 0, data: header })
      await file.close()
    },
    cancel: () => file.abort(),
  }
}

/** For pages that may not write to the disk: hands over the whole file at the end. */
export function memorySink(save: (file: Blob) => void): Sink {
  const blobs: Blob[] = []
  return {
    isOnDisk: false,
    async write(bytes) {
      blobs.push(new Blob([bytes])) // the browser can move blobs out of memory
    },
    async finish(header) {
      save(new Blob([header, ...blobs], { type: 'audio/wav' }))
    },
    async cancel() {
      blobs.length = 0
    },
  }
}
