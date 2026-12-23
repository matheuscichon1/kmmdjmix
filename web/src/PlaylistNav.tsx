import { Button } from '@astryxdesign/core/Button'
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu'
import { Fragment, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { droppedTracks, hasTracks } from './drag'
import { branches } from './library/folders'
import type { Branch } from './library/folders'
import type { Library, LibraryState } from './library/library'
import { add, newPlaylist } from './library/playlists'
import type { Playlist } from './library/playlists'

/** Undefined for the whole library. */
export type Source = { playlist: string } | { folder: string; path: string } | undefined

const isSame = (a: Source, b: Source) => JSON.stringify(a) === JSON.stringify(b)

type Props = {
  library: Library
  playlists: Playlist[]
  state: LibraryState
  /** How many of a playlist's tracks are in the library. */
  countOf: (playlist: Playlist) => number
  /** Null when the list shows something else. */
  open: Source | null
  onOpen: (source: Source) => void
  /** Missing while there is no screen to show the set on. */
  onMakeSet: ((playlist: Playlist) => void) | undefined
  onMakePlaylist: (folder: { folder: string; path: string }, name: string) => void
}

export function PlaylistNav({ library, state, playlists, countOf, open, onOpen, onMakeSet, onMakePlaylist }: Props) {
  const [naming, setNaming] = useState<string>()
  const [asking, setAsking] = useState<string>()
  const [over, setOver] = useState<string>()
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set())
  const { folders, tracks } = state
  const trees = useMemo(() => folders.map((folder) => ({ folder, tree: branches(folder.id, tracks) })), [folders, tracks])
  const isOpen = (source: Source) => open !== null && isSame(open, source)

  function toggle(key: string) {
    const next = new Set(unfolded)
    if (!next.delete(key)) next.add(key)
    setUnfolded(next)
  }

  function row(folder: LibraryState['folders'][number], branch: Branch, depth: number): ReactNode {
    const { path, count, inside } = branch
    const name = branch.name || folder.name
    const key = `${folder.id}/${path}`
    const source = { folder: folder.id, path }
    const isUnfolded = unfolded.has(key)
    const isRoot = path === ''
    return (
      <Fragment key={key}>
        <li style={{ paddingInlineStart: depth * 12 }}>
          {inside.length > 0 ? (
            <button
              type="button"
              className="unfold"
              aria-expanded={isUnfolded}
              aria-label={`Subpastas de ${name}`}
              onClick={() => toggle(key)}
            >
              {isUnfolded ? '▾' : '▸'}
            </button>
          ) : (
            <span className="unfold" />
          )}
          <button
            type="button"
            className={`playlist${folder.status === 'away' ? ' away' : ''}`}
            title={name}
            aria-current={isOpen(source)}
            onClick={() => onOpen(source)}
          >
            <span className="name">{name}</span>
            <span className="number">{count}</span>
          </button>
          <DropdownMenu
            hasChevron={false}
            button={{ label: `Opções de ${name}`, children: '⋯', size: 'sm', variant: 'ghost' }}
            items={[
              { label: 'Criar playlist com ela', isDisabled: count === 0, onClick: () => onMakePlaylist(source, name) },
              ...(isRoot
                ? [
                    { label: 'Procurar músicas de novo', onClick: () => void library.unlock(folder.id) },
                    { label: 'Tirar esta pasta', onClick: () => void library.removeFolder(folder.id) },
                  ]
                : []),
            ]}
          />
        </li>
        {isUnfolded && inside.map((branch) => row(folder, branch, depth + 1))}
      </Fragment>
    )
  }

  function create() {
    const playlist = newPlaylist(playlists)
    void library.savePlaylist(playlist)
    onOpen({ playlist: playlist.id })
    setNaming(playlist.id)
  }

  return (
    <nav className="playlists" aria-label="Playlists e pastas">
      <div className="playlists-head">
        <h2>Playlists</h2>
        <Button size="sm" variant="ghost" label="Nova playlist" onClick={create}>
          +
        </Button>
      </div>
      <ul>
        <li>
          <button type="button" className="playlist" aria-current={isOpen(undefined)} onClick={() => onOpen(undefined)}>
            <span className="name">Biblioteca</span>
            <span className="number">{tracks.length}</span>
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
                    if (isOpen({ playlist: id })) onOpen(undefined)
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
              <button type="button" className="playlist" title={name} aria-current={isOpen({ playlist: id })} onClick={() => onOpen({ playlist: id })}>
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
      {trees.length > 0 && (
        <>
          <div className="playlists-head">
            <h2>Pastas</h2>
          </div>
          <ul>{trees.map(({ folder, tree }) => row(folder, tree, 0))}</ul>
        </>
      )}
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
