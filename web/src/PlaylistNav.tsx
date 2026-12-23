import { Button } from '@astryxdesign/core/Button'
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu'
import { useRef, useState } from 'react'
import { droppedTracks, hasTracks } from './drag'
import type { Library } from './library/library'
import { add, newPlaylist } from './library/playlists'
import type { Playlist } from './library/playlists'

type Props = {
  library: Library
  playlists: Playlist[]
  /** How many tracks the whole library has. */
  total: number
  /** How many of a playlist's tracks are in the library. */
  countOf: (playlist: Playlist) => number
  /** Undefined for the whole library, null when the list shows something else. */
  open: string | undefined | null
  onOpen: (id: string | undefined) => void
  /** Missing while there is no screen to show the set on. */
  onMakeSet: ((playlist: Playlist) => void) | undefined
}

export function PlaylistNav({ library, playlists, total, countOf, open, onOpen, onMakeSet }: Props) {
  const [naming, setNaming] = useState<string>()
  const [asking, setAsking] = useState<string>()
  const [over, setOver] = useState<string>()

  function create() {
    const playlist = newPlaylist(playlists)
    void library.savePlaylist(playlist)
    onOpen(playlist.id)
    setNaming(playlist.id)
  }

  return (
    <nav className="playlists" aria-label="Playlists">
      <div className="playlists-head">
        <h2>Playlists</h2>
        <Button size="sm" variant="ghost" label="Nova playlist" onClick={create}>
          +
        </Button>
      </div>
      <ul>
        <li>
          <button type="button" className="playlist" aria-current={open === undefined} onClick={() => onOpen(undefined)}>
            <span className="name">Biblioteca</span>
            <span className="number">{total}</span>
          </button>
        </li>
        {playlists.map((playlist) => {
          const { id, name } = playlist
          if (naming === id)
            return (
              <li key={id}>
                <NameField
                  name={name}
                  onDone={(name) => {
                    setNaming(undefined)
                    if (name) void library.changePlaylist(id, () => ({ name }))
                  }}
                />
              </li>
            )
          if (asking === id)
            return (
              <li key={id} className="playlist-asking" role="alert">
                <span>Apagar {name}? As músicas ficam.</span>
                <Button
                  size="sm"
                  variant="destructive"
                  label="Apagar"
                  onClick={() => {
                    setAsking(undefined)
                    if (open === id) onOpen(undefined)
                    void library.removePlaylist(id)
                  }}
                />
                <Button size="sm" label="Manter" onClick={() => setAsking(undefined)} />
              </li>
            )
          return (
            <li
              key={id}
              className={over === id ? 'over' : undefined}
              onDragOver={(event) => {
                if (!hasTracks(event)) return
                event.preventDefault()
                event.dataTransfer.dropEffect = 'copy'
                setOver(id)
              }}
              onDragLeave={() => setOver(undefined)}
              onDrop={(event) => {
                setOver(undefined)
                const ids = droppedTracks(event)
                if (ids.length === 0) return
                event.preventDefault()
                event.stopPropagation()
                void library.changePlaylist(id, ({ tracks }) => ({ tracks: add(tracks, ids) }))
              }}
            >
              <button type="button" className="playlist" title={name} aria-current={open === id} onClick={() => onOpen(id)}>
                <span className="name">{name}</span>
                <span className="number">{countOf(playlist)}</span>
              </button>
              <DropdownMenu
                hasChevron={false}
                button={{ label: `Opções de ${name}`, children: '⋯', size: 'sm', variant: 'ghost' }}
                items={[
                  { label: 'Mudar o nome', onClick: () => setNaming(id) },
                  ...(onMakeSet
                    ? [{ label: 'Criar um set com ela', isDisabled: countOf(playlist) === 0, onClick: () => onMakeSet(playlist) }]
                    : []),
                  { label: 'Apagar playlist', variant: 'destructive' as const, onClick: () => setAsking(id) },
                ]}
              />
            </li>
          )
        })}
      </ul>
    </nav>
  )
}

/** `onDone` gets nothing when the name stays as it was. */
function NameField({ name, onDone }: { name: string; onDone: (name?: string) => void }) {
  const [text, setText] = useState(name)
  // Leaving the field also happens when it goes away after a key.
  const isDone = useRef(false)
  function finish(name?: string) {
    if (isDone.current) return
    isDone.current = true
    onDone(name)
  }
  return (
    <input
      className="playlist-name"
      aria-label="Nome da playlist"
      autoFocus
      maxLength={80}
      value={text}
      onFocus={(event) => event.target.select()}
      onChange={(event) => setText(event.target.value)}
      onBlur={() => finish(text.trim())}
      onKeyDown={(event) => {
        if (event.key === 'Enter') finish(text.trim())
        else if (event.key === 'Escape') finish()
      }}
    />
  )
}
