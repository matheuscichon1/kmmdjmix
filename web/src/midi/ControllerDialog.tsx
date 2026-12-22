import { Button } from '@astryxdesign/core/Button'
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog'
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl'
import { useEffect, useRef, useState } from 'react'
import type { Library } from '../library/library'
import { forget, learned, Learner, TARGETS } from './map'
import type { ControlMap, Target } from './map'
import { mapFor } from './midi'
import type { Maps, Midi, MidiState, MidiStatus } from './midi'
import { presetFor } from './presets'

const PROBLEMS: Partial<Record<MidiStatus, string>> = {
  blocked:
    'Esta página não deixa o navegador falar com controladoras. No endereço próprio do app, ou rodando no seu computador, funciona.',
  refused: 'O navegador não teve permissão. Clique no cadeado ao lado do endereço, libere os dispositivos MIDI e tente de novo.',
  missing: 'Este navegador não fala com controladoras. Use o Chrome ou o Edge.',
}

type Group = 'general' | 'A' | 'B'
const inGroup = (group: Group) => TARGETS.filter(({ deck }) => (deck ?? 'general') === group)

function whatToDo({ id, label, kind }: Target) {
  if (kind === 'button') return `Aperte o botão para: ${label}.`
  if (kind === 'dial') return `Gire para a direita: ${label}.`
  if (id.startsWith('volume')) return 'Leve o fader de volume de baixo até em cima.'
  if (id.startsWith('tempo')) return 'Leve o fader de velocidade do mais lento ao mais rápido.'
  return `Leve da esquerda até a direita: ${label}.`
}

type Props = { midi: Midi; state: MidiState; maps: Maps; library: Library; onClose: () => void }

