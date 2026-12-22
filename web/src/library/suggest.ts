import { keyMove } from './camelot'
import type { KeyMove } from './camelot'
import type { Track } from './types'

/** Further apart than this and the change of speed is easy to hear. */
const MOST_BPM_CHANGE = 0.06

const KEY_WORDS: Record<KeyMove, string> = {
  same: 'Mesmo tom',
  up: 'Tom sobe',
  down: 'Tom relaxa',
  mood: 'Muda o clima',
}
const KEY_COST: Record<KeyMove, number> = { same: 0, up: 0.5, down: 0.7, mood: 0.8 }

/** The deck as it sounds now, with speed and semitones applied. */
export type Playing = { id: string; bpm: number; key: number | null; energy: number | null }
export type Suggestion = { track: Track; reason: string }

export type Match = { cost: number; bpm: number; move: KeyMove | undefined }

/** How well `track` follows what is playing, or null when it does not. Lower costs are better. */
export function match(now: Playing, track: Track): Match | null {
  if (!track.bpm) return null
  const bpm = nearBpm(track.bpm, now.bpm)
  const change = Math.abs(bpm / now.bpm - 1)
  if (change > MOST_BPM_CHANGE) return null
  const move = now.key !== null && track.key !== null ? keyMove(now.key, track.key) : undefined
  if (move === null) return null
  let cost = (move ? KEY_COST[move] : 2) + (change / MOST_BPM_CHANGE) * 1.5
  if (now.energy !== null && track.energy !== null) {
    const lift = track.energy - now.energy
    cost += Math.max(0, Math.abs(lift) - 1) * 0.6 + (lift < 0 ? 0.3 : 0)
  }
  return { cost, bpm, move }
}

/** Half and double tempos share the pulse. */
export function nearBpm(bpm: number, target: number) {
  const distance = (value: number) => Math.abs(value - target)
  const best = distance(bpm * 2) < distance(bpm) ? bpm * 2 : bpm
  return distance(bpm / 2) < distance(best) ? bpm / 2 : best
}

export function reasonFor(now: Playing, track: Track, { bpm, move }: Match) {
  const reasons = [move ? KEY_WORDS[move] : 'Tom desconhecido']
  const difference = Math.round(bpm - now.bpm)
  reasons.push(difference === 0 ? 'mesmo BPM' : `${difference > 0 ? '+' : '−'}${Math.abs(difference)} BPM`)
  if (now.energy !== null && track.energy !== null) {
    const lift = track.energy - now.energy
    reasons.push(lift === 0 ? 'mesma energia' : lift > 0 ? 'sobe a energia' : 'baixa a energia')
  }
  return reasons.join(' · ')
}

export function suggest(now: Playing, tracks: Track[]): Suggestion[] {
  return tracks
    .filter(({ id, status }) => id !== now.id && status === 'ready')
    .flatMap((track) => {
      const found = match(now, track)
      return found ? [{ track, found }] : []
    })
    .sort((a, b) => a.found.cost - b.found.cost)
    .map(({ track, found }) => ({ track, reason: reasonFor(now, track, found) }))
}
