import { useEffect, useState } from 'react'
import { EngineClient } from './audio/client'
import { DECKS } from './audio/protocol'
import type { EngineState } from './audio/protocol'
import { DeckPanel } from './DeckPanel'

const supported = 'showOpenFilePicker' in window && 'audioWorklet' in AudioContext.prototype

let engine: Promise<EngineClient> | undefined
/** One engine per page, even when React mounts twice in development. */
const getEngine = () => (engine ??= EngineClient.create())

export function App() {
  const [client, setClient] = useState<EngineClient>()
  const [failed, setFailed] = useState(false)
  const [state, setState] = useState<EngineState>()
  const [crossfader, setCrossfader] = useState(0)

  useEffect(() => {
    if (!supported) return
    getEngine().then(setClient, () => setFailed(true))
  }, [])

  useEffect(() => client?.onState(setState), [client])

  // A file dropped outside a deck would otherwise replace the page.
  useEffect(() => {
    const ignore = (event: DragEvent) => event.preventDefault()
    window.addEventListener('dragover', ignore)
    window.addEventListener('drop', ignore)
    return () => {
      window.removeEventListener('dragover', ignore)
      window.removeEventListener('drop', ignore)
    }
  }, [])

  if (!supported) return <p className="notice">Abra no Chrome ou no Edge, no computador.</p>
  if (failed)
    return <p className="notice">Não consegui iniciar o áudio. Recarregue a página.</p>
  if (!client) return <p className="notice">Iniciando o áudio…</p>

  return (
    <main>
      <h1>kmmdjmix</h1>
      <div className="decks">
        {DECKS.map((id) => (
          <DeckPanel key={id} id={id} client={client} state={state?.[id]} />
        ))}
      </div>
      <label className="crossfader">
        <span>Crossfader</span>
        <input
          type="range"
          min={-1}
          max={1}
          step={0.01}
          value={crossfader}
          onChange={(event) => {
            const value = event.target.valueAsNumber
            setCrossfader(value)
            void client.send({ type: 'crossfader', value })
          }}
        />
      </label>
    </main>
  )
}
