import { DEFAULT_OUTPUT, MODES, OutputError } from './outputs'
import type { Mode, Output, OutputProblem, Router } from './outputs'

export type Card = { id: string; name: string }
export type SoundState = {
  /** What the person chose. Kept on this computer, because other ones have other cards. */
  output: Output
  /** Empty names mean that the browser still hides them. */
  cards: Card[]
  problem: OutputProblem | null
}
const KEY = 'kmmdjmix-output'

function saved(): Output {
  try {
    const { mode, main, phones } = JSON.parse(localStorage.getItem(KEY)!)
    if (MODES.includes(mode as Mode)) return { mode, main: String(main), phones: String(phones) }
  } catch {
    // Nothing was saved, or the page may not save.
  }
  return DEFAULT_OUTPUT
}

/** Says where the sound goes, and follows cards that come and go. */
export class SoundCards {
  private state: SoundState = { output: saved(), cards: [], problem: null }
  private readonly listeners = new Set<() => void>()
  private readonly routers = new Set<Router>()
  private isStarted = false

  // For useSyncExternalStore.
  readonly current = () => this.state
  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  private set(state: Partial<SoundState>) {
    this.state = { ...this.state, ...state }
    for (const listener of this.listeners) listener()
  }

  async attach(router: Router) {
    this.routers.add(router)
    if (!this.isStarted) {
      this.isStarted = true
      navigator.mediaDevices?.addEventListener('devicechange', () => void this.follow())
      await this.look()
    }
    await this.apply([router])
  }

  async choose(output: Output) {
    try {
      localStorage.setItem(KEY, JSON.stringify(output))
    } catch {
      // It lasts until the page closes.
    }
    this.set({ output })
    await this.apply(this.routers)
  }

  /** The browser names the cards only after the person lets it use the microphone. */
  async reveal() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      for (const track of stream.getTracks()) track.stop()
    } catch {
      return false
    }
    await this.look()
    return this.state.cards.some(({ name }) => name)
  }

  private async look() {
    const all = (await navigator.mediaDevices?.enumerateDevices().catch(() => [])) ?? []
    const cards = all
      .filter(({ kind, deviceId }) => kind === 'audiooutput' && deviceId !== 'default' && deviceId !== 'communications')
      .map(({ deviceId, label }) => ({ id: deviceId, name: label }))
    this.set({ cards })
  }

  private async follow() {
    const had = this.missing()
    await this.look()
    // A change to some other card must not disturb what is playing.
    if (this.missing() !== had || this.state.problem) await this.apply(this.routers)
  }

  private missing() {
    const { output, cards } = this.state
    if (!cards.some(({ name }) => name)) return false // they cannot be told apart yet
    const wanted = output.mode === 'pair' ? [output.main, output.phones] : [output.main]
    return wanted.some((id) => id && !cards.some((card) => card.id === id))
  }

  private async apply(routers: Iterable<Router>) {
    const isMissing = this.missing()
    let problem: OutputProblem | null = isMissing ? 'missing' : null
    for (const router of routers)
      await router.set(isMissing ? DEFAULT_OUTPUT : this.state.output).catch((error) => {
        problem = error instanceof OutputError ? error.problem : 'failed'
      })
    this.set({ problem })
  }
}

export const soundCards = new SoundCards()
