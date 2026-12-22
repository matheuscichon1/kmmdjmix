import { Button } from '@astryxdesign/core/Button'
import { EmptyState } from '@astryxdesign/core/EmptyState'
import { pixel, proportional, Table } from '@astryxdesign/core/Table'
import { TextInput } from '@astryxdesign/core/TextInput'
import { useRef, useState } from 'react'
import { DECKS } from './audio/protocol'
import type { DeckId } from './audio/protocol'

export type Track = { id: string; name: string; type: string; size: string; file: File }

const megabytes = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 })

export function toTrack(file: File): Track {
  return {
    id: `${file.name}/${file.size}/${file.lastModified}`,
    name: file.name.replace(/\.[^.]+$/, ''),
    type: (file.name.split('.').pop() ?? '').toUpperCase(),
    size: `${megabytes.format(file.size / 1e6)} MB`,
    file,
  }
}

const isAudio = (file: File) =>
  file.type.startsWith('audio/') || /\.(mp3|wav|flac|m4a|aac)$/i.test(file.name)

type Props = {
  tracks: Track[]
  onDecks: Record<DeckId, string | undefined>
  onAdd: (files: File[]) => void
  onLoad: (deck: DeckId, track: Track) => void
}

export function Library({ tracks, onDecks, onAdd, onLoad }: Props) {
  const [search, setSearch] = useState('')
  const [dragging, setDragging] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const add = (files: FileList | null) => onAdd([...(files ?? [])].filter(isAudio))
  const wanted = search.trim().toLocaleLowerCase('pt-BR')
  const found = tracks.filter(({ name }) => name.toLocaleLowerCase('pt-BR').includes(wanted))

  return (
    <section
      className={`library${dragging ? ' dragging' : ''}`}
      aria-label="Músicas"
      onDragOver={(event) => {
        event.preventDefault()
        setDragging(true)
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => {
        event.preventDefault()
        setDragging(false)
        add(event.dataTransfer.files)
      }}
    >
      <div className="library-bar">
        <TextInput
          label="Buscar música"
          isLabelHidden
          placeholder="Buscar música"
          startIcon="search"
          hasClear
          width={260}
          value={search}
          onChange={setSearch}
        />
        <Button label="Adicionar músicas" onClick={() => input.current?.click()} />
        <input
          ref={input}
          type="file"
          hidden
          multiple
          accept="audio/*,.mp3,.wav,.flac,.m4a,.aac"
          onChange={(event) => {
            add(event.target.files)
            event.target.value = ''
          }}
        />
      </div>
      <div className="rows">
        <Table
          data={found}
          idKey="id"
          density="compact"
          textOverflow="truncate"
          isStriped
          hasHover
          emptyState={
            <EmptyState
              isCompact
              title={tracks.length ? 'Nenhuma música com esse nome' : 'Nenhuma música ainda'}
              description={
                tracks.length ? undefined : 'Arraste arquivos para cá ou clique em Adicionar músicas.'
              }
            />
          }
          columns={[
            {
              key: 'load',
              width: pixel(104),
              header: 'Carregar',
              renderCell: (track: Track) => (
                <span className="load">
                  {DECKS.map((id) => (
                    <Button
                      key={id}
                      size="sm"
                      label={`Carregar ${track.name} no deck ${id}`}
                      onClick={() => onLoad(id, track)}
                    >
                      {id}
                    </Button>
                  ))}
                </span>
              ),
            },
            { key: 'name', header: 'Música', width: proportional(1) },
            {
              key: 'deck',
              width: pixel(96),
              header: 'No deck',
              renderCell: (track: Track) => (
                <strong>{DECKS.filter((id) => onDecks[id] === track.id).join(' e ')}</strong>
              ),
            },
            { key: 'type', header: 'Formato', width: pixel(96) },
            { key: 'size', header: 'Tamanho', width: pixel(110) },
          ]}
        />
      </div>
    </section>
  )
}
