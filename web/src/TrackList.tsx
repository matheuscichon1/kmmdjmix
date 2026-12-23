import { Button } from '@astryxdesign/core/Button'
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu'
import { EmptyState } from '@astryxdesign/core/EmptyState'
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl'
import { TextInput } from '@astryxdesign/core/TextInput'
import { useMemo, useRef, useState } from 'react'
import type { DragEvent } from 'react'
import { DECKS } from './audio/protocol'
import type { DeckId } from './audio/protocol'
import { CheckDialog } from './CheckDialog'
import type { Sounding } from './DeckPanel'
import { formatBpm, length } from './format'
import { HistoryDialog } from './HistoryDialog'
import { useControls } from './midi/controls'
import { needsBackup } from './library/backup'
import { ALL_KEYS, camelot, keyName } from './library/camelot'
import { AUDIO } from './library/library'
import type { Library, LibraryState } from './library/library'
import { makePlan } from './set/plan'
import { neighbours, planB } from './set/propose'
import type { DjSet } from './set/types'
import { droppedTracks, hasTracks } from './drag'
import * as lists from './library/playlists'
import type { Playlist } from './library/playlists'
import { tracksIn } from './library/folders'
import { PlaylistNav } from './PlaylistNav'
import type { Source } from './PlaylistNav'
import { suggest } from './library/suggest'
import type { Track } from './library/types'
import { RekordboxDialog } from './rekordbox/RekordboxDialog'
import { SettingsDialog } from './SettingsDialog'
import { TrackEditor } from './TrackEditor'
import { TrackTable } from './TrackTable'
import type { Column, Sort } from './TrackTable'
import { VersionDialog } from './version/VersionDialog'

type Row = Track & { reason: string }
type View = 'all' | 'set' | DeckId
type Open = 'check' | 'history' | 'rekordbox' | 'settings'
type Picker = { showDirectoryPicker(options: { id: string }): Promise<FileSystemDirectoryHandle> }

const isAudio = (file: File) => file.type.startsWith('audio/') || AUDIO.test(file.name)
const plain = (text: string) =>
  text.normalize('NFD').replace(/\p{Mark}/gu, '').toLocaleLowerCase('pt-BR')
const byWheel = new Map(ALL_KEYS.map((key, place) => [key, place]))

/** What each column is sorted by. Null always goes last. */
const SORT_BY: Record<string, (track: Track) => string | number | null> = {
  title: ({ title }) => title,
  artist: ({ artist }) => artist || null,
  bpm: ({ bpm }) => bpm,
  key: ({ key }) => (key === null ? null : byWheel.get(key)!),
  energy: ({ energy }) => energy,
  tags: ({ tags }) => tags.join() || null,
  seconds: ({ seconds }) => seconds || null,
}
const words = new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' })

function sorted(rows: Row[], sort: Sort | undefined) {
  if (!sort) return rows
  const direction = sort.descending ? -1 : 1
  return rows
    .map((row) => ({ row, by: SORT_BY[sort.key](row) }))
    .sort((a, b) => {
      if (a.by === null || b.by === null) return Number(a.by === null) - Number(b.by === null)
      if (typeof a.by === 'number' && typeof b.by === 'number') return (a.by - b.by) * direction
      return words.compare(String(a.by), String(b.by)) * direction
    })
    .map(({ row }) => row)
}

function changed(picked: ReadonlySet<string>, ids: string[], isPicked: boolean) {
  const next = new Set(picked)
  for (const id of ids) isPicked ? next.add(id) : next.delete(id)
  return next
}

/** The tracks of a set in order, each with what could take its place. */
function inSetOrder(set: DjSet | undefined, tracks: Track[]): Row[] {
  if (!set) return []
  const plan = makePlan(set, new Map(tracks.map((track) => [track.id, track])), true)
  const used = new Set(set.items.map(({ track }) => track))
  const seen = new Set<string>()
  return plan.slots.flatMap(({ track }, i) => {
    if (seen.has(track.id)) return []
    seen.add(track.id)
    const { before, after } = neighbours(plan, i)
    const others = planB(before, after, tracks, used).map(({ track }) => track.title)
    const instead = others.length > 0 ? ` · Plano B: ${others.join(', ')}` : ''
    return [{ ...track, reason: `${i + 1}ª${instead}` }]
  })
}

type Props = {
  library: Library
  state: LibraryState
  onDecks: Record<DeckId, string | undefined>
  sounding: Record<DeckId, Sounding>
  onLoad: (deck: DeckId, track: Track) => void
  /** The set to follow while playing live. */
  set: DjSet | undefined
  /** Given while a set is being made. */
  onAdd: ((track: Track) => void) | undefined
  onMakeSet: ((playlist: Playlist) => void) | undefined
}

