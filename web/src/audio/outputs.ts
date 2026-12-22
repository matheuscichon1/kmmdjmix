export const MODES = ['single', 'four', 'split', 'pair'] as const
export type Mode = (typeof MODES)[number]
/** Sound cards by the browser's id. An empty one is the system's choice. */
export type Output = { mode: Mode; main: string; phones: string }
export const DEFAULT_OUTPUT: Output = { mode: 'single', main: '', phones: '' }

export type OutputProblem = 'missing' | 'stereoOnly' | 'failed'
export class OutputError extends Error {
  constructor(readonly problem: OutputProblem) {
    super(problem)
  }
}

const TEST_SECONDS = 0.6
type Context = BaseAudioContext & { setSinkId?: (id: string) => Promise<void>; sinkId?: string }

/** Carries the mix (output 0 of `source`) and the headphones (output 1) to the sound cards. */
export class Router {
  private readonly main: GainNode
  private readonly phones: GainNode
  private between: AudioNode[] = []
  private second: HTMLAudioElement | undefined
  private turn: Promise<unknown> = Promise.resolve()

  constructor(private readonly context: Context, source: AudioNode) {
    this.main = context.createGain()
    this.phones = context.createGain()
    source.connect(this.main, 0)
    source.connect(this.phones, 1)
    this.main.connect(context.destination)
  }

  /** Goes back to plain stereo and rejects with `OutputError` when it cannot be done. */
  set(output: Output): Promise<void> {
    const change = this.turn.then(async () => {
      try {
        await this.connect(output)
      } catch (error) {
        await this.connect(DEFAULT_OUTPUT).catch(() => {})
        if (error instanceof OutputError) throw error
        throw new OutputError((error as Error).name === 'NotFoundError' ? 'missing' : 'failed')
      }
    })
    this.turn = change.catch(() => {})
    return change
  }

  /** A short tone, to find out which speaker is which. */
  test(which: 'main' | 'phones') {
    const { context } = this
    const tone = context.createOscillator()
    const level = context.createGain()
    const start = context.currentTime
    tone.frequency.value = which === 'main' ? 440 : 660
    level.gain.setValueAtTime(0, start)
    level.gain.linearRampToValueAtTime(0.15, start + 0.02)
    level.gain.setValueAtTime(0.15, start + TEST_SECONDS - 0.05)
    level.gain.linearRampToValueAtTime(0, start + TEST_SECONDS)
    tone.connect(level).connect(this[which])
    tone.start()
    tone.stop(start + TEST_SECONDS)
    tone.onended = () => level.disconnect()
  }

  private async connect({ mode, main, phones }: Output) {
    const { context } = this
    if (context.setSinkId && context.sinkId !== main) await context.setSinkId(main)
    const { destination } = context
    if (mode === 'four' && destination.maxChannelCount < 4) throw new OutputError('stereoOnly')

    this.main.disconnect()
    this.phones.disconnect()
    for (const node of this.between) node.disconnect()
    this.between = []
    this.second?.pause()
    this.second = undefined
    const channels = mode === 'four' ? 4 : 2
    if (destination.channelCount !== channels) destination.channelCount = channels
    destination.channelInterpretation = mode === 'four' ? 'discrete' : 'speakers'

    if (mode === 'four') this.joinPairs()
    else if (mode === 'split') this.joinSides()
    else this.main.connect(destination)
    if (mode === 'pair') await this.playOn(phones)
  }

  private joinPairs() {
    const merger = this.context.createChannelMerger(4)
    this.between = [merger]
    for (const [i, bus] of [this.main, this.phones].entries()) {
      const splitter = this.context.createChannelSplitter(2)
      bus.connect(splitter)
      splitter.connect(merger, 0, i * 2)
      splitter.connect(merger, 1, i * 2 + 1)
      this.between.push(splitter)
    }
    merger.connect(this.context.destination)
  }

  private joinSides() {
    const merger = this.context.createChannelMerger(2)
    this.between = [merger]
    for (const [i, bus] of [this.main, this.phones].entries()) {
      const mono = new GainNode(this.context, { channelCount: 1, channelCountMode: 'explicit' })
      bus.connect(mono).connect(merger, 0, i)
      this.between.push(mono)
    }
    merger.connect(this.context.destination)
  }

  private async playOn(device: string) {
    const stream = new MediaStreamAudioDestinationNode(this.context as AudioContext)
    this.between = [stream]
    this.phones.connect(stream)
    const element = new Audio()
    element.srcObject = stream.stream
    this.second = element
    await element.setSinkId(device)
    await element.play()
  }
}
