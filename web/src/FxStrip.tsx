import { useEffect, useState } from 'react'
import type { EngineClient } from './audio/client'
import type { DeckId, Fx } from './audio/protocol'
import { Knob } from './Knob'
import { useFader } from './midi/controls'

const KINDS: { fx: Fx; label: string; lengths: number[] }[] = [
  { fx: 'echo', label: 'Eco', lengths: [0.25, 0.5, 0.75, 1, 2] },
  { fx: 'reverb', label: 'Reverb', lengths: [] },
  { fx: 'sweep', label: 'Filtro rítmico', lengths: [1, 2, 4, 8, 16] },
]
const FRACTIONS: Record<number, string> = { 0.25: '¼', 0.5: '½', 0.75: '¾' }

type Props = {
  id: DeckId
  client: EngineClient
  isOn: boolean
  onToggle: () => void
}

/** One effect at a time, in time with the track. */
export function FxStrip({ id, client, isOn, onToggle }: Props) {
  const [fx, setFx] = useState<Fx>('echo')
  const [beats, setBeats] = useState<Record<Fx, number>>({ echo: 0.5, reverb: 1, sweep: 4 })
  const [amount, setAmount] = useState(0.5)
  useFader(`fxAmount${id}`, amount, 0, 1, setAmount)
  const kind = KINDS.find((kind) => kind.fx === fx)!

  useEffect(
    () => void client.send({ type: 'fx', deck: id, fx, beats: beats[fx] }),
    [client, id, fx, beats],
  )
  useEffect(
    () => void client.send({ type: 'fxAmount', deck: id, value: isOn ? amount : 0 }),
    [client, id, isOn, amount],
  )

  return (
    <div className="strip" role="group" aria-label="Efeito">
      <button type="button" className="chip fx-on" aria-pressed={isOn} onClick={onToggle}>
        FX
      </button>
      <select aria-label="Tipo de efeito" value={fx} onChange={(event) => setFx(event.target.value as Fx)}>
        {KINDS.map(({ fx, label }) => (
          <option key={fx} value={fx}>
            {label}
          </option>
        ))}
      </select>
      {kind.lengths.length > 0 && (
        <select
          aria-label="Tempos do efeito"
          value={beats[fx]}
          onChange={(event) => setBeats((all) => ({ ...all, [fx]: Number(event.target.value) }))}
        >
          {kind.lengths.map((length) => (
            <option key={length} value={length}>
              {FRACTIONS[length] ?? length} {length <= 1 ? 'tempo' : 'tempos'}
            </option>
          ))}
        </select>
      )}
      <Knob
        label=""
        name={`Intensidade do efeito ${id}`}
        value={amount}
        min={0}
        max={1}
        rest={0.5}
        format={(value) => `${Math.round(value * 100)}%`}
        onChange={setAmount}
      />
    </div>
  )
}
