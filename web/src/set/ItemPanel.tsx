import { Button } from '@astryxdesign/core/Button'
import { TextInput } from '@astryxdesign/core/TextInput'
import { useState } from 'react'
import { clock, formatBpm, parseBpm } from '../format'
import type { Suggestion } from '../library/suggest'
import type { Track } from '../library/types'
import type { Slot } from './plan'
import { BARS, KIND_NAMES } from './types'
import type { Kind, SetItem } from './types'

type Props = {
  slot: Slot
  place: number
  next: Slot | undefined
  options: Suggestion[]
  onChange: (change: Partial<SetItem>) => void
  onListen: () => void
}

export function ItemPanel({ slot, place, next, options, onChange, onListen }: Props) {
  const { item, track, part, bars, warnings } = slot
  return (
    <section className="item-panel" aria-label="Música selecionada">
      <h2>
        {place}. {track.title}
      </h2>
      <Point
        label="Entra em"
        track={track}
        value={part.entry}
        isSuggested={item.entry === null}
        onChange={(entry) => onChange({ entry })}
      />
      <Point
        label={next ? 'Começa a sair em' : 'Termina em'}
        track={track}
        value={part.exit}
        isSuggested={item.exit === null}
        onChange={(exit) => onChange({ exit })}
      />
      {track.bpm !== null && (
        <BpmField key={`${item.id} ${item.bpm}`} own={track.bpm} value={item.bpm} onChange={(bpm) => onChange({ bpm })} />
      )}
      {next && (
        <div className="mix-form">
          <h3>Para {next.track.title}</h3>
          <div className="strip">
            <select
              aria-label="Tipo de transição"
              value={item.mix.kind}
              onChange={(event) => onChange({ mix: { ...item.mix, kind: event.target.value as Kind } })}
            >
              {Object.entries(KIND_NAMES).map(([kind, name]) => (
                <option key={kind} value={kind}>
                  {name}
                </option>
              ))}
            </select>
            {item.mix.kind !== 'cut' && (
              <select
                aria-label="Duração da transição"
                value={item.mix.bars}
                onChange={(event) => onChange({ mix: { ...item.mix, bars: Number(event.target.value) } })}
              >
                {BARS.map((bars) => (
                  <option key={bars} value={bars}>
                    {bars} {bars === 1 ? 'compasso' : 'compassos'}
                  </option>
                ))}
              </select>
            )}
            <Button size="sm" label="Ouvir a transição" onClick={onListen} />
          </div>
          {warnings.length > 0 && (
            <ul className="warnings" aria-label="Avisos">
              {warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          )}
          {bars > 0 && warnings.length === 0 && <p className="hint">Tom e BPM combinam.</p>}
        </div>
      )}
      <div className="plan-b">
        <h3>Plano B</h3>
        {options.length === 0 && <p className="hint">Nada na lista combina com as vizinhas.</p>}
        <ul>
          {options.map(({ track, reason }) => (
            <li key={track.id}>
              <span>
                {track.title} <span className="hint">{reason}</span>
              </span>
              <Button
                size="sm"
                label={`Trocar por ${track.title}`}
                onClick={() => onChange({ track: track.id, entry: null, exit: null, bpm: null })}
              >
                Trocar
              </Button>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}

type PointProps = {
  label: string
  track: Track
  value: number
  isSuggested: boolean
  onChange: (seconds: number | null) => void
}

/** Moves by whole bars, so that the mix stays on the beat. */
function Point({ label, track, value, isSuggested, onChange }: PointProps) {
  const bar = track.bpm ? 240 / track.bpm : 1
  const steps: [string, number][] = [['−8', -8], ['−1', -1], ['+1', 1], ['+8', 8]]
  return (
    <div className="point" role="group" aria-label={label}>
      <span className="point-name">{label}</span>
      <output>{clock(value)}</output>
      {steps.map(([text, bars]) => (
        <button
          key={text}
          type="button"
          className="chip"
          aria-label={`${text} ${track.bpm ? (Math.abs(bars) === 1 ? 'compasso' : 'compassos') : 's'}`}
          onClick={() => onChange(Math.max(0, Math.min(track.seconds, value + bars * bar)))}
        >
          {text}
        </button>
      ))}
      {!isSuggested && (
        <Button size="sm" variant="ghost" label={`${label}: voltar ao sugerido`} onClick={() => onChange(null)}>
          Sugerido
        </Button>
      )}
    </div>
  )
}

function BpmField({ own, value, onChange }: { own: number; value: number | null; onChange: (bpm: number | null) => void }) {
  const [text, setText] = useState(formatBpm(value ?? own))
  function commit() {
    const bpm = parseBpm(text)
    // The engine plays from half to one and a half times the speed.
    if (!bpm || bpm < own / 2 || bpm > own * 1.5) return setText(formatBpm(value ?? own))
    if (formatBpm(bpm) === formatBpm(value ?? own)) return
    onChange(formatBpm(bpm) === formatBpm(own) ? null : bpm)
  }
  return (
    <div className="point">
      <span className="point-name">BPM no set</span>
      <TextInput
        label="BPM no set"
        isLabelHidden
        size="sm"
        width={84}
        value={text}
        onChange={setText}
        onBlur={commit}
        onEnter={commit}
      />
      <span className="hint">original {formatBpm(own)}</span>
    </div>
  )
}
