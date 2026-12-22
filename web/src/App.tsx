import { Slider } from '@astryxdesign/core/Slider'
import { Theme } from '@astryxdesign/core/theme'
import { useEffect, useMemo, useRef, useState } from 'react'
import { EngineClient } from './audio/client'
import { DECKS } from './audio/protocol'
import type { DeckId } from './audio/protocol'
import { DeckPanel } from './DeckPanel'
import type { DeckHandle, Sounding } from './DeckPanel'
import { Library } from './library/library'
import { evenGain } from './library/loudness'
import { BrowserStore, temporaryStore } from './library/store'
import { TrackList } from './TrackList'
import { deckThemes } from './theme'
import { useLibrary } from './useLibrary'
import { useShowLog } from './useShowLog'

const supported = 'showOpenFilePicker' in window && 'audioWorklet' in AudioContext.prototype

let engine: Promise<EngineClient> | undefined
/** One engine per page, even when React mounts twice in development. */
const getEngine = () => (engine ??= EngineClient.create())

let opened: Promise<Library> | undefined
const getLibrary = () => (opened ??= openLibrary())

class AlreadyOpen extends Error {}

/** A closing page may take a moment to let go of the library. */
const WAIT_FOR_OTHER_TAB_MS = 3000

/** Two tabs would overwrite each other's changes, so only one may open the library. */
const claimLibrary = () =>
  new Promise<void>((resolve, reject) => {
    navigator.locks
      .request('kmmdjmix', { signal: AbortSignal.timeout(WAIT_FOR_OTHER_TAB_MS) }, () => {
        resolve()
        return new Promise(() => {}) // held until the page closes
      })
      .catch((error) => reject(error.name === 'TimeoutError' ? new AlreadyOpen() : error))
  })

async function openLibrary() {
  try {
    await claimLibrary()
    return await Library.open(await BrowserStore.open())
  } catch (error) {
    // Some pages that embed the app may not save anything.
    if (error instanceof DOMException && error.name === 'SecurityError')
      return Library.open(temporaryStore)
    throw error
  }
}

export function App() {
  const [client, setClient] = useState<EngineClient>()
  const [library, setLibrary] = useState<Library>()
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
    getLibrary().then(setLibrary, (error) =>
      setFailure(
        error instanceof AlreadyOpen
          ? 'O kmmdjmix já está aberto em outra aba. Feche a outra e recarregue esta.'
          : 'Não consegui abrir a sua biblioteca. Recarregue a página.',
      ),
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
  if (!client || !library) return <p className="notice">Iniciando o áudio…</p>

  return <Desk client={client} library={library} />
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

const NOTHING: Sounding = { bpm: null, key: null }

function Desk({ client, library }: { client: EngineClient; library: Library }) {
  const state = useLibrary(library)
  const [onDecks, setOnDecks] = useState<Record<DeckId, string | undefined>>({
    A: undefined,
    B: undefined,
  })
  const [sounding, setSounding] = useState<Record<DeckId, Sounding>>({ A: NOTHING, B: NOTHING })
  const hear = useMemo(() => {
    const on = (id: DeckId) => (now: Sounding) => setSounding((all) => ({ ...all, [id]: now }))
    return { A: on('A'), B: on('B') }
  }, [])
  const decks = useRef<Partial<Record<DeckId, DeckHandle | null>>>({})
  const byId = useMemo(() => new Map(state.tracks.map((track) => [track.id, track])), [state.tracks])
  const trackOn = (id: DeckId) => byId.get(onDecks[id] ?? '')
  useShowLog(client, library, onDecks)

  useEffect(() => {
    const recheck = () => void library.recheck()
    window.addEventListener('focus', recheck)
    return () => window.removeEventListener('focus', recheck)
  }, [library])

  useEffect(
    () => client.onState(({ A, B }) => library.setPlaying(A.playing || B.playing)),
    [client, library],
  )

  useEffect(
    () => library.setOnDecks([onDecks.A, onDecks.B].filter((id) => id !== undefined)),
    [library, onDecks],
  )

  const trim = (id: DeckId) => {
    const track = trackOn(id)
    return track && state.settings.evenVolume ? evenGain(track.lufs, track.peak) : 0
  }

  const deck = (id: DeckId) => (
    <Theme theme={deckThemes[id]} mode="dark">
      <DeckPanel
        ref={(handle) => {
          decks.current[id] = handle
        }}
        id={id}
        client={client}
        track={trackOn(id)}
        onFile={async (file) => (await library.addFiles([file]))[0]}
        onOpen={(track) => library.getFile(track)}
        onLoaded={(track) => setOnDecks((all) => ({ ...all, [id]: track }))}
        onEdit={(track, edit) => void library.edit(track, edit)}
        onSound={hear[id]}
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
        <Mixer client={client} trimA={trim('A')} trimB={trim('B')} />
        {deck('B')}
      </div>
      <TrackList
        library={library}
        state={state}
        onDecks={onDecks}
        sounding={sounding}
        onLoad={(id, track) => decks.current[id]?.load(track)}
      />
    </main>
  )
}

/** Trims are the decibels that even out each track's volume. */
type MixerProps = { client: EngineClient; trimA: number; trimB: number }

function Mixer({ client, trimA, trimB }: MixerProps) {
  const [volumes, setVolumes] = useState<Record<DeckId, number>>({ A: 70, B: 70 })
  const [crossfader, setCrossfader] = useState(0)
  const gainA = (volumes.A / 100) * 10 ** (trimA / 20)
  const gainB = (volumes.B / 100) * 10 ** (trimB / 20)
  useEffect(() => void client.send({ type: 'gain', deck: 'A', value: gainA }), [client, gainA])
  useEffect(() => void client.send({ type: 'gain', deck: 'B', value: gainB }), [client, gainB])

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
                onChange={(value: number) => setVolumes((all) => ({ ...all, [id]: value }))}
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
