import { Banner } from '@astryxdesign/core/Banner'
import { Button } from '@astryxdesign/core/Button'
import { NumberInput } from '@astryxdesign/core/NumberInput'
import { Slider } from '@astryxdesign/core/Slider'
import { Switch } from '@astryxdesign/core/Switch'
import { TextInput } from '@astryxdesign/core/TextInput'
import { useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import type { DragEvent, Ref } from 'react'
import type { EngineClient } from './audio/client'
import { DecodeError } from './audio/decode'
import type { DeckId } from './audio/protocol'
import type { Waveform } from './audio/waveform'
import { MovingWaveform, OverviewWaveform } from './DeckWaveform'
import { droppedTracks } from './drag'
import { clock, formatBpm, parseBpm } from './format'
import { FxStrip } from './FxStrip'
import type { DeckAction } from './keyboard'
import { camelot, keyName, shiftKey } from './library/camelot'
import { atNearestBeat, putCue, SLOTS, suggestCues } from './library/cues'
import type { Cues } from './library/cues'
import type { TrackEdit } from './library/library'
import type { Track } from './library/types'
import { useControls, useFader, useLights } from './midi/controls'
import { CuePads, LoopPads } from './Pads'
import { useDeckState } from './useDeckState'
import { useJog } from './useJog'

type Message = { status: 'info' | 'error'; text: string }

const MESSAGES = {
  unreadable: 'Não consegui abrir este arquivo. Tente MP3, WAV, AIFF, FLAC ou M4A.',
  missing: 'Não encontrei o arquivo desta música. O pendrive ou a pasta está conectado?',
  tooLong: 'Esta track tem mais de 20 minutos, o limite atual.',
  noGrid: 'Informe o BPM e marque o tempo 1 nos dois decks.',
  outOfRange: 'Os BPMs são distantes demais para sincronizar.',
  noLoop: 'Não cabe um loop deste tamanho aqui.',
  locked: 'O público está ouvindo este deck, com a trava ligada. Tire o deck do som ou desligue a trava.',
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

export type DeckHandle = { load: (track: Track) => void; act: (action: DeckAction) => void }

const KEYBOARD_LOOP_BEATS = 4
const SHORTEST_LOOP = 0.5
const LONGEST_LOOP = 32
const NO_CUES: Cues = []

/** The deck's track as it sounds now, with speed and semitones applied. */
export type Sounding = { bpm: number | null; key: number | null }

type Props = {
  ref: Ref<DeckHandle>
  id: DeckId
  client: EngineClient
  /** While it plays, nothing may stop, move or replace the track. */
  isGuarded: boolean
  track: Track | undefined
  /** Adds a file to the library. Undefined when it cannot be read. */
  onFile: (file: File) => Promise<Track | undefined>
  /** A track of the library, dragged here from the list. */
  onFind: (id: string) => Track | undefined
  onOpen: (id: string) => Promise<File | null>
  onLoaded: (id: string) => void
  onEdit: (id: string, edit: TrackEdit) => void
  onSound: (sounding: Sounding) => void
}

export function DeckPanel({ ref, id, client, isGuarded, track, onFile, onFind, onOpen, onLoaded, onEdit, onSound }: Props) {
  const state = useDeckState(client, id)
  const [wave, setWave] = useState<Waveform>()
  const [loads, setLoads] = useState(0)
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState<Message>()
  const [speed, setSpeed] = useState(0)
  const [reach, setReach] = useState(NORMAL_REACH)
  const [keyLock, setKeyLock] = useState(true)
  const [semitones, setSemitones] = useState(0)
  /** What is being typed, until it is left. */
  const [typedBpm, setTypedBpm] = useState<string>()
  const [scrubbing, setScrubbing] = useState<number>()
  const [dragging, setDragging] = useState(false)
  const [fxOn, setFxOn] = useState(false)
  const latestLoad = useRef(0)
  /** Where the CUE button of a controller goes back to. */
  const returnTo = useRef<number>(undefined)
  const fileInput = useRef<HTMLInputElement>(null)

  const name = track ? [track.title, track.artist].filter(Boolean).join(' – ') : ''
  const loaded = state?.loaded ?? false
  const playing = state?.playing ?? false
  const isLocked = isGuarded && playing
  const duration = loaded ? state!.duration : 0
  const position = scrubbing ?? (loaded ? state!.position : 0)

  async function load(source: File | Track | undefined) {
    if (!source) return
    if (isLocked) {
      setMessage({ status: 'error', text: MESSAGES.locked })
      return
    }
    const turn = ++latestLoad.current
    setLoading(true)
    setMessage(undefined)
    try {
      const next = source instanceof File ? await onFile(source) : source
      const file = source instanceof File ? source : await onOpen(source.id)
      if (!file || !next) {
        if (turn === latestLoad.current) setMessage({ status: 'error', text: MESSAGES.missing })
        return
      }
      // The name follows what is on the deck, even when a newer choice fails.
      const loadedWave = await client.load(id, file)
      if (loadedWave) {
        setWave(loadedWave)
        setTypedBpm(undefined)
        returnTo.current = undefined
        setLoads((count) => count + 1)
        onLoaded(next.id)
      }
    } catch (error) {
      const reason = error instanceof DecodeError ? error.reason : 'unreadable'
      if (turn === latestLoad.current) setMessage({ status: 'error', text: MESSAGES[reason] })
    } finally {
      if (turn === latestLoad.current) setLoading(false)
    }
  }


  function drop(event: DragEvent) {
    event.preventDefault()
    setDragging(false)
    void load(onFind(droppedTracks(event)[0] ?? '') ?? event.dataTransfer.files[0])
  }

  const bpm = track?.bpm ?? null
  const firstBeat = track?.firstBeat ?? null
  const grid = useMemo(
    () => (bpm !== null && firstBeat !== null ? { bpm, firstBeat } : null),
    [bpm, firstBeat],
  )

  // The engine forgets the beats with each new track.
  useEffect(() => {
    void client.send({ type: 'grid', deck: id, grid })
  }, [client, id, grid, loads])

  const rate = 1 + speed / 100
  const soundingBpm = bpm === null ? null : bpm * rate
  const shift = semitones + (keyLock ? 0 : 12 * Math.log2(rate))
  const soundingKey = track?.key == null ? null : shiftKey(track.key, shift)
  useEffect(() => onSound({ bpm: soundingBpm, key: soundingKey }), [onSound, soundingBpm, soundingKey])

  const ownCues = track?.cues
  const cues = useMemo(
    () => ownCues ?? (wave && grid ? suggestCues(wave, grid) : NO_CUES),
    [ownCues, wave, grid],
  )

  function pressCue(slot: number) {
    if (!track || !loaded) return
    setMessage(undefined)
    const cue = cues[slot]
    const active = state!.loop
    if (cue) {
      const { position: from, length } = cue
      void client.send({ type: 'jump', deck: id, seconds: from })
      if (length) void client.send({ type: 'loop', deck: id, from, to: from + length })
    } else {
      const next = active
        ? { name: `Loop ${slot + 1}`, position: active.from, length: active.to - active.from }
        : { name: `Cue ${slot + 1}`, position: atNearestBeat(position, grid) }
      onEdit(track.id, { cues: putCue(cues, slot, next) })
    }
  }

  async function pressLoop(beats: number) {
    if (!loaded || !grid) return
    setMessage(undefined)
    const beat = 60 / grid.bpm
    const active = state!.loop
    if (active && Math.abs(active.to - active.from - beats * beat) < 0.001) {
      await client.send({ type: 'clearLoop', deck: id })
      return
    }
    const from = active?.from ?? atNearestBeat(position, grid)
    const to = from + beats * beat
    const result =
      to > duration ? 'outOfRange' : await client.send({ type: 'loop', deck: id, from, to })
    if (result !== 'ok') setMessage({ status: 'error', text: MESSAGES.noLoop })
  }

  function toggle() {
    if (isLocked) setMessage({ status: 'error', text: MESSAGES.locked })
    else if (loaded) void client.send({ type: playing ? 'pause' : 'play', deck: id })
  }

  function act(action: DeckAction) {
    if (action.type === 'toggle') toggle()
    else if (action.type === 'sync') loaded && void sync()
    else if (action.type === 'cue') pressCue(action.slot)
    else if (action.type === 'fx') setFxOn(!fxOn)
    else if (state?.loop) void client.send({ type: 'clearLoop', deck: id })
    else void pressLoop(KEYBOARD_LOOP_BEATS)
  }

  useImperativeHandle(ref, () => ({ load: (track) => void load(track), act }))

  function seek(seconds: number) {
    setScrubbing(seconds)
    void client.send({ type: 'seek', deck: id, seconds }).then(() => setScrubbing(undefined))
  }

  function typeBpm(text: string) {
    setTypedBpm(text)
    setMessage(undefined)
    const value = parseBpm(text)
    if (track && value) onEdit(track.id, { bpm: value })
  }

  function changeSpeed(value: number) {
    setSpeed(value)
    void client.send({ type: 'tempo', deck: id, rate: 1 + value / 100 })
  }

  /** Goes back and stops while playing, or marks the place while paused. */
  async function goBack() {
    if (!loaded) return
    if (isLocked) return setMessage({ status: 'error', text: MESSAGES.locked })
    if (playing) {
      await client.send({ type: 'pause', deck: id })
      return seek(returnTo.current ?? cues.find((cue) => cue)?.position ?? 0)
    }
    returnTo.current = position
    setMessage({ status: 'info', text: `Ponto CUE marcado em ${clock(position)}.` })
  }

  function resizeLoop(by: number) {
    if (!state?.loop || !grid) return
    const beats = ((state.loop.to - state.loop.from) * grid.bpm * by) / 60
    if (beats >= SHORTEST_LOOP && beats <= LONGEST_LOOP) void pressLoop(beats)
  }

  const jog = useJog({
    loaded, playing, position, duration, seek,
    bend: (factor) => void client.send({ type: 'tempo', deck: id, rate: (1 + speed / 100) * factor }),
  })
  useFader(`tempo${id}`, speed, -reach, reach, changeSpeed)
  useControls({
    [`play${id}`]: { press: toggle },
    [`sync${id}`]: { press: () => act({ type: 'sync' }) },
    [`return${id}`]: { press: () => void goBack() },
    [`loop${id}`]: { press: () => act({ type: 'loop' }) },
    [`halve${id}`]: { press: () => resizeLoop(0.5) },
    [`double${id}`]: { press: () => resizeLoop(2) },
    [`fx${id}`]: { press: () => act({ type: 'fx' }) },
    [`jog${id}`]: { turn: jog },
    ...Object.fromEntries(
      Array.from({ length: SLOTS }, (_, slot) => [`cue${slot + 1}${id}`, { press: () => pressCue(slot) }]),
    ),
  })
  useLights({
    [`play${id}`]: playing,
    [`loop${id}`]: !!state?.loop,
    [`fx${id}`]: fxOn,
    ...Object.fromEntries(
      Array.from({ length: SLOTS }, (_, slot) => [`cue${slot + 1}${id}`, loaded && !!cues[slot]]),
    ),
  })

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
          <Button
            label="Escolher música"
            size="sm"
            isDisabled={isLocked}
            onClick={() => fileInput.current?.click()} />
          <input
            ref={fileInput}
            type="file"
            hidden
            accept="audio/*,.mp3,.wav,.flac,.m4a,.aac,.aif,.aiff"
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
            {soundingBpm === null ? '–' : formatBpm(soundingBpm)}
          </span>
          <span className="total">BPM</span>
        </p>
        <p className="tempo" title={soundingKey === null ? undefined : keyName(soundingKey)}>
          <span className="bpm">
            {soundingKey === null ? '–' : camelot(soundingKey)}
            {track && !track.keySure && !track.keyChecked && '?'}
          </span>
          <span className="total">Tom</span>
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
                cues={cues}
                isLocked={isLocked}
                scrubbing={scrubbing}
                onScrub={setScrubbing}
                onScrubEnd={seek}
              />
            )}
          </div>
          <div className="overview">
            {loaded && wave && (
              <OverviewWaveform id={id} wave={wave} cues={cues} loop={state!.loop} />
            )}
            <Slider
              label="Posição"
              isLabelHidden
              min={0}
              max={duration || 1}
              step={1}
              value={position}
              isDisabled={!loaded || isLocked}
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
            isDisabled={isLocked}
            size="sm"
            variant="ghost"
            onClick={() => {
              setReach(NORMAL_REACH)
              changeSpeed(0)
            }}
          />
        </div>
      </div>

      <CuePads
        cues={cues}
        suggested={!ownCues}
        isDisabled={!loaded}
        isLooping={!!state?.loop}
        onPress={pressCue}
        onRename={(slot, name) => {
          const cue = cues[slot]
          if (track && cue) onEdit(track.id, { cues: putCue(cues, slot, { ...cue, name }) })
        }}
        onRemove={(slot) => track && onEdit(track.id, { cues: putCue(cues, slot, null) })}
      />
      <div className="strips">
        <LoopPads
          loop={state?.loop ?? null}
          grid={grid}
          isDisabled={!loaded}
          onLoop={(beats) => void pressLoop(beats)}
        />
        <div className="strip semitones">
          <span className="strip-name" aria-hidden="true">
            Semitons
          </span>
          <NumberInput
            label="Semitons"
            isLabelHidden
            size="sm"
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
        </div>
        <FxStrip id={id} client={client} isOn={fxOn} onToggle={() => setFxOn(!fxOn)} />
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

      <div className="transport">
        <Button
          label={playing ? 'Pausar' : 'Tocar'}
          variant="primary"
          width={92}
          isDisabled={!loaded || isLocked}
          onClick={toggle}
        />
        <Button label="Sincronizar" isDisabled={!loaded} onClick={() => void sync()} />
        <TextInput
          label="BPM"
          inputMode="decimal"
          width={76}
          value={typedBpm ?? (bpm === null ? '' : formatBpm(bpm))}
          isDisabled={!loaded || isLocked}
          onChange={typeBpm}
          onEnter={() => setTypedBpm(undefined)}
        />
        <Button
          label="Marcar tempo 1 aqui"
          isDisabled={!loaded || isLocked}
          onClick={() => {
            setMessage(undefined)
            if (track) onEdit(track.id, { firstBeat: position })
          }}
        />
      </div>
      <div className="foot">
        {!message && (
          <p className="beat">
            {firstBeat === null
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
