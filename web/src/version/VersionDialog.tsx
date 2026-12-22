import { Button } from '@astryxdesign/core/Button'
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog'
import { TextInput } from '@astryxdesign/core/TextInput'
import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { decodeFile, MAX_TRACK_SECONDS } from '../audio/decode'
import { WaveformBuilder } from '../audio/waveform'
import type { Waveform } from '../audio/waveform'
import { clock, formatBpm, length, parseBpm } from '../format'
import { camelot } from '../library/camelot'
import { suggestCues } from '../library/cues'
import type { Library } from '../library/library'
import { evenGain } from '../library/loudness'
import type { Track } from '../library/types'
import { saveFile } from '../save'
import { useHistory } from '../set/useHistory'
import { baseOf, tempoRange } from './even'
import type { Even } from './even'
import { makeEven, makeVersion } from './make'
import { cut, jumps, keep, lengthOf, repeat } from './pieces'
import type { Piece } from './pieces'
import { VersionPreview } from './preview'
import { barOf, describe, FASTEST, firstBar, MOST_SEMITONES, newVersion, SLOWEST, spliceWave } from './version'
import type { Version } from './version'
import { VersionWave } from './VersionWave'

const SAMPLE_RATE = 48_000
const FADE_BARS = [0, 1, 2, 4, 8, 16, 32]
const MOST_GAIN = 12
const FIRST_SELECTION_BARS = 8
const PAUSE_FIRST = 'Pause os decks e a prévia do set antes, para não falhar o som.'

type Props = {
  /** What the version is made from. */
  source: Track
  /** Given to change a version that exists. */
  old: Track | undefined
  /** Evens the tempo as soon as the track opens. */
  startsEven: boolean
  library: Library
  isOnDeck: boolean
  onClose: () => void
}

type Sound = { samples: Float32Array; wave: Waveform }
function soundOf(samples: Float32Array): Sound {
  const builder = new WaveformBuilder(samples.length / 2)
  builder.push(samples)
  return { samples, wave: builder.waveform }
}

