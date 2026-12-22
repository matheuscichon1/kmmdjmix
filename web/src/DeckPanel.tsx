import { Banner } from '@astryxdesign/core/Banner'
import { Button } from '@astryxdesign/core/Button'
import { NumberInput } from '@astryxdesign/core/NumberInput'
import { Slider } from '@astryxdesign/core/Slider'
import { Switch } from '@astryxdesign/core/Switch'
import { TextInput } from '@astryxdesign/core/TextInput'
import { useImperativeHandle, useRef, useState } from 'react'
import type { DragEvent, Ref } from 'react'
import type { EngineClient } from './audio/client'
import { DecodeError } from './audio/decode'
import type { DeckId } from './audio/protocol'
import type { Waveform } from './audio/waveform'
import { MovingWaveform, OverviewWaveform } from './DeckWaveform'
import { clock } from './format'
import { useDeckState } from './useDeckState'

type Message = { status: 'info' | 'error'; text: string }

const MESSAGES = {
  unreadable: 'Não consegui abrir este arquivo. Tente MP3, WAV, FLAC ou M4A.',
  tooLong: 'Esta track tem mais de 20 minutos, o limite atual.',
  noGrid: 'Informe o BPM e marque o tempo 1 nos dois decks.',
  outOfRange: 'Os BPMs são distantes demais para sincronizar.',
}
const ONLY_TEMPO: Message = {
  status: 'info',
  text: 'BPM igualado. Para alinhar a batida, sincronize com os dois decks tocando.',
}

/** The fader's reach in percent, and the wider one for tracks synced from afar. */
const NORMAL_REACH = 8
const WIDE_REACH = 50

const percent = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
  signDisplay: 'exceptZero',
})
const formatSpeed = (speed: number) => `${percent.format(speed)}%`

/** Accepts both 124,5 and 124.5. Returns undefined for anything else. */
function parseBpm(text: string) {
  const bpm = Number(text.trim().replace(',', '.'))
  return bpm > 0 && Number.isFinite(bpm) ? bpm : undefined
}

const bpmFormat = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

export type DeckHandle = { load: (file: File) => void }

type Props = {
  ref: Ref<DeckHandle>
  id: DeckId
  client: EngineClient
  onLoaded: (file: File) => void
}

