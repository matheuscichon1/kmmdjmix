import { DECKS } from '../audio/protocol'
import type { DeckId } from '../audio/protocol'

export type Kind = 'button' | 'fader' | 'dial'
/** Messages are written as status and first byte, such as `90:0b`. */
export type Binding = {
  control: string
  from: string
  /** The message with the seven finer bits of a fader. It comes second. */
  fine?: string
  /** The dial counts from 64. Others count up from 0 and down from 128. */
  around64?: boolean
  invert?: boolean
}
export type ControlMap = Binding[]

type Entry = { name: string; label: string; kind: Kind }
const PER_DECK: Entry[] = [
  { name: 'play', label: 'Tocar ou pausar', kind: 'button' },
  { name: 'return', label: 'CUE (volta e para)', kind: 'button' },
  { name: 'sync', label: 'Sincronizar', kind: 'button' },
  { name: 'jog', label: 'Jog', kind: 'dial' },
  { name: 'tempo', label: 'Velocidade', kind: 'fader' },
  { name: 'volume', label: 'Volume', kind: 'fader' },
  { name: 'gain', label: 'Ganho', kind: 'fader' },
  { name: 'high', label: 'Agudo', kind: 'fader' },
  { name: 'mid', label: 'Médio', kind: 'fader' },
  { name: 'low', label: 'Grave', kind: 'fader' },
  { name: 'filter', label: 'Filtro', kind: 'fader' },
  ...Array.from({ length: 8 }, (_, i): Entry => ({ name: `cue${i + 1}`, label: `Cue ${i + 1}`, kind: 'button' })),
  { name: 'loop', label: 'Loop de 4 tempos', kind: 'button' },
  { name: 'halve', label: 'Loop pela metade', kind: 'button' },
  { name: 'double', label: 'Dobrar o loop', kind: 'button' },
  { name: 'fx', label: 'Ligar o efeito', kind: 'button' },
  { name: 'fxAmount', label: 'Intensidade do efeito', kind: 'fader' },
  { name: 'phones', label: 'Ouvir no fone', kind: 'button' },
  { name: 'load', label: 'Carregar a música marcada', kind: 'button' },
]
export type Target = { id: string; label: string; kind: Kind; deck: DeckId | null }
export const TARGETS: Target[] = [
  { id: 'crossfader', label: 'Crossfader', kind: 'fader', deck: null },
  { id: 'phonesVolume', label: 'Volume do fone', kind: 'fader', deck: null },
  { id: 'phonesMix', label: 'Fone ou mixagem', kind: 'fader', deck: null },
  { id: 'browse', label: 'Andar pela lista', kind: 'dial', deck: null },
  ...DECKS.flatMap((deck) =>
    PER_DECK.map(({ name, label, kind }) => ({ id: `${name}${deck}`, label, kind, deck })),
  ),
]
const KINDS = new Map(TARGETS.map(({ id, kind }) => [id, kind]))

const hex = (byte: number) => byte.toString(16).padStart(2, '0')
/** A released note is the same control as a pressed one. */
export const keyOf = ({ 0: status, 1: first }: ArrayLike<number>) =>
  `${hex(status >> 4 === 8 ? status + 16 : status)}:${hex(first)}`
const isNote = (key: string) => key[0] === '9'
/** Only notes and knobs matter here. Clocks and the like do not. */
export const isUseful = (data: ArrayLike<number>) => data.length === 3 && [8, 9, 11].includes(data[0] >> 4)

/** Puts the middle of the fader exactly at 0.5. */
function part(value: number, highest: number) {
  const middle = (highest + 1) / 2
  return value <= middle ? value / middle / 2 : 0.5 + (value - middle) / (highest - middle) / 2
}
const ticksOf = (value: number, around64 = false) =>
  around64 ? value - 64 : value < 64 ? value : value - 128

type Output = {
  press(id: string): void
  move(id: string, value: number): void
  turn(id: string, ticks: number): void
}

/** Turns a controller's messages into what the map says. */
export class Reader {
  private readonly from = new Map<string, Binding[]>()
  private readonly coarse = new Map<string, number>()
  private readonly down = new Set<string>()