export function VersionDialog({ source, old, startsEven, library, isOnDeck, onClose }: Props) {
  const [own, setOwn] = useState<Sound>()
  const [evened, setEvened] = useState<Sound>()
  const [isEvening, setEvening] = useState(false)
  const { now: version, change, undo, redo } = useHistory<Version>(old?.version ?? newVersion(source), () => {})
  const [chosen, setChosen] = useState<Piece>()
  const [title, setTitle] = useState(old?.title ?? `${source.title} (edit)`)
  const [position, setPosition] = useState<number | null>(null)
  const [isPlaying, setPlaying] = useState(false)
  const [progress, setProgress] = useState<number>()
  const [message, setMessage] = useState('')
  const preview = useRef(new VersionPreview())
  const job = useRef<AbortController>(undefined)
  const isBusy = progress !== undefined
  const isBusyPlaying = () => library.isPlaying('decks') || library.isPlaying('set')

  useEffect(() => {
    let isOpen = true
    async function open() {
      const file = await library.getFile(source.id)
      if (!file) return setMessage('Não encontrei o arquivo da música original. Abra a pasta ou o pendrive dela.')
      const samples = await decodeFile(new OfflineAudioContext(2, 1, SAMPLE_RATE), file)
      if (isOpen) setOwn(soundOf(samples))
    }
    open().catch(() => isOpen && setMessage('Não consegui abrir esta música.'))
    return () => {
      isOpen = false
    }
  }, [library, source.id])

  useEffect(() => {
    const player = preview.current
    return () => {
      player.stop()
      job.current?.abort()
      library.setPlaying('version', false)
    }
  }, [library])

  // The rest of this screen sees the even track as if it were the original.
  const base = useMemo(() => baseOf(version, source), [version, source])
  const sound = version.even ? evened : own
  const { pieces } = version
  const bar = barOf(base)
  const total = lengthOf(pieces)
  const about = describe(version, base)
  const wave = useMemo(() => sound && spliceWave(sound.wave, version), [sound, version])
  const cues = useMemo(() => {
    if (!sound || !base.bpm || base.firstBeat === null) return []
    const known = base.cues ?? suggestCues(sound.wave, { bpm: base.bpm, firstBeat: base.firstBeat })
    // In seconds of the version at its original speed, like the rest of this screen.
    return describe({ ...version, bpm: null }, { ...base, cues: known }).cues ?? []
  }, [sound, version, base])
  const cuts = useMemo(() => jumps(pieces), [pieces])

  /** The nearest bar line. The two ends of the track count as one. */
  function snap(seconds: number) {
    const first = firstBar(version, base)
    if (seconds < first / 2) return 0
    const line = first + Math.max(0, Math.round((seconds - first) / bar)) * bar
    return line >= total || total - seconds < seconds - line ? total : line
  }
  const selection = chosen ?? { from: 0, to: snap(firstBar(version, base) + FIRST_SELECTION_BARS * bar) }
  const bars = Math.round((selection.to - selection.from) / bar)

  function select(from: number, to: number) {
    const start = Math.min(snap(from), snap(Math.max(0, total - bar)))
    setChosen({ from: start, to: Math.max(snap(to), snap(start + bar)) })
  }
  /** Only whole bars can be repeated, or the beat would jump. */
  function wholeBars(): Piece | null {
    const first = firstBar(version, base)
    const from = Math.max(first, selection.from)
    const count = Math.floor((selection.to - from) / bar + 0.001)
    return count > 0 ? { from, to: from + count * bar } : null
  }

  function stop() {
    preview.current.stop()
    setPlaying(false)
    setPosition(null)
    library.setPlaying('version', false)
  }
  function apply(next: Version) {
    stop()
    setMessage('')
    change(next)
  }
  function edit(next: Piece[], selected?: Piece) {
    if (lengthOf(next) < bar) return setMessage('Precisa sobrar pelo menos 1 compasso.')
    if (lengthOf(next) > MAX_TRACK_SECONDS) return setMessage('Uma versão pode ter até 20 minutos.')
    apply({ ...version, pieces: next })
    setChosen(selected)
  }

  async function listen() {
    if (!sound) return
    if (isBusyPlaying()) return setMessage(PAUSE_FIRST)
    setMessage('')
    setPlaying(true)
    library.setPlaying('version', true)
    try {
      await preview.current.play(sound.samples, version, base, selection.from, (seconds) => {
        if (seconds === null) stop()
        else setPosition(seconds)
      })
    } catch {
      stop()
      setMessage('Não consegui tocar a versão.')
    }
  }

  /** `known` is what an earlier version was made with. */
  async function makeItEven(samples: Float32Array, known?: Even) {
    if (source.bpm === null) return
    if (isBusyPlaying()) return setMessage(PAUSE_FIRST)
    stop()
    setMessage('')
    setEvening(true)
    const { signal } = (job.current = new AbortController())
    try {
      const made = await makeEven({ samples, sampleRate: SAMPLE_RATE, bpm: source.bpm, even: known }, signal)
      if (signal.aborted) return
      if (!made) return setMessage('Não achei uma batida clara para seguir. Confira o BPM em Editar e tente de novo.')
      setEvened(soundOf(made.samples))
      if (known) return
      const next = { ...newVersion(source), even: made.even }
      const { seconds } = baseOf(next, source)
      setChosen(undefined)
      change({ ...next, pieces: [{ from: 0, to: seconds }] })
      if (title === `${source.title} (edit)`) setTitle(`${source.title} (andamento certo)`)
    } catch {
      if (!signal.aborted) setMessage('Não consegui acertar o andamento.')
    } finally {
      if (!signal.aborted) setEvening(false)
    }
  }
  const opened = useEffectEvent((samples: Float32Array) => {
    if (version.even || startsEven) void makeItEven(samples, version.even)
  })
  useEffect(() => {
    if (own) opened(own.samples)
  }, [own])

  const name = title.trim() || `${source.title} (edit)`
  /** Makes the sound and hands it to `use`. */
  async function make(use: (file: Blob) => Promise<string>) {
    if (!sound) return
    if (isBusyPlaying()) return setMessage(PAUSE_FIRST)
    stop()
    setMessage('')
    setProgress(0)
    const { signal } = (job.current = new AbortController())
    try {
      const file = await makeVersion(sound.samples, SAMPLE_RATE, version, base, setProgress, signal)
      setMessage(await use(file))
    } catch {
      setMessage(signal.aborted ? 'Cancelado. Nada foi salvo.' : 'Não consegui fazer a versão. Nada foi salvo.')
    } finally {
      setProgress(undefined)
    }
  }
  const save = (id: string | undefined) =>
    make(async (file) => {
      await library.saveVersion(id, name, version, file)
      onClose()
      return ''
    })
  const exportWav = () =>
    make(async (file) => (await saveFile(file, `${name.replace(/[\\/:*?"<>|]/g, '-')}.wav`)) || `Pronto: ${name}.wav`)

  const even = Math.round(evenGain(source.lufs, source.peak) * 10) / 10
  const canUse = sound !== undefined && !isBusy && !isEvening
  const close = () => !isBusy && onClose()
  return (
    <Dialog isOpen onOpenChange={(open) => !open && close()} width={960} purpose="form">
      <DialogHeader title={old ? `Mudar ${old.title}` : `Nova versão de ${source.title}`} onOpenChange={(open) => !open && close()} />
      <div className="form version">
        {wave ? (
          <VersionWave
            wave={wave}
            cues={cues}
            jumps={cuts}
            selection={selection}
            position={position}
            onSelect={select}
          />
        ) : (
          <div className="version-wave">{!message && <p className="hint">{isEvening ? 'Seguindo a batida…' : 'Abrindo a música…'}</p>}</div>
        )}
        <div className="version-select">
          <Edge label="Trecho de" value={selection.from} isBars={base.bpm !== null} onStep={(n) => select(Math.min(selection.from + n * bar, selection.to - bar), selection.to)} />
          <Edge label="até" value={selection.to} isBars={base.bpm !== null} onStep={(n) => select(selection.from, Math.max(selection.to + n * bar, selection.from + bar))} />
          <span>
            {bars} {base.bpm ? (bars === 1 ? 'compasso' : 'compassos') : 's'}
          </span>
        </div>
        <div className="form-row">
          {isPlaying ? (
            <Button label="Parar" onClick={stop} />
          ) : (
            <Button label="Ouvir do trecho em diante" isDisabled={!canUse} onClick={() => void listen()} />
          )}
          <Button
            label="Repetir trecho"
            isDisabled={!canUse}
            onClick={() => {
              const part = wholeBars()
              if (part) edit(repeat(pieces, part.from, part.to), part)
              else setMessage('Escolha pelo menos 1 compasso inteiro para repetir.')
            }}
          />
          <Button label="Cortar trecho" isDisabled={!canUse} onClick={() => edit(cut(pieces, selection.from, selection.to))} />
          <Button label="Deixar só o trecho" isDisabled={!canUse} onClick={() => edit(keep(pieces, selection.from, selection.to))} />
          <Button
            label="Desfazer"
            variant="ghost"
            isDisabled={!undo || isBusy}
            onClick={() => {
              stop()
              setChosen(undefined)
              undo?.()
            }}
          />
          <Button
            label="Refazer"
            variant="ghost"
            isDisabled={!redo || isBusy}
            onClick={() => {
              stop()
              setChosen(undefined)
              redo?.()
            }}
          />
        </div>
        {source.bpm !== null && (
          <div className="form-row">
            {version.even ? (
              <p className="hint" data-testid="even">
                Andamento certo: ia de {tempoRange(version.even.beats).map(formatBpm).join(' a ')} BPM e agora é constante.
              </p>
            ) : (
              <Button
                label={isEvening ? 'Seguindo a batida…' : 'Acertar o andamento'}
                isDisabled={!canUse}
                onClick={() => own && void makeItEven(own.samples)}
              />
            )}
          </div>
        )}
        <fieldset className="version-settings" disabled={!canUse}>
          <Fade label="Fade de entrada" bar={bar} value={version.fadeIn} onChange={(fadeIn) => apply({ ...version, fadeIn })} isBars={base.bpm !== null} />
          <Fade label="Fade de saída" bar={bar} value={version.fadeOut} onChange={(fadeOut) => apply({ ...version, fadeOut })} isBars={base.bpm !== null} />
          <Amount
            key={`gain ${version.gain}`}
            label="Volume (dB)"
            value={version.gain}
            most={MOST_GAIN}
            onChange={(gain) => apply({ ...version, gain })}
          />
          <Button
            size="sm"
            label="Igualar volume"
            isDisabled={!canUse || source.lufs === null}
            onClick={() => apply({ ...version, gain: even })}
          />
          {base.bpm !== null && (
            <Tempo key={`bpm ${version.bpm}`} own={base.bpm} value={version.bpm} onChange={(bpm) => apply({ ...version, bpm })} />
          )}
          <label>
            Tom
            <span className="strip">
              <select
                value={version.semitones}
                onChange={(event) => apply({ ...version, semitones: Number(event.target.value) })}
              >
                {Array.from({ length: 2 * MOST_SEMITONES + 1 }, (_, i) => MOST_SEMITONES - i).map((n) => (
                  <option key={n} value={n}>
                    {n > 0 ? `+${n}` : String(n).replace('-', '−')} {Math.abs(n) === 1 ? 'semitom' : 'semitons'}
                  </option>
                ))}
              </select>
            </span>
          </label>
        </fieldset>
        <p className="hint" data-testid="about">
          {[
            `Duração ${length(about.seconds)}`,
            about.bpm !== null && `${formatBpm(about.bpm)} BPM`,
            about.key !== null && `tom ${camelot(about.key)}`,
          ]
            .filter(Boolean)
            .join(' · ')}
          . O arquivo original não muda.
        </p>
        <TextInput label="Nome da versão" value={title} isDisabled={isBusy} onChange={setTitle} />
        {progress !== undefined && (
          <div className="progress">
            <progress max={1} value={progress} aria-label="Fazendo a versão" />
            <p>{Math.floor(progress * 100)}%</p>
          </div>
        )}
        {message && <p role="status">{message}</p>}
        {old && isOnDeck && <p className="hint">Esta versão está em um deck. Para mudá-la, carregue outra música nele.</p>}
        <div className="form-row">
          {isBusy ? (
            <Button label="Cancelar" onClick={() => job.current?.abort()} />
          ) : (
            <>
              {old && (
                <Button label="Salvar mudanças" variant="primary" isDisabled={!canUse || isOnDeck} onClick={() => void save(old.id)} />
              )}
              <Button
                label="Salvar como nova versão"
                variant={old ? 'secondary' : 'primary'}
                isDisabled={!canUse}
                onClick={() => void save(undefined)}
              />
              <Button label="Exportar WAV" isDisabled={!canUse} onClick={() => void exportWav()} />
              <Button label="Fechar" onClick={onClose} />
            </>
          )}
        </div>
      </div>
    </Dialog>
  )
}

