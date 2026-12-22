export type WavOptions = {
  seconds: number
  sampleRate?: number
  channels?: number
  /** Clicks on every beat instead of a steady tone. */
  bpm?: number
}

/** A 16-bit PCM file with a 440 Hz tone, or clicks when `bpm` is given. */
export function makeWav({ seconds, sampleRate = 44100, channels = 2, bpm }: WavOptions) {
  const frames = Math.round(seconds * sampleRate)
  const view = new DataView(new ArrayBuffer(44 + frames * channels * 2))
  const text = (at: number, s: string) =>
    [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)))
  text(0, 'RIFF')
  view.setUint32(4, view.byteLength - 8, true)
  text(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, channels, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * channels * 2, true)
  view.setUint16(32, channels * 2, true)
  view.setUint16(34, 16, true)
  text(36, 'data')
  view.setUint32(40, frames * channels * 2, true)
  for (let i = 0; i < frames; i++) {
    const t = i / sampleRate
    const since = bpm ? t % (60 / bpm) : 0
    const level = bpm ? Math.exp(-since * 200) : 0.5
    const sample = Math.round(level * Math.sin(2 * Math.PI * 440 * t) * 32767)
    for (let c = 0; c < channels; c++) view.setInt16(44 + (i * channels + c) * 2, sample, true)
  }
  return new Uint8Array(view.buffer)
}
