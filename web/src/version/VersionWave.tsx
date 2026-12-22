import { useEffect, useRef } from 'react'
import type { PointerEvent } from 'react'
import { POINTS_PER_SECOND } from '../audio/waveform'
import type { Waveform } from '../audio/waveform'
import { drawMarks, drawWave, prepare } from '../DeckWaveform'
import type { Cues } from '../library/cues'
import type { Piece } from './pieces'

type Props = {
  wave: Waveform
  cues: Cues
  jumps: number[]
  selection: Piece
  /** Seconds being heard. */
  position: number | null
  /** Seconds, not yet on a bar. */
  onSelect: (from: number, to: number) => void
}

/** The version from start to end. Drag over it to select a part. */
export function VersionWave({ wave, cues, jumps, selection, position, onSelect }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const start = useRef<number>(undefined)
  const seconds = wave.peaks.length / POINTS_PER_SECOND
  const { from, to } = selection

  useEffect(() => {
    const element = canvas.current!
    const draw = () => {
      if (element.clientWidth === 0) return
      const area = prepare(element)
      const { context, width, height } = area
      const x = (at: number) => (at / seconds) * width
      drawWave(area, 'B', wave, 0, seconds)
      drawMarks(area, cues, null, 0, seconds)
      context.fillStyle = 'rgb(255 255 255 / 0.2)'
      context.fillRect(x(from), 0, x(to) - x(from), height)
      context.strokeStyle = '#ffffff'
      context.lineWidth = devicePixelRatio
      context.setLineDash([4 * devicePixelRatio, 3 * devicePixelRatio])
      context.beginPath()
      for (const jump of jumps) {
        context.moveTo(x(jump), 0)
        context.lineTo(x(jump), height)
      }
      context.stroke()
      context.setLineDash([])
    }
    const resize = new ResizeObserver(draw)
    resize.observe(element)
    return () => resize.disconnect()
  }, [wave, cues, jumps, from, to, seconds])

  const secondsAt = (event: PointerEvent) => {
    const box = canvas.current!.getBoundingClientRect()
    return Math.max(0, Math.min(1, (event.clientX - box.left) / box.width)) * seconds
  }
  return (
    <div className="version-wave">
      <canvas
        ref={canvas}
        aria-hidden="true"
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId)
          start.current = secondsAt(event)
          onSelect(start.current, start.current)
        }}
        onPointerMove={(event) => {
          if (start.current === undefined) return
          const now = secondsAt(event)
          onSelect(Math.min(start.current, now), Math.max(start.current, now))
        }}
        onPointerUp={() => (start.current = undefined)}
        onPointerCancel={() => (start.current = undefined)}
      />
      {position !== null && <i style={{ left: `${Math.min(1, position / seconds) * 100}%` }} />}
    </div>
  )
}
