import { decodeFile } from '../audio/decode'
import { WaveformBuilder } from '../audio/waveform'
import { suggestCues } from '../library/cues'
import type { Cue } from '../library/cues'
import type { Track } from '../library/types'

const SAMPLE_RATE = 48_000
/** The page stays alive between pieces of this many samples. */
const PIECE = SAMPLE_RATE * 2 * 20
/** By track, tempo and first beat. */
const known = new Map<string, Cue[]>()

/** The cues a deck would suggest for the track, or null when its file cannot be read. */
export async function readCues(
  { id, bpm, firstBeat }: Track,
  open: (id: string) => Promise<File | null>,
): Promise<Cue[] | null> {
  if (!bpm || firstBeat === null) return []
  const key = `${id} ${bpm} ${firstBeat}`
  const found = known.get(key)
  if (found) return found
  try {
    const file = await open(id)
    if (!file) return null
    const samples = await decodeFile(new OfflineAudioContext(2, 1, SAMPLE_RATE), file)
    const builder = new WaveformBuilder(samples.length / 2)
    for (let at = 0; at < samples.length; at += PIECE) {
      builder.push(samples.subarray(at, at + PIECE))
      await new Promise((resolve) => setTimeout(resolve))
    }
    const cues = suggestCues(builder.waveform, { bpm, firstBeat })
    known.set(key, cues)
    return cues
  } catch {
    return null
  }
}
