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
  /** Seconds. */
  loop: { from: number; to: number } | null
  /** Loudest sample after the fader, since the last report. */
  level: number
}
export type EngineState = Record<DeckId, DeckState> & {
  /** Loudest sample of the mix. Above 1 the limiter is working. */
  master: number
  set: SetState
}

export const BANDS = ['low', 'mid', 'high'] as const
export type Band = (typeof BANDS)[number]
export type Fx = 'echo' | 'reverb' | 'sweep'

export type Command =
  | { type: 'play' | 'pause' | 'sync' | 'clearLoop'; deck: DeckId }
  /** `jump` keeps the beat and never goes silent; `seek` is exact. */
  | { type: 'seek' | 'jump'; deck: DeckId; seconds: number }
  | { type: 'loop'; deck: DeckId; from: number; to: number }
  | { type: 'tempo'; deck: DeckId; rate: number }
  | { type: 'keyLock'; deck: DeckId; on: boolean }
  | { type: 'semitones'; deck: DeckId; value: number }
  | { type: 'grid'; deck: DeckId; grid: Grid | null }
  /** The headphones hear it, unlike the volume. */
  | { type: 'gain'; deck: DeckId; value: number }
  /** The fader, 0 to 1. A set ignores it. */
  | { type: 'volume'; deck: DeckId; value: number }
  /** Sends the deck to the headphones, whatever its volume. */
  | { type: 'cue'; deck: DeckId; on: boolean }
  /** 0 is the cued decks, 1 is the mix. */
  | { type: 'cueMix' | 'cueVolume'; value: number }
  /** 0 removes the band, 1 leaves it alone, 2 is 6 dB more. */
  | { type: 'eq'; deck: DeckId; band: Band; value: number }
  /** -1 to 0 removes highs, 0 to 1 removes lows. */
  | { type: 'filter'; deck: DeckId; value: number }
  | { type: 'fx'; deck: DeckId; fx: Fx; beats: number }
  | { type: 'fxAmount'; deck: DeckId; value: number }
  | { type: 'crossfader'; value: number }

/** By the numbers `engine_conduct` understands. `end` has nothing after it. */
export const MIX_KINDS = ['cut', 'fade', 'bass', 'filter', 'end'] as const
export type MixKind = (typeof MIX_KINDS)[number]

/** One track's place in a set. Positions and lengths are in seconds of this track. */
export type Part = {
  deck: DeckId
  id: number
  gain: number
  entry: number
  /** Until `glideFrom`. Then it moves evenly to `finalTempo` at `glideTo`. */
  tempo: number
  glideFrom: number
  glideTo: number
  finalTempo: number
  /** Where the next track starts, `mixSeconds` before this one is gone. */
  exit: number
  mixSeconds: number
  /** 0 when the track has no grid. */
  barSeconds: number
  mix: MixKind
}

export const SET_PHASES = ['off', 'starting', 'playing', 'finished'] as const
export type SetState = {
  phase: (typeof SET_PHASES)[number]
  /** The id of the part that leads, until the mix out of it is over. */
  part: number
  /** Seconds, in the track of that part. */
  position: number
  isMixing: boolean
}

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
  jump: 11,
  loop: 12,
  clearLoop: 13,
  low: 14,
  mid: 15,
  high: 16,
  filter: 17,
  echo: 18,
  reverb: 19,
  sweep: 20,
  fxAmount: 21,
  volume: 22,
  cue: 23,
  cueMix: 24,
  cueVolume: 25,
} as const

/** Page to worklet. Each request gets one reply with the same id. */
export type Request =
  | { type: 'command'; command: Command }
  | { type: 'beginTrack'; deck: DeckId; frames: number }
  | { type: 'pushSamples'; deck: DeckId; samples: Float32Array }
  | { type: 'finishTrack'; deck: DeckId }
  | { type: 'record'; on: boolean }
  | { type: 'conduct'; part: Part }
  | { type: 'startSet'; position: number }
  | { type: 'stopSet' }

export type ToWorklet = { id: number; request: Request }
export type FromWorklet =
  | { type: 'reply'; id: number; result: CommandResult }
  | { type: 'state'; state: EngineState }
  /** Interleaved stereo. The last piece of a recording comes before the reply to `record`. */
  | { type: 'recorded'; samples: Float32Array }

export const PROCESSOR_NAME = 'kmm-engine'
