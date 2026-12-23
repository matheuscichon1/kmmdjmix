import { Slider } from '@astryxdesign/core/Slider'
import { Theme } from '@astryxdesign/core/theme'
import { useEffect, useRef, useState } from 'react'
import type { EngineClient } from './audio/client'
import type { Band, DeckId, EngineState } from './audio/protocol'
import { Knob } from './Knob'
import { useControls, useFader, useLights } from './midi/controls'
import { Phones } from './Phones'
import { deckThemes } from './theme'

const decibels = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1, signDisplay: 'exceptZero' })
const toDecibels = (gain: number) =>
  gain < 0.01 ? 'cortado' : `${decibels.format(20 * Math.log10(gain))} dB`

const BANDS: [Band, string][] = [['high', 'Agudo'], ['mid', 'Médio'], ['low', 'Grave']]

const formatFilter = (value: number) =>
  Math.abs(value) < 0.01
    ? 'desligado'
    : `${value < 0 ? 'corta agudos' : 'corta graves'}, ${Math.round(Math.abs(value) * 100)}%`

/** Trims are the decibels that even out each track's volume. */
type Props = {
  client: EngineClient
  trims: Record<DeckId, number>
  hasPhones: boolean
  onOutputs: () => void
  /** Whether the volume and the crossfader let a deck reach the audience. */
  onHeard: (id: DeckId, isHeard: boolean) => void
}

/** 40 dB down. A controller's fader may rest slightly above its end. */
const UNHEARD = 0.01

export function Mixer({ client, trims, hasPhones, onOutputs, onHeard }: Props) {
  const [crossfader, setCrossfader] = useState(0)
  function cross(value: number) {
    setCrossfader(value)
    void client.send({ type: 'crossfader', value: value / 100 })
  }
  useFader('crossfader', crossfader, -100, 100, cross)
  // The same curve as in the engine.
  const angle = ((crossfader / 100 + 1) * Math.PI) / 4
  const shares = { A: Math.cos(angle), B: Math.sin(angle) }
  const channel = (id: DeckId) => (
    <Theme theme={deckThemes[id]} mode="dark">
      <Channel
        id={id}
        client={client}
        trim={trims[id]}
        share={shares[id]}
        onPhones={hasPhones ? undefined : onOutputs}
        onHeard={onHeard}
      />
    </Theme>
  )
  return (
    <section className="mixer" aria-label="Mixer">
      <div className="channels">
        {channel('A')}
        <div className="middle">
          <Meter client={client} read={(state) => state.master} name="Nível geral" />
        </div>
        {channel('B')}
      </div>
      <Phones client={client} />
      <div className="crossfader">
        <Slider
          label="Crossfader"
          min={-100}
          max={100}
          value={crossfader}
          valueDisplay="none"
          formatValue={(value) =>
            value === 0 ? 'Centro' : `${Math.round(Math.abs(value))}% para ${value < 0 ? 'A' : 'B'}`
          }
          onChange={cross}
        />
        <div className="ends" aria-hidden="true">
          <span>A</span>
          <span>B</span>
        </div>
      </div>
    </section>
  )
}

type ChannelProps = {
  id: DeckId
  client: EngineClient
  trim: number
  /** What the crossfader lets through, from 0 to 1. */
  share: number
  /** Given while there is no output for the headphones. */
  onPhones: (() => void) | undefined
  onHeard: Props['onHeard']
}

function Channel({ id, client, trim, share, onPhones, onHeard }: ChannelProps) {
  const [cued, setCued] = useState(false)
  useEffect(() => void client.send({ type: 'cue', deck: id, on: cued }), [client, id, cued])
  const toggleCue = () => setCued((cued) => !cued)
  useControls({ [`phones${id}`]: { press: toggleCue } })
  useLights({ [`phones${id}`]: cued })
  const [volume, setVolume] = useState(70)
  const [boost, setBoost] = useState(1)
  const [bands, setBands] = useState<Record<Band, number>>({ low: 1, mid: 1, high: 1 })
  const [filter, setFilter] = useState(0)
  function setBand(band: Band, value: number) {
    setBands((all) => ({ ...all, [band]: value }))
    void client.send({ type: 'eq', deck: id, band, value })
  }
  function sweep(value: number) {
    setFilter(value)
    void client.send({ type: 'filter', deck: id, value })
  }
  useFader(`volume${id}`, volume, 0, 100, setVolume)
  useFader(`gain${id}`, boost, 0, 2, setBoost)
  useFader(`high${id}`, bands.high, 0, 2, (value) => setBand('high', value))
  useFader(`mid${id}`, bands.mid, 0, 2, (value) => setBand('mid', value))
  useFader(`low${id}`, bands.low, 0, 2, (value) => setBand('low', value))
  useFader(`filter${id}`, filter, -1, 1, sweep)
  const gain = boost * 10 ** (trim / 20)
  useEffect(() => void client.send({ type: 'gain', deck: id, value: gain }), [client, id, gain])
  useEffect(() => void client.send({ type: 'volume', deck: id, value: volume / 100 }), [client, id, volume])
  const isHeard = (volume / 100) * share >= UNHEARD
  useEffect(() => onHeard(id, isHeard), [onHeard, id, isHeard])

  return (
    <div className="channel" data-deck={id}>
      <div className="knobs">
        <Knob
          label="Ganho"
          name={`Ganho ${id}`}
          value={boost}
          min={0}
          max={2}
          rest={1}
          format={toDecibels}
          onChange={setBoost}
        />
        {BANDS.map(([band, label]) => (
          <Knob
            key={band}
            label={label}
            name={`${label} ${id}`}
            value={bands[band]}
            min={0}
            max={2}
            rest={1}
            format={toDecibels}
            onChange={(value) => setBand(band, value)}
          />
        ))}
        <Knob
          label="Filtro"
          name={`Filtro ${id}`}
          value={filter}
          min={-1}
          max={1}
          rest={0}
          format={formatFilter}
          onChange={sweep}
        />
      </div>
      <div className="fader">
        <Slider
          label={`Volume ${id}`}
          isLabelHidden
          orientation="vertical"
          value={volume}
          formatValue={(value) => `${Math.round(value)}%`}
          valueDisplay="none"
          onChange={(value: number) => setVolume(value)}
        />
        <output>{Math.round(volume)}%</output>
        <button type="button" className="chip" aria-label={`Fone ${id}`} aria-pressed={cued} onClick={onPhones ?? toggleCue}>
          Fone
        </button>
      </div>
      <Meter client={client} read={(state) => state[id].level} name={`Nível ${id}`} />
    </div>
  )
}

const LOWEST_DB = -40
const FALL_PER_REPORT = 0.03

/** A bar that jumps to each peak and falls slowly, red once the limiter works. */
function Meter({ client, read, name }: { client: EngineClient; read: (state: EngineState) => number; name: string }) {
  const bar = useRef<HTMLDivElement>(null)
  const reader = useRef(read)
  useEffect(() => {
    reader.current = read
  })
  useEffect(() => {
    let shown = 0
    return client.onState((state) => {
      const peak = reader.current(state)
      const level = Math.min(1, Math.max(0, 1 - (20 * Math.log10(peak + 1e-6)) / LOWEST_DB))
      shown = Math.max(level, shown - FALL_PER_REPORT)
      // Written directly: thirty redraws a second need no React.
      bar.current!.style.setProperty('--level', String(shown))
      bar.current!.classList.toggle('over', peak > 1)
    })
  }, [client])
  return <div ref={bar} className="meter" role="img" aria-label={name} />
}