export function ControllerDialog({ midi, state, maps, library, onClose }: Props) {
  const { status, names } = state
  const [chosen, setChosen] = useState('')
  const name = names.includes(chosen) ? chosen : (names.at(0) ?? '')
  const [group, setGroup] = useState<Group>('A')
  const [target, setTarget] = useState<Target>()
  const [isTour, setTour] = useState(false)
  const [used, setUsed] = useState('')
  const [isAsking, setAsking] = useState(false)
  const map = mapFor(name, maps)
  const preset = presetFor(name)
  const targets = inGroup(group)
  /** What was just learned may still be moving. */
  const ignored = useRef<(string | undefined)[]>([])

  const save = (next: ControlMap | undefined) => {
    const { [name]: _, ...others } = maps
    return library.changeSettings({ controllers: next ? { ...others, [name]: next } : others })
  }

  const next = (after: Target) => targets[targets.indexOf(after) + 1]
  function stop() {
    setTarget(undefined)
    setTour(false)
  }
  function goOn(from: Target) {
    const following = isTour ? next(from) : undefined
    if (following) setTarget(following)
    else stop()
  }

  const learn = useRef((_: Target, __: ReturnType<Learner['hear']>) => {})
  useEffect(() => {
    learn.current = (target, binding) => {
      if (!binding) return
      ignored.current = [binding.from, binding.fine]
      void save(learned(map, binding))
      goOn(target)
    }
  })
  useEffect(() => {
    if (!target) return
    const learner = new Learner(target, ignored.current)
    return midi.listen((from, data) => {
      if (from === name) learn.current(target, learner.hear(data))
    })
  }, [midi, target, name])
  useEffect(() => midi.onUse(setUsed), [midi])

  const start = (target: Target, isTour: boolean) => {
    ignored.current = []
    setTour(isTour)
    setTarget(target)
  }

  return (
    <Dialog isOpen onOpenChange={(open) => !open && onClose()} width={560} purpose="form">
      <DialogHeader title="Controladora" onOpenChange={(open) => !open && onClose()} />
      <div className="form">
        {status !== 'on' && (
          <>
            {PROBLEMS[status] ? (
              <p role="alert">{PROBLEMS[status]}</p>
            ) : (
              <p>Ligue a controladora no USB e clique em Conectar. O navegador vai pedir permissão.</p>
            )}
            {status !== 'blocked' && status !== 'missing' && (
              <div className="form-row">
                <Button
                  label="Conectar"
                  variant="primary"
                  isDisabled={status === 'asking'}
                  onClick={() => void midi.connect()}
                />
              </div>
            )}
          </>
        )}
        {status === 'on' && !name && (
          <>
            <p role="status">Nenhuma controladora encontrada. Ligue o cabo USB, que ela aparece aqui.</p>
            <p className="hint">
              Traktor S2 MK3 e S3: segure o botão FLX da esquerda enquanto liga o cabo, para entrar no modo MIDI. A
              Traktor S4 MK3 não tem esse modo.
            </p>
          </>
        )}
        {name && (
          <>
            {names.length > 1 ? (
              <label className="strip">
                Controladora
                <select
                  value={name}
                  onChange={(event) => {
                    stop()
                    setChosen(event.target.value)
                  }}
                >
                  {names.map((name) => (
                    <option key={name}>{name}</option>
                  ))}
                </select>
              </label>
            ) : (
              <h3>{name}</h3>
            )}
            <p className="hint">
              {maps[name]
                ? 'Usando o mapa que você ensinou.'
                : preset
                  ? `Usando o mapa pronto da ${preset.model}. Ele ainda não foi testado com o aparelho: confira cada controle antes de um show.`
                  : 'Não tenho um mapa pronto para este modelo. Ensine os controles que você usa.'}{' '}
              Um fader só passa a valer quando cruza o valor da tela, para o som não saltar.
            </p>
            {target ? (
              <div className="lesson" role="status">
                <strong>{whatToDo(target)}</strong>
                <span>{target.deck ? `Deck ${target.deck}` : 'Geral'}</span>
                <div className="form-row">
                  {isTour && <Button size="sm" label="Pular" onClick={() => goOn(target)} />}
                  <Button size="sm" label="Parar" onClick={stop} />
                </div>
              </div>
            ) : (
              <div className="form-row">
                <SegmentedControl label="Parte" value={group} onChange={(value) => setGroup(value as Group)}>
                  <SegmentedControlItem value="A" label="Deck A" />
                  <SegmentedControlItem value="B" label="Deck B" />
                  <SegmentedControlItem value="general" label="Geral" />
                </SegmentedControl>
                <Button label="Ensinar um por um" variant="primary" onClick={() => start(targets[0], true)} />
              </div>
            )}
            <ul className="controls" aria-label="Controles">
              {targets.map((item) => {
                const isKnown = map.some(({ control }) => control === item.id)
                return (
                  <li key={item.id} className={[used === item.id && 'used', target === item && 'learning'].filter(Boolean).join(' ')}>
                    <span>{item.label}</span>
                    <span className="hint">{isKnown ? 'Pronto' : 'Sem controle'}</span>
                    <button
                      type="button"
                      className="chip"
                      aria-label={`Ensinar ${item.label}`}
                      disabled={target !== undefined}
                      onClick={() => start(item, false)}
                    >
                      Ensinar
                    </button>
                    <button
                      type="button"
                      className="chip"
                      aria-label={`Tirar ${item.label}`}
                      disabled={!isKnown || target !== undefined}
                      onClick={() => void save(forget(map, item.id))}
                    >
                      ×
                    </button>
                  </li>
                )
              })}
            </ul>
          </>
        )}
        <div className="form-row">
          {name && maps[name] && !target && (
            <Button
              label={isAsking ? 'Apagar de vez' : preset ? 'Voltar ao mapa pronto' : 'Apagar este mapa'}
              onClick={() => {
                if (isAsking) void save(undefined)
                setAsking(!isAsking)
              }}
            />
          )}
          <Button label="Fechar" onClick={onClose} />
        </div>
      </div>
    </Dialog>
  )
}
