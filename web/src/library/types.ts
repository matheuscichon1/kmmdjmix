import type { Version } from '../version/version'
import type { ControlMap } from '../midi/map'
import type { Cues } from './cues'

/** Where a file was seen. A track can be in several places. */
export type Place = {
  /** A folder's id, or null for a file opened on its own. */
  folder: string | null
  path: string
  size: number
  modified: number
}

export type TrackError = 'unreadable' | 'tooLong'

export type Track = {
  /** Comes from the sound itself, so it survives renaming and moving. */
  id: string
  title: string
  artist: string
  seconds: number
  format: string
  kbps: number
  lossless: boolean
  places: Place[]
  /** `new` tracks wait for analysis. */
  status: 'new' | 'ready' | 'error'
  error?: TrackError
  bpm: number | null
  /** Seconds of the first bar line. */
  firstBeat: number | null
  steady: boolean
  /** 0 to 11 major from C, 12 to 23 minor. */
  key: number | null
  keySure: boolean
  /** The person set or confirmed it, so analysis must leave it alone. */
  bpmChecked: boolean
  keyChecked: boolean
  lufs: number | null
  /** dBTP. */
  peak: number | null
  energy: number | null
  tags: string[]
  /** Missing until the person changes the suggested ones. */
  cues?: Cues
  /** For tracks made here from another one. */
  version?: Version
  addedAt: number
}

/** The sound of a version, kept by the browser. */
export type VersionFile = { id: string; file: File }

export type Folder = { id: string; name: string; handle: FileSystemDirectoryHandle }

export type Played = { track: string; title: string; artist: string; at: number }
export type Show = { id: string; place: string; startedAt: number; endedAt: number | null; played: Played[] }

/** The octave tempos are shown in, as its lower end. */
export type Settings = { lowestBpm: number; evenVolume: boolean; backedUpAt: number | null; changedAt: number | null
  /** Where folders are on this computer, by id. The browser does not tell. */
  paths: Record<string, string>
  /** Milliseconds that MP3 files start later in rekordbox than here. */
  mp3Shift: number
  /** What the person taught, by the controller's name. */
  controllers: Record<string, ControlMap>
}
export const DEFAULT_SETTINGS: Settings = {
  lowestBpm: 85,
  evenVolume: true,
  backedUpAt: null,
  changedAt: null,
  paths: {},
  mp3Shift: 0,
  controllers: {},
}
