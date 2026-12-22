import { readAiff } from './aiff'
import type { Sound } from './aiff'

export const MAX_TRACK_SECONDS = 20 * 60

export class DecodeError extends Error {
  constructor(readonly reason: 'unreadable' | 'tooLong') {
    super(reason)
    this.name = 'DecodeError'
  }
}

/** Decodes at the context's sample rate. The file is only read. */
export async function decodeFile(context: BaseAudioContext, file: File): Promise<Float32Array> {
  // Decoding opens the whole track in memory, so long files are refused first.
  if ((await readDuration(file)) > MAX_TRACK_SECONDS) throw new DecodeError('tooLong')
  let buffer: AudioBuffer
  try {
    const bytes = await file.arrayBuffer()
    const aiff = readAiff(bytes)
    buffer = aiff
      ? await resample(aiff, context.sampleRate)
      : await context.decodeAudioData(bytes)
  } catch {
    throw new DecodeError('unreadable')
  }
  if (buffer.length === 0) throw new DecodeError('unreadable')
  if (buffer.duration > MAX_TRACK_SECONDS) throw new DecodeError('tooLong')
  return toInterleavedStereo(buffer)
}

async function resample({ sampleRate, channels }: Sound, target: number) {
  const source = new AudioBuffer({
    sampleRate,
    numberOfChannels: channels.length,
    length: channels[0].length,
  })
  channels.forEach((samples, i) => source.copyToChannel(samples, i))
  if (sampleRate === target) return source
  const length = Math.ceil(source.duration * target)
  const offline = new OfflineAudioContext(channels.length, length, target)
  const node = new AudioBufferSourceNode(offline, { buffer: source })
  node.connect(offline.destination)
  node.start()
  return offline.startRendering()
}

/** Mono plays on both sides. Channels beyond the second are ignored. */
export function toInterleavedStereo(buffer: AudioBuffer): Float32Array {
  const left = buffer.getChannelData(0)
  const right = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : left
  const samples = new Float32Array(buffer.length * 2)
  for (let i = 0; i < buffer.length; i++) {
    samples[i * 2] = left[i]
    samples[i * 2 + 1] = right[i]
  }
  return samples
}

/** Seconds according to the file header, or 0 when it does not say. */
function readDuration(file: File): Promise<number> {
  return new Promise((resolve) => {
    const audio = new Audio()
    const url = URL.createObjectURL(file)
    const finish = (seconds: number) => {
      URL.revokeObjectURL(url)
      audio.removeAttribute('src')
      resolve(Number.isFinite(seconds) ? seconds : 0)
    }
    audio.preload = 'metadata'
    audio.onloadedmetadata = () => finish(audio.duration)
    audio.onerror = () => finish(0)
    audio.src = url
  })
}
