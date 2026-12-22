export const POINTS_PER_SECOND = 150
const FRAMES_PER_POINT = 48_000 / POINTS_PER_SECOND
/** One-pole low-pass at about 200 Hz, which separates kick and bass from the rest. */
const SMOOTHING = 1 - Math.exp((-2 * Math.PI * 200) / 48_000)

/** What a track looks like. Both lists have `POINTS_PER_SECOND` values from 0 to 1. */
export type Waveform = {
  /** Loudest sample. */
  peaks: Float32Array
  /** How much of the sound is above the bass. */
  treble: Float32Array
}

/** Builds a waveform from consecutive pieces of 48 kHz stereo. */
export class WaveformBuilder {
  readonly waveform: Waveform
  private frame = 0
  private bass = 0
  private bassPeak = 0
  private restPeak = 0

  constructor(frames: number) {
    const points = Math.ceil(frames / FRAMES_PER_POINT)
    this.waveform = { peaks: new Float32Array(points), treble: new Float32Array(points) }
  }

  push(samples: Float32Array) {
    const { peaks, treble } = this.waveform
    for (let i = 0; i < samples.length; i += 2, this.frame++) {
      if (this.frame % FRAMES_PER_POINT === 0) this.bassPeak = this.restPeak = 0
      const point = Math.floor(this.frame / FRAMES_PER_POINT)
      const middle = (samples[i] + samples[i + 1]) / 2
      this.bass += SMOOTHING * (middle - this.bass)
      this.bassPeak = Math.max(this.bassPeak, Math.abs(this.bass))
      this.restPeak = Math.max(this.restPeak, Math.abs(middle - this.bass))
      peaks[point] = Math.max(peaks[point], Math.abs(samples[i]), Math.abs(samples[i + 1]))
      treble[point] = this.restPeak / (this.bassPeak + this.restPeak || 1)
    }
  }
}
