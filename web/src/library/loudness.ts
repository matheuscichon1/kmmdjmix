const TARGET_LUFS = -14
const PEAK_LIMIT = -1
/** The engine raises a deck by up to 12 dB. */
const MOST = 12

/** Decibels that bring a track to the common level without distorting it. */
export function evenGain(lufs: number | null, peak: number | null) {
  if (lufs === null) return 0
  return Math.min(TARGET_LUFS - lufs, PEAK_LIMIT - (peak ?? 0), MOST)
}
