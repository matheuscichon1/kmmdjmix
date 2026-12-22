import { Button } from '@astryxdesign/core/Button'
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog'
import { TextInput } from '@astryxdesign/core/TextInput'
import { useState } from 'react'
import type { Library, LibraryState } from './library/library'

const day = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'long' })
const hour = new Intl.DateTimeFormat('pt-BR', { timeStyle: 'short' })

type Props = { state: LibraryState; library: Library; onClose: () => void }

export function HistoryDialog({ state, library, onClose }: Props) {
  const [place, setPlace] = useState('')
  const open = state.shows.find(({ endedAt }) => endedAt === null)
  const shows = [...state.shows].sort((a, b) => b.startedAt - a.startedAt)
  return (
    <Dialog isOpen onOpenChange={(open) => !open && onClose()} width={560} purpose="info">
      <DialogHeader title="Shows" onOpenChange={(open) => !open && onClose()} />
      <div className="form">
        {open ? (
          <div className="form-row">
            <p>Gravando o histórico de {open.place}.</p>
            <Button label="Encerrar show" onClick={() => void library.endShow()} />
          </div>
        ) : (
          <div className="form-row">
            <TextInput label="Casa ou evento" value={place} onChange={setPlace} />
            <Button
              label="Começar show"
             
              isDisabled={!place.trim()}
              onClick={() => void library.startShow(place.trim())}
            />
          </div>
        )}
        <p className="hint">
          Durante um show, cada música que tocar por 30 segundos entra na lista com o horário.
        </p>
        {shows.map((show) => (
          <section key={show.id} className="finding" aria-label={show.place}>
            <h3>
              {show.place}, {day.format(show.startedAt)}
            </h3>
            {show.played.length === 0 && <p className="hint">Nenhuma música ainda.</p>}
            <ul>
              {show.played.map(({ title, artist, at }) => (
                <li key={at}>
                  <span>
                    {hour.format(at)} {title}
                    {artist && ` – ${artist}`}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Dialog>
  )
}
