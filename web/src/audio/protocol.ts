export type DeckId = 'A' | 'B'
export const DECKS = ['A', 'B'] as const satisfies readonly DeckId[]

export type Grid = { bpm: number; firstBeat: number }

export type DeckState = {
  loaded: boolean
  playing: boolean
  /** Seconds. */
  position: number
  /** Seconds. */
  duration: number
  /** 1 is the original tempo. */
  tempo: number
  /** Times the audio had to go silent because processing fell behind. */
  underruns: number
}
export type EngineState = Record<DeckId, DeckState>

export type Command =
  | { type: 'play' | 'pause' | 'sync'; deck: DeckId }
  | { type: 'seek'; deck: DeckId; seconds: number }
  | { type: 'tempo'; deck: DeckId; rate: number }
  | { type: 'keyLock'; deck: DeckId; on: boolean }
  | { type: 'semitones'; deck: DeckId; value: number }
  | { type: 'grid'; deck: DeckId; grid: Grid | null }
  | { type: 'gain'; deck: DeckId; value: number }
  | { type: 'crossfader'; value: number }

/** Indexed by the return value of `engine_command`. */
export const RESULTS = ['ok', 'noGrid', 'outOfRange'] as const
export type CommandResult = (typeof RESULTS)[number]

/** Numbers understood by `engine_command` in `crates/engine-wasm`. */
export const COMMANDS = {
  play: 0,
  pause: 1,
  sync: 2,
  seek: 3,
  tempo: 4,
  keyLock: 5,
  semitones: 6,
  grid: 7,
  clearGrid: 8,
  gain: 9,
  crossfader: 10,
} as const

/** Page to worklet. Each request gets one reply with the same id. */
export type Request =
  | { type: 'command'; command: Command }
  | { type: 'beginTrack'; deck: DeckId; frames: number }
  | { type: 'pushSamples'; deck: DeckId; samples: Float32Array }
  | { type: 'finishTrack'; deck: DeckId }

export type ToWorklet = { id: number; request: Request }
export type FromWorklet =
  | { type: 'reply'; id: number; result: CommandResult }
  | { type: 'state'; state: EngineState }

export const PROCESSOR_NAME = 'kmm-engine'
