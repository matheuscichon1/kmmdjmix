import { controls } from './controls'
import type { Controls } from './controls'
import { isUseful, Reader } from './map'
import type { ControlMap } from './map'
import { presetFor } from './presets'

/** `blocked` pages may never use controllers; `refused` is the person's choice. */
export type MidiStatus = 'off' | 'asking' | 'on' | 'blocked' | 'refused' | 'missing'
export type MidiState = { status: MidiStatus; names: string[] }
export type Maps = Record<string, ControlMap>
type Listener = (name: string, data: Uint8Array) => void

const NOTE_ON = 9
const LIT = 0x7f

export const mapFor = (name: string, maps: Maps) => maps[name] ?? presetFor(name)?.map ?? []

/** The controllers that are plugged in. */
export class Midi {
  private state: MidiState = { status: 'off', names: [] }
  private readonly listeners = new Set<() => void>()
  private access?: MIDIAccess
  private maps: Maps = {}
  private readers = new Map<string, Reader>()
  private learner?: Listener
  private heard?: (control: string) => void
  /** True while buttons and dials must do nothing. */
  isResting = () => false

  constructor(private readonly target: Controls = controls) {
    target.onLight((id, on) => this.sendLight(id, on))
  }

  // For useSyncExternalStore.
  readonly current = () => this.state
  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  private set(state: Partial<MidiState>) {
    this.state = { ...this.state, ...state }
    for (const listener of this.listeners) listener()
  }

  /** The browser asks the person the first time. */
  async connect() {
    if (this.access || this.state.status === 'asking') return
    if (!navigator.requestMIDIAccess) return this.set({ status: 'missing' })
    this.set({ status: 'asking' })
    try {
      this.access = await navigator.requestMIDIAccess({ sysex: false })
    } catch (error) {
      const isBlocked = error instanceof DOMException && /policy/i.test(error.message)
      return this.set({ status: isBlocked ? 'blocked' : 'refused' })
    }
    this.access.onstatechange = () => this.refresh()
    this.refresh()
  }

  /** Connects without a question if the person has already said yes. */
  async reconnect() {
    try {
      const { state } = await navigator.permissions.query({ name: 'midi' as PermissionName })
      if (state === 'granted') await this.connect()
    } catch {
      // Browsers that cannot tell wait for the person's click.
    }
  }

  setMaps(maps: Maps) {
    this.maps = maps
    this.makeReaders()
  }

  /** Hands every message to `learner` in place of the decks. */
  listen(learner: Listener) {
    this.learner = learner
    return () => {
      if (this.learner === learner) this.learner = undefined
    }
  }

  /** Tells which control was used, for the person to check the map. */
  onUse(heard: (control: string) => void) {
    this.heard = heard
    return () => {
      if (this.heard === heard) this.heard = undefined
    }
  }

  private refresh() {
    const inputs = [...this.access!.inputs.values()].filter(({ state }) => state === 'connected')
    for (const input of inputs)
      input.onmidimessage = ({ data }) => data && this.receive(input.name ?? '', data)
    const names = [...new Set(inputs.map(({ name }) => name ?? ''))]
    if (names.join('\n') !== this.state.names.join('\n')) this.target.letGo()
    this.set({ status: 'on', names })
    this.makeReaders()
  }

  private makeReaders() {
    this.readers = new Map(this.state.names.map((name) => [name, this.reader(name)]))
    for (const { control } of this.state.names.flatMap((name) => mapFor(name, this.maps)))
      this.sendLight(control, this.target.isLit(control))
  }

  private reader(name: string) {
    const { target } = this
    return new Reader(mapFor(name, this.maps), {
      press: (id) => {
        this.heard?.(id)
        if (!this.isResting()) target.press(id)
      },
      move: (id, value) => {
        this.heard?.(id)
        target.move(id, value)
      },
      turn: (id, ticks) => {
        this.heard?.(id)
        if (!this.isResting() || id === 'browse') target.turn(id, ticks)
      },
    })
  }

  private receive(name: string, data: Uint8Array) {
    if (!isUseful(data)) return
    if (this.learner) this.learner(name, data)
    else this.readers.get(name)?.read(data)
  }

  /** Most controllers light a button when they get back the note it sends. */
  private sendLight(id: string, on: boolean) {
    for (const output of this.access?.outputs.values() ?? []) {
      if (output.state !== 'connected') continue
      for (const { control, from } of mapFor(output.name ?? '', this.maps)) {
        const [status, first] = from.split(':').map((byte) => parseInt(byte, 16))
        if (control === id && status >> 4 === NOTE_ON) output.send([status, first, on ? LIT : 0])
      }
    }
  }
}

export const midi = new Midi()
