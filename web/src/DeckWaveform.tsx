import { useEffect, useRef } from 'react'
import type { PointerEvent } from 'react'
import type { EngineClient } from './audio/client'
import type { DeckId, DeckState, Grid } from './audio/protocol'
import { POINTS_PER_SECOND } from './audio/waveform'
import type { Waveform } from './audio/waveform'
import type { Cues } from './library/cues'

/** Seconds of sound across the moving waveform, as heard. */
const VISIBLE_SECONDS = 8
const BEATS_PER_BAR = 4
export const CUE_COLORS = ['#a8e635', '#ffd43b', '#ff6b6b', '#d18bff', '#3ddbd9', '#ff9e3d', '#8fb8ff', '#ff8fd0']
const LOOP_COLOR = 'rgb(168 230 53 / 0.22)'

type Loop = { from: number; to: number } | null

/** Shows the loop and the cues over a wave that starts at `from`. */
export function drawMarks(
  { context, width, height }: ReturnType<typeof prepare>,
  cues: Cues,
  loop: Loop,
  from: number,
  seconds: number,
) {
  const x = (at: number) => ((at - from) / seconds) * width
  if (loop) {
    context.fillStyle = LOOP_COLOR
    context.fillRect(x(loop.from), 0, x(loop.to) - x(loop.from), height)
  }
  const size = 7 * devicePixelRatio
  cues.forEach((cue, slot) => {
    if (!cue) return
    const at = x(cue.position)
    context.fillStyle = CUE_COLORS[slot]
    if (cue.length) {
      context.globalAlpha = 0.18
      context.fillRect(at, 0, x(cue.position + cue.length) - at, height)
      context.globalAlpha = 1
    }
    context.fillRect(at - devicePixelRatio, 0, 2 * devicePixelRatio, height)
    context.fillRect(at, 0, size, size)
  })
}

/** From bass to treble. */
const COLORS: Record<DeckId, [number[], number[]]> = {
  A: [[214, 74, 12], [255, 226, 178]],
  B: [[20, 92, 214], [190, 238, 255]],
}
const SHADES = 16
const shades = Object.fromEntries(
  Object.entries(COLORS).map(([id, [bass, treble]]) => [
    id,
    Array.from({ length: SHADES }, (_, i) => {
      const mix = bass.map((c, n) => Math.round(c + ((treble[n] - c) * i) / (SHADES - 1)))
      return `rgb(${mix.join(' ')})`
    }),
  ]),
) as Record<DeckId, string[]>

/** Sizes the canvas to the screen's pixels and clears it. */
export function prepare(canvas: HTMLCanvasElement) {
  const width = Math.round(canvas.clientWidth * devicePixelRatio)
  const height = Math.round(canvas.clientHeight * devicePixelRatio)
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width
    canvas.height = height
  }
  const context = canvas.getContext('2d')!
  context.clearRect(0, 0, width, height)
  return { context, width, height }
}

export function drawWave(
  { context, width, height }: ReturnType<typeof prepare>,
  id: DeckId,
  wave: Waveform,
  from: number,
  seconds: number,
) {
  const perPixel = (seconds * POINTS_PER_SECOND) / width
  // Pixels always cover the same points, so the wave does not shimmer as it moves.
  const start = Math.floor((from * POINTS_PER_SECOND) / perPixel)
  for (let x = 0; x < width; x++) {
    const first = Math.floor((start + x) * perPixel)
    const last = Math.max(first + 1, Math.floor((start + x + 1) * perPixel))
    let peak = 0
    let treble = 0
    for (let i = Math.max(0, first); i < last && i < wave.peaks.length; i++) {
      if (wave.peaks[i] >= peak) treble = wave.treble[i]
      peak = Math.max(peak, wave.peaks[i])
    }
    if (peak === 0) continue
    const bar = Math.max(1, peak * height * 0.92)
    context.fillStyle = shades[id][Math.round(treble * (SHADES - 1))]
    context.fillRect(x, (height - bar) / 2, 1, bar)
  }
}

type MovingProps = {
  id: DeckId
  wave: Waveform
  client: EngineClient
  grid: Grid | null
  cues: Cues
  isLocked: boolean
  scrubbing: number | undefined
  onScrub: (seconds: number) => void
  onScrubEnd: (seconds: number) => void
}