export function DeckPanel({ ref, id, client, onLoaded }: Props) {
  const state = useDeckState(client, id)
  const [name, setName] = useState('')
  const [wave, setWave] = useState<Waveform>()
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState<Message>()
  const [speed, setSpeed] = useState(0)
  const [reach, setReach] = useState(NORMAL_REACH)
  const [keyLock, setKeyLock] = useState(true)
  const [semitones, setSemitones] = useState(0)
  const [bpm, setBpm] = useState('')
  const [firstBeat, setFirstBeat] = useState<number>()
  const [scrubbing, setScrubbing] = useState<number>()
  const [dragging, setDragging] = useState(false)
  const latestLoad = useRef(0)
  const fileInput = useRef<HTMLInputElement>(null)

  const loaded = state?.loaded ?? false
  const playing = state?.playing ?? false
  const duration = loaded ? state!.duration : 0
  const position = scrubbing ?? (loaded ? state!.position : 0)

  async function load(file: File | undefined) {
    if (!file) return
    const turn = ++latestLoad.current
    setLoading(true)
    setMessage(undefined)
    try {
      // The name follows what is on the deck, even when a newer choice fails.
      const loadedWave = await client.load(id, file)
      if (loadedWave) {
        setWave(loadedWave)
        onLoaded(file)
        setName(file.name)
        setBpm('')
        setFirstBeat(undefined)
      }
    } catch (error) {
      const reason = error instanceof DecodeError ? error.reason : 'unreadable'
      if (turn === latestLoad.current) setMessage({ status: 'error', text: MESSAGES[reason] })
    } finally {
      if (turn === latestLoad.current) setLoading(false)
    }
  }

  useImperativeHandle(ref, () => ({ load: (file) => void load(file) }))

  function drop(event: DragEvent) {
    event.preventDefault()
    setDragging(false)
    void load(event.dataTransfer.files[0])
  }

  const parsedBpm = parseBpm(bpm)
  const grid =
    parsedBpm && firstBeat !== undefined ? { bpm: parsedBpm, firstBeat } : null

  function seek(seconds: number) {
    setScrubbing(seconds)
    void client.send({ type: 'seek', deck: id, seconds }).then(() => setScrubbing(undefined))
  }

  function changeGrid(bpmText: string, beat: number | undefined) {
    setBpm(bpmText)
    setFirstBeat(beat)
    setMessage(undefined)
    const value = parseBpm(bpmText)
    const grid = value && beat !== undefined ? { bpm: value, firstBeat: beat } : null
    void client.send({ type: 'grid', deck: id, grid })
  }

  function changeSpeed(value: number) {
    setSpeed(value)
    void client.send({ type: 'tempo', deck: id, rate: 1 + value / 100 })
  }

  async function sync() {
    const result = await client.send({ type: 'sync', deck: id })
    if (result !== 'ok') {
      setMessage({ status: 'error', text: MESSAGES[result] })
      return
    }
    const stop = client.onState((next) => {
      stop()
      const synced = (next[id].tempo - 1) * 100
      setSpeed(synced)
      if (Math.abs(synced) > NORMAL_REACH) setReach(WIDE_REACH)
      setMessage(next.A.playing && next.B.playing ? undefined : ONLY_TEMPO)
    })
  }

  return (
    <section
      className={`deck${dragging ? ' dragging' : ''}`}
      data-deck={id}
      aria-label={`Deck ${id}`}
      onDragOver={(event) => {
        event.preventDefault()
        setDragging(true)
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={drop}
    >
      <header>
        <div className="title">
          <p className="track" title={name}>
            {loading ? 'Abrindo…' : name || 'Solte uma música aqui'}
          </p>
          <Button label="Escolher música" size="sm" onClick={() => fileInput.current?.click()} />
          <input
            ref={fileInput}
            type="file"
            hidden
            accept="audio/*,.mp3,.wav,.flac,.m4a,.aac"
            onChange={(event) => {
              void load(event.target.files?.[0])
              event.target.value = '' // so the same file can be chosen again
            }}
          />
        </div>
        <p className="time">
          <span className="elapsed">{clock(position)}</span>
          <span className="total">de {clock(duration)}</span>
        </p>
        <p className="tempo">
          <span className="bpm">
            {parsedBpm ? bpmFormat.format(parsedBpm * (1 + speed / 100)) : '–'}
          </span>
          <span className="total">BPM</span>
        </p>
        <span className="letter" aria-hidden="true">
          {id}
        </span>
      </header>

      <div className="stage">
        <div className="waves">
          <div className="moving-box">
            {loaded && wave && (
              <MovingWaveform
                id={id}
                wave={wave}
                client={client}
                grid={grid}
                scrubbing={scrubbing}
                onScrub={setScrubbing}
                onScrubEnd={seek}
              />
            )}
          </div>
          <div className="overview">
            {loaded && wave && <OverviewWaveform id={id} wave={wave} />}
            <Slider
              label="Posição"
              isLabelHidden
              min={0}
              max={duration || 1}
              step={1}
              value={position}
              isDisabled={!loaded}
              formatValue={clock}
              onChange={(seconds: number) => setScrubbing(seconds)}
              onChangeEnd={seek}
            />
          </div>
        </div>
        <div className="pitch">
          <Slider
            label="Velocidade"
            orientation="vertical"
            min={-reach}
            max={reach}
            step={0.1}
            value={speed}
            formatValue={formatSpeed}
            valueDisplay="none"
            marks={[{ value: 0 }]}
            onChange={changeSpeed}
          />
          <output>{formatSpeed(speed)}</output>
          <Button
            label="Zerar"
            size="sm"
            variant="ghost"
            onClick={() => {
              setReach(NORMAL_REACH)
              changeSpeed(0)
            }}
          />
        </div>
      </div>

      <div className="transport">
        <Button
          label={playing ? 'Pausar' : 'Tocar'}
          variant="primary"
          width={92}
          isDisabled={!loaded}
          onClick={() => void client.send({ type: playing ? 'pause' : 'play', deck: id })}
        />
        <Button label="Sincronizar" isDisabled={!loaded} onClick={() => void sync()} />
        <TextInput
          label="BPM"
          inputMode="decimal"
          width={64}
          value={bpm}
          isDisabled={!loaded}
          onChange={(text) => changeGrid(text, firstBeat)}
        />
        <Button
          label="Marcar tempo 1 aqui"
          isDisabled={!loaded}
          onClick={() => changeGrid(bpm, position)}
        />
        <NumberInput
          label="Semitons"
          width={72}
          min={-12}
          max={12}
          isIntegerOnly
          hasNumberSteppers
          value={semitones}
          onChange={(value) => {
            setSemitones(value)
            void client.send({ type: 'semitones', deck: id, value })
          }}
        />
        <Switch
          size="sm"
          label="Manter tom"
          value={keyLock}
          onChange={(on) => {
            setKeyLock(on)
            void client.send({ type: 'keyLock', deck: id, on })
          }}
        />
      </div>
      <div className="foot">
        {!message && (
          <p className="beat">
            {firstBeat === undefined
              ? 'Pause, arraste a onda até a batida forte ficar na linha vermelha e marque o tempo 1.'
              : `Tempo 1 em ${clock(firstBeat)}`}
          </p>
        )}
        <div role={message?.status === 'error' ? 'alert' : 'status'}>
          {message && <Banner key={message.text} status={message.status} title={message.text} />}
        </div>
      </div>
    </section>
  )
}
