const SAMPLE_RATE = 48_000
export const HEADER_BYTES = 44
/** Pieces joined into one blob, about 5 seconds, which the browser can move out of memory. */
const PIECES_PER_BLOB = 10
/** A WAV file cannot be larger than 4 GB, about 6 hours. */
export const LONGEST_SECONDS = 6 * 60 * 60

/** Collects 48 kHz stereo as 16-bit sound. */
export class Recording {
  private pieces: Int16Array<ArrayBuffer>[] = []
  private samples: number

  /**
   * Goes on from `blobs`. `keep` stores each new one and returns the stored one,
   * so that hours of sound do not stay in memory.
   */
  constructor(
    private readonly blobs: Blob[] = [],
    private readonly keep: (blob: Blob) => Promise<Blob> = async (blob) => blob,
  ) {
    this.samples = blobs.reduce((sum, { size }) => sum + size, 0) / 2
  }

  get seconds() {
    return this.samples / 2 / SAMPLE_RATE
  }

  push(samples: Float32Array) {
    this.pieces.push(
      Int16Array.from(samples, (x) => Math.round(Math.max(-1, Math.min(1, x)) * 32767)),
    )
    this.samples += samples.length
    if (this.pieces.length >= PIECES_PER_BLOB) {
      const blob = new Blob(this.pieces)
      const at = this.blobs.push(blob) - 1
      this.keep(blob).then(
        (stored) => {
          if (stored.size === blob.size) this.blobs[at] = stored
        },
        () => {}, // Stays in memory, such as when the disk is full.
      )
      this.pieces = []
    }
  }

  toWav() {
    const header = wavHeader(this.samples * 2, SAMPLE_RATE, 16)
    return new Blob([header, ...this.blobs, ...this.pieces], { type: 'audio/wav' })
  }
}

/** For stereo sound of `bytes` bytes. */
export function wavHeader(bytes: number, sampleRate: number, bits: 16 | 24) {
  const header = new DataView(new ArrayBuffer(HEADER_BYTES))
  const text = (at: number, value: string) =>
    [...value].forEach((char, i) => header.setUint8(at + i, char.charCodeAt(0)))
  const frame = (bits / 8) * 2
  text(0, 'RIFF')
  header.setUint32(4, HEADER_BYTES - 8 + bytes, true)
  text(8, 'WAVEfmt ')
  header.setUint32(16, 16, true)
  header.setUint16(20, 1, true)
  header.setUint16(22, 2, true)
  header.setUint32(24, sampleRate, true)
  header.setUint32(28, sampleRate * frame, true)
  header.setUint16(32, frame, true)
  header.setUint16(34, bits, true)
  text(36, 'data')
  header.setUint32(40, bytes, true)
  return header
}

export type Listed = { seconds: number; title: string; artist: string }

const two = (value: number) => String(Math.floor(value)).padStart(2, '0')
export const hours = (seconds: number) =>
  `${two(seconds / 3600)}:${two((seconds / 60) % 60)}:${two(seconds % 60)}`

export const tracklist = (tracks: Listed[]) =>
  [...tracks]
    .sort((a, b) => a.seconds - b.seconds)
    .map(({ seconds, title, artist }) => `${hours(seconds)} ${title}${artist && ` – ${artist}`}\n`)
    .join('')
