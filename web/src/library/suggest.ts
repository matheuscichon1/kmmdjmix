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

export function suggest(now: Playing, tracks: Track[]): Suggestion[] {
  const found: (Suggestion & { cost: number })[] = []
  for (const track of tracks) {
    if (track.id === now.id || track.status !== 'ready' || !track.bpm) continue
    // Half and double tempos share the pulse.
    const [bpm] = [track.bpm, track.bpm * 2, track.bpm / 2].sort(
      (a, b) => Math.abs(a - now.bpm) - Math.abs(b - now.bpm),
    )
    const change = bpm / now.bpm - 1
    if (Math.abs(change) > MOST_BPM_CHANGE) continue

    const move = now.key !== null && track.key !== null ? keyMove(now.key, track.key) : undefined
    if (move === null) continue
    const reasons = [move ? KEY_WORDS[move] : 'Tom desconhecido']
    let cost = (move ? KEY_COST[move] : 2) + (Math.abs(change) / MOST_BPM_CHANGE) * 1.5

    const difference = Math.round(bpm - now.bpm)
    reasons.push(difference === 0 ? 'mesmo BPM' : `${difference > 0 ? '+' : '−'}${Math.abs(difference)} BPM`)
    if (now.energy !== null && track.energy !== null) {
      const lift = track.energy - now.energy
      reasons.push(lift === 0 ? 'mesma energia' : lift > 0 ? 'sobe a energia' : 'baixa a energia')
      cost += Math.max(0, Math.abs(lift) - 1) * 0.6 + (lift < 0 ? 0.3 : 0)
    }
    found.push({ track, reason: reasons.join(' · '), cost })
  }
  return found.sort((a, b) => a.cost - b.cost)
}
