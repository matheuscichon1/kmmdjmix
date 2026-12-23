import { Button } from '@astryxdesign/core/Button'
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog'
import { useEffect, useState } from 'react'
import type { EngineClient } from './audio/client'

type Update =
  | { phase: 'none' }
  | { phase: 'available' | 'ready' | 'failed'; version: string }
  | { phase: 'downloading'; version: string; percent: number }

/** What the installed program adds to the page. See `desktop/preload.cjs`. */
type Program = {
  version: string
  onUpdate: (listener: (update: Update) => void) => void
  download: () => void
  install: () => void
}
const program = (window as unknown as { kmmProgram?: Program }).kmmProgram

/** Offers a newer version of the installed program, but never while music plays. */
export function UpdateNotice({ client }: { client: EngineClient }) {
  const [update, setUpdate] = useState<Update>({ phase: 'none' })
  const [playing, setPlaying] = useState(false)
  const [open, setOpen] = useState(false)
  useEffect(() => program?.onUpdate(setUpdate), [])
  useEffect(() => client.onState(({ A, B }) => setPlaying(A.playing || B.playing)), [client])
  if (!program || update.phase === 'none' || playing) return null

  const { phase, version } = update
  const close = () => setOpen(false)
  return (
    <>
      <button type="button" className="warning" onClick={() => setOpen(true)}>
        Versão {version} {phase === 'ready' ? 'pronta para instalar' : 'disponível'}
      </button>
      {open && (
        <Dialog isOpen onOpenChange={(open) => !open && close()} width={440} purpose="info">
          <DialogHeader title={`Versão ${version}`} onOpenChange={(open) => !open && close()} />
          <div className="form">
            <p>Você usa a {program.version}. A sua biblioteca continua como está.</p>
            <div role="status">
              {phase === 'downloading' && <p>Baixando: {update.percent}%</p>}
              {phase === 'failed' && <p>Não consegui baixar. Confira a internet e tente de novo.</p>}
              {phase === 'ready' && <p>O programa fecha, instala e abre de novo.</p>}
            </div>
            <div className="form-row">
              {phase === 'available' && <Button label="Baixar" variant="primary" onClick={() => program.download()} />}
              {phase === 'failed' && <Button label="Tentar de novo" variant="primary" onClick={() => program.download()} />}
              {phase === 'ready' && (
                <Button label="Reiniciar e instalar" variant="primary" onClick={() => program.install()} />
              )}
              <Button label={phase === 'downloading' ? 'Continuar usando o app' : 'Agora não'} onClick={close} />
            </div>
          </div>
        </Dialog>
      )}
    </>
  )
}
