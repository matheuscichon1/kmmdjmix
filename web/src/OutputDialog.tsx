import { Button } from '@astryxdesign/core/Button'
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog'
import { useState, useSyncExternalStore } from 'react'
import type { EngineClient } from './audio/client'
import type { Mode, OutputProblem } from './audio/outputs'
import { soundCards } from './audio/sound-cards'

const CHOICES: { mode: Mode; name: string; about: string }[] = [
  { mode: 'single', name: 'Só caixas', about: 'Sem fone separado.' },
  {
    mode: 'four',
    name: 'Placa com 4 saídas',
    about: 'Para a maioria das controladoras com entrada de fone: caixas em 1 e 2, fone em 3 e 4.',
  },
  {
    mode: 'split',
    name: 'Cabo divisor',
    about: 'Para uma saída comum: caixas no lado esquerdo e fone no direito, ambos em mono.',
  },
  {
    mode: 'pair',
    name: 'Duas saídas do computador',
    about: 'Caixas em uma e fone em outra. O fone atrasa um pouco: use para escolher a música, não para acertar a batida.',
  },
]

const PROBLEMS: Record<OutputProblem, string> = {
  missing: 'A placa escolhida não está ligada. O som saiu para a saída padrão e volta sozinho quando você ligar a placa.',
  stereoOnly:
    'O sistema mostra só 2 saídas nesta placa. Escolha outra placa ou, se o fone aparecer como uma saída própria, use "Duas saídas do computador".',
  failed: 'Não consegui usar essa saída. O som voltou para a saída padrão.',
}

export const outputProblem = (problem: OutputProblem | null) => (problem ? PROBLEMS[problem] : '')

export function OutputDialog({ client, onClose }: { client: EngineClient; onClose: () => void }) {
  const { output, cards, problem } = useSyncExternalStore(soundCards.subscribe, soundCards.current)
  const [isDenied, setDenied] = useState(false)
  const { mode } = output
  const isNamed = cards.some(({ name }) => name)
  const card = (which: 'main' | 'phones', label: string) => (
    <label className="strip">
      {label}
      <select
        value={output[which]}
        onChange={(event) => void soundCards.choose({ ...output, [which]: event.target.value })}
      >
        <option value="">Padrão do sistema</option>
        {output[which] && !cards.some(({ id }) => id === output[which]) && (
          <option value={output[which]}>Placa desligada</option>
        )}
        {cards.map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
    </label>
  )
  return (
    <Dialog isOpen onOpenChange={(open) => !open && onClose()} width={560} purpose="form">
      <DialogHeader title="Saídas de som" onOpenChange={(open) => !open && onClose()} />
      <div className="form">
        <div className="outputs" role="radiogroup" aria-label="Como o fone está ligado">
          {CHOICES.map((choice) => (
            <label key={choice.mode}>
              <input
                type="radio"
                name="output"
                checked={mode === choice.mode}
                onChange={() => void soundCards.choose({ ...output, mode: choice.mode })}
              />
              <span>
                <strong>{choice.name}</strong>
                <span className="hint">{choice.about}</span>
              </span>
            </label>
          ))}
        </div>
        {isNamed ? (
          <>
            {card('main', mode === 'pair' || mode === 'single' ? 'Caixas' : 'Placa de som')}
            {mode === 'pair' && card('phones', 'Fone')}
          </>
        ) : (
          <>
            <p className="hint">
              Para escolher a placa pelo nome, o navegador pede acesso ao microfone. O app não grava nem ouve nada dele.
            </p>
            <div className="form-row">
              <Button label="Mostrar as placas" onClick={async () => setDenied(!(await soundCards.reveal()))} />
            </div>
            {isDenied && <p role="alert">O navegador não mostrou as placas. O som continua na saída padrão.</p>}
          </>
        )}
        {problem && <p role="alert">{PROBLEMS[problem]}</p>}
        <div className="form-row">
          <Button label="Testar caixas" onClick={() => client.testOutput('main')} />
          <Button label="Testar fone" isDisabled={mode === 'single'} onClick={() => client.testOutput('phones')} />
          <Button label="Fechar" variant="primary" onClick={onClose} />
        </div>
      </div>
    </Dialog>
  )
}