function Edge({ label, value, isBars, onStep }: { label: string; value: number; isBars: boolean; onStep: (bars: number) => void }) {
  return (
    <div className="point" role="group" aria-label={label}>
      <span>{label}</span>
      <output>{clock(value)}</output>
      {[-8, -1, 1, 8].map((n) => {
        const text = n < 0 ? `−${-n}` : `+${n}`
        return (
          <button
            key={n}
            type="button"
            className="chip"
            aria-label={`${text} ${isBars ? (Math.abs(n) === 1 ? 'compasso' : 'compassos') : 's'}`}
            onClick={() => onStep(n)}
          >
            {text}
          </button>
        )
      })}
    </div>
  )
}

type FadeProps = { label: string; bar: number; isBars: boolean; value: number; onChange: (seconds: number) => void }
function Fade({ label, bar, isBars, value, onChange }: FadeProps) {
  return (
    <label>
      {label}
      <span className="strip">
        <select value={Math.round(value / bar)} onChange={(event) => onChange(Number(event.target.value) * bar)}>
          {FADE_BARS.map((n) => (
            <option key={n} value={n}>
              {n === 0 ? 'Sem fade' : `${n} ${isBars ? (n === 1 ? 'compasso' : 'compassos') : 's'}`}
            </option>
          ))}
        </select>
      </span>
    </label>
  )
}

