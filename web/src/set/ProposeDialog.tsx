import { Button } from '@astryxdesign/core/Button'
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog'
import { NumberInput } from '@astryxdesign/core/NumberInput'
import { Selector } from '@astryxdesign/core/Selector'
import { useState } from 'react'
import { hours } from '../audio/recording'
import type { Playlist } from '../library/playlists'
import type { Track } from '../library/types'
import { proposeSet } from './propose'
import { newItem, newSet } from './types'
import type { DjSet } from './types'

/** Further than this from the time asked for, the person should know. */
const CLOSE_ENOUGH = 5 * 60
const ALL = 'all'

type Props = {
  /** Only the ones that can be played now. */
  tracks: Track[]
  playlists: Playlist[]
  onCreate: (set: DjSet) => void
  onClose: () => void
}

export function ProposeDialog({ tracks, playlists, onCreate, onClose }: Props) {
  const [minutes, setMinutes] = useState(60)
  const [from, setFrom] = useState(122)
  const [to, setTo] = useState(128)
  const [message, setMessage] = useState('')
  const [source, setSource] = useState(ALL)
  const playlist = playlists.find(({ id }) => id === source)

  function propose() {
    const { ids, seconds } = proposeSet(playlist ? tracks.filter(({ id }) => playlist.tracks.includes(id)) : tracks, { minutes, from, to })
    if (ids.length === 0)
      return setMessage(`Nenhuma música entre ${Math.min(from, to)} e ${Math.max(from, to)} BPM.`)
    if (!message && minutes * 60 - seconds > CLOSE_ENOUGH)
      return setMessage(`Com as músicas desta faixa só dá ${hours(seconds)}. Clique de novo para montar assim.`)
    onCreate({ ...newSet(`Set de ${minutes} min`), items: ids.map(newItem) })
  }
  const field = (set: (value: number) => void) => (value: number) => {
    setMessage('')
    set(value)
  }

  return (
    <Dialog isOpen onOpenChange={(open) => !open && onClose()} width={480} purpose="form">
      <DialogHeader title="Montar por duração" onOpenChange={(open) => !open && onClose()} />
      <div className="form">
        <p className="hint">
          O app escolhe a ordem por tom, BPM e energia, e cria um set novo. Os que você já tem não mudam.
        </p>
        {playlists.length > 0 && (
          <Selector
            label="Escolher entre"
            value={source}
            options={[
              { value: ALL, label: 'A biblioteca toda' },
              ...playlists.map(({ id, name }) => ({ value: id, label: name })),
            ]}
            onChange={(value: string) => {
              setMessage('')
              setSource(value)
            }}
          />
        )}
        <div className="form-row">
          <NumberInput label="Minutos" min={5} max={360} value={minutes} onChange={field(setMinutes)} width={110} />
          <NumberInput label="BPM no começo" min={40} max={250} value={from} onChange={field(setFrom)} width={130} />
          <NumberInput label="BPM no fim" min={40} max={250} value={to} onChange={field(setTo)} width={130} />
        </div>
        {message && <p role="status">{message}</p>}
        <div className="form-row">
          <Button label="Montar" variant="primary" onClick={propose} />
          <Button label="Cancelar" onClick={onClose} />
        </div>
      </div>
    </Dialog>
  )
}
