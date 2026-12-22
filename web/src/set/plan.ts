import type { Part } from '../audio/protocol'
import { formatBpm } from '../format'
import { camelot, keyMove } from '../library/camelot'
import { evenGain } from '../library/loudness'
import type { Track } from '../library/types'
import type { DjSet, SetItem } from './types'

const GLIDE_BARS = 16
/** Length of a bar for tracks without tempo, as if at 120 BPM. */
const USUAL_BAR = 2
const LARGEST_BPM_CHANGE = 0.06
/** With less than this between mixes, the next track may not load in time. */
const SHORTEST_ALONE = 10
const EPSILON = 1e-6

/** One track in the set. Times are in seconds of the set, except inside `part`. */
export type Slot = {
  item: SetItem
  track: Track
  part: Part
  start: number
  /** When it is gone: the end of the mix out, or of the set. */
  end: number
  mixStart: number
  mixEnd: number
  /** Bars the mix out really has. */
  bars: number
  /** After the glide. Null when the track has no tempo. */
  bpm: number | null
  /** About the way into the next track. */
  warnings: string[]
}
export type Plan = { slots: Slot[]; total: number }

const barOf = ({ bpm }: Track) => (bpm ? 240 / bpm : USUAL_BAR)

function snap(track: Track, seconds: number, round = Math.round) {
  if (!track.bpm) return seconds
  const bar = barOf(track)
  const first = (track.firstBeat ?? 0) % bar
  return first + Math.max(0, round((seconds - first) / bar)) * bar
}

const cueAt = (track: Track, name: string) => track.cues?.find((cue) => cue?.name === name)?.position

function entryOf(track: Track, item: SetItem) {
  const latest = Math.max(0, track.seconds - barOf(track))
  return Math.min(latest, snap(track, item.entry ?? cueAt(track, 'Intro') ?? 0))
}

/** Where the person wants the mix out to start, before checking that it fits. */
function exitOf(track: Track, item: SetItem, bars: number) {
  if (item.exit !== null) return Math.min(track.seconds, snap(track, item.exit))
  const latest = snap(track, track.seconds + EPSILON, Math.floor) - bars * barOf(track)
  const cue = cueAt(track, 'Final')
  return Math.max(0, cue === undefined ? latest : Math.min(latest, snap(track, cue)))
}

const barsWanted = ({ mix }: SetItem) => (mix.kind === 'cut' ? 0 : mix.bars)

/** The tempo that makes `track` follow `bpm`, by the nearest of half, same and double. */
function follow(track: Track, bpm: number) {
  const rates = [1, 2, 0.5].map((fold) => (bpm * fold) / track.bpm!)
  return rates.reduce((a, b) => (Math.abs(Math.log(b)) < Math.abs(Math.log(a)) ? b : a))
}

/** Works out when everything in the set happens. The only place that does. */
export function makePlan(set: DjSet, tracks: Map<string, Track>, evenVolume: boolean): Plan {
  const found = set.items.flatMap((item) => {
    const track = tracks.get(item.track)
    return track && track.seconds > 0 ? [{ item, track }] : []
  })
  const slots: Slot[] = []
  let time = 0
  /** Tempo of the mix into the current track, and how long it lasts. */
  let bpm: number | null = null
  let mixIn = 0

  found.forEach(({ item, track }, i) => {
    const next = found.at(i + 1)
    const bar = barOf(track)
    const own = track.bpm && item.bpm ? item.bpm / track.bpm : 1
    const tempo = track.bpm && bpm ? follow(track, bpm) : own
    const finalTempo = set.glide || i === 0 || !bpm || !track.bpm ? own : tempo

    const entry = entryOf(track, item)
    const mixedIn = entry + mixIn * tempo
    const wanted = next ? barsWanted(item) : 0
    const exit = Math.min(
      track.seconds,
      Math.max(
        next ? exitOf(track, item, wanted) : (item.exit ?? track.seconds),
        mixIn > 0 ? Math.min(track.seconds, snap(track, mixedIn - EPSILON, Math.ceil)) : entry,
      ),
    )
    const glideTo = tempo === finalTempo ? mixedIn : Math.min(exit, mixedIn + GLIDE_BARS * bar)
    const reached =
      glideTo >= mixedIn + GLIDE_BARS * bar - EPSILON || tempo === finalTempo
        ? finalTempo
        : tempo + ((finalTempo - tempo) * (glideTo - mixedIn)) / (GLIDE_BARS * bar)
    const slotBpm = track.bpm && track.bpm * reached

    let bars = wanted
    const barTime = bar / reached
    if (next) {
      const nextTempo = next.track.bpm && slotBpm ? follow(next.track, slotBpm) : 1
      const after = found.at(i + 2) ? barsWanted(next.item) : 0
      const room =
        (after || next.item.exit !== null
          ? exitOf(next.track, next.item, after)
          : next.track.seconds) - entryOf(next.track, next.item)
      bars = Math.max(
        0,
        Math.min(
          bars,
          Math.floor((track.seconds - exit) / bar + EPSILON),
          Math.floor(room / nextTempo / barTime + EPSILON),
        ),
      )
    }

    const part: Part = {
      deck: i % 2 === 0 ? 'A' : 'B',
      id: i,
      gain: evenVolume ? 10 ** (evenGain(track.lufs, track.peak) / 20) : 1,
      entry,
      tempo,
      glideFrom: mixedIn,
      glideTo,
      finalTempo: reached,
      exit,
      mixSeconds: bars * bar,
      barSeconds: track.bpm ? bar : 0,
      mix: !next ? 'end' : bars === 0 ? 'cut' : item.mix.kind,
    }
    const slot: Slot = {
      item, track, part, start: time, end: 0, mixStart: 0, mixEnd: 0, bars, bpm: slotBpm, warnings: [],
    }
    slot.mixStart = timeAt(slot, exit)
    slot.mixEnd = slot.end = slot.mixStart + bars * barTime
    if (next) slot.warnings = warningsFor(slot, next, wanted, mixIn > 0 ? time + mixIn : time)
    slots.push(slot)
    time = slot.mixStart
    mixIn = bars * barTime
    bpm = slotBpm
  })
  return { slots, total: slots.at(-1)?.end ?? 0 }
}

