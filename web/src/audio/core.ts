import { COMMANDS, DECKS, MIX_KINDS, SET_PHASES } from './protocol'
import type { Command, DeckId, DeckState, EngineState, Part, SetState } from './protocol'

type Exports = {
  memory: WebAssembly.Memory
  engine_new(sampleRate: number): number
  engine_buffer(handle: number): number
  engine_buffer_len(): number
  engine_render(handle: number, frames: number): void
  engine_begin_track(handle: number, deck: number, frames: number): void
  engine_push_samples(handle: number, deck: number, len: number): void
  engine_finish_track(handle: number, deck: number): void
  engine_command(handle: number, kind: number, deck: number, a: number, b: number): number
  engine_state(handle: number, deck: number): number
  engine_meters(handle: number): number
  engine_conduct(handle: number, deck: number, id: number, mix: number, ...values: number[]): void
  engine_start_set(handle: number, seconds: number): void
  engine_stop_set(handle: number): void
  engine_set_state(handle: number): number
}

/** The engine itself, for the thread that owns it. */
export class Core {
  private readonly wasm: Exports
  private readonly handle: number
  private readonly bufferAt: number
  private buffer: Float32Array
  /** Kept between calls: garbage on the audio thread is collected while it should play. */
  private block: Float32Array
  private cue: Float32Array

  constructor(module: WebAssembly.Module, sampleRate: number) {
    this.wasm = new WebAssembly.Instance(module).exports as Exports
    this.handle = this.wasm.engine_new(sampleRate)
    this.bufferAt = this.wasm.engine_buffer(this.handle)
    this.buffer = this.mapBuffer()
    this.block = this.cue = this.buffer.subarray(0, 0)
  }

  /** Interleaved stereo, valid until the next call of any kind. */
  render(frames: number): Float32Array {
    this.wasm.engine_render(this.handle, frames)
    const buffer = this.currentBuffer()
    if (this.block.buffer !== buffer.buffer || this.block.length !== frames * 2) {
      this.block = buffer.subarray(0, frames * 2)
      this.cue = buffer.subarray(frames * 2, frames * 4)
    }
    return this.block
  }

  /** What the headphones play during the block just rendered. */
  phones = () => this.cue

  beginTrack(deck: DeckId, frames: number) {
    this.wasm.engine_begin_track(this.handle, DECKS.indexOf(deck), frames)
  }

  /** At most a second at a time. */
  pushSamples(deck: DeckId, samples: Float32Array) {
    this.currentBuffer().set(samples)
    this.wasm.engine_push_samples(this.handle, DECKS.indexOf(deck), samples.length)
  }

  finishTrack(deck: DeckId) {
    this.wasm.engine_finish_track(this.handle, DECKS.indexOf(deck))
  }

  conduct(part: Part) {
    this.wasm.engine_conduct(
      this.handle, DECKS.indexOf(part.deck), part.id, MIX_KINDS.indexOf(part.mix), part.gain,
      part.entry, part.exit, part.mixSeconds, part.barSeconds,
      part.tempo, part.glideFrom, part.glideTo, part.finalTempo,
    )
  }

  startSet(position: number) {
    this.wasm.engine_start_set(this.handle, position)
  }

  stopSet() {
    this.wasm.engine_stop_set(this.handle)
  }

  setState(): SetState {
    const at = this.wasm.engine_set_state(this.handle)
    const [phase, part, position, mixing] = this.numbers(at, 4)
    return { phase: SET_PHASES[phase], part, position, isMixing: mixing === 1 }
  }

  state(): EngineState {
    const [levelA, levelB, master] = this.numbers(this.wasm.engine_meters(this.handle), 3)
    return {
      A: this.deckState('A', levelA),
      B: this.deckState('B', levelB),
      master,
      set: this.setState(),
    }
  }

  /** Returns an index into `RESULTS`. */
  command(command: Command): number {
    const run = (kind: number, a = 0, b = 0) =>
      this.wasm.engine_command(
        this.handle,
        kind,
        'deck' in command ? DECKS.indexOf(command.deck) : 0,
        a,
        b,
      )
    switch (command.type) {
      case 'play':
      case 'pause':
      case 'sync':
      case 'clearLoop':
        return run(COMMANDS[command.type])
      case 'seek':
      case 'jump':
        return run(COMMANDS[command.type], command.seconds)
      case 'loop':
        return run(COMMANDS.loop, command.from, command.to)
      case 'eq':
        return run(COMMANDS[command.band], command.value)
      case 'fx':
        return run(COMMANDS[command.fx], command.beats)
      case 'tempo':
        return run(COMMANDS.tempo, command.rate)
      case 'cue':
        return run(COMMANDS.cue, command.on ? 1 : 0)
      case 'keyLock':
        return run(COMMANDS.keyLock, command.on ? 1 : 0)
      case 'grid':
        return command.grid
          ? run(COMMANDS.grid, command.grid.bpm, command.grid.firstBeat)
          : run(COMMANDS.clearGrid)
      case 'semitones':
      case 'gain':
      case 'filter':
      case 'fxAmount':
      case 'crossfader':
      case 'volume':
      case 'cueMix':
      case 'cueVolume':
        return run(COMMANDS[command.type], command.value)
    }
  }

  private deckState(deck: DeckId, level: number): DeckState {
    const at = this.wasm.engine_state(this.handle, DECKS.indexOf(deck))
    const [loaded, playing, position, duration, tempo, underruns, from, to] = this.numbers(at, 8)
    return {
      loaded: loaded === 1,
      playing: playing === 1,
      position,
      duration,
      tempo,
      underruns,
      loop: from === to ? null : { from, to },
      level,
    }
  }

  /** Loading a track can grow the WASM memory, which detaches existing views. */
  private currentBuffer() {
    if (this.buffer.buffer !== this.wasm.memory.buffer) this.buffer = this.mapBuffer()
    return this.buffer
  }

  private mapBuffer() {
    return new Float32Array(this.wasm.memory.buffer, this.bufferAt, this.wasm.engine_buffer_len())
  }

  private numbers(at: number, count: number) {
    return new Float64Array(this.wasm.memory.buffer, at, count)
  }
}
