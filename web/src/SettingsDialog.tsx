import { Button } from '@astryxdesign/core/Button'
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog'
import { Selector } from '@astryxdesign/core/Selector'
import { Switch } from '@astryxdesign/core/Switch'
import { useRef, useState } from 'react'
import type { Library, LibraryState } from './library/library'
import { saveFile } from './save'

const RANGES = [60, 70, 85, 100]
const day = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'long' })

type Props = { state: LibraryState; library: Library; onClose: () => void }

export function SettingsDialog({ state, library, onClose }: Props) {
  const { settings } = state
  const [message, setMessage] = useState('')
  const input = useRef<HTMLInputElement>(null)

  async function download() {
    const last = settings.backedUpAt
    const problem = await saveFile(
      await library.backup(),
      `kmmdjmix-${new Date().toLocaleDateString('sv')}.json`,
    )
    if (problem) await library.changeSettings({ backedUpAt: last })
    setMessage(problem)
  }

  async function restore(file: File | undefined) {
    if (!file) return
    const worked = await library.restore(await file.text())
    setMessage(
      worked
        ? 'Backup restaurado. Abra as pastas das músicas para poder tocá-las.'
        : 'Este arquivo não é um backup do kmmdjmix. Nada mudou.',
    )
  }

  return (
    <Dialog isOpen onOpenChange={(open) => !open && onClose()} width={480} purpose="info">
      <DialogHeader title="Ajustes" onOpenChange={(open) => !open && onClose()} />
      <div className="form">
        <Selector
          label="Faixa de BPM"
          description="O app mostra o BPM nesta faixa: 87 vira 174 se você escolher de 100 a 200. O que você corrigiu não muda."
          value={String(settings.lowestBpm)}
          options={RANGES.map((low) => ({ value: String(low), label: `De ${low} a ${low * 2}` }))}
          onChange={(low: string) => void library.changeSettings({ lowestBpm: Number(low) })}
        />
        <Switch
          label="Igualar o volume das músicas"
          value={settings.evenVolume}
          onChange={(evenVolume) => void library.changeSettings({ evenVolume })}
        />
        <section className="finding" aria-label="Backup">
          <h3>Backup</h3>
          <p className="hint">
            Guarda BPM, tom, cues, energia, tags, sets e shows. As músicas ficam de fora.{' '}
            {settings.backedUpAt === null
              ? 'Você ainda não fez nenhum.'
              : `O último foi em ${day.format(settings.backedUpAt)}.`}
          </p>
          <div className="form-row">
            <Button label="Baixar backup" onClick={() => void download()} />
            <Button label="Restaurar backup" onClick={() => input.current?.click()} />
            <input
              ref={input}
              type="file"
              hidden
              accept=".json"
              onChange={(event) => {
                void restore(event.target.files?.[0])
                event.target.value = ''
              }}
            />
          </div>
          {message && <p role="status">{message}</p>}
        </section>
      </div>
    </Dialog>
  )
}
