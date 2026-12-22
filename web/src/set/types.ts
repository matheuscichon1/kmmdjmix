import type { MixKind } from '../audio/protocol'

export type Kind = Exclude<MixKind, 'end'>
export const KIND_NAMES: Record<Kind, string> = {
  fade: 'Fade',
  bass: 'Troca de graves',
  filter: 'Filtro',
  cut: 'Corte',
}
export const BARS = [1, 2, 4, 8, 16, 32, 64]

/** How a track goes into the next one. */
export type Mix = { kind: Kind; bars: number }

export type SetItem = {
  id: string
  track: string
  /** Seconds in the track, or null for the suggested point. */
  entry: number | null
  exit: number | null
  /** Tempo in this set, or null for the track's own. */
  bpm: number | null
  mix: Mix
}

export type DjSet = {
  id: string
  name: string
  createdAt: number
  items: SetItem[]
  /** After a mix, each track moves to its own tempo. */
  glide: boolean
}

export const newId = () => crypto.randomUUID()
export const newItem = (track: string): SetItem => ({
  id: newId(), track, entry: null, exit: null, bpm: null, mix: { kind: 'fade', bars: 16 },
})
export const newSet = (name: string): DjSet => ({
  id: newId(), name, createdAt: Date.now(), items: [], glide: true,
})
