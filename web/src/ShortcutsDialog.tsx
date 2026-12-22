import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog'
import { DECKS } from './audio/protocol'
import { SHORTCUTS } from './keyboard'
import type { DeckAction } from './keyboard'

const NAMES: Record<Exclude<DeckAction['type'], 'cue'>, string> = {
  toggle: 'Tocar ou pausar',
  sync: 'Sincronizar',
  loop: 'Loop de 4 tempos',
  fx: 'Ligar ou desligar o efeito',
}

export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  const keys = (deck: string, wanted: (action: DeckAction) => boolean) =>
    SHORTCUTS.filter((s) => s.deck === deck && wanted(s.action)).map(({ label }) => (
      <kbd key={label}>{label}</kbd>
    ))
  return (
    <Dialog isOpen onOpenChange={(open) => !open && onClose()} width={520} purpose="info">
      <DialogHeader title="Atalhos do teclado" onOpenChange={(open) => !open && onClose()} />
      <div className="form">
        <table className="shortcuts">
          <thead>
            <tr>
              <th>Ação</th>
              {DECKS.map((deck) => (
                <th key={deck}>Deck {deck}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              <th>Cues 1 a 8</th>
              {DECKS.map((deck) => (
                <td key={deck}>{keys(deck, ({ type }) => type === 'cue')}</td>
              ))}
            </tr>
            {Object.entries(NAMES).map(([type, name]) => (
              <tr key={type}>
                <th>{name}</th>
                {DECKS.map((deck) => (
                  <td key={deck}>{keys(deck, (action) => action.type === type)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Dialog>
  )
}
