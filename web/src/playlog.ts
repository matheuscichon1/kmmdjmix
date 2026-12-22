/** Cueing a track is not playing it. */
const PLAYED_AFTER_MS = 30_000
/** Level above which a deck can be heard, about -60 dB. */
export const AUDIBLE = 0.001

type OnDeck = { track: string | undefined; heard: boolean }
type Progress = { track: string; heardMs: number; startedAt: number }

/** Tells which tracks were really played, from what each deck is doing. */
export class PlayLog {
  private last: number | undefined
  private readonly progress: (Progress | undefined)[] = []

  /** Call it often. Returns the tracks that have now played for long enough. */
  update(now: number, decks: OnDeck[]) {
    const passed = now - (this.last ?? now)
    this.last = now
    const played: { track: string; startedAt: number }[] = []
    decks.forEach(({ track, heard }, deck) => {
      if (!track || !heard) return
      let current = this.progress[deck]
      if (current?.track !== track)
        current = this.progress[deck] = { track, heardMs: 0, startedAt: now }
      else {
        const before = current.heardMs
        current.heardMs += passed
        if (before < PLAYED_AFTER_MS && current.heardMs >= PLAYED_AFTER_MS)
          played.push({ track, startedAt: current.startedAt })
      }
    })
    return played
  }
}
