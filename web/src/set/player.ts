import { EngineClient } from '../audio/client'
import type { DeckId, EngineState } from '../audio/protocol'
import type { Track } from '../library/types'
import { positionAt, slotAt, timeAt } from './plan'
import type { Plan } from './plan'

/** Seconds of the set. */
export type Range = { from: number; to: number }
export type PlayerState = {
  status: 'stopped' | 'loading' | 'playing'
  time: number
  problem: string
}

const BARS_BEFORE = 8
const BARS_AFTER = 4
/** With less time than this before a mix, both tracks are loaded before starting. */
const TIME_TO_LOAD = 20

let engine: Promise<EngineClient> | undefined
/** Apart from the decks, so that a preview leaves them as they are. */
const getEngine = () =>
  (engine ??= EngineClient.create().catch((error) => {
    engine = undefined
    throw error
  }))

/** From 8 bars before the mix out of a slot to 4 bars after it. */
export function aroundMix(plan: Plan, index: number): Range {
  const slot = plan.slots[index]
  const bar = slot.bpm ? 240 / slot.bpm : 2
  return {
    from: Math.max(slot.start, slot.mixStart - BARS_BEFORE * bar),
    to: Math.min(plan.total, slot.mixEnd + BARS_AFTER * bar),
  }
}

/** Every mix of the set, joined where they touch. */
export function allMixes(plan: Plan): Range[] {
  const ranges: Range[] = []
  for (let i = 0; i < plan.slots.length - 1; i++) {
    const range = aroundMix(plan, i)
    const last = ranges.at(-1)
    if (last && range.from <= last.to) last.to = range.to
    else ranges.push(range)
  }
  return ranges
}

/** Plays a plan, or parts of it, loading each track in time. */
export class SetPlayer {
  private state: PlayerState = { status: 'stopped', time: 0, problem: '' }
  private readonly listeners = new Set<() => void>()
  /** Work begun before the latest `play` or `stop` must not touch the decks any more. */
  private turn = 0
  private readonly loaded = new Map<DeckId, string>()
  private stopListening: (() => void) | undefined

  constructor(private readonly open: (track: Track) => Promise<File | null>) {}

  readonly current = () => this.state
  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  async play(plan: Plan, ranges: Range[]) {
    if (ranges.length === 0) return
    const turn = this.begin()
    this.show({ status: 'loading', time: ranges[0].from, problem: '' })
    try {
      const client = await getEngine()
      await client.context.resume()
      for (const range of ranges) {
        if (turn !== this.turn) return
        this.show({ ...this.state, status: 'loading' })
        await client.stopSet()
        await this.playRange(client, plan, range, turn)
      }
      if (turn === this.turn) this.stop()
    } catch (error) {
      if (turn !== this.turn) return
      this.stop(error instanceof Error && error.name === 'Problem' ? error.message : 'Não consegui tocar o set.')
    }
  }

  stop(problem = '') {
    this.begin()
    this.show({ ...this.state, status: 'stopped', problem })
    void engine?.then((client) => client.stopSet())
  }

  /** Stops and lets the sound card go. */
  close() {
    this.stop()
    const { turn } = this
    void engine?.then(async (client) => {
      await client.stopSet()
      if (turn === this.turn) await client.context.suspend()
    })
  }

  private begin() {
    this.stopListening?.()
    this.stopListening = undefined
    return ++this.turn
  }

  private async playRange(client: EngineClient, plan: Plan, { from, to }: Range, turn: number) {
    const first = slotAt(plan, from)
    const slot = plan.slots[first]
    const ready = this.load(client, plan, first, turn)
    const next = ready.then(() => this.load(client, plan, first + 1, turn))
    next.catch(() => {}) // reported below
    await (slot.mixStart - from < TIME_TO_LOAD ? next : ready)
    if (turn !== this.turn) return
    await client.startSet(positionAt(slot, from))

    await new Promise<void>((resolve, reject) => {
      next.catch(reject)
      let part = first
      const finish = () => {
        this.stopListening?.()
        this.stopListening = undefined
        resolve()
      }
      const follow = ({ set }: EngineState) => {
        if (set.phase === 'finished') return finish()
        // The report may still be from before the start.
        if (set.phase !== 'playing' || !plan.slots[set.part]) return
        const time = timeAt(plan.slots[set.part], set.position)
        this.show({ status: 'playing', time: Math.min(time, plan.total), problem: '' })
        if (time >= to) return finish()
        if (set.part === part) return
        part = set.part
        this.load(client, plan, part + 1, turn).catch(reject)
      }
      this.stopListening = client.onState(follow)
    })
  }

  private async load(client: EngineClient, plan: Plan, index: number, turn: number) {
    const slot = plan.slots.at(index)
    if (!slot || turn !== this.turn) return
    const { track, part } = slot
    if (this.loaded.get(part.deck) !== track.id) {
      const file = await this.open(track)
      if (turn !== this.turn) return
      if (!file) throw problem(`Não encontrei o arquivo de ${track.title}. Abra a pasta ou o pendrive dela.`)
      this.loaded.delete(part.deck)
      let arrived
      try {
        arrived = await client.load(part.deck, file)
      } catch {
        throw problem(`Não consegui abrir ${track.title}.`)
      }
      if (!arrived) return // a newer load took the deck
      this.loaded.set(part.deck, track.id)
    }
    if (turn === this.turn) await client.conduct(part)
  }

  private show(state: PlayerState) {
    this.state = state
    this.listeners.forEach((listener) => listener())
  }
}

function problem(message: string) {
  const error = new Error(message)
  error.name = 'Problem'
  return error
}
