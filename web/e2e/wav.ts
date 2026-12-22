export type WavOptions = {
  seconds: number
  sampleRate?: number
  channels?: number
  /** Clicks on every beat instead of a steady tone. */
  bpm?: number
  /** The tempo at the end, when it drifts there from `bpm`. */
  lastBpm?: number
  /** Pitches sounding together, in Hz. */
  chord?: number[]
  volume?: number
}

/** A 16-bit PCM file with a 440 Hz tone, or clicks when `bpm` is given. */
export function makeWav({ seconds, sampleRate = 44100, channels = 2, bpm, lastBpm = bpm, chord = [440], volume = 1 }: WavOptions) {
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
    const beat = bpm ? (bpm * t + ((lastBpm! - bpm) * t * t) / 2 / seconds) / 60 : 0
    const since = bpm ? ((beat % 1) * 60) / bpm : 0
    const level = volume * (bpm ? Math.exp(-since * 200) : 0.5)
    const tone = chord.reduce((sum, hz) => sum + Math.sin(2 * Math.PI * hz * t), 0) / chord.length
    const sample = Math.round(level * tone * 32767)
    for (let c = 0; c < channels; c++) view.setInt16(44 + (i * channels + c) * 2, sample, true)
  }
  return new Uint8Array(view.buffer)
}
