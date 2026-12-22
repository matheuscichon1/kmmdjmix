import { CUE_COLORS } from '../DeckWaveform'
import type { Cue, Cues } from '../library/cues'
import type { Track } from '../library/types'

export type Entry = {
  track: Track
  /** From `locationOf`. */
  location: string
  /** Bytes. */
  size: number
  cues: Cues
  /** Points of a set, which only become memory cues. */
  points: Cue[]
}
export type Playlist = { name: string; tracks: string[] }
export type Options = {
  /** Repeats the hot cues as memory cues. */
  memory: boolean
  /** Milliseconds that MP3 files start later in rekordbox than here. */
  mp3Shift: number
}

const KEYS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B',
  'Cm', 'C#m', 'Dm', 'Ebm', 'Em', 'Fm', 'F#m', 'Gm', 'G#m', 'Am', 'Bbm', 'Bm']
const KINDS: Record<string, string> = { AIF: 'AIFF', AIFC: 'AIFF' }
const CUE = 0
const LOOP = 4
const MEMORY = -1
/** The most memory cues that CDJs show for a track. */
const MOST_MEMORY = 10
/** Two marks closer than this are one. */
const SAME_SECONDS = 0.01

type Values = Record<string, string | number>

/** XML allows no control characters, not even escaped. */
const clean = (text: string) => text.toWellFormed().replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
const escaped: Record<string, string> = {
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\t': '&#9;', '\n': '&#10;', '\r': '&#13;',
}
function element(name: string, values: Values, children: string[] = []) {
  const attributes = Object.entries(values)
    .map(([key, value]) => ` ${key}="${clean(String(value)).replace(/[&<>"\t\n\r]/g, (char) => escaped[char])}"`)
    .join('')
  return children.length > 0 ? `<${name}${attributes}>\n${children.join('\n')}\n</${name}>` : `<${name}${attributes}/>`
}

const seconds = (value: number) => Math.max(0, value).toFixed(3)

function mark({ name, position, length }: Cue, slot: number, shift: number) {
  const color = CUE_COLORS[slot]
  const [red, green, blue] = color ? [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16)) : []
  return element('POSITION_MARK', {
    Name: name,
    Type: length ? LOOP : CUE,
    Start: seconds(position + shift),
    ...(length ? { End: seconds(position + shift + length) } : {}),
    Num: slot,
    ...(color ? { Red: red, Green: green, Blue: blue } : {}),
  })
}

function trackElement({ track, location, size, cues, points }: Entry, number: number, { memory, mp3Shift }: Options) {
  const { bpm, firstBeat, key, energy, format } = track
  const shift = format === 'MP3' ? mp3Shift / 1000 : 0
  const children: string[] = []
  if (bpm !== null && firstBeat !== null) {
    const bar = 240 / bpm
    const first = (((firstBeat + shift) % bar) + bar) % bar
    children.push(element('TEMPO', { Inizio: seconds(first), Bpm: bpm.toFixed(2), Metro: '4/4', Battito: 1 }))
  }
  cues.forEach((cue, slot) => cue && children.push(mark(cue, slot, shift)))
  const kept: Cue[] = []
  for (const cue of [...points, ...(memory ? cues : [])])
    if (cue && !kept.some(({ position }) => Math.abs(position - cue.position) < SAME_SECONDS)) kept.push(cue)
  // The points of the set come first when not all fit.
  kept.splice(MOST_MEMORY)
  kept.sort((a, b) => a.position - b.position)
  for (const cue of kept) children.push(mark(cue, MEMORY, shift))
  return element('TRACK', {
    TrackID: number,
    Name: track.title,
    Artist: track.artist,
    Kind: `${KINDS[format] ?? format} File`,
    Size: size,
    TotalTime: Math.round(track.seconds),
    ...(bpm === null ? {} : { AverageBpm: bpm.toFixed(2) }),
    ...(track.kbps > 0 ? { BitRate: track.kbps } : {}),
    Comments: [energy && `Energia ${energy}`, ...track.tags].filter(Boolean).join(' · '),
    Location: location,
    ...(key === null ? {} : { Tonality: KEYS[key] }),
  }, children)
}

/** The file rekordbox imports. Playlists leave out tracks that are not among the entries. */
export function writeXml(entries: Entry[], playlists: Playlist[], options: Options) {
  const numbers = new Map(entries.map(({ track }, i) => [track.id, i + 1]))
  const nodes = playlists.map(({ name, tracks }) => {
    const known = tracks.flatMap((id) => numbers.get(id) ?? [])
    return element(
      'NODE',
      { Name: name, Type: 1, KeyType: 0, Entries: known.length },
      known.map((number) => element('TRACK', { Key: number })),
    )
  })
  const folder = element('NODE', { Type: 0, Name: 'kmmdjmix', Count: nodes.length }, nodes)
  return `<?xml version="1.0" encoding="UTF-8"?>\n${element('DJ_PLAYLISTS', { Version: '1.0.0' }, [
    element('PRODUCT', { Name: 'kmmdjmix', Version: '1.0.0', Company: '' }),
    element('COLLECTION', { Entries: entries.length }, entries.map((entry, i) => trackElement(entry, i + 1, options))),
    element('PLAYLISTS', {}, [element('NODE', { Type: 0, Name: 'ROOT', Count: 1 }, [folder])]),
  ])}\n`
}
