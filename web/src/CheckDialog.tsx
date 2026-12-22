import { Button } from '@astryxdesign/core/Button'
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog'
import { checkLibrary } from './library/check'
import type { Problem } from './library/check'
import type { LibraryState } from './library/library'
import type { Track } from './library/types'

const WORDS: Record<Problem, [title: string, advice: string]> = {
  missing: ['Arquivo não encontrado', 'Conecte o pendrive ou libere a pasta.'],
  error: ['Não abrem', 'O arquivo está com defeito ou passa de 20 minutos.'],
  waiting: ['Ainda sem leitura', 'O app ainda não leu BPM e tom.'],
  repeated: ['Repetidas', 'A mesma música está em mais de um lugar, ou com o mesmo nome.'],
  quality: ['Qualidade baixa', 'MP3 abaixo de 250 kbps soa mal em som grande.'],
  tempo: ['BPM por conferir', 'O andamento varia ou não foi possível ler.'],
  key: ['Tom por conferir', 'A leitura foi duvidosa.'],
}
const MOST_NAMES = 100

type Props = { state: LibraryState; onEdit: (track: Track) => void; onClose: () => void }

export function CheckDialog({ state, onEdit, onClose }: Props) {
  const findings = checkLibrary(state.tracks, ({ id }) => state.here.has(id))
  return (
    <Dialog isOpen onOpenChange={(open) => !open && onClose()} width={640} purpose="info">
      <DialogHeader title="Conferência antes do show" onOpenChange={(open) => !open && onClose()} />
      <div className="form">
        {findings.length === 0 && <p>Tudo certo com as {state.tracks.length} músicas.</p>}
        {findings.map(({ kind, tracks }) => (
          <section key={kind} className="finding" aria-label={WORDS[kind][0]}>
            <h3>
              {WORDS[kind][0]}: {tracks.length}
            </h3>
            <p className="hint">{WORDS[kind][1]}</p>
            <ul>
              {tracks.slice(0, MOST_NAMES).map((track) => (
                <li key={track.id}>
                  <span>
                    {track.title}
                    {track.artist && ` – ${track.artist}`}
                  </span>
                  <Button size="sm" label={`Editar ${track.title}`} onClick={() => onEdit(track)}>
                    Editar
                  </Button>
                </li>
              ))}
            </ul>
            {tracks.length > MOST_NAMES && <p>e mais {tracks.length - MOST_NAMES}</p>}
          </section>
        ))}
      </div>
    </Dialog>
  )
}
