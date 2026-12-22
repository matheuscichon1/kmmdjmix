import { useId, useRef } from 'react'
import type { KeyboardEvent } from 'react'

/** Pixels of dragging that cross the whole range. */
const TRAVEL = 140
const SWEEP = 270
const RADIUS = 15

type Props = {
  label: string
  /** Read out instead of `label` when the label alone is ambiguous. */
  name?: string
  value: number
  min: number
  max: number
  /** Where a double click brings it back to. */
  rest: number
  format: (value: number) => string
  onChange: (value: number) => void
}

/** Drag up or down, use the arrows, or double-click to put it back. */
export function Knob({ label, name = label, value, min, max, rest, format, onChange }: Props) {
  const drag = useRef<{ y: number; from: number }>(undefined)
  const id = useId()
  const set = (next: number) => onChange(Math.min(max, Math.max(min, next)))
  const turn = (at: number) => ((at - min) / (max - min) - 0.5) * SWEEP
  const [from, to] = [turn(rest), turn(value)].sort((a, b) => a - b)

  function press(event: KeyboardEvent) {
    const step = (max - min) / 40
    const moves: Record<string, number> = {
      ArrowUp: value + step, ArrowRight: value + step, ArrowDown: value - step,
      ArrowLeft: value - step, PageUp: value + step * 5, PageDown: value - step * 5,
      Home: min, End: max,
    }
    if (!(event.key in moves)) return
    event.preventDefault()
    // Steps can miss the middle by a rounding error.
    const next = moves[event.key]
    set(Math.abs(next - rest) < step / 2 ? rest : next)
  }

  return (
    <div className="knob">
      <div
        role="slider"
        tabIndex={0}
        aria-label={name}
        aria-describedby={id}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={format(value)}
        title={`${name}: ${format(value)}. Clique duplo volta ao normal.`}
        onKeyDown={press}
        onDoubleClick={() => onChange(rest)}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId)
          drag.current = { y: event.clientY, from: value }
        }}
        onPointerMove={(event) => {
          if (!drag.current) return
          const moved = ((drag.current.y - event.clientY) / TRAVEL) * (max - min)
          if (moved !== 0) set(drag.current.from + moved)
        }}
        onPointerUp={() => (drag.current = undefined)}
        onPointerCancel={() => (drag.current = undefined)}
      >
        <svg viewBox="-20 -20 40 40" width="36" height="36" aria-hidden="true">
          <path className="knob-track" d={arc(-SWEEP / 2, SWEEP / 2)} />
          {to - from > 1 && <path className="knob-value" d={arc(from, to)} />}
          <line y1="-5" y2="-12" transform={`rotate(${turn(value)})`} />
        </svg>
      </div>
      <span id={id} aria-hidden="true">
        {label}
      </span>
    </div>
  )
}

function arc(from: number, to: number) {
  const point = (degrees: number) => {
    const angle = (degrees * Math.PI) / 180
    return `${(Math.sin(angle) * RADIUS).toFixed(2)} ${(-Math.cos(angle) * RADIUS).toFixed(2)}`
  }
  return `M${point(from)}A${RADIUS} ${RADIUS} 0 ${to - from > 180 ? 1 : 0} 1 ${point(to)}`
}
