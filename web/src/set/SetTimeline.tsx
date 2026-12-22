import { useState } from 'react'
import type { PointerEvent } from 'react'
import { hours } from '../audio/recording'
import { formatBpm } from '../format'
import { bpmLines, energyLines, valuesAt } from './curve'
import type { Point } from './curve'
import type { Plan } from './plan'

type Props = {
  plan: Plan
  selected: string | undefined
  /** Seconds, while playing. */
  playhead: number | undefined
  onSelect: (item: string) => void
  onSeek: (time: number) => void
}

/** The tracks over time, and the tempo and energy of the same moments below them. */
export function SetTimeline({ plan, selected, playhead, onSelect, onSeek }: Props) {
  const { slots, total } = plan
  const [hovered, setHovered] = useState<number>()
  const percent = (time: number) => `${(time / total) * 100}%`
  const timeOf = (event: PointerEvent) => {
    const { left, width } = event.currentTarget.getBoundingClientRect()
    return Math.max(0, Math.min(1, (event.clientX - left) / width)) * total
  }
  const bpm = bpmLines(plan)
  const energy = energyLines(plan)
  const tempos = bpm.flat().map(({ value }) => value)
  const middle = (Math.min(...tempos) + Math.max(...tempos)) / 2
  const reach = Math.max(2, (Math.max(...tempos) - Math.min(...tempos)) / 2)
  const moment = hovered === undefined ? undefined : valuesAt(plan, hovered)

  return (
    <div className="set-time">
      <div className="axis-names" aria-hidden="true">
        <span />
        <span>BPM</span>
        <span>Energia</span>
      </div>
      <div
        className="set-tracks"
        onPointerMove={(event) => setHovered(timeOf(event))}
        onPointerLeave={() => setHovered(undefined)}
      >
        <div className="lanes">
          {slots.map((slot, i) => (
            <button
              key={slot.item.id}
              type="button"
              className="slot"
              data-lane={i % 2}
              aria-pressed={slot.item.id === selected}
              aria-label={`${i + 1}ª, ${slot.track.title}, aos ${hours(slot.start)}`}
              style={{ left: percent(slot.start), width: percent(slot.end - slot.start) }}
              onClick={() => onSelect(slot.item.id)}
            >
              {slot.track.title}
            </button>
          ))}
          {slots.slice(0, -1).map((slot) => (
            <span
              key={slot.item.id}
              aria-hidden="true"
              className={`mix-zone${slot.warnings.length > 0 ? ' warned' : ''}`}
              style={{ left: percent(slot.mixStart), width: percent(slot.mixEnd - slot.mixStart) }}
            />
          ))}
        </div>
        <Curve
          name="Curva de BPM"
          className="bpm-curve"
          lines={bpm}
          total={total}
          low={middle - reach}
          high={middle + reach}
          ends={tempos.length > 0 ? [formatBpm(middle + reach), formatBpm(middle - reach)] : undefined}
          empty="Sem BPM"
          onSeek={(event) => onSeek(timeOf(event))}
        />
        <Curve
          name="Curva de energia"
          className="energy-curve"
          lines={energy}
          total={total}
          low={1}
          high={5}
          ends={energy.length > 0 ? ['5', '1'] : undefined}
          empty="Dê notas de energia em Editar, na lista, para ver a curva"
          onSeek={(event) => onSeek(timeOf(event))}
        />
        <input
          className="set-position"
          type="range"
          aria-label="Ouvir a partir de"
          aria-valuetext={hours(playhead ?? 0)}
          min={0}
          max={Math.floor(total)}
          step={5}
          value={playhead ?? 0}
          onChange={(event) => onSeek(Number(event.target.value))}
        />
        {playhead !== undefined && (
          <span className="playhead" aria-hidden="true" style={{ left: percent(playhead) }} />
        )}
        {moment && (
          <>
            <span className="crosshair" aria-hidden="true" style={{ left: percent(hovered!) }} />
            <div
              className="moment"
              role="presentation"
              style={hovered! < total / 2 ? { left: percent(hovered!) } : { right: percent(total - hovered!) }}
            >
              <strong>{hours(hovered!)}</strong> {moment.slot.track.title}
              <br />
              {moment.bpm !== null && <span>{formatBpm(moment.bpm)} BPM</span>}
              {moment.energy !== null && <span> · energia {moment.energy}</span>}
            </div>
          </>
        )}
      </div>
    </div>
  )
}

type CurveProps = {
  name: string
  className: string
  lines: Point[][]
  total: number
  low: number
  high: number
  /** Labels for the top and the bottom. */
  ends: [string, string] | undefined
  empty: string
  onSeek: (event: PointerEvent) => void
}

function Curve({ name, className, lines, total, low, high, ends, empty, onSeek }: CurveProps) {
  const x = (time: number) => (time / total) * 1000
  const y = (value: number) => 100 - ((value - low) / (high - low)) * 100
  return (
    <div className={`curve ${className}`} role="img" aria-label={name} onPointerDown={onSeek}>
      {ends ? (
        <>
          <svg viewBox="0 0 1000 100" preserveAspectRatio="none">
            {lines.map((line, i) => (
              <polyline key={i} points={line.map((p) => `${x(p.time)},${y(p.value)}`).join(' ')} />
            ))}
          </svg>
          <span className="high">{ends[0]}</span>
          <span className="low">{ends[1]}</span>
        </>
      ) : (
        <span className="hint">{empty}</span>
      )}
    </div>
  )
}
