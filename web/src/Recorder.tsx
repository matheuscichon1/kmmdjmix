import { Button } from '@astryxdesign/core/Button'
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog'
import { useEffect, useRef, useState } from 'react'
import type { EngineClient } from './audio/client'
import { DECKS } from './audio/protocol'
import type { DeckId } from './audio/protocol'
import { hours, LONGEST_SECONDS, Recording, tracklist } from './audio/recording'
import type { Listed } from './audio/recording'
import { Rescue } from './audio/rescue'
import { AUDIBLE, PlayLog } from './playlog'
import { saveFile } from './save'

type Props = {
  client: EngineClient
  trackOn: (id: DeckId) => { id: string; title: string; artist: string } | undefined
}
type Finished = { recording: Recording; tracks: Listed[]; name: string; isRescued?: boolean }

const rescue = new Rescue()
/** Recording goes on without a safe copy, such as when the disk is full. */
const ignore = () => {}

export function Recorder({ client, trackOn }: Props) {
  const [seconds, setSeconds] = useState<number>()
  const [finished, setFinished] = useState<Finished>()
  const [asking, setAsking] = useState(false)
  const [message, setMessage] = useState('')
  const active = useRef<{ recording: Recording; tracks: Listed[]; name: string }>(undefined)
  const tracks = useRef(trackOn)
  useEffect(() => {
    tracks.current = trackOn
  })
  const isRecording = seconds !== undefined

  // One that was cut short is offered again.
  useEffect(() => {
    rescue.load().then((found) => {
      if (!found || active.current) return
      setFinished({ recording: new Recording(found.pieces), tracks: found.tracks, name: found.name, isRescued: true })
    }, ignore)
  }, [])

  async function start() {
    void client.context.resume()
    const day = new Date().toLocaleString('sv').slice(0, 16).replace(' ', '-').replace(':', 'h')
    const name = `mixagem-${day}`
    const recording = new Recording([], (piece) => void rescue.add(piece).catch(ignore))
    active.current = { recording, tracks: [], name }
    void rescue.start(name).catch(ignore)
    setSeconds(0)
    await client.startRecording((samples) => {
      recording.push(samples)
      setSeconds(Math.floor(recording.seconds))
      if (recording.seconds >= LONGEST_SECONDS) void stop()
    })
  }

  async function stop() {
    const { current } = active
    if (!current) return
    active.current = undefined
    await client.stopRecording()
    setSeconds(undefined)
    setFinished(current)
  }

  // What plays while recording goes into the tracklist.
  useEffect(() => {
    if (!isRecording) return
    const log = new PlayLog()
    const known = new Map<string, { title: string; artist: string }>()
    const startedAt = performance.now()
    return client.onState((state) => {
      const decks = DECKS.map((id) => {
        const track = tracks.current(id)
        if (track) known.set(track.id, track)
        return { track: track?.id, heard: state[id].playing && state[id].level > AUDIBLE }
      })
      for (const played of log.update(performance.now(), decks)) {
        const { title, artist } = known.get(played.track)!
        const { current } = active
        if (!current) continue
        current.tracks.push({ seconds: (played.startedAt - startedAt) / 1000, title, artist })
        void rescue.describe({ name: current.name, tracks: current.tracks }).catch(ignore)
      }
    })
  }, [client, isRecording])

  async function save(content: Blob, name: string) {
    setMessage('')
    setMessage(await saveFile(content, name))
  }

  // Closing the page would lose the recording.
  const unsaved = isRecording || finished !== undefined
  useEffect(() => {
    if (!unsaved) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [unsaved])

  return (
    <>
      <Button
        className={isRecording ? 'recording' : undefined}
        label={isRecording ? `Parar gravação ${hours(seconds)}` : 'Gravar'}
        size="sm"
        onClick={() => void (isRecording ? stop() : start())}
      />
      {finished && (
        <Dialog isOpen onOpenChange={(open) => !open && setAsking(true)} width={480} purpose="form">
          <DialogHeader title={finished.isRescued ? 'Gravação recuperada' : 'Gravação pronta'} />
          <div className="form">
            <p>
              {hours(finished.recording.seconds)} de mixagem.{' '}
              {finished.isRescued
                ? 'O app fechou antes de você salvar, e os últimos segundos podem faltar.'
                : 'Baixe antes de fechar esta janela.'}
            </p>
            {finished.tracks.length > 0 ? (
              <pre className="tracklist">{tracklist(finished.tracks)}</pre>
            ) : (
              <p className="hint">
                Nenhuma música tocou por 30 segundos, então não há tracklist.
              </p>
            )}
            <div className="form-row">
              <Button
                label="Baixar WAV"
                variant="primary"
                onClick={() => void save(finished.recording.toWav(), `${finished.name}.wav`)}
              />
              {finished.tracks.length > 0 && (
                <Button
                  label="Baixar tracklist"
                  onClick={() =>
                    void save(new Blob([tracklist(finished.tracks)], { type: 'text/plain' }), `${finished.name}.txt`)
                  }
                />
              )}
              <Button label="Fechar" onClick={() => setAsking(true)} />
            </div>
            {message && <p role="alert">{message}</p>}
            {asking && (
              <div className="form-row" role="alert">
                <p>Já baixou? Ao fechar, a gravação é apagada.</p>
                <Button
                  label="Fechar e apagar"
                  variant="destructive"
                  onClick={() => {
                    void rescue.clear().catch(ignore)
                    setFinished(undefined)
                    setMessage('')
                    setAsking(false)
                  }}
                />
                <Button label="Voltar" onClick={() => setAsking(false)} />
              </div>
            )}
          </div>
        </Dialog>
      )}
    </>
  )
}
