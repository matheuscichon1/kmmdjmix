import { decodeFile } from './decode'
import { Router } from './outputs'
import { soundCards } from './sound-cards'
import { WaveformBuilder } from './waveform'
import type { Waveform } from './waveform'
import workletUrl from './engine.worklet.ts?worker&url'
import { PROCESSOR_NAME } from './protocol'
import type {
  Command,
  CommandResult,
  DeckId,
  EngineState,
  FromWorklet,
  Part,
  Request,
  ToWorklet,
} from './protocol'

const SAMPLE_RATE = 48_000
/**
 * The browser's default is 10 ms, which leaves too little room when the computer
 * is briefly busy. Commands are heard a little later in exchange.
 */
const LATENCY_SECONDS = 0.025
/**
 * Half a second of stereo. Copying a whole second takes about as long as an audio
 * block lasts, and the other deck may be playing.
 */
const CHUNK_SAMPLES = SAMPLE_RATE

// Newer than TypeScript's own types.
type ContextWithStats = AudioContext & { playbackStats?: { underrunEvents: number } }

/** The page's side of the audio engine. */
export class EngineClient {
  private nextId = 0
  private readonly waiting = new Map<number, (result: CommandResult) => void>()
  private readonly listeners = new Set<(state: EngineState) => void>()
  private readonly loads: Record<DeckId, number> = { A: 0, B: 0 }
  private onRecorded: ((samples: Float32Array) => void) | undefined
  private transfer: Promise<unknown> = Promise.resolve()

  static async create(): Promise<EngineClient> {
    const context = new AudioContext({ sampleRate: SAMPLE_RATE, latencyHint: LATENCY_SECONDS })
    const [module] = await Promise.all([
      WebAssembly.compileStreaming(fetch(`${import.meta.env.BASE_URL}engine.wasm`)),
      context.audioWorklet.addModule(workletUrl),
    ])
    const node = new AudioWorkletNode(context, PROCESSOR_NAME, {
      numberOfInputs: 0,
      numberOfOutputs: 2, // the mix and the headphones
      outputChannelCount: [2, 2],
      processorOptions: { module },
    })
    const router = new Router(context, node)
    // Not awaited: a card that does not answer must not keep the app from opening.
    void soundCards.attach(router)
    return new EngineClient(context, node, router)
  }

  private constructor(
    readonly context: AudioContext,
    private readonly node: AudioWorkletNode,
    private readonly router: Router,
  ) {
    node.port.onmessage = ({ data }: MessageEvent<FromWorklet>) => {
      if (data.type === 'state') {
        this.listeners.forEach((listener) => listener(data.state))
      } else if (data.type === 'recorded') {
        this.onRecorded?.(data.samples)
      } else {
        this.waiting.get(data.id)?.(data.result)
        this.waiting.delete(data.id)
      }
    }
  }

  /**
   * Replaces the deck's track with a file, or with stereo at the context's rate. Rejects with `DecodeError`, keeping the current
   * track. Resolves to the track's waveform, or to nothing when a newer load of
   * the same deck took its place before this one reached the deck.
   */
  async load(deck: DeckId, sound: File | Float32Array): Promise<Waveform | undefined> {
    void this.context.resume()
    const turn = ++this.loads[deck]
    const samples = sound instanceof File ? await decodeFile(this.context, sound) : sound
    const send = async () => {
      if (turn !== this.loads[deck]) return undefined
      await this.request({ type: 'beginTrack', deck, frames: samples.length / 2 })
      const builder = new WaveformBuilder(samples.length / 2)
      // One chunk at a time, so copying never delays an audio block.
      for (let at = 0; at < samples.length; at += CHUNK_SAMPLES) {
        const chunk = samples.slice(at, at + CHUNK_SAMPLES)
        builder.push(chunk)
        await this.request({ type: 'pushSamples', deck, samples: chunk }, [chunk.buffer])
      }
      await this.request({ type: 'finishTrack', deck })
      return builder.waveform
    }
    const sent = this.transfer.then(send)
    this.transfer = sent
    return sent
  }

  send(command: Command): Promise<CommandResult> {
    if (command.type === 'play') void this.context.resume()
    return this.request({ type: 'command', command })
  }

  testOutput(which: 'main' | 'phones') {
    void this.context.resume()
    this.router.test(which)
  }

  /** Hands over the next track of a set. It must be on its deck already. */
  async conduct(part: Part) {
    await this.request({ type: 'conduct', part })
  }

  async startSet(position: number) {
    void this.context.resume()
    await this.request({ type: 'startSet', position })
  }

  async stopSet() {
    await this.request({ type: 'stopSet' })
  }

  /** Passes on the mix, as interleaved stereo, until `stopRecording`. */
  async startRecording(onSamples: (samples: Float32Array) => void) {
    this.onRecorded = onSamples
    await this.request({ type: 'record', on: true })
  }

  /** Resolves once the last samples were passed on. */
  async stopRecording() {
    await this.request({ type: 'record', on: false })
    this.onRecorded = undefined
  }

  /** Called about 30 times per second. Returns the unsubscribe function. */
  onState(listener: (state: EngineState) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /**
   * Times the audio went silent because the computer fell behind. The engine
   * cannot see this itself: only the browser knows that a deadline was missed.
   */
  audioFailures(): number {
    return (this.context as ContextWithStats).playbackStats?.underrunEvents ?? 0
  }

  /** Called if the audio engine stops for good. */
  onCrash(listener: () => void) {
    this.node.onprocessorerror = listener
  }

  private request(request: Request, transfer: Transferable[] = []): Promise<CommandResult> {
    const id = this.nextId++
    return new Promise((resolve) => {
      this.waiting.set(id, resolve)
      this.node.port.postMessage({ id, request } satisfies ToWorklet, transfer)
    })
  }
}