function warningsFor(slot: Slot, next: { item: SetItem; track: Track }, wanted: number, alone: number) {
  const { track, bpm, bars } = slot
  const warnings: string[] = []
  const nextBpm = next.track.bpm && (next.item.bpm ?? next.track.bpm)
  if (!bpm || !nextBpm) warnings.push('Sem BPM, as batidas não ficam juntas')
  else {
    const near = nextBpm * [1, 2, 0.5].reduce((a, b) =>
      Math.abs(Math.log((nextBpm * b) / bpm)) < Math.abs(Math.log((nextBpm * a) / bpm)) ? b : a,
    )
    if (Math.abs(near / bpm - 1) > LARGEST_BPM_CHANGE)
      warnings.push(`BPM distante: ${formatBpm(bpm)} → ${formatBpm(near)}`)
  }
  if (track.key !== null && next.track.key !== null && keyMove(track.key, next.track.key) === null)
    warnings.push(`Tons distantes: ${camelot(track.key)} → ${camelot(next.track.key)}`)
  if (bars < wanted)
    warnings.push(
      bars === 0
        ? 'Não cabe uma transição aqui, virou corte'
        : `Transição encurtada para ${bars} ${bars === 1 ? 'compasso' : 'compassos'}`,
    )
  if (slot.mixStart - alone < SHORTEST_ALONE) warnings.push('Toca menos de 10 segundos sozinha')
  return warnings
}

/** When the listener hears `position` of the slot's track. */
export function timeAt({ part, start }: Slot, position: number) {
  const { entry, tempo, glideFrom, glideTo, finalTempo } = part
  const before = Math.min(position, glideFrom) - entry
  const inside = Math.min(position, glideTo) - glideFrom
  const after = position - glideTo
  let time = start + before / tempo
  if (inside > 0) {
    const slope = (finalTempo - tempo) / (glideTo - glideFrom)
    time += Math.abs(slope) < 1e-12 ? inside / tempo : Math.log1p((slope * inside) / tempo) / slope
  }
  return after > 0 ? time + after / finalTempo : time
}

/** The other way around. */
export function positionAt(slot: Slot, time: number) {
  const { entry, tempo, glideFrom, glideTo, finalTempo } = slot.part
  const glideStart = timeAt(slot, glideFrom)
  if (time <= glideStart) return entry + (time - slot.start) * tempo
  const glideEnd = timeAt(slot, glideTo)
  if (time >= glideEnd) return glideTo + (time - glideEnd) * finalTempo
  const slope = (finalTempo - tempo) / (glideTo - glideFrom)
  return glideFrom + (tempo * Math.expm1(slope * (time - glideStart))) / slope
}

/** Index of the slot that leads at `time`: the first one not gone yet. */
export function slotAt({ slots }: Plan, time: number) {
  const index = slots.findIndex(({ end }) => time < end)
  return index < 0 ? slots.length - 1 : index
}
