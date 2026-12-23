import { camelot } from './camelot'
import { DEFAULT_SETTINGS } from './types'
import type { Cues } from './cues'
import type { Playlist } from './playlists'
import type { Settings, Show, Track } from './types'
import { KIND_NAMES } from '../set/types'
import type { DjSet, SetItem } from '../set/types'
import type { Version } from '../version/version'

const APP = 'kmmdjmix'
const VERSION = 1

export type Backup = { tracks: Track[]; shows: Show[]; sets: DjSet[]; playlists: Playlist[]; settings: Settings }

export const writeBackup = (backup: Backup) =>
  JSON.stringify({ app: APP, version: VERSION, ...backup })

/** Null when the text is not a backup this version understands. */
export function readBackup(text: string): Backup | null {
  try {
    const data = JSON.parse(text)
    if (data?.app !== APP || data.version !== VERSION) return null
    if (!Array.isArray(data.tracks) || !Array.isArray(data.shows)) return null
    if (!data.tracks.every(isTrack) || !data.shows.every(isShow)) return null
    const sets = data.sets ?? [] // older backups have none
    if (!Array.isArray(sets) || !sets.every(isSet)) return null
    const playlists = data.playlists ?? []
    if (!Array.isArray(playlists) || !playlists.every(isPlaylist)) return null
    return {
      tracks: data.tracks,
      shows: data.shows,
      sets,
      playlists,
      settings: { ...DEFAULT_SETTINGS, ...data.settings },
    }
  } catch {
    return null
  }
}

const isNumberOrNull = (value: unknown) => value === null || Number.isFinite(value)

const isCue = (cue: Cues[number]) =>
  cue === null || (Number.isFinite(cue?.position) && typeof cue?.name === 'string' && (cue.length === undefined || cue.length > 0))

const isEven = (even: Version['even']) =>
  even === undefined ||
  (Array.isArray(even?.beats) &&
    even.beats.length > 1 &&
    even.beats.every((at, i) => Number.isFinite(at) && (i === 0 || at > even.beats[i - 1])) &&
    even.bpm > 0)

const isVersion = (value: Partial<Version> | null) =>
  typeof value?.source === 'string' &&
  isEven(value.even) &&
  Array.isArray(value.pieces) &&
  value.pieces.every((piece) => Number.isFinite(piece?.from) && Number.isFinite(piece?.to)) &&
  [value.fadeIn, value.fadeOut, value.gain, value.semitones].every(Number.isFinite) &&
  isNumberOrNull(value.bpm)

function isTrack(value: Partial<Track> | null) {
  return (
    typeof value?.id === 'string' &&
    typeof value.title === 'string' &&
    typeof value.artist === 'string' &&
    Array.isArray(value.places) &&
    Array.isArray(value.tags) &&
    (value.version === undefined || isVersion(value.version)) &&
    (value.cues === undefined || (Array.isArray(value.cues) && value.cues.every(isCue))) &&
    ['new', 'ready', 'error'].includes(value.status ?? '') &&
    [value.bpm, value.firstBeat, value.lufs, value.peak, value.energy].every(isNumberOrNull) &&
    (value.key === null || /^\d+[AB]$/.test(camelot(value.key ?? NaN)))
  )
}

const isShow = (value: Partial<Show> | null) =>
  typeof value?.id === 'string' && typeof value.place === 'string' && Array.isArray(value.played)

const isItem = (value: Partial<SetItem> | null) =>
  typeof value?.id === 'string' &&
  typeof value.track === 'string' &&
  [value.entry, value.exit, value.bpm].every(isNumberOrNull) &&
  Number.isInteger(value.mix?.bars) &&
  value.mix!.bars >= 0 &&
  value.mix!.bars <= 64 &&
  Object.hasOwn(KIND_NAMES, value.mix!.kind)

const isSet = (value: Partial<DjSet> | null) =>
  typeof value?.id === 'string' &&
  typeof value.name === 'string' &&
  Array.isArray(value.items) &&
  value.items.every(isItem)

const isPlaylist = (value: Partial<Playlist> | null) =>
  typeof value?.id === 'string' &&
  typeof value.name === 'string' &&
  Array.isArray(value.tracks) &&
  value.tracks.every((id) => typeof id === 'string')

const WEEK_MS = 7 * 24 * 60 * 60 * 1000

/** True when changes have gone a week without a backup. */
export function needsBackup({ backedUpAt, changedAt }: Settings, tracks: Track[], now: number) {
  if (changedAt === null || (backedUpAt !== null && changedAt <= backedUpAt)) return false
  const since = backedUpAt ?? tracks.reduce((first, { addedAt }) => Math.min(first, addedAt), now)
  return now - since > WEEK_MS
}
