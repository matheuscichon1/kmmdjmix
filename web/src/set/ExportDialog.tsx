import { Button } from '@astryxdesign/core/Button'
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog'
import { useEffect, useRef, useState } from 'react'
import { hours, tracklist } from '../audio/recording'
import type { Track } from '../library/types'
import { saveFile } from '../save'
import { bytesOf, exportSet, fileSink, fits, memorySink, MissingFile } from './export'
import type { Format, Sink } from './export'
import type { Plan } from './plan'

type Props = {
  name: string
  plan: Plan
  missing: string[]
  isDeckPlaying: () => boolean
  open: (track: Track) => Promise<File | null>
  onClose: () => void
}
type SavePicker = (options: object) => Promise<FileSystemFileHandle>

export function ExportDialog({ name, plan, missing, isDeckPlaying, open, onClose }: Props) {
  const [rate, setRate] = useState<Format['sampleRate']>(44_100)
  const [bits, setBits] = useState<Format['bits']>(16)
  const [progress, setProgress] = useState<{ done: number; left: number }>()
  const [message, setMessage] = useState('')
  /** Made, but still only in this page. */
  const [made, setMade] = useState<Blob>()
  const job = useRef<AbortController>(undefined)
  const format = { sampleRate: rate, bits }
  const fileName = name.replace(/[\\/:*?"<>|]/g, '-').trim() || 'set'
  const size = Math.ceil(bytesOf(plan.total, format) / 1e6)

  const isBusy = progress !== undefined
  useEffect(() => {
    if (!isBusy) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [isBusy])
  useEffect(() => () => job.current?.abort(), [])

  async function choosePlace(): Promise<Sink> {
    let handle: FileSystemFileHandle
    try {
      handle = await (window as unknown as { showSaveFilePicker: SavePicker }).showSaveFilePicker({
        suggestedName: `${fileName}.wav`,
        types: [{ description: 'Som WAV', accept: { 'audio/wav': ['.wav'] } }],
      })
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') throw error
      return memorySink(setMade) // pages inside others have no picker
    }
    return fileSink(handle)
  }

  async function start() {
    setMessage('')
    setMade(undefined)
    if (isDeckPlaying()) return setMessage('Pause os decks antes de exportar, para não falhar o som.')
    const stop = (job.current = new AbortController())
    try {
      const sink = await choosePlace()
      const startedAt = performance.now()
      setProgress({ done: 0, left: 0 })
      await exportSet(plan, open, format, sink, (seconds) => {
        const spent = (performance.now() - startedAt) / 1000
        setProgress({ done: seconds, left: (spent / seconds) * Math.max(0, plan.total - seconds) })
      }, stop.signal)
      setMessage(sink.isOnDisk ? `Pronto: ${fileName}.wav` : 'Pronto. Agora baixe o arquivo.')
    } catch (error) {
      if (stop.signal.aborted) setMessage('Exportação cancelada. Nenhum arquivo ficou pela metade.')
      else if (error instanceof MissingFile) setMessage(`Não encontrei o arquivo de ${error.track.title}.`)
      else if (error instanceof DOMException && error.name === 'QuotaExceededError')
        setMessage('Faltou espaço no disco. Nenhum arquivo ficou pela metade.')
      else if (!(error instanceof DOMException && error.name === 'AbortError'))
        setMessage('Não consegui exportar. Nenhum arquivo ficou pela metade.')
    } finally {
      setProgress(undefined)
    }
  }

  async function save(content: Blob, name: string) {
    setMessage('')
    setMessage(await saveFile(content, name))
  }

  const percent = progress && Math.min(100, Math.floor((progress.done / plan.total) * 100))
  const listed = plan.slots.map(({ start, track }) => ({ seconds: start, title: track.title, artist: track.artist }))
  return (
    <Dialog isOpen onOpenChange={(open) => !open && !isBusy && onClose()} width={480} purpose="form">
      <DialogHeader title="Exportar o set" onOpenChange={(open) => !open && !isBusy && onClose()} />
      <div className="form">
        <p>
          {hours(plan.total)}, {plan.slots.length} músicas, cerca de {size} MB.
        </p>
        {missing.length > 0 && (
          <div role="alert">
            <p>Antes de exportar, abra a pasta ou o pendrive destas músicas:</p>
            <ul>
              {missing.map((title, i) => (
                <li key={i}>{title}</li>
              ))}
            </ul>
          </div>
        )}
        {!fits(plan, format) && <p role="alert">Um arquivo WAV vai até 4 GB. Escolha 16 bits ou divida o set.</p>}
        <div className="strip">
          <select
            aria-label="Taxa de amostragem"
            value={rate}
            disabled={isBusy}
            onChange={(event) => setRate(Number(event.target.value) as Format['sampleRate'])}
          >
            <option value={44_100}>44,1 kHz</option>
            <option value={48_000}>48 kHz</option>
          </select>
          <select
            aria-label="Resolução"
            value={bits}
            disabled={isBusy}
            onChange={(event) => setBits(Number(event.target.value) as Format['bits'])}
          >
            <option value={16}>16 bits</option>
            <option value={24}>24 bits</option>
          </select>
        </div>
        {progress && (
          <div className="progress">
            <progress max={100} value={percent} aria-label="Exportação" />
            <p>
              {percent}%{progress.done > 0 && `, faltam cerca de ${hours(progress.left)}`}
            </p>
          </div>
        )}
        {message && <p role="status">{message}</p>}
        <div className="form-row">
          {isBusy ? (
            <Button label="Cancelar exportação" onClick={() => job.current?.abort()} />
          ) : (
            <>
              {made && (
                <Button label="Baixar WAV" variant="primary" onClick={() => void save(made, `${fileName}.wav`)} />
              )}
              <Button
                label={made ? 'Exportar de novo' : 'Exportar WAV'}
                variant={made ? 'secondary' : 'primary'}
                isDisabled={missing.length > 0 || !fits(plan, format)}
                onClick={() => void start()}
              />
              <Button
                label="Baixar tracklist"
                onClick={() => void save(new Blob([tracklist(listed)], { type: 'text/plain' }), `${fileName}.txt`)}
              />
              <Button label="Fechar" onClick={onClose} />
            </>
          )}
        </div>
      </div>
    </Dialog>
  )
}