const amount = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1, signDisplay: 'exceptZero' })
type AmountProps = { label: string; value: number; most: number; onChange: (value: number) => void }
/** A number typed by hand. What cannot be used goes back to what it was. */
function Amount({ label, value, most, onChange }: AmountProps) {
  const [text, setText] = useState(amount.format(value))
  function commit() {
    const typed = Number(text.trim().replace('−', '-').replace(',', '.'))
    if (text.trim() === '' || !(Math.abs(typed) <= most)) return setText(amount.format(value))
    if (typed !== value) onChange(typed)
  }
  return <TextInput label={label} size="sm" width={96} value={text} onChange={setText} onBlur={commit} onEnter={commit} />
}

function Tempo({ own, value, onChange }: { own: number; value: number | null; onChange: (bpm: number | null) => void }) {
  const [text, setText] = useState(formatBpm(value ?? own))
  function commit() {
    const bpm = parseBpm(text)
    if (!bpm || bpm < own * SLOWEST || bpm > own * FASTEST) return setText(formatBpm(value ?? own))
    if (formatBpm(bpm) === formatBpm(value ?? own)) return
    onChange(formatBpm(bpm) === formatBpm(own) ? null : bpm)
  }
  return <TextInput label="BPM, sem mudar o tom" size="sm" width={150} value={text} onChange={setText} onBlur={commit} onEnter={commit} />
}
