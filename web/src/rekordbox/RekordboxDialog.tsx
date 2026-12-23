import { Button } from '@astryxdesign/core/Button'
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog'
import { NumberInput } from '@astryxdesign/core/NumberInput'
import { Selector } from '@astryxdesign/core/Selector'
import { Switch } from '@astryxdesign/core/Switch'
import { TextInput } from '@astryxdesign/core/TextInput'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Library, LibraryState } from '../library/library'
import type { Track } from '../library/types'
import { saveFile } from '../save'
import { makePlan } from '../set/plan'
import type { DjSet } from '../set/types'
import { endsIn, findFiles, LOOSE, locate, pointsOf, VERSIONS, VERSIONS_FOLDER } from './pack'
import { isFullPath } from './paths'
import { readCues } from './suggested'
import { writeXml } from './xml'
import type { Entry } from './xml'

type Props = { state: LibraryState; library: Library; set: DjSet | undefined; onClose: () => void }
type Picker = {
  showDirectoryPicker(options: { id: string; mode: 'readwrite' }): Promise<FileSystemDirectoryHandle>
}

const ALL = 'all'
const count = (n: number) => (n === 1 ? '1 música' : `${n} músicas`)
const isAbort = (error: unknown) => error instanceof DOMException && error.name === 'AbortError'

