import { Slider } from '@astryxdesign/core/Slider'
import { Theme } from '@astryxdesign/core/theme'
import { useEffect, useRef, useState } from 'react'
import { EngineClient } from './audio/client'
import { DECKS } from './audio/protocol'
import type { DeckId } from './audio/protocol'
import { DeckPanel } from './DeckPanel'
import type { DeckHandle } from './DeckPanel'
import { Library, toTrack } from './Library'
import type { Track } from './Library'
import { deckThemes } from './theme'

const supported = 'showOpenFilePicker' in window && 'audioWorklet' in AudioContext.prototype

let engine: Promise<EngineClient> | undefined
/** One engine per page, even when React mounts twice in development. */
const getEngine = () => (engine ??= EngineClient.create())

export function App() {
  const [client, setClient] = useState<EngineClient>()
  const [failure, setFailure] = useState('')

  useEffect(() => {
    if (!supported) return
    getEngine().then(
      (engine) => {
        engine.onCrash(() => setFailure('O áudio parou de funcionar. Recarregue a página.'))
        setClient(engine)
      },
      () => setFailure('Não consegui iniciar o áudio. Recarregue a página.'),
    )
  }, [])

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
  if (failure) return <p className="notice">{failure}</p>
  if (!client) return <p className="notice">Iniciando o áudio…</p>

  return <Desk client={client} />
}

function AudioFailures({ client }: { client: EngineClient }) {
  const [count, setCount] = useState(0)
  useEffect(
    () =>
      client.onState((state) =>
        setCount(client.audioFailures() + state.A.underruns + state.B.underruns),
      ),
    [client],
  )
  return <p>Falhas de áudio: {count}</p>
}

function Desk({ client }: { client: EngineClient }) {
  const [tracks, setTracks] = useState<Track[]>([])
  const [onDecks, setOnDecks] = useState<Record<DeckId, string | undefined>>({
    A: undefined,
    B: undefined,
  })
  const decks = useRef<Partial<Record<DeckId, DeckHandle | null>>>({})

  const addTracks = (files: File[]) =>
    setTracks((all) => {
      const known = new Set(all.map(({ id }) => id))
      return [...all, ...files.map(toTrack).filter(({ id }) => !known.has(id) && known.add(id))]
    })

  const deck = (id: DeckId) => (
    <Theme theme={deckThemes[id]} mode="dark">
      <DeckPanel
        ref={(handle) => {
          decks.current[id] = handle
        }}
        id={id}
        client={client}
        onLoaded={(file) => {
          addTracks([file])
          setOnDecks((all) => ({ ...all, [id]: toTrack(file).id }))
        }}
      />
    </Theme>
  )
  return (
    <main className="desk">
      <header className="top">
        <h1>kmmdjmix</h1>
        <AudioFailures client={client} />
      </header>
      <div className="decks">
        {deck('A')}
        <Mixer client={client} />
        {deck('B')}
      </div>
      <Library
        tracks={tracks}
        onDecks={onDecks}
        onAdd={addTracks}
        onLoad={(id, track) => decks.current[id]?.load(track.file)}
      />
    </main>
  )
}

function Mixer({ client }: { client: EngineClient }) {
  const [volumes, setVolumes] = useState<Record<DeckId, number>>({ A: 70, B: 70 })
  const [crossfader, setCrossfader] = useState(0)

  return (
    <section className="mixer" aria-label="Mixer">
      <div className="volumes">
        {DECKS.map((id) => (
          <div key={id} className="fader">
            <Theme theme={deckThemes[id]} mode="dark">
              <Slider
                label={`Volume ${id}`}
                orientation="vertical"
                value={volumes[id]}
                formatValue={(value) => `${value}%`}
                valueDisplay="none"
                onChange={(value: number) => {
                  setVolumes((all) => ({ ...all, [id]: value }))
                  void client.send({ type: 'gain', deck: id, value: value / 100 })
                }}
              />
              <output>{volumes[id]}%</output>
            </Theme>
          </div>
        ))}
      </div>
      <div className="crossfader">
        <Slider
          label="Crossfader"
          min={-100}
          max={100}
          value={crossfader}
          valueDisplay="none"
          formatValue={(value) =>
            value === 0 ? 'Centro' : `${Math.abs(value)}% para ${value < 0 ? 'A' : 'B'}`
          }
          onChange={(value: number) => {
            setCrossfader(value)
            void client.send({ type: 'crossfader', value: value / 100 })
          }}
        />
        <div className="ends" aria-hidden="true">
          <span>A</span>
          <span>B</span>
        </div>
      </div>
    </section>
  )
}
