import { Button } from '@astryxdesign/core/Button'
import { TextInput } from '@astryxdesign/core/TextInput'
import { useEffect, useImperativeHandle, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { Ref } from 'react'
import { hours } from '../audio/recording'
import { formatBpm } from '../format'
import { camelot } from '../library/camelot'
import type { Library, LibraryState } from '../library/library'
import type { Track } from '../library/types'
import { ExportDialog } from './ExportDialog'
import { ItemPanel } from './ItemPanel'
import { makePlan } from './plan'
import { allMixes, aroundMix, SetPlayer } from './player'
import type { Range } from './player'
import { ProposeDialog } from './ProposeDialog'
import { neighbours, planB } from './propose'
import { SetTimeline } from './SetTimeline'
import { KIND_NAMES, newItem, newSet } from './types'
import type { DjSet, SetItem } from './types'
import { useHistory } from './useHistory'

export type SetHandle = { add: (track: Track) => void }

type Props = {
  library: Library
  state: LibraryState
  current: DjSet | undefined
  onCurrent: (id: string | undefined) => void
  isDeckPlaying: () => boolean
  onPreview: (playing: boolean) => void
  ref: Ref<SetHandle>
}

export function SetView({ library, state, current, onCurrent, isDeckPlaying, onPreview, ref }: Props) {
  const editor = useRef<SetHandle>(null)
  const [proposing, setProposing] = useState(false)
  const [asking, setAsking] = useState(false)
  const sets = [...state.sets].sort((a, b) => b.createdAt - a.createdAt)

  function create(set: DjSet) {
    void library.saveSet(set)
    onCurrent(set.id)
  }
  const nextName = () => `Set ${state.sets.length + 1}`

  useImperativeHandle(ref, () => ({
    add: (track) => {
      if (current) editor.current?.add(track)
      else create({ ...newSet(nextName()), items: [newItem(track.id)] })
    },
  }))

  return (
    <section className="set-view" aria-label="Set">
      <div className="set-bar">
        {sets.length > 0 && (
          <div className="strip">
            <select aria-label="Set aberto" value={current?.id} onChange={(event) => onCurrent(event.target.value)}>
              {sets.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </div>
        )}
        <Button size="sm" label="Novo set" onClick={() => create(newSet(nextName()))} />
        <Button size="sm" label="Montar por duração" onClick={() => setProposing(true)} />
        {current &&
          (asking ? (
            <span className="asking" role="alert">
              Apagar {current.name}?
              <Button
                size="sm"
                variant="destructive"
                label="Apagar"
                onClick={() => {
                  setAsking(false)
                  onCurrent(sets.find(({ id }) => id !== current.id)?.id)
                  void library.removeSet(current.id)
                }}
              />
              <Button size="sm" label="Manter" onClick={() => setAsking(false)} />
            </span>
          ) : (
            <Button size="sm" variant="ghost" label="Apagar set" onClick={() => setAsking(true)} />
          ))}
      </div>
      {current ? (
        <Editor
          key={current.id}
          ref={editor}
          initial={current}
          library={library}
          state={state}
          isDeckPlaying={isDeckPlaying}
          onPreview={onPreview}
        />
      ) : (
        <p className="set-empty">
          Clique em <strong>+</strong> ao lado de uma música para começar um set, ou use Montar por duração.
        </p>
      )}
      {proposing && (
        <ProposeDialog
          tracks={state.tracks.filter(({ id }) => state.here.has(id))}
          playlists={state.playlists}
          onCreate={(set) => {
            setProposing(false)
            create(set)
          }}
          onClose={() => setProposing(false)}
        />
      )}
    </section>
  )
}

type EditorProps = {
  initial: DjSet
  library: Library
  state: LibraryState
  isDeckPlaying: () => boolean
  onPreview: (playing: boolean) => void
  ref: Ref<SetHandle>
}

function Editor({ initial, library, state, isDeckPlaying, onPreview, ref }: EditorProps) {
  const { now: set, change, undo, redo } = useHistory(initial, (set) => void library.saveSet(set))
  const [selected, setSelected] = useState(initial.items[0]?.id)
  const [exporting, setExporting] = useState(false)
  const [message, setMessage] = useState('')
  const [dragged, setDragged] = useState<number>()
  const byId = useMemo(() => new Map(state.tracks.map((track) => [track.id, track])), [state.tracks])
  const { evenVolume } = state.settings
  const plan = useMemo(() => makePlan(set, byId, evenVolume), [set, byId, evenVolume])

  const [player] = useState(() => new SetPlayer((track) => library.getFile(track.id)))
  const playing = useSyncExternalStore(player.subscribe, player.current)
  const isActive = playing.status !== 'stopped'
  useEffect(() => () => player.close(), [player])
  useEffect(() => {
    onPreview(isActive)
    return () => onPreview(false)
  }, [isActive, onPreview])

  // What is playing must match what is on the screen.
  const sound = useMemo(
    () => JSON.stringify(plan.slots.map(({ track, part }) => [track.id, part])),
    [plan],
  )
  useEffect(() => () => player.stop(), [player, sound])

  function listen(ranges: Range[]) {
    setMessage('')
    if (isDeckPlaying()) return setMessage('Pause os decks antes de ouvir o set.')
    void player.play(plan, ranges)
  }

  const setItems = (items: SetItem[]) => change({ ...set, items })
  function move(from: number, to: number) {
    if (from === to || to < 0 || to >= set.items.length) return
    const items = [...set.items]
    items.splice(to, 0, ...items.splice(from, 1))
    setItems(items)
  }
  useImperativeHandle(ref, () => ({
    add: (track) => {
      const item = newItem(track.id)
      setItems([...set.items, item])
      setSelected(item.id)
    },
  }))

  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.code !== 'KeyZ') return
      if (event.target instanceof HTMLInputElement && event.target.type !== 'range') return
      if (document.querySelector('dialog[open]')) return
      event.preventDefault()
      ;(event.shiftKey ? redo : undo)?.()
    }
    window.addEventListener('keydown', press)
    return () => window.removeEventListener('keydown', press)
  }, [undo, redo])

  const index = plan.slots.findIndex(({ item }) => item.id === selected)
  const slot = plan.slots.at(index < 0 ? 0 : index)
  const place = Math.max(0, index)
  const options = useMemo(() => {
    const { before, after } = neighbours(plan, place)
    return planB(before, after, state.tracks, new Set(set.items.map(({ track }) => track)))
  }, [plan, place, state.tracks, set.items])
  const missing = set.items.flatMap(({ track }) =>
    state.here.has(track) ? [] : [byId.get(track)?.title ?? 'Música que saiu da biblioteca'],
  )
  const slotOf = new Map(plan.slots.map((slot) => [slot.item.id, slot]))
  const text = playing.problem || message

  return (
    <>
      <div className="set-bar">
        <NameField key={set.name} name={set.name} onChange={(name) => change({ ...set, name })} />
        <strong className="set-total">{hours(plan.total)}</strong>
        <Button size="sm" label="Desfazer" isDisabled={!undo} onClick={undo} />
        <Button size="sm" label="Refazer" isDisabled={!redo} onClick={redo} />
        <label className="check">
          <input
            type="checkbox"
            checked={set.glide}
            onChange={(event) => change({ ...set, glide: event.target.checked })}
          />
          Voltar ao BPM de cada música
        </label>
        <span className="spacer" />
        {text && <p role="alert">{text}</p>}
        {playing.status === 'loading' && <p role="status">Carregando…</p>}
        {isActive ? (
          <Button size="sm" variant="primary" label="Parar" onClick={() => player.stop()} />
        ) : (
          <>
            <Button
              size="sm"
              variant="primary"
              label="Ouvir o set"
              isDisabled={plan.slots.length === 0}
              onClick={() => listen([{ from: 0, to: Infinity }])}
            />
            <Button
              size="sm"
              label="Ensaiar transições"
              isDisabled={plan.slots.length < 2}
              onClick={() => listen(allMixes(plan))}
            />
          </>
        )}
        <Button size="sm" label="Exportar" isDisabled={plan.slots.length === 0} onClick={() => setExporting(true)} />
      </div>
      {plan.slots.length > 0 ? (
        <SetTimeline
          plan={plan}
          selected={slot?.item.id}
          playhead={isActive ? playing.time : undefined}
          onSelect={setSelected}
          onSeek={(from) => listen([{ from: Math.min(from, plan.total - 0.5), to: Infinity }])}
        />
      ) : (
        <p className="set-empty">
          Clique em <strong>+</strong> ao lado de uma música para colocá-la neste set.
        </p>
      )}
      <div className="set-details">
        <ol className="set-items" aria-label="Ordem do set">
          {set.items.map((item, i) => {
            const slot = slotOf.get(item.id)
            const track = byId.get(item.track)
            const title = track?.title ?? 'Música que saiu da biblioteca'
            return (
              <li
                key={item.id}
                draggable
                className={[
                  item.id === selected && 'selected',
                  dragged === i && 'moving-row',
                  !state.here.has(item.track) && 'away',
                ].filter(Boolean).join(' ')}
                onDragStart={(event) => {
                  event.dataTransfer.effectAllowed = 'move'
                  setDragged(i)
                }}
                onDragEnd={() => setDragged(undefined)}
                onDragOver={(event) => event.preventDefault()}
                onDrop={() => dragged !== undefined && move(dragged, i)}
              >
                <button type="button" className="row-main" aria-pressed={item.id === selected} onClick={() => setSelected(item.id)}>
                  <span className="number">{i + 1}</span>
                  <span className="number">{slot ? hours(slot.start) : ''}</span>
                  <span className="name">{title}</span>
                  <span className="number">{slot?.bpm ? formatBpm(slot.bpm) : ''}</span>
                  <span className="number">{track && track.key !== null ? camelot(track.key) : ''}</span>
                  <span className={slot?.warnings.length ? 'mix-name warned' : 'mix-name'} title={slot?.warnings.join('. ')}>
                    {slot && slot.part.mix !== 'end' && (slot.warnings.length ? `⚠ ${slot.warnings[0]}` : KIND_NAMES[slot.part.mix])}
                  </span>
                </button>
                <button type="button" className="chip" aria-label={`Subir ${title}`} disabled={i === 0} onClick={() => move(i, i - 1)}>↑</button>
                <button type="button" className="chip" aria-label={`Descer ${title}`} disabled={i === set.items.length - 1} onClick={() => move(i, i + 1)}>↓</button>
                <button type="button" className="chip" aria-label={`Tirar ${title} do set`} onClick={() => setItems(set.items.filter(({ id }) => id !== item.id))}>×</button>
              </li>
            )
          })}
        </ol>
        {slot && (
          <ItemPanel
            slot={slot}
            place={set.items.indexOf(slot.item) + 1}
            next={plan.slots.at(place + 1)}
            options={options}
            onChange={(edit) =>
              setItems(set.items.map((item) => (item.id === slot.item.id ? { ...item, ...edit } : item)))
            }
            onListen={() => listen([aroundMix(plan, place)])}
          />
        )}
      </div>
      {exporting && (
        <ExportDialog
          name={set.name}
          plan={plan}
          missing={missing}
          isDeckPlaying={() => isDeckPlaying() || player.current().status !== 'stopped'}
          open={(track) => library.getFile(track.id)}
          onClose={() => setExporting(false)}
        />
      )}
    </>
  )
}

function NameField({ name, onChange }: { name: string; onChange: (name: string) => void }) {
  const [text, setText] = useState(name)
  const commit = () => (text.trim() && text.trim() !== name ? onChange(text.trim()) : setText(name))
  return (
    <TextInput label="Nome do set" isLabelHidden size="sm" width={200} value={text} onChange={setText} onBlur={commit} onEnter={commit} />
  )
}
