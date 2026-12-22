import { match, nearBpm, reasonFor } from '../library/suggest'
import type { Playing, Suggestion } from '../library/suggest'
import type { Track } from '../library/types'
import type { Plan, Slot } from './plan'

export type Wish = { minutes: number; from: number; to: number; first?: string }
export type Proposal = { ids: string[]; seconds: number }

/** Sets kept at each step of the search. */
const WIDTH = 24
const MIX_BARS = 16
/** Room outside the asked tempos. */
const BPM_ROOM = 0.03
/** Keys that clash are a last resort. */
const CLASH_COST = 6
const COST_PER_MINUTE_OFF = 1.5
const PLAN_B = 3

type Draft = { tracks: Track[]; seconds: number; cost: number }

/** Most sets start easy, peak near the end and then ease off. */
const energyAt = (way: number) => (way < 0.8 ? 2.5 + (way / 0.8) * 2 : 4.5 - (way - 0.8) * 5)

/** An order for about `minutes`, going from one tempo to another. */
export function proposeSet(tracks: Track[], { minutes, from, to, first }: Wish): Proposal {
  const wanted = minutes * 60
  const lowest = Math.min(from, to) * (1 - BPM_ROOM)
  const highest = Math.max(from, to) * (1 + BPM_ROOM)
  const pool = tracks.flatMap((track) => {
    if (track.status !== 'ready' || !track.bpm) return []
    const bpm = nearBpm(track.bpm, (from + to) / 2)
    return bpm >= lowest && bpm <= highest ? [{ track, bpm }] : []
  })

  const misfit = ({ track, bpm }: (typeof pool)[number], seconds: number) => {
    const way = Math.min(1, seconds / wanted)
    const tempo = from + (to - from) * way
    const energy = track.energy === null ? 0.5 : Math.abs(track.energy - energyAt(way)) * 0.5
    return (Math.abs(bpm - tempo) / tempo / BPM_ROOM) * 1.5 + energy
  }
  const lasts = (track: Track) => Math.max(1, track.seconds - (MIX_BARS * 240) / track.bpm!)
  const score = (draft: Draft) =>
    draft.cost / draft.tracks.length +
    (Math.abs(draft.seconds - wanted) / 60) * COST_PER_MINUTE_OFF

  const opening = first ? tracks.find(({ id }) => id === first) : undefined
  let drafts: Draft[] = (opening?.bpm ? [{ track: opening, bpm: opening.bpm }] : pool).map((one) => ({
    tracks: [one.track],
    seconds: one.track.seconds, // the last one plays to its end, so count one in full
    cost: misfit(one, 0),
  }))
  let best: Draft | undefined
  while (drafts.length > 0) {
    drafts = drafts.sort((a, b) => a.cost - b.cost).slice(0, WIDTH)
    for (const draft of drafts) if (!best || score(draft) < score(best)) best = draft
    drafts = drafts
      .filter(({ seconds }) => seconds < wanted)
      .flatMap((draft) => {
        const last = draft.tracks.at(-1)!
        const now: Playing = { ...last, bpm: last.bpm! }
        const used = new Set(draft.tracks)
        return pool
          .filter(({ track }) => !used.has(track))
          .map((one) => ({
            one,
            cost:
              draft.cost +
              misfit(one, draft.seconds) +
              (match(now, one.track)?.cost ?? CLASH_COST),
          }))
          .sort((a, b) => a.cost - b.cost)
          .slice(0, WIDTH)
          .map(({ one, cost }) => ({
            tracks: [...draft.tracks, one.track],
            seconds: draft.seconds + lasts(one.track),
            cost,
          }))
      })
  }
  return { ids: best?.tracks.map(({ id }) => id) ?? [], seconds: best?.seconds ?? 0 }
}

/** Up to three tracks that fit between two others, and why. */
export function planB(
  before: Playing | undefined,
  after: Playing | undefined,
  tracks: Track[],
  used: ReadonlySet<string>,
): Suggestion[] {
  const anchor = before ?? after
  if (!anchor) return []
  return tracks
    .filter(({ id, status }) => status === 'ready' && !used.has(id))
    .flatMap((track) => {
      const first = match(anchor, track)
      if (!first) return []
      const out = before && after && track.bpm ? match({ ...track, bpm: track.bpm }, asTrack(after, track)) : first
      return out ? [{ track, first, cost: first.cost + out.cost }] : []
    })
    .sort((a, b) => a.cost - b.cost)
    .slice(0, PLAN_B)
    .map(({ track, first }) => ({ track, reason: reasonFor(anchor, track, first) }))
}

const asTrack = (playing: Playing, shape: Track): Track => ({ ...shape, ...playing })

/** What sounds before and after a place in the set, at the tempo it has there. */
export function neighbours({ slots }: Plan, place: number) {
  const playing = (slot: Slot | undefined): Playing | undefined =>
    slot?.bpm ? { id: slot.track.id, bpm: slot.bpm, key: slot.track.key, energy: slot.track.energy } : undefined
  return { before: playing(slots[place - 1]), after: playing(slots[place + 1]) }
}
