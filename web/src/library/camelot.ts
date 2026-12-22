const NOTES = ['Dó', 'Dó♯', 'Ré', 'Ré♯', 'Mi', 'Fá', 'Fá♯', 'Sol', 'Sol♯', 'Lá', 'Lá♯', 'Si']
const LETTERS = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B']

const isMinor = (key: number) => key >= 12

/** Position on the wheel from 0 to 11, where 0 is Camelot number 1. */
function wheel(key: number) {
  // A minor key shares its number with the major key three semitones above.
  const major = isMinor(key) ? (key - 12 + 3) % 12 : key
  // One step on the wheel is seven semitones, and C major is 8B.
  return (major * 7 + 7) % 12
}

export const camelot = (key: number) => `${wheel(key) + 1}${isMinor(key) ? 'A' : 'B'}`

export function keyName(key: number) {
  const root = key % 12
  return isMinor(key)
    ? `${NOTES[root]} menor (${LETTERS[root]}m)`
    : `${NOTES[root]} maior (${LETTERS[root]})`
}

export const ALL_KEYS = Array.from({ length: 24 }, (_, key) => key).sort(
  (a, b) => wheel(a) - wheel(b) || camelot(a).localeCompare(camelot(b)),
)

/** Reads codes such as 8A and names such as Am, F# or Bbm. */
export function parseKey(text: string): number | null {
  const clean = text.trim()
  const code = ALL_KEYS.find((key) => camelot(key) === clean.toUpperCase())
  if (code !== undefined) return code
  const name = /^([A-Ga-g])([#♯b♭]?)(m?)$/.exec(clean)
  if (!name) return null
  const natural = LETTERS.indexOf(name[1].toUpperCase())
  const shift = name[2] === '' ? 0 : '#♯'.includes(name[2]) ? 1 : -1
  return ((natural + shift + 12) % 12) + (name[3] ? 12 : 0)
}

export function shiftKey(key: number, semitones: number) {
  const root = (((key % 12) + Math.round(semitones)) % 12 + 12) % 12
  return root + (isMinor(key) ? 12 : 0)
}

export type KeyMove = 'same' | 'up' | 'down' | 'mood'

/** What mixing from one key into another does, or null when they clash. */
export function keyMove(from: number, to: number): KeyMove | null {
  const steps = (wheel(to) - wheel(from) + 12) % 12
  if (isMinor(from) !== isMinor(to)) return steps === 0 ? 'mood' : null
  if (steps === 0) return 'same'
  if (steps === 1) return 'up'
  return steps === 11 ? 'down' : null
}

/** The same pulse, doubled or halved until it is from `lowest` up to its double. */
export function foldBpm(bpm: number, lowest: number) {
  if (!(bpm > 0 && lowest > 0)) return bpm
  while (bpm < lowest) bpm *= 2
  while (bpm > lowest * 2) bpm /= 2
  return bpm
}
