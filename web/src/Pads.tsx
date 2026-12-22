import type { Grid } from './audio/protocol'
import { clock } from './format'
import { SLOTS } from './library/cues'
import type { Cues } from './library/cues'

type CueProps = {
  cues: Cues
  /** Suggestions look different until the person changes any of them. */
  suggested: boolean
  isDisabled: boolean
  /** Then an empty pad keeps the loop. */
  isLooping: boolean
  onPress: (slot: number) => void
  onRemove: (slot: number) => void
}

export function CuePads({ cues, suggested, isDisabled, isLooping, onPress, onRemove }: CueProps) {
  return (
    <div className="pads" role="group" aria-label="Cues">
      {Array.from({ length: SLOTS }, (_, slot) => {
        const cue = cues[slot]
        return (
          <div key={slot} className="pad" data-slot={slot} data-filled={cue ? '' : undefined}>
            <button
              type="button"
              disabled={isDisabled}
              aria-label={
                cue
                  ? `${cue.length ? 'Loop' : 'Cue'} ${slot + 1}: ${cue.name} em ${clock(cue.position)}${suggested ? ', sugerido' : ''}`
                  : isLooping ? `Guardar este loop no cue ${slot + 1}` : `Marcar cue ${slot + 1} aqui`
              }
              title={cue ? (suggested ? 'Sugerido pelo app' : undefined) : isLooping ? 'Guardar este loop' : 'Marcar um cue aqui'}
              onClick={() => onPress(slot)}
            >
              <span>{cue ? cue.name : slot + 1}</span>
              {cue && <small>{cue.length ? '↻ ' : ''}{clock(cue.position).slice(0, -2)}</small>}
            </button>
            {cue && (
              <button
                type="button"
                className="pad-remove"
                aria-label={`Apagar cue ${slot + 1}`}
                onClick={() => onRemove(slot)}
              >
                ×
              </button>
            )}
          </div>
        )
      })}
    </div>
  )
}

const LENGTHS = [0.5, 1, 2, 4, 8, 16, 32]

type LoopProps = {
  loop: { from: number; to: number } | null
  grid: Grid | null
  isDisabled: boolean
  onLoop: (beats: number) => void
}

export function LoopPads({ loop, grid, isDisabled, onLoop }: LoopProps) {
  const active = loop && grid ? ((loop.to - loop.from) * grid.bpm) / 60 : undefined
  return (
    <div className="strip" role="group" aria-label="Loop">
      <span className="strip-name" aria-hidden="true">
        Loop
      </span>
      {LENGTHS.map((beats) => (
        <button
          key={beats}
          type="button"
          className="chip"
          disabled={isDisabled || !grid}
          title={grid ? undefined : 'Informe o BPM e marque o tempo 1 para usar loops.'}
          aria-label={`Loop de ${beats === 0.5 ? 'meio tempo' : beats === 1 ? '1 tempo' : `${beats} tempos`}`}
          aria-pressed={active !== undefined && Math.abs(active - beats) < 0.01}
          onClick={() => onLoop(beats)}
        >
          {beats === 0.5 ? '½' : beats}
        </button>
      ))}
    </div>
  )
}
