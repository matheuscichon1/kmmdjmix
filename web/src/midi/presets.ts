import { DECKS } from '../audio/protocol'
import type { Binding, ControlMap } from './map'

/** From sources that quote the maker's MIDI list. Not yet tried on the real controller. */
const FLX4: ControlMap = [
  { control: 'crossfader', from: 'b6:1f', fine: 'b6:3f' },
  { control: 'phonesMix', from: 'b6:0c', fine: 'b6:2c' },
  { control: 'browse', from: 'b6:40' },
  ...DECKS.flatMap((deck, n): Binding[] => {
    const note = (control: string, first: string) => ({ control: control + deck, from: `9${n}:${first}` })
    const fader = (control: string, first: string, fine: string) => ({
      control: control + deck, from: `b${n}:${first}`, fine: `b${n}:${fine}`,
    })
    return [
      note('play', '0b'), note('return', '0c'), note('sync', '58'), note('loop', '4d'), note('phones', '54'),
      ...Array.from({ length: 8 }, (_, i) => ({ control: `cue${i + 1}${deck}`, from: `9${7 + n * 2}:0${i}` })),
      // The side, and the top with and without vinyl mode.
      ...['21', '22', '23'].map((first) => ({ control: `jog${deck}`, from: `b${n}:${first}`, around64: true })),
      fader('tempo', '00', '20'), fader('gain', '04', '24'), fader('high', '07', '27'),
      fader('mid', '0b', '2b'), fader('low', '0f', '2f'), fader('volume', '13', '33'),
      { control: `filter${deck}`, from: `b6:1${7 + n}`, fine: `b6:3${7 + n}` },
      { control: `load${deck}`, from: `96:4${6 + n}` },
    ]
  }),
]

type Preset = { model: string; matches: RegExp; map: ControlMap }
export const PRESETS: Preset[] = [
  { model: 'DDJ-FLX4', matches: /DDJ-?FLX4/i, map: FLX4 },
  { model: 'DDJ-400', matches: /DDJ-?400/i, map: FLX4 },
]
export const presetFor = (name: string) => PRESETS.find(({ matches }) => matches.test(name))
