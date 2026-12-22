import { COMMANDS, DECKS, PROCESSOR_NAME, RESULTS } from './protocol'
import type {
  Command,
  CommandResult,
  DeckId,
  DeckState,
  FromWorklet,
  Request,
  ToWorklet,
} from './protocol'

// TypeScript ships no types for the scope a worklet runs in.
declare const sampleRate: number
declare class AudioWorkletProcessor {
  readonly port: MessagePort
}
declare function registerProcessor(name: string, processor: unknown): void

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
}

const STATES_PER_SECOND = 30

class EngineProcessor extends AudioWorkletProcessor {
  private readonly wasm: Exports
  private readonly handle: number
  private readonly bufferAt: number
  private buffer: Float32Array
  private framesUntilState = 0

  constructor(options: { processorOptions: { module: WebAssembly.Module } }) {
    super()
    const instance = new WebAssembly.Instance(options.processorOptions.module)
    this.wasm = instance.exports as Exports
    this.handle = this.wasm.engine_new(sampleRate)
    this.bufferAt = this.wasm.engine_buffer(this.handle)
    this.buffer = this.mapBuffer()
    this.port.onmessage = (event: MessageEvent<ToWorklet>) => {
      const { id, request } = event.data
      this.post({ type: 'reply', id, result: this.handleRequest(request) })
    }
  }

  process(_inputs: Float32Array[][], outputs: Float32Array[][]) {
    const [left, right] = outputs[0]
    this.wasm.engine_render(this.handle, left.length)
    const buffer = this.currentBuffer()
    for (let i = 0; i < left.length; i++) {
      left[i] = buffer[i * 2]
      right[i] = buffer[i * 2 + 1]
    }
    this.framesUntilState -= left.length
    if (this.framesUntilState <= 0) {
      this.framesUntilState += sampleRate / STATES_PER_SECOND
      this.post({ type: 'state', state: { A: this.readState('A'), B: this.readState('B') } })
    }
    return true
  }

  private handleRequest(request: Request): CommandResult {
    const { wasm, handle } = this
    switch (request.type) {
      case 'command':
        return RESULTS[this.runCommand(request.command)]
      case 'beginTrack':
        wasm.engine_begin_track(handle, DECKS.indexOf(request.deck), request.frames)
        return 'ok'
      case 'pushSamples':
        this.currentBuffer().set(request.samples)
        wasm.engine_push_samples(handle, DECKS.indexOf(request.deck), request.samples.length)
        return 'ok'
      case 'finishTrack':
        wasm.engine_finish_track(handle, DECKS.indexOf(request.deck))
        return 'ok'
    }
  }

  private runCommand(command: Command): number {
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
        return run(COMMANDS[command.type])
      case 'seek':
        return run(COMMANDS.seek, command.seconds)
      case 'tempo':
        return run(COMMANDS.tempo, command.rate)
      case 'keyLock':
        return run(COMMANDS.keyLock, command.on ? 1 : 0)
      case 'grid':
        return command.grid
          ? run(COMMANDS.grid, command.grid.bpm, command.grid.firstBeat)
          : run(COMMANDS.clearGrid)
      case 'semitones':
      case 'gain':
      case 'crossfader':
        return run(COMMANDS[command.type], command.value)
    }
  }

  private readState(deck: DeckId): DeckState {
    const at = this.wasm.engine_state(this.handle, DECKS.indexOf(deck))
    const [loaded, playing, position, duration, tempo, underruns] = new Float64Array(
      this.wasm.memory.buffer,
      at,
      6,
    )
    return { loaded: loaded === 1, playing: playing === 1, position, duration, tempo, underruns }
  }

  /** Loading a track can grow the WASM memory, which detaches existing views. */
  private currentBuffer() {
    if (this.buffer.buffer !== this.wasm.memory.buffer) this.buffer = this.mapBuffer()
    return this.buffer
  }

  private mapBuffer() {
    return new Float32Array(this.wasm.memory.buffer, this.bufferAt, this.wasm.engine_buffer_len())
  }

  private post(message: FromWorklet) {
    this.port.postMessage(message)
  }
}

registerProcessor(PROCESSOR_NAME, EngineProcessor)
