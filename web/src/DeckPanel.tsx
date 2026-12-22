import { useRef, useState } from 'react'
import type { DragEvent } from 'react'
import type { EngineClient } from './audio/client'
import { DecodeError } from './audio/decode'
import type { DeckId, DeckState } from './audio/protocol'

const MESSAGES = {
  unreadable: 'Não consegui abrir este arquivo. Tente MP3, WAV, FLAC ou M4A.',
  tooLong: 'Esta track tem mais de 20 minutos, o limite atual.',
  noGrid: 'Informe o BPM e marque o tempo 1 nos dois decks.',
  outOfRange: 'Os BPMs são distantes demais para sincronizar.',
}

const percent = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
  signDisplay: 'exceptZero',
})

function clock(seconds: number) {
  const tenths = Math.floor(seconds * 10)
  const minutes = Math.floor(tenths / 600)
  const rest = String(Math.floor(tenths / 10) % 60).padStart(2, '0')
  return `${minutes}:${rest},${tenths % 10}`
}

/** Accepts both 124,5 and 124.5. Returns undefined for anything else. */
function parseBpm(text: string) {
  const bpm = Number(text.trim().replace(',', '.'))
  return bpm > 0 && Number.isFinite(bpm) ? bpm : undefined
}

type Props = { id: DeckId; client: EngineClient; state: DeckState | undefined }

export function DeckPanel({ id, client, state }: Props) {
  const [name, setName] = useState('')
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState('')
  const [speed, setSpeed] = useState(0)
  const [keyLock, setKeyLock] = useState(true)
  const [semitones, setSemitones] = useState(0)
  const [volume, setVolume] = useState(0.7)
  const [bpm, setBpm] = useState('')
  const [firstBeat, setFirstBeat] = useState<number>()
  const [dragging, setDragging] = useState(false)
  const latestLoad = useRef(0)

  const loaded = state?.loaded ?? false
  const position = state?.position ?? 0
  const duration = state?.duration ?? 0

  async function load(file: File | undefined) {
    if (!file) return
    const turn = ++latestLoad.current
    setLoading(true)
    setMessage('')
    try {
      await client.load(id, file)
      if (turn !== latestLoad.current) return
      setName(file.name)
      setBpm('')
      setFirstBeat(undefined)
    } catch (error) {
      if (turn !== latestLoad.current) return
      setMessage(MESSAGES[error instanceof DecodeError ? error.reason : 'unreadable'])
    } finally {
      if (turn === latestLoad.current) setLoading(false)
    }
  }

  function drop(event: DragEvent) {
    event.preventDefault()
    setDragging(false)
    void load(event.dataTransfer.files[0])
  }

  function sendGrid(bpmText: string, beat: number | undefined) {
    const value = parseBpm(bpmText)
    const grid = value && beat !== undefined ? { bpm: value, firstBeat: beat } : null
    void client.send({ type: 'grid', deck: id, grid })
  }

  async function sync() {
    const result = await client.send({ type: 'sync', deck: id })
    setMessage(result === 'ok' ? '' : MESSAGES[result])
    if (result !== 'ok') return
    const stop = client.onState((next) => {
      stop()
      setSpeed((next[id].tempo - 1) * 100)
    })
  }

  return (
    <section
      className={`deck deck-${id.toLowerCase()}${dragging ? ' dragging' : ''}`}
      aria-label={`Deck ${id}`}
      onDragOver={(event) => {
        event.preventDefault()
        setDragging(true)
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={drop}
    >
      <header>
        <h2>{id}</h2>
        <p className="track" title={name}>
          {loading ? 'Abrindo…' : name || 'Solte uma música aqui'}
        </p>
        <label className="button file">
          Escolher música
          <input
            type="file"
            accept="audio/*,.mp3,.wav,.flac,.m4a,.aac"
            onChange={(event) => {
              void load(event.target.files?.[0])
              event.target.value = '' // so the same file can be chosen again
            }}
          />
        </label>
      </header>

      <div className="time">
        <span className="elapsed">{clock(position)}</span>
        <span>{clock(duration)}</span>
      </div>
      <input
        type="range"
        aria-label="Posição"
        aria-valuetext={clock(position)}
        min={0}
        max={duration || 1}
        step={0.01}
        value={position}
        disabled={!loaded}
        onChange={(event) =>
          void client.send({ type: 'seek', deck: id, seconds: event.target.valueAsNumber })
        }
      />

      <div className="row">
        <button
          type="button"
          className="play"
          disabled={!loaded}
          onClick={() =>
            void client.send({ type: state?.playing ? 'pause' : 'play', deck: id })
          }
        >
          {state?.playing ? 'Pausar' : 'Tocar'}
        </button>
        <button type="button" disabled={!loaded} onClick={() => void sync()}>
          Sincronizar
        </button>
      </div>

      <div className="field">
        <label htmlFor={`speed-${id}`}>Velocidade</label>
        <output>{percent.format(speed)}%</output>
        <input
          id={`speed-${id}`}
          type="range"
          min={-8}
          max={8}
          step={0.1}
          value={speed}
          onChange={(event) => {
            const value = event.target.valueAsNumber
            setSpeed(value)
            void client.send({ type: 'tempo', deck: id, rate: 1 + value / 100 })
          }}
        />
      </div>

      <div className="row">
        <label className="check">
          <input
            type="checkbox"
            checked={keyLock}
            onChange={(event) => {
              setKeyLock(event.target.checked)
              void client.send({ type: 'keyLock', deck: id, on: event.target.checked })
            }}
          />
          Manter tom
        </label>
        <label className="inline">
          Semitons
          <input
            type="number"
            min={-12}
            max={12}
            step={1}
            value={semitones}
            onChange={(event) => {
              const value = event.target.valueAsNumber || 0
              setSemitones(value)
              void client.send({ type: 'semitones', deck: id, value })
            }}
          />
        </label>
      </div>

      <div className="row">
        <label className="inline">
          BPM
          <input
            type="text"
            inputMode="decimal"
            size={6}
            value={bpm}
            disabled={!loaded}
            onChange={(event) => {
              setBpm(event.target.value)
              sendGrid(event.target.value, firstBeat)
            }}
          />
        </label>
        <button
          type="button"
          disabled={!loaded}
          onClick={() => {
            setFirstBeat(position)
            sendGrid(bpm, position)
          }}
        >
          Marcar tempo 1 aqui
        </button>
        {firstBeat !== undefined && <span className="hint">em {clock(firstBeat)}</span>}
      </div>

      <div className="field">
        <label htmlFor={`volume-${id}`}>Volume</label>
        <output>{Math.round(volume * 100)}%</output>
        <input
          id={`volume-${id}`}
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={volume}
          onChange={(event) => {
            const value = event.target.valueAsNumber
            setVolume(value)
            void client.send({ type: 'gain', deck: id, value })
          }}
        />
      </div>

      <footer>
        <p className="message" role="alert">
          {message}
        </p>
        <p className="hint">Falhas de áudio: {state?.underruns ?? 0}</p>
      </footer>
    </section>
  )
}
