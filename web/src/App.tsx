import { Button } from '@astryxdesign/core/Button'
import { Switch } from '@astryxdesign/core/Switch'
import { Theme } from '@astryxdesign/core/theme'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { EngineClient } from './audio/client'
import type { DeckId } from './audio/protocol'
import { soundCards } from './audio/sound-cards'
import { DeckPanel } from './DeckPanel'
import type { DeckHandle, Sounding } from './DeckPanel'
import { useShortcuts } from './keyboard'
import type { DeckAction } from './keyboard'
import { Library } from './library/library'
import { evenGain } from './library/loudness'
import { BrowserStore, temporaryStore } from './library/store'
import { ControllerDialog } from './midi/ControllerDialog'
import { midi } from './midi/midi'
import { Mixer } from './Mixer'
import { OutputDialog, outputProblem } from './OutputDialog'
import { Recorder } from './Recorder'
import { ShortcutsDialog } from './ShortcutsDialog'
import { SetView } from './set/SetView'
import type { SetHandle } from './set/SetView'
import { newItem, newSet } from './set/types'
import type { DjSet } from './set/types'
import { TrackList } from './TrackList'
import { deckThemes } from './theme'
import type { Playlist } from './library/playlists'
import { UpdateNotice } from './UpdateNotice'
import { useLibrary } from './useLibrary'
import { useShowLog } from './useShowLog'
import { useStage } from './useStage'

const supported = 'showOpenFilePicker' in window && 'audioWorklet' in AudioContext.prototype

const isInstalled = location.protocol === 'app:'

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

const newest = (sets: DjSet[]) =>
  sets.reduce<DjSet | undefined>((a, b) => (a && a.createdAt >= b.createdAt ? a : b), undefined)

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
  const stage = useStage()
  const [heard, setHeard] = useState<Record<DeckId, boolean>>({ A: true, B: true })
  const noteHeard = useCallback(
    (id: DeckId, isHeard: boolean) => setHeard((all) => ({ ...all, [id]: isHeard })),
    [],
  )
  const [helping, setHelping] = useState(false)
  const [plugging, setPlugging] = useState(false)
  const [routing, setRouting] = useState(false)
  const sound = useSyncExternalStore(soundCards.subscribe, soundCards.current)
  const midiState = useSyncExternalStore(midi.subscribe, midi.current)
  const { controllers } = state.settings
  useEffect(() => midi.setMaps(controllers), [controllers])
  useEffect(() => {
    midi.isResting = () => library.isPlaying('set') || library.isPlaying('version')
    void midi.reconnect()
  }, [library])
  const [screen, setScreen] = useState<'mix' | 'set'>('mix')
  const isSet = screen === 'set' && !stage.on
  const [setId, setSetId] = useState<string>()
  const currentSet = state.sets.find(({ id }) => id === setId) ?? newest(state.sets)
  const setView = useRef<SetHandle>(null)
  function makeSet({ name, tracks }: Playlist) {
    const ready = tracks.filter((id) => (byId.get(id)?.seconds ?? 0) > 0)
    const made = { ...newSet(name), items: ready.map(newItem) }
    void library.saveSet(made)
    setSetId(made.id)
    setScreen('set')
  }
  const deckPlaying = useRef(false)
  const notePreview = useCallback(
    (playing: boolean) => library.setPlaying('set', playing),
    [library],
  )
  useShortcuts(
    useCallback(
      // Keys should not move decks that are out of sight.
      (id: DeckId, action: DeckAction) => void (isSet || decks.current[id]?.act(action)),
      [isSet],
    ),
  )

  useEffect(() => {
    const recheck = () => void library.recheck()
    window.addEventListener('focus', recheck)
    return () => window.removeEventListener('focus', recheck)
  }, [library])

  useEffect(
    () =>
      client.onState(({ A, B }) => {
        deckPlaying.current = A.playing || B.playing
        library.setPlaying('decks', deckPlaying.current)
      }),
    [client, library],
  )

  // Closing by accident would stop the music. Browsers ask by themselves only about unsaved work.
  useEffect(() => {
    if (!isInstalled) return
    const ask = (event: BeforeUnloadEvent) => deckPlaying.current && event.preventDefault()
    window.addEventListener('beforeunload', ask)
    return () => window.removeEventListener('beforeunload', ask)
  }, [])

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
        isGuarded={stage.locked && heard[id]}
        track={trackOn(id)}
        onFile={async (file) => (await library.addFiles([file]))[0]}
        onFind={(track) => byId.get(track)}
        onOpen={(track) => library.getFile(track)}
        onLoaded={(track) => setOnDecks((all) => ({ ...all, [id]: track }))}
        onEdit={(track, edit) => void library.edit(track, edit)}
        onSound={hear[id]}
      />
    </Theme>
  )
  return (
    <main className={`desk${stage.on ? ' on-stage' : ''}`}>
      <header className="top">
        <h1>kmmdjmix</h1>
        {!stage.on && (
          <nav className="screens" aria-label="Telas">
            <button type="button" aria-pressed={!isSet} onClick={() => setScreen('mix')}>
              Mixar
            </button>
            <button type="button" aria-pressed={isSet} onClick={() => setScreen('set')}>
              Set
            </button>
          </nav>
        )}
        <div className="top-actions">
          {sound.problem && (
            <button type="button" className="warning" title={outputProblem(sound.problem)} onClick={() => setRouting(true)}>
              Saída de som com problema
            </button>
          )}
          {!stage.on && <UpdateNotice client={client} />}
          <AudioFailures client={client} />
          <Recorder client={client} trackOn={trackOn} />
          {!stage.on && <Button label="Saídas" size="sm" onClick={() => setRouting(true)} />}
          {!stage.on && <Button label="Controladora" size="sm" onClick={() => setPlugging(true)} />}
          {!stage.on && <Button label="Atalhos" size="sm" onClick={() => setHelping(true)} />}
          {stage.on && (
            <Switch size="sm" label="Trava" value={stage.locked} onChange={stage.setLocked} />
          )}
          <Button
            label={stage.on ? 'Sair do modo palco' : 'Modo palco'}
            size="sm"
            onClick={stage.toggle}
          />
        </div>
      </header>
      {/* Kept alive while out of sight: a deck may be playing. */}
      <div className="decks" hidden={isSet}>
        {deck('A')}
        <Mixer
          client={client}
          trims={{ A: trim('A'), B: trim('B') }}
          hasPhones={sound.output.mode !== 'single'}
          onOutputs={() => setRouting(true)}
          onHeard={noteHeard}
        />
        {deck('B')}
      </div>
      {isSet && (
        <SetView
          ref={setView}
          library={library}
          state={state}
          current={currentSet}
          onCurrent={setSetId}
          isDeckPlaying={() => deckPlaying.current}
          onPreview={notePreview}
        />
      )}
      <TrackList
        set={currentSet}
        onAdd={isSet ? (track) => setView.current?.add(track) : undefined}
        onMakeSet={stage.on ? undefined : makeSet}
        library={library}
        state={state}
        onDecks={onDecks}
        sounding={sounding}
        onLoad={(id, track) => decks.current[id]?.load(track)}
      />
      {routing && <OutputDialog client={client} onClose={() => setRouting(false)} />}
      {plugging && (
        <ControllerDialog
          midi={midi}
          state={midiState}
          maps={controllers}
          library={library}
          onClose={() => setPlugging(false)}
        />
      )}
      {helping && <ShortcutsDialog onClose={() => setHelping(false)} />}
    </main>
  )
}
