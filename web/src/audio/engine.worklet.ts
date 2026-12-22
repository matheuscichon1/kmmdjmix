import { Core } from './core'
import { PROCESSOR_NAME, RESULTS } from './protocol'
import type { CommandResult, FromWorklet, Request, ToWorklet } from './protocol'

// TypeScript ships no types for the scope a worklet runs in.
declare const sampleRate: number
declare class AudioWorkletProcessor {
  readonly port: MessagePort
}
declare function registerProcessor(name: string, processor: unknown): void

const STATES_PER_SECOND = 30
/** Half a second. */
const RECORDED_SAMPLES = 48_000

class EngineProcessor extends AudioWorkletProcessor {
  private readonly core: Core
  private framesUntilState = 0
  private recording: Float32Array<ArrayBuffer> | undefined
  private recorded = 0

  constructor(options: { processorOptions: { module: WebAssembly.Module } }) {
    super()
    this.core = new Core(options.processorOptions.module, sampleRate)
    this.port.onmessage = (event: MessageEvent<ToWorklet>) => {
      const { id, request } = event.data
      this.post({ type: 'reply', id, result: this.handleRequest(request) })
    }
  }

  process(_inputs: Float32Array[][], outputs: Float32Array[][]) {
    const [left, right] = outputs[0]
    const [cueLeft, cueRight] = outputs[1]
    const buffer = this.core.render(left.length)
    const phones = this.core.phones()
    for (let i = 0; i < left.length; i++) {
      left[i] = buffer[i * 2]
      right[i] = buffer[i * 2 + 1]
      cueLeft[i] = phones[i * 2]
      cueRight[i] = phones[i * 2 + 1]
    }
    if (this.recording) this.record(buffer)
    this.framesUntilState -= left.length
    if (this.framesUntilState <= 0) {
      this.framesUntilState += sampleRate / STATES_PER_SECOND
      const state = this.core.state()
      this.post({ type: 'state', state })
    }
    return true
  }

  private handleRequest(request: Request): CommandResult {
    const { core } = this
    switch (request.type) {
      case 'command':
        return RESULTS[core.command(request.command)]
      case 'beginTrack':
        core.beginTrack(request.deck, request.frames)
        return 'ok'
      case 'pushSamples':
        core.pushSamples(request.deck, request.samples)
        return 'ok'
      case 'finishTrack':
        core.finishTrack(request.deck)
        return 'ok'
      case 'conduct':
        core.conduct(request.part)
        return 'ok'
      case 'startSet':
        core.startSet(request.position)
        return 'ok'
      case 'stopSet':
        core.stopSet()
        return 'ok'
      case 'record':
        this.sendRecorded()
        this.recording = request.on ? new Float32Array(RECORDED_SAMPLES) : undefined
        return 'ok'
    }
  }

  private record(samples: Float32Array) {
    const recording = this.recording!
    if (this.recorded + samples.length > recording.length) {
      this.sendRecorded()
      this.recording = new Float32Array(RECORDED_SAMPLES)
    }
    this.recording!.set(samples, this.recorded)
    this.recorded += samples.length
  }

  private sendRecorded() {
    if (!this.recording || this.recorded === 0) return
    const samples = this.recording.subarray(0, this.recorded)
    this.recorded = 0
    this.port.postMessage({ type: 'recorded', samples } satisfies FromWorklet, [samples.buffer])
  }

  private post(message: FromWorklet) {
    this.port.postMessage(message)
  }
}

registerProcessor(PROCESSOR_NAME, EngineProcessor)