export function RekordboxDialog({ state, library, set, onClose }: Props) {
  const { settings, tracks, folders } = state
  const sets = useMemo(() => state.sets.filter(({ items }) => items.length > 0), [state.sets])
  const lists = useMemo(() => state.playlists.filter(({ tracks }) => tracks.length > 0), [state.playlists])
  const [choice, setChoice] = useState(set && set.items.length > 0 ? set.id : ALL)
  const [memory, setMemory] = useState(true)
  const [suggested, setSuggested] = useState(true)
  const [progress, setProgress] = useState<{ done: number; of: number }>()
  const [message, setMessage] = useState('')
  const [notes, setNotes] = useState<string[]>([])
  const [savedVersions, setSavedVersions] = useState('')
  const job = useRef<AbortController>(undefined)
  useEffect(() => () => job.current?.abort(), [])
  // The form is taller than the dialog, so the answer may be out of sight.
  const answer = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (message) answer.current?.scrollIntoView({ block: 'nearest' })
  }, [message])

  const byId = useMemo(() => new Map(tracks.map((track) => [track.id, track])), [tracks])
  const chosenSets = choice === ALL ? sets : sets.filter(({ id }) => id === choice)
  const chosenLists = choice === ALL ? lists : lists.filter(({ id }) => id === choice)
  /** What rekordbox shows as playlists: a set is one too. */
  const playlists = [
    ...chosenSets.map(({ name, items }) => ({ name, tracks: items.map(({ track }) => track) })),
    ...chosenLists.map(({ name, tracks }) => ({ name, tracks })),
  ]
  const chosen =
    choice === ALL
      ? tracks
      : [...new Set(playlists.flatMap(({ tracks }) => tracks))].flatMap(
          (id) => byId.get(id) ?? [],
        )
  const files = useMemo(() => findFiles(tracks, folders), [tracks, folders])
  const inGroup = (group: string) => chosen.filter(({ id }) => files.get(id)?.group === group)
  const groups = [
    ...folders.map(({ id, name }) => ({ id, label: `Caminho da pasta ${name}`, name })),
    { id: LOOSE, label: 'Caminho da pasta das músicas avulsas', name: '' },
    { id: VERSIONS, label: 'Caminho da pasta das versões', name: '' },
  ].filter(({ id }) => inGroup(id).length > 0)
  const located = chosen.filter(({ id }) => {
    const file = files.get(id)
    return file && locate(file, settings.paths)
  })
  const isBusy = progress !== undefined

  const setPath = (group: string, path: string) =>
    void library.changeSettings({ paths: { ...settings.paths, [group]: path } })

  async function saveVersions() {
    setSavedVersions('')
    try {
      const picker = window as unknown as Picker
      const root = await picker.showDirectoryPicker({ id: 'versoes', mode: 'readwrite' })
      const folder = await root.getDirectoryHandle(VERSIONS_FOLDER, { create: true })
      const versions = inGroup(VERSIONS)
      for (const [i, { id }] of versions.entries()) {
        setSavedVersions(`Salvando ${i + 1} de ${versions.length}…`)
        const sound = await library.getFile(id)
        if (!sound) throw new Error('A version lost its sound')
        const name = files.get(id)!.path.split('/').at(-1)!
        const file = await (await folder.getFileHandle(name, { create: true })).createWritable()
        await file.write(sound)
        await file.close()
      }
      setSavedVersions(`Pronto. Agora cole abaixo o caminho da pasta ${root.name}.`)
    } catch (error) {
      if (!isAbort(error))
        setSavedVersions('Não consegui salvar as versões. No link de teste, o navegador não deixa gravar em pastas.')
    }
  }

  async function start() {
    setMessage('')
    setNotes([])
    const needCues = suggested ? located.filter(({ cues, bpm }) => !cues && bpm !== null) : []
    if (needCues.length > 0 && library.isPlaying('decks'))
      return setMessage('Pause os decks antes de exportar, para não falhar o som.')
    const { signal } = (job.current = new AbortController())
    const found = new Map<string, Track['cues']>()
    let unread = 0
    for (const [i, track] of needCues.entries()) {
      setProgress({ done: i, of: needCues.length })
      const cues = await readCues(track, library.getFile.bind(library))
      if (signal.aborted) {
        setProgress(undefined)
        return setMessage('Exportação cancelada.')
      }
      if (cues) found.set(track.id, cues)
      else unread++
    }
    setProgress(undefined)

    const plans = chosenSets.map((set) => ({ name: set.name, plan: makePlan(set, byId, settings.evenVolume) }))
    const points = pointsOf(plans)
    const entries: Entry[] = []
    for (const track of located) {
      const file = files.get(track.id)!
      const size = file.size || ((await library.getFile(track.id))?.size ?? 0)
      entries.push({
        track,
        size,
        location: locate(file, settings.paths)!,
        cues: track.cues ?? found.get(track.id) ?? [],
        points: points.get(track.id) ?? [],
      })
    }
    const xml = writeXml(entries, playlists, { memory, mp3Shift: settings.mp3Shift })
    const problem = await saveFile(new Blob([xml], { type: 'application/xml' }), 'rekordbox.xml')
    if (problem) return setMessage(problem)
    const left = chosen.length - located.length
    const waiting = located.filter(({ status }) => status === 'new').length
    const uneven = located.filter(({ steady, status, bpmChecked }) => status === 'ready' && !steady && !bpmChecked).length
    setNotes(
      [
        left > 0 && `Ficaram de fora, sem caminho: ${count(left)}.`,
        waiting > 0 && `Foram sem BPM e tom, porque o app ainda não leu: ${count(waiting)}.`,
        uneven > 0 && `Confira o grid no rekordbox, porque o andamento varia: ${count(uneven)}.`,
        unread > 0 && `Foram sem os cues sugeridos, porque não consegui abrir o arquivo: ${count(unread)}.`,
      ].filter((note) => note !== false),
    )
    setMessage(`Pronto: rekordbox.xml, com ${count(entries.length)}.`)
  }

  const close = (open: boolean) => !open && !isBusy && onClose()
  return (
    <Dialog isOpen onOpenChange={close} width={560} purpose="form">
      <DialogHeader title="Levar para o rekordbox" onOpenChange={close} />
      <div className="form">
        <p className="hint">
          Leva BPM, tom, grid, cues, loops e a ordem dos sets e das playlists. As transições e os efeitos ficam só aqui.
        </p>
        <Selector
          label="O que levar"
          value={choice}
          options={[
            ...sets.map(({ id, name }) => ({ value: id, label: `Set: ${name}` })),
            ...lists.map(({ id, name }) => ({ value: id, label: `Playlist: ${name}` })),
            { value: ALL, label: sets.length + lists.length > 0 ? 'A biblioteca toda, com sets e playlists' : 'A biblioteca toda' },
          ]}
          onChange={(value: string) => setChoice(value)}
        />
        <section className="finding" aria-label="Pastas">
          <h3>Onde estão as músicas</h3>
          <p className="hint">
            O navegador não me conta o caminho. No Windows, clique com o botão direito na pasta e escolha Copiar
            como caminho. No Mac, faça o mesmo segurando Option. O app lembra da próxima vez.
          </p>
          {groups.length === 0 && <p>Nenhum arquivo de música para levar.</p>}
          {groups.map(({ id, label, name }) => (
            <div key={id} className="finding">
              {id === VERSIONS && (
                <>
                  <p>As versões que você criou estão só no navegador. Salve-as em uma pasta primeiro.</p>
                  <div className="form-row">
                    <Button label="Salvar versões em uma pasta" onClick={() => void saveVersions()} />
                  </div>
                  {savedVersions && <p role="status">{savedVersions}</p>}
                </>
              )}
              <PathField
                label={`${label} (${count(inGroup(id).length)})`}
                name={name}
                path={settings.paths[id] ?? ''}
                onChange={(path) => setPath(id, path)}
              />
            </div>
          ))}
        </section>
        <Switch
          label="Incluir os cues sugeridos nas músicas que não marquei"
          value={suggested}
          onChange={setSuggested}
        />
        <Switch
          label="Repetir os hot cues como memory cues"
          description="Para CDJs que têm poucos botões de hot cue."
          value={memory}
          onChange={setMemory}
        />
        <NumberInput
          label="Ajuste dos MP3 (ms)"
          description="Deixe em 0. Se os cues dos MP3 chegarem adiantados no rekordbox, tente 26. Se atrasados, −26."
          min={-100}
          max={100}
          step={1}
          value={settings.mp3Shift}
          onChange={(mp3Shift) => void library.changeSettings({ mp3Shift: mp3Shift ?? 0 })}
        />
        {progress && (
          <div className="progress">
            <progress max={progress.of} value={progress.done} aria-label="Exportação" />
            <p>
              Procurando cues: {progress.done + 1} de {progress.of}
            </p>
          </div>
        )}
        <div ref={answer} className="answer">
          {message && <p role="status">{message}</p>}
          {notes.map((note) => (
            <p key={note}>{note}</p>
          ))}
          {message.startsWith('Pronto') && (
            <section className="finding" aria-label="No rekordbox">
              <h3>Agora, no rekordbox</h3>
              <ol className="steps">
                <li>Guarde o arquivo em um lugar fixo. Se ele veio em um ZIP, extraia primeiro.</li>
                <li>Em Preferências, Avançado, Database, escolha este arquivo em rekordbox xml.</li>
                <li>Em Preferências, Exibir, Layout, ligue rekordbox xml.</li>
                <li>Na árvore à esquerda, abra rekordbox xml e importe a playlist com o botão direito.</li>
                <li>Se uma música já estava no rekordbox, selecione-a nessa lista e importe para a coleção.</li>
                <li>Confira uma música, conecte o pendrive e exporte a playlist para ele.</li>
              </ol>
            </section>
          )}
          <div className="form-row">
            {isBusy ? (
              <Button label="Cancelar exportação" onClick={() => job.current?.abort()} />
            ) : (
              <>
                <Button
                  label="Criar o arquivo"
                  variant="primary"
                  isDisabled={located.length === 0}
                  onClick={() => void start()}
                />
                <Button label="Fechar" onClick={onClose} />
              </>
            )}
          </div>
        </div>
      </div>
    </Dialog>
  )
}

type PathProps = { label: string; name: string; path: string; onChange: (path: string) => void }

function PathField({ label, name, path, onChange }: PathProps) {
  const [text, setText] = useState(path)
  const change = (text: string) => {
    setText(text)
    onChange(text)
  }
  const problem =
    text.trim() && !isFullPath(text)
      ? 'Cole o caminho completo, como D:\\Músicas ou /Users/voce/Music.'
      : text.trim() && !endsIn(text, name)
        ? `Confira: a pasta se chama ${name}, e o caminho termina em outro nome.`
        : ''
  return (
    <>
      <TextInput label={label} placeholder="D:\Músicas" value={text} onChange={change} />
      {problem && <p role="alert">{problem}</p>}
    </>
  )
}
