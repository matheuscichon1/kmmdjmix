import { Button } from '@astryxdesign/core/Button'
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog'
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl'
import { Selector } from '@astryxdesign/core/Selector'
import { TextInput } from '@astryxdesign/core/TextInput'
import { useRef, useState } from 'react'
import { formatBpm, parseBpm } from './format'
import { ALL_KEYS, camelot, keyName } from './library/camelot'
import type { Library } from './library/library'
import type { Track } from './library/types'

/** A longer pause starts the count again. */
const TAP_PAUSE_MS = 2000

type Props = {
  track: Track
  library: Library
  isHere: boolean
  /** Opens the version again. Undefined for tracks that are not one, or whose original is gone. */
  onChangeVersion: (() => void) | undefined
  onNewVersion: () => void
  /** Starts a new version with an even tempo. */
  onEven: () => void
  onClose: () => void
}

export function TrackEditor({ track, library, isHere, onChangeVersion, onNewVersion, onEven, onClose }: Props) {
  const [bpm, setBpm] = useState(track.bpm === null ? '' : formatBpm(track.bpm))
  const [title, setTitle] = useState(track.title)
  const [artist, setArtist] = useState(track.artist)
  const [tags, setTags] = useState(track.tags.join(', '))
  const [asking, setAsking] = useState(false)
  const taps = useRef<number[]>([])
  const edit = (change: Parameters<Library['edit']>[1]) => void library.edit(track.id, change)

  function changeBpm(value: number) {
    setBpm(formatBpm(value))
    edit({ bpm: value })
  }

  function tap() {
    const now = performance.now()
    if (now - (taps.current.at(-1) ?? 0) > TAP_PAUSE_MS) taps.current = []
    taps.current.push(now)
    const count = taps.current.length - 1
    if (count >= 3) changeBpm(Math.round((60_000 * count * 10) / (now - taps.current[0])) / 10)
  }

  return (
    <Dialog isOpen onOpenChange={(open) => !open && onClose()} width={480} purpose="info">
      <DialogHeader title="Editar música" onOpenChange={(open) => !open && onClose()} />
      <div className="form">
        <div className="energy">
          <span>Cortar, repetir, fades, volume, BPM e tom</span>
          <div className="form-row">
            {onChangeVersion && <Button label="Mudar esta versão" onClick={onChangeVersion} />}
            <Button label="Criar nova versão" isDisabled={!isHere} onClick={onNewVersion} />
          </div>
          {track.version && !isHere && (
            <span className="hint">
              {onChangeVersion
                ? 'O som desta versão não está neste navegador. Abra Mudar esta versão e salve para refazê-lo.'
                : 'O som desta versão não está neste navegador, e a música original saiu da lista.'}
            </span>
          )}
        </div>
        <TextInput
          label="Título"
          value={title}
          onChange={(text) => {
            setTitle(text)
            if (text.trim()) edit({ title: text.trim() })
          }}
        />
        <TextInput
          label="Artista"
          value={artist}
          onChange={(text) => {
            setArtist(text)
            edit({ artist: text.trim() })
          }}
        />
        <div className="form-row">
          <TextInput
            label="BPM"
            inputMode="decimal"
            width={96}
            value={bpm}
            onChange={(text) => {
              setBpm(text)
              const value = parseBpm(text)
              if (value) edit({ bpm: value })
            }}
          />
          <Button label="Metade" isDisabled={!track.bpm} onClick={() => changeBpm(track.bpm! / 2)} />
          <Button label="Dobro" isDisabled={!track.bpm} onClick={() => changeBpm(track.bpm! * 2)} />
          <Button label="Bater o tempo" onClick={tap} />
        </div>
        <p className="hint">
          {track.steady
            ? 'Para achar o BPM pelo ouvido, clique em Bater o tempo junto com a música.'
            : 'O andamento desta música varia, então as marcas de batida vão se desalinhar.'}
        </p>
        {!track.steady && track.bpm !== null && (
          <Button label="Acertar o andamento" isDisabled={!isHere} onClick={onEven} />
        )}
        <Selector
          label="Tom"
          placeholder="Sem tom"
          value={track.key === null ? undefined : String(track.key)}
          options={ALL_KEYS.map((key) => ({
            value: String(key),
            label: `${camelot(key)} · ${keyName(key)}`,
          }))}
          onChange={(key: string) => edit({ key: Number(key) })}
        />
        <div className="energy">
          <span aria-hidden="true">Energia, de calma (1) a pico (5)</span>
          <SegmentedControl
            label="Energia"
            value={String(track.energy ?? 0)}
            onChange={(energy) => edit({ energy: Number(energy) || null })}
          >
            <SegmentedControlItem value="0" label="Sem nota" />
            {[1, 2, 3, 4, 5].map((n) => (
              <SegmentedControlItem key={n} value={String(n)} label={String(n)} />
            ))}
          </SegmentedControl>
        </div>
        <TextInput
          label="Tags"
          description="Separe com vírgulas."
          value={tags}
          onChange={(text) => {
            setTags(text)
            edit({ tags: [...new Set(text.split(',').map((tag) => tag.trim()).filter(Boolean))] })
          }}
        />
        <div className="form-row">
          {!(track.bpmChecked && track.keyChecked) && (
            <Button
              label="BPM e tom estão certos"
              onClick={() => edit({ bpmChecked: true, keyChecked: true })}
            />
          )}
          {(!isHere || track.version) && (
            <Button
              label={asking ? 'Apagar esta versão de vez' : 'Tirar da lista'}
              variant="destructive"
              onClick={() => {
                // Its sound exists nowhere else.
                if (track.version && isHere && !asking) return setAsking(true)
                onClose()
                void library.removeTrack(track.id)
              }}
            />
          )}
          <Button label="Pronto" onClick={onClose} />
        </div>
      </div>
    </Dialog>
  )
}
