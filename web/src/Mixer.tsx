import { Slider } from '@astryxdesign/core/Slider'
import { Theme } from '@astryxdesign/core/theme'
import { useEffect, useRef, useState } from 'react'
import type { EngineClient } from './audio/client'
import type { Band, DeckId, EngineState } from './audio/protocol'
import { Knob } from './Knob'
import { useFader } from './midi/controls'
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
type Props = { client: EngineClient; trims: Record<DeckId, number> }

export function Mixer({ client, trims }: Props) {
  const [crossfader, setCrossfader] = useState(0)
  function cross(value: number) {
    setCrossfader(value)
    void client.send({ type: 'crossfader', value: value / 100 })
  }
  useFader('crossfader', crossfader, -100, 100, cross)
  const channel = (id: DeckId) => (
    <Theme theme={deckThemes[id]} mode="dark">
      <Channel id={id} client={client} trim={trims[id]} />
    </Theme>
  )
  return (
    <section className="mixer" aria-label="Mixer">
      <div className="channels">
        {channel('A')}
        <Meter client={client} read={(state) => state.master} name="Nível geral" />
        {channel('B')}
      </div>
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

function Channel({ id, client, trim }: { id: DeckId; client: EngineClient; trim: number }) {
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
  const gain = (volume / 100) * boost * 10 ** (trim / 20)
  useEffect(() => void client.send({ type: 'gain', deck: id, value: gain }), [client, id, gain])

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