  constructor(map: ControlMap, private readonly output: Output) {
    for (const binding of map)
      for (const key of [binding.from, binding.fine])
        if (key) this.from.set(key, [...(this.from.get(key) ?? []), binding])
  }

  read(data: ArrayLike<number>) {
    if (!isUseful(data)) return
    const key = keyOf(data)
    const value = data[0] >> 4 === 8 ? 0 : data[2]
    for (const binding of this.from.get(key) ?? []) {
      const { control } = binding
      const kind = KINDS.get(control)
      if (kind === 'button') this.button(control, key, value)
      else if (kind === 'dial') {
        const ticks = ticksOf(value, binding.around64)
        if (ticks !== 0) this.output.turn(control, binding.invert ? -ticks : ticks)
      } else if (kind === 'fader') this.fader(binding, key, value)
    }
  }

  private button(control: string, key: string, value: number) {
    const isDown = isNote(key) ? value > 0 : value >= 64
    if (isDown && !this.down.has(key)) this.output.press(control)
    if (isDown) this.down.add(key)
    else this.down.delete(key)
  }

  private fader({ control, from, fine, invert }: Binding, key: string, value: number) {
    let at: number
    if (!fine) at = part(value, 127)
    else if (key === from) return void this.coarse.set(from, value)
    else {
      const high = this.coarse.get(from)
      if (high === undefined) return
      at = part(high * 128 + value, 16_383)
    }
    this.output.move(control, invert ? 1 - at : at)
  }
}

const ENOUGH_TURNS = 6
/** How much of its way a fader must go, out of 127. */
const ENOUGH_WAY = 60

/** Finds out which part of the controller moves, and how it speaks. */
export class Learner {
  private readonly seen = new Map<string, number[]>()

  constructor(
    private readonly target: Target,
    private readonly ignored: (string | undefined)[] = [],
  ) {}

  /** The binding, as soon as it is certain. */
  hear(data: ArrayLike<number>): Binding | null {
    if (!isUseful(data)) return null
    const key = keyOf(data)
    if (this.ignored.includes(key)) return null
    const value = data[0] >> 4 === 8 ? 0 : data[2]
    const values = this.seen.get(key) ?? []
    values.push(value)
    this.seen.set(key, values)
    const { id: control, kind } = this.target
    if (kind === 'button') return value >= (isNote(key) ? 1 : 64) ? { control, from: key } : null
    if (isNote(key)) return null
    return kind === 'dial' ? this.dial(control, key, values) : this.fader(control, key)
  }

  /** The person was asked to turn it to the right. */
  private dial(control: string, from: string, values: number[]): Binding | null {
    if (values.length < ENOUGH_TURNS) return null
    const around64 = values.every((value) => value > 32 && value < 96)
    const sum = values.reduce((sum, value) => sum + ticksOf(value, around64), 0)
    if (sum === 0) return null
    return { control, from, ...(around64 ? { around64 } : {}), ...(sum < 0 ? { invert: true } : {}) }
  }

  /** The person was asked to move it from the lowest to the highest. */
  private fader(control: string, key: string): Binding | null {
    const [status, first] = key.split(':')
    const number = parseInt(first, 16)
    // Knobs 32 to 63 can be the finer half of 0 to 31.
    const main = `${status}:${hex(number - 32)}`
    const isFine = number >= 32 && number < 64 && this.seen.has(main)
    const from = isFine ? main : key
    const values = this.seen.get(from)!
    const way = values.at(-1)! - values[0]
    if (Math.abs(way) < ENOUGH_WAY) return null
    const other = `${status}:${hex(parseInt(from.split(':')[1], 16) + 32)}`
    const fine = parseInt(from.split(':')[1], 16) < 32 && this.seen.has(other) ? other : undefined
    return { control, from, ...(fine ? { fine } : {}), ...(way < 0 ? { invert: true } : {}) }
  }
}

/** One control does one thing, and one thing is done by the control learned last. */
export const learned = (map: ControlMap, binding: Binding): ControlMap => [
  ...map.filter(
    ({ control, from, fine }) =>
      control !== binding.control && from !== binding.from && (!fine || fine !== binding.fine),
  ),
  binding,
]
export const forget = (map: ControlMap, control: string) => map.filter((binding) => binding.control !== control)
