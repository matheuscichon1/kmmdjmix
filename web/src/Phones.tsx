import { useEffect, useState } from 'react'
import type { EngineClient } from './audio/client'
import { Knob } from './Knob'
import { useFader } from './midi/controls'

const percent = (value: number) => `${Math.round(value * 100)}%`

/** What the headphones play, and how loud. */
export function Phones({ client }: { client: EngineClient }) {
  const [volume, setVolume] = useState(0.7)
  const [mix, setMix] = useState(0)
  useFader('phonesVolume', volume, 0, 1, setVolume)
  useFader('phonesMix', mix, 0, 1, setMix)
  useEffect(() => void client.send({ type: 'cueVolume', value: volume }), [client, volume])
  useEffect(() => void client.send({ type: 'cueMix', value: mix }), [client, mix])
  return (
    <div className="phones" role="group" aria-label="Fone">
      <Knob label="Fone" name="Volume do fone" value={volume} min={0} max={1} rest={0.7} format={percent} onChange={setVolume} />
      <Knob
        label="Fone/Mix"
        name="Fone ou mixagem"
        value={mix}
        min={0}
        max={1}
        rest={0}
        format={(value) => (value === 0 ? 'só o fone' : value === 1 ? 'só a mixagem' : `${percent(value)} de mixagem`)}
        onChange={setMix}
      />
    </div>
  )
}
