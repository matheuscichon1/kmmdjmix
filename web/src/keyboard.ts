import { useEffect } from 'react'
import type { DeckId } from './audio/protocol'

/** What a key, and later a controller's button, can ask of a deck. */
export type DeckAction =
  | { type: 'toggle' | 'sync' | 'loop' | 'fx' }
  | { type: 'cue'; slot: number }

type Shortcut = { code: string; label: string; deck: DeckId; action: DeckAction }

const LAYOUT: Record<DeckId, { cues: string[]; toggle: string; sync: string; loop: string; fx: string }> = {
  A: { cues: [...'1234QWER'], toggle: 'A', sync: 'S', loop: 'D', fx: 'F' },
  B: { cues: [...'7890UIOP'], toggle: 'J', sync: 'K', loop: 'L', fx: 'M' },
}

/** Places on the keyboard, not letters, so that every layout works the same. */
const codeOf = (key: string) => (/\d/.test(key) ? `Digit${key}` : `Key${key}`)

export const SHORTCUTS: Shortcut[] = (Object.keys(LAYOUT) as DeckId[]).flatMap((deck) => {
  const { cues, ...rest } = LAYOUT[deck]
  const make = (label: string, action: DeckAction) => ({ code: codeOf(label), label, deck, action })
  return [
    ...cues.map((key, slot) => make(key, { type: 'cue', slot })),
    ...Object.entries(rest).map(([type, key]) => make(key, { type } as DeckAction)),
  ]
})

export const shortcut = (code: string) => SHORTCUTS.find((s) => s.code === code)

/** Keys belong to a field while one is in use, and to a dialog while one is open. */
const isBusy = (target: EventTarget | null) =>
  document.querySelector('dialog[open]') !== null ||
  (target instanceof HTMLElement &&
    target.closest('input:not([type=range], [type=checkbox]), textarea, select, [contenteditable], [role=combobox], [role=listbox]') !== null)

export function useShortcuts(run: (deck: DeckId, action: DeckAction) => void) {
  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey || isBusy(event.target)) return
      const found = shortcut(event.code)
      if (!found) return
      event.preventDefault()
      run(found.deck, found.action)
    }
    window.addEventListener('keydown', press)
    return () => window.removeEventListener('keydown', press)
  }, [run])
}
