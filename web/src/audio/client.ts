import { decodeFile } from './decode'
import workletUrl from './engine.worklet.ts?worker&url'
import { PROCESSOR_NAME } from './protocol'
import type {
  Command,
  CommandResult,
  DeckId,
  EngineState,
  FromWorklet,
  Request,
  ToWorklet,
} from './protocol'

const SAMPLE_RATE = 48_000
/** One second of stereo. Must fit the buffer in `crates/engine-wasm`. */
const CHUNK_SAMPLES = SAMPLE_RATE * 2

/** The page's side of the audio engine. */
export class EngineClient {
  private nextId = 0
  private readonly waiting = new Map<number, (result: CommandResult) => void>()
  private readonly listeners = new Set<(state: EngineState) => void>()
  private readonly loads: Record<DeckId, number> = { A: 0, B: 0 }
  private transfer: Promise<unknown> = Promise.resolve()

  static async create(): Promise<EngineClient> {
    const context = new AudioContext({ sampleRate: SAMPLE_RATE, latencyHint: 'interactive' })
    const [module] = await Promise.all([
      WebAssembly.compileStreaming(fetch(`${import.meta.env.BASE_URL}engine.wasm`)),
      context.audioWorklet.addModule(workletUrl),
    ])
    const node = new AudioWorkletNode(context, PROCESSOR_NAME, {
      numberOfInputs: 0,
      outputChannelCount: [2],
      processorOptions: { module },
    })
    node.connect(context.destination)
    return new EngineClient(context, node)
  }

  private constructor(
    readonly context: AudioContext,
    private readonly node: AudioWorkletNode,
  ) {
    node.port.onmessage = ({ data }: MessageEvent<FromWorklet>) => {
      if (data.type === 'state') {
        this.listeners.forEach((listener) => listener(data.state))
      } else {
        this.waiting.get(data.id)?.(data.result)
        this.waiting.delete(data.id)
      }
    }
  }

  /**
   * Replaces the deck's track. Rejects with `DecodeError`, keeping the current
   * track. A newer load of the same deck silently wins over an older one.
   */
  async load(deck: DeckId, file: File): Promise<void> {
    void this.context.resume()
    const turn = ++this.loads[deck]
    const samples = await decodeFile(this.context, file)
    const send = async () => {
      if (turn !== this.loads[deck]) return
      await this.request({ type: 'beginTrack', deck, frames: samples.length / 2 })
      // One chunk at a time, so copying never delays an audio block.
      for (let at = 0; at < samples.length; at += CHUNK_SAMPLES) {
        const chunk = samples.slice(at, at + CHUNK_SAMPLES)
        await this.request({ type: 'pushSamples', deck, samples: chunk }, [chunk.buffer])
      }
      await this.request({ type: 'finishTrack', deck })
    }
    this.transfer = this.transfer.then(send)
    await this.transfer
  }

  send(command: Command): Promise<CommandResult> {
    if (command.type === 'play') void this.context.resume()
    return this.request({ type: 'command', command })
  }

  /** Called about 30 times per second. Returns the unsubscribe function. */
  onState(listener: (state: EngineState) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private request(request: Request, transfer: Transferable[] = []): Promise<CommandResult> {
    const id = this.nextId++
    return new Promise((resolve) => {
      this.waiting.set(id, resolve)
      this.node.port.postMessage({ id, request } satisfies ToWorklet, transfer)
    })
  }
}
