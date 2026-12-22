import type { Track } from './types'

export type Problem = 'missing' | 'error' | 'waiting' | 'repeated' | 'quality' | 'tempo' | 'key'
export type Finding = { kind: Problem; tracks: Track[] }

/** Lossy files below this rate sound thin on a big system. */
const LOWEST_KBPS = 250

/** What deserves attention before a show, most serious first. */
export function checkLibrary(tracks: Track[], isHere: (track: Track) => boolean): Finding[] {
  const nameOf = ({ title, artist }: Track) =>
    `${artist.trim()}/${title.trim()}`.toLocaleLowerCase('pt-BR')
  const names = new Map<string, number>()
  for (const track of tracks) names.set(nameOf(track), (names.get(nameOf(track)) ?? 0) + 1)

  const rules: Record<Problem, (track: Track) => boolean> = {
    missing: (track) => !isHere(track),
    error: ({ status }) => status === 'error',
    waiting: ({ status }) => status === 'new',
    repeated: (track) => track.places.length > 1 || names.get(nameOf(track))! > 1,
    quality: ({ lossless, kbps }) => !lossless && kbps > 0 && kbps < LOWEST_KBPS,
    tempo: ({ status, bpm, steady, bpmChecked }) =>
      status === 'ready' && !bpmChecked && (bpm === null || !steady),
    key: ({ status, key, keySure, keyChecked }) =>
      status === 'ready' && !keyChecked && (key === null || !keySure),
  }
  return (Object.keys(rules) as Problem[])
    .map((kind) => ({ kind, tracks: tracks.filter(rules[kind]) }))
    .filter(({ tracks }) => tracks.length > 0)
}