export function TrackList({ library, state, onDecks, sounding, onLoad, set, onAdd, onMakeSet }: Props) {
  const { tracks, here, folders, settings, waiting } = state
  const [view, setView] = useState<View>('all')
  const [source, setSource] = useState<Source>()
  const playlists = useMemo(
    () => [...state.playlists].sort((a, b) => words.compare(a.name, b.name)),
    [state.playlists],
  )
  const playlist =
    view !== 'set' && source && 'playlist' in source ? playlists.find(({ id }) => id === source.playlist) : undefined
  const place = source && 'folder' in source && folders.some(({ id }) => id === source.folder) ? source : undefined
  const byId = useMemo(() => new Map(tracks.map((track) => [track.id, track])), [tracks])
  const pool = useMemo(
    () => {
      if (playlist) return playlist.tracks.flatMap((id) => byId.get(id) ?? [])
      return place ? tracksIn(tracks, place.folder, place.path) : tracks
    },
    [playlist, place, byId, tracks],
  )
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  const lastPicked = useRef<string>(undefined)
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState<Sort>()
  const [open, setOpen] = useState<Open>()
  const [editing, setEditing] = useState<string>()
  const [making, setMaking] = useState<{ source: Track; old?: Track; isEven?: boolean }>()
  const [dragging, setDragging] = useState(false)
  const [problem, setProblem] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const show = state.shows.find(({ endedAt }) => endedAt === null)
  const edited = tracks.find(({ id }) => id === editing)
  const original = edited?.version && tracks.find(({ id }) => id === edited.version!.source)
  function make(source: Track, old?: Track, isEven?: boolean) {
    setEditing(undefined)
    setMaking({ source, old, isEven })
  }

  const rows = useMemo<Row[]>(() => {
    const wanted = plain(search.trim())
    const matches = (track: Track) =>
      plain([track.title, track.artist, ...track.tags].join(' ')).includes(wanted)
    if (view === 'all') return pool.filter(matches).map((track) => ({ ...track, reason: '' }))
    if (view === 'set') return inSetOrder(set, tracks).filter(matches)
    const now = tracks.find(({ id }) => id === onDecks[view])
    const { bpm, key } = sounding[view]
    if (!now || bpm === null) return []
    return suggest({ id: now.id, bpm, key, energy: now.energy }, pool)
      .filter(({ track }) => matches(track))
      .map(({ track, reason }) => ({ ...track, reason }))
  }, [tracks, pool, search, view, onDecks, sounding, set])

  const ordered = useMemo(() => sorted(rows, sort), [rows, sort])

  /** The chosen ones, in the order on screen. The search may hide some of them. */
  const chosen = useMemo(() => {
    const shown = ordered.filter(({ id }) => picked.has(id)).map(({ id }) => id)
    return lists.add(shown, [...picked].filter((id) => byId.has(id)))
  }, [ordered, picked, byId])
  const allPicked = ordered.length > 0 && ordered.every(({ id }) => picked.has(id))
  /** The list on screen is the playlist as it is, so its order can change. */
  const inOrder = playlist && view === 'all' && !sort && search.trim() === '' ? playlist : undefined

  function clearPicked() {
    setPicked(new Set())
    lastPicked.current = undefined
  }
  function pick(id: string, isPicked: boolean, isRange: boolean) {
    const at = ordered.findIndex((row) => row.id === id)
    const last = isRange ? ordered.findIndex((row) => row.id === lastPicked.current) : -1
    const from = last < 0 ? at : last
    const ids = ordered.slice(Math.min(from, at), Math.max(from, at) + 1).map((row) => row.id)
    setPicked((now) => changed(now, ids, isPicked))
    lastPicked.current = id
  }
  function openList(source: Source) {
    setSource(source)
    if (view === 'set') setView('all')
    setSort(undefined)
    clearPicked()
  }
  function putIn(id: string, ids: string[]) {
    void library.changePlaylist(id, ({ tracks }) => ({ tracks: lists.add(tracks, ids) }))
  }
  function change(edit: (tracks: string[]) => string[]) {
    if (playlist) void library.changePlaylist(playlist.id, ({ tracks }) => ({ tracks: edit(tracks) }))
  }

  const [marked, setMarked] = useState<string>()
  const markedTrack = ordered.find(({ id }) => id === marked)
  const loadMarked = (deck: DeckId) => ({
    press: () => markedTrack && here.has(markedTrack.id) && onLoad(deck, markedTrack),
  })
  useControls({
    browse: {
      turn: (ticks) => {
        const from = markedTrack ? ordered.indexOf(markedTrack) + ticks : 0
        setMarked(ordered[Math.max(0, Math.min(ordered.length - 1, from))]?.id)
      },
    },
    loadA: loadMarked('A'),
    loadB: loadMarked('B'),
  })

  async function addFolder() {
    setProblem('')
    try {
      const picker = window as unknown as Picker
      await library.addFolder(await picker.showDirectoryPicker({ id: 'musicas' }))
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return
      setProblem('Não consegui abrir pastas por aqui. Arraste a pasta para a lista ou use Adicionar músicas.')
    }
  }

  async function add(files: File[]) {
    const audio = files.filter(isAudio)
    const added = await library.addFiles(audio)
    if (playlist && added.length > 0) putIn(playlist.id, added.map(({ id }) => id))
    const lost = audio.length - added.length
    setProblem(lost > 0 ? `Não consegui ler ${lost} de ${audio.length} arquivos.` : '')
  }

  async function drop(event: DragEvent) {
    if (hasTracks(event)) return
    event.preventDefault()
    setDragging(false)
    // Everything must be taken from the event before the first wait.
    const files = [...event.dataTransfer.files]
    const asked = [...event.dataTransfer.items].map((item) =>
      (item as unknown as { getAsFileSystemHandle(): Promise<FileSystemHandle | null> })
        .getAsFileSystemHandle()
        .catch(() => null),
    )
    const dropped = (await Promise.all(asked)).filter((handle) => handle?.kind === 'directory')
    await add(files)
    for (const handle of dropped) await library.addFolder(handle as FileSystemDirectoryHandle)
  }

  const columns: Column<Row>[] = [
    {
      key: 'pick',
      width: '36px',
      header: (
        <input
          type="checkbox"
          aria-label="Escolher todas"
          checked={allPicked}
          disabled={ordered.length === 0}
          onChange={() => {
            const ids = ordered.map(({ id }) => id)
            setPicked((now) => changed(now, ids, !allPicked))
          }}
        />
      ),
      render: ({ id, title }) => (
        <input
          type="checkbox"
          aria-label={`Escolher ${title}`}
          checked={picked.has(id)}
          onChange={({ target, nativeEvent }) => pick(id, target.checked, (nativeEvent as MouseEvent).shiftKey)}
        />
      ),
    },
    onAdd
      ? {
          key: 'add',
          width: '92px',
          header: 'Pôr no set',
          render: (track) => (
            <Button
              size="sm"
              label={`Pôr ${track.title} no set`}
              isDisabled={!(track.seconds > 0)}
              onClick={() => onAdd(track)}
            >
              +
            </Button>
          ),
        }
      : {
      key: 'load',
      width: '92px',
      header: 'Carregar',
      render: (track) => (
        <span className="load">
          {DECKS.map((id) => (
            <Button
              key={id}
              size="sm"
              className={onDecks[id] === track.id ? `on-deck on-deck-${id}` : undefined}
              aria-pressed={onDecks[id] === track.id}
              label={`Carregar ${track.title} no deck ${id}`}
              isDisabled={!here.has(track.id)}
              onClick={() => onLoad(id, track)}
            >
              {id}
            </Button>
          ))}
        </span>
      ),
    },
    {
      key: 'title',
      header: 'Música',
      sortable: true,
      render: (track) => (
        <span
          className={here.has(track.id) ? undefined : 'away'}
          title={here.has(track.id) ? track.title : `${track.title} (arquivo não encontrado)`}
        >
          {track.title}
        </span>
      ),
    },
    {
      key: 'artist',
      header: 'Artista',
      width: '12%',
      sortable: true,
      render: ({ artist }) => <span title={artist}>{artist}</span>,
    },
    {
      key: 'bpm',
      header: 'BPM',
      width: '84px',
      sortable: true,
      render: (track) => {
        if (track.status === 'new') return here.has(track.id) ? 'Na fila' : ''
        if (track.status === 'error') return <span title="Não consegui ler este arquivo">Erro</span>
        if (track.bpm === null) return '?'
        return (
          <span title={track.steady ? undefined : 'O andamento desta música varia'}>
            {formatBpm(track.bpm)}
            {!track.steady && !track.bpmChecked && '?'}
          </span>
        )
      },
    },
    {
      key: 'key',
      header: 'Tom',
      width: '68px',
      sortable: true,
      render: (track) =>
        track.key !== null && (
          <span title={keyName(track.key)}>
            {camelot(track.key)}
            {!track.keySure && !track.keyChecked && '?'}
          </span>
        ),
    },
    { key: 'energy', header: 'Energia', width: '80px', sortable: true, render: ({ energy }) => energy },
    view === 'all'
      ? {
          key: 'tags',
          header: 'Tags',
          width: '14%',
          sortable: true,
          render: ({ tags }) => tags.join(', '),
        }
      : {
          key: 'reason',
          header: view === 'set' ? 'Ordem e plano B' : 'Por que combina',
          width: view === 'set' ? '26%' : '22%',
          render: ({ reason }) => <span title={reason}>{reason}</span>,
        },
    {
      key: 'seconds',
      header: 'Duração',
      width: '88px',
      sortable: true,
      render: ({ seconds }) => (seconds > 0 ? length(seconds) : ''),
    },
    {
      key: 'edit',
      header: 'Editar',
      width: '92px',
      render: (track) => (
        <Button size="sm" label={`Editar ${track.title}`} onClick={() => setEditing(track.id)}>
          Editar
        </Button>
      ),
    },
  ]

  function emptyText(): [string, string?] {
    if (tracks.length === 0)
      return ['Nenhuma música ainda', 'Abra uma pasta ou um pendrive, ou arraste músicas para cá.']
    if (view === 'all' && playlist && pool.length === 0)
      return ['Esta playlist está vazia', 'Abra a Biblioteca e arraste músicas para o nome da playlist, ou escolha várias e use Pôr em uma playlist.']
    if (view === 'all') return ['Nenhuma música com essa busca']
    if (view === 'set') return ['O set está vazio', 'Monte um na tela Set.']
    if (sounding[view].bpm === null)
      return [`O deck ${view} ainda não tem BPM`, 'Carregue uma música nele para ver o que combina.']
    return ['Nada combina por enquanto', 'Tente mudar a velocidade do deck ou ver todas.']
  }
  const [emptyTitle, emptyDescription] = emptyText()

  return (
    <section
      className={`library${dragging ? ' dragging' : ''}`}
      aria-label="Músicas"
      onDragOver={(event) => {
        if (hasTracks(event)) return
        event.preventDefault()
        setDragging(true)
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => void drop(event)}
    >
      <div className="library-bar">
        <TextInput
          label="Buscar música"
          isLabelHidden
          placeholder="Título, artista ou tag"
          startIcon="search"
          hasClear
          width={180}
          value={search}
          onChange={setSearch}
        />
        <SegmentedControl
          label="O que toco agora?"
          value={view}
          onChange={(value) => {
            setView(value as View)
            setSort(undefined) // the best matches come first
          }}
        >
          <SegmentedControlItem value="all" label="Todas" />
          <SegmentedControlItem value="A" label="Combinam com A" />
          <SegmentedControlItem value="B" label="Combinam com B" />
          <SegmentedControlItem value="set" label="Do set" />
        </SegmentedControl>
        <Button label="Abrir pasta ou pendrive" onClick={() => void addFolder()} />
        <Button label="Adicionar músicas" onClick={() => input.current?.click()} />
        <input
          ref={input}
          type="file"
          hidden
          multiple
          accept="audio/*,.mp3,.wav,.flac,.m4a,.aac,.aif,.aiff"
          onChange={(event) => {
            void add([...(event.target.files ?? [])])
            event.target.value = ''
          }}
        />
        <span className="spacer" />
        <Button label="Conferir" isDisabled={tracks.length === 0} onClick={() => setOpen('check')} />
        <Button label={show ? `Show: ${show.place}` : 'Shows'} onClick={() => setOpen('history')} />
        <Button label="Levar para o rekordbox" isDisabled={tracks.length === 0} onClick={() => setOpen('rekordbox')}>
          rekordbox
        </Button>
        <Button label="Ajustes" onClick={() => setOpen('settings')} />
      </div>
      {chosen.length > 0 && (
        <div className="library-status picked" role="group" aria-label="Músicas escolhidas">
          <p role="status">{chosen.length === 1 ? '1 escolhida' : `${chosen.length} escolhidas`}</p>
          <DropdownMenu
            button={{ label: 'Pôr em uma playlist', size: 'sm' }}
            items={[
              ...playlists
                .filter(({ id }) => id !== playlist?.id)
                .map(({ id, name }) => ({
                  label: name,
                  onClick: () => {
                    putIn(id, chosen)
                    clearPicked()
                  },
                })),
              {
                label: 'Nova playlist',
                onClick: () => {
                  void library.savePlaylist(lists.newPlaylist(playlists, chosen))
                  clearPicked()
                },
              },
            ]}
          />
          {playlist && (
            <>
              <Button size="sm" label="Subir" isDisabled={!inOrder} onClick={() => change((all) => lists.step(all, chosen, -1))} />
              <Button size="sm" label="Descer" isDisabled={!inOrder} onClick={() => change((all) => lists.step(all, chosen, 1))} />
              <Button
                size="sm"
                label="Tirar da playlist"
                onClick={() => {
                  change((all) => lists.remove(all, chosen))
                  clearPicked()
                }}
              />
            </>
          )}
          <Button size="sm" variant="ghost" label="Limpar escolha" onClick={clearPicked} />
        </div>
      )}
      <div className="library-status" hidden={chosen.length > 0}>
        <p role="status" className="count">
          {tracks.length === 1 ? '1 música' : `${tracks.length} músicas`}
          {waiting > 0 &&
            `. ${state.isResting ? `A leitura de BPM e tom espera ${show ? 'o fim do show' : 'você pausar'}` : 'Lendo BPM e tom'}: ${waiting === 1 ? 'falta 1' : `faltam ${waiting}`}`}
        </p>
        {folders.map(({ id, name, status }) =>
          status === 'locked' ? (
            <Button key={id} size="sm" label={`Liberar ${name}`} onClick={() => void library.unlock(id)} />
          ) : (
            status !== 'ready' && (
              <span key={id}>
                {name} {status === 'away' ? '(desconectado)' : '(abrindo)'}
              </span>
            )
          ),
        )}
        {problem && <p role="alert">{problem}</p>}
        {state.isTemporary && (
          <p role="alert">Neste endereço nada fica salvo. Antes de fechar, baixe um backup em Ajustes.</p>
        )}
        {state.saveFailed && (
          <p role="alert">O navegador não conseguiu salvar. Libere espaço no disco e faça um backup.</p>
        )}
        {needsBackup(settings, tracks, Date.now()) && (
          <Button size="sm" label="Faz tempo sem backup. Fazer agora" onClick={() => setOpen('settings')} />
        )}
      </div>
      <div className="library-body">
        <PlaylistNav
          library={library}
          playlists={playlists}
          state={state}
          countOf={({ tracks }) => tracks.filter((id) => byId.has(id)).length}
          open={view === 'set' ? null : playlist ? { playlist: playlist.id } : place}
          onOpen={openList}
          onMakeSet={onMakeSet}
          onMakePlaylist={({ folder, path }, name) => {
            const made = lists.newPlaylist(playlists, tracksIn(tracks, folder, path).map(({ id }) => id), name)
            void library.savePlaylist(made)
            openList({ playlist: made.id })
          }}
        />
      <TrackTable
        onDrag={({ id }) => (picked.has(id) ? chosen : [id])}
        onDrop={
          inOrder && ((event, before) => {
            const ids = droppedTracks(event)
            change((all) => lists.moveBefore(all, ids, before))
          })
        }
        rows={ordered}
        columns={columns}
        sort={sort}
        onSort={setSort}
        marked={marked}
        empty={<EmptyState isCompact title={emptyTitle} description={emptyDescription} />}
      />
      </div>
      {open === 'check' && (
        <CheckDialog
          state={state}
          onEdit={({ id }) => setEditing(id)}
          onClose={() => setOpen(undefined)}
        />
      )}
      {open === 'history' && (
        <HistoryDialog state={state} library={library} onClose={() => setOpen(undefined)} />
      )}
      {open === 'rekordbox' && (
        <RekordboxDialog state={state} library={library} set={set} onClose={() => setOpen(undefined)} />
      )}
      {open === 'settings' && (
        <SettingsDialog state={state} library={library} onClose={() => setOpen(undefined)} />
      )}
      {edited && (
        <TrackEditor
          key={edited.id}
          track={edited}
          library={library}
          isHere={here.has(edited.id)}
          onChangeVersion={original && (() => make(original, edited))}
          onNewVersion={() => make(edited)}
          onEven={() => make(edited, undefined, true)}
          onClose={() => setEditing(undefined)}
        />
      )}
      {making && (
        <VersionDialog
          source={making.source}
          old={making.old}
          startsEven={making.isEven ?? false}
          library={library}
          isOnDeck={DECKS.some((id) => onDecks[id] === making.old?.id)}
          onClose={() => setMaking(undefined)}
        />
      )}
    </section>
  )
}