/** The sound around the needle. Drag it to place the track exactly. */
export function MovingWaveform(props: MovingProps) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const latest = useRef(props)
  const deck = useRef<DeckState>(undefined)
  const shown = useRef(0)
  const drag = useRef<{ x: number; from: number }>(undefined)

  useEffect(() => {
    latest.current = props
  })

  const { client, id } = props
  useEffect(
    () =>
      client.onState((all) => {
        deck.current = all[id]
      }),
    [client, id],
  )

  useEffect(() => {
    const element = canvas.current!
    let last = performance.now()
    let frame = requestAnimationFrame(function draw(now) {
      frame = requestAnimationFrame(draw)
      const { id, wave, grid, cues, scrubbing } = latest.current
      const state = deck.current
      if (!state || element.clientWidth === 0) return // out of sight
      // The engine reports 30 times a second; glide between its reports.
      const elapsed = (now - last) / 1000
      last = now
      const target = scrubbing ?? state.position
      const moving = state.playing && scrubbing === undefined
      const next = moving ? shown.current + elapsed * state.tempo : target
      const error = target - next
      shown.current = Math.abs(error) > 0.15 ? target : next + error * 0.1

      const area = prepare(element)
      const { context, width, height } = area
      const seconds = VISIBLE_SECONDS * state.tempo
      const from = shown.current - seconds / 2
      drawWave(area, id, wave, from, seconds)
      drawMarks(area, cues, state.loop, from, seconds)
      const pixel = devicePixelRatio
      if (grid) {
        const beat = 60 / grid.bpm
        const firstVisible = Math.ceil((from - grid.firstBeat) / beat)
        for (let n = firstVisible; ; n++) {
          const x = ((grid.firstBeat + n * beat - from) / seconds) * width
          if (x > width) break
          const bar = n % BEATS_PER_BAR === 0
          context.fillStyle = bar ? '#ffffff' : 'rgb(255 255 255 / 0.4)'
          context.fillRect(x, 0, pixel, height * (bar ? 0.16 : 0.09))
          context.fillRect(x, height, pixel, -height * (bar ? 0.16 : 0.09))
        }
      }
      context.fillStyle = '#ff2d2d'
      context.fillRect(width / 2 - pixel, 0, 2 * pixel, height)
    })
    return () => cancelAnimationFrame(frame)
  }, [])

  function secondsAt(event: PointerEvent) {
    const { x, from } = drag.current!
    const state = deck.current!
    const width = canvas.current!.clientWidth
    const moved = ((x - event.clientX) / width) * VISIBLE_SECONDS * state.tempo
    return Math.min(Math.max(from + moved, 0), state.duration)
  }

  return (
    <canvas
      ref={canvas}
      className="moving"
      aria-hidden="true"
      onPointerDown={(event) => {
        if (!deck.current || props.isLocked) return
        event.currentTarget.setPointerCapture(event.pointerId)
        drag.current = { x: event.clientX, from: shown.current }
        props.onScrub(shown.current)
      }}
      onPointerMove={(event) => drag.current && props.onScrub(secondsAt(event))}
      onPointerUp={(event) => {
        if (!drag.current) return
        props.onScrubEnd(secondsAt(event))
        drag.current = undefined
      }}
      onPointerCancel={() => {
        if (drag.current) props.onScrubEnd(drag.current.from)
        drag.current = undefined
      }}
    />
  )
}

/** The whole track at a glance. */
export function OverviewWaveform({ id, wave, cues, loop }: { id: DeckId; wave: Waveform; cues: Cues; loop: Loop }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const element = canvas.current!
    const draw = () => {
      if (element.clientWidth === 0) return // drawn when it comes back into sight
      const area = prepare(element)
      const seconds = wave.peaks.length / POINTS_PER_SECOND
      drawWave(area, id, wave, 0, seconds)
      drawMarks(area, cues, loop, 0, seconds)
    }
    const resize = new ResizeObserver(draw)
    resize.observe(element)
    return () => resize.disconnect()
  }, [id, wave, cues, loop])
  return <canvas ref={canvas} className="whole" aria-hidden="true" />
}
