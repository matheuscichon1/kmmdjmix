import { useEffect, useRef } from 'react'
import type { EngineClient } from './audio/client'
import { DECKS } from './audio/protocol'
import type { DeckId } from './audio/protocol'
import type { Library } from './library/library'

/** Cueing a track is not playing it. */
const PLAYED_AFTER_MS = 30_000

/** Writes down each track that plays for a while, if a show is open. */
export function useShowLog(
  client: EngineClient,
  library: Library,
  onDecks: Record<DeckId, string | undefined>,
) {
  const progress = useRef<Partial<Record<DeckId, { id: string; ms: number }>>>({})
  useEffect(() => {
    let last = performance.now()
    return client.onState((state) => {
      const now = performance.now()
      const passed = now - last
      last = now
      for (const deck of DECKS) {
        const id = onDecks[deck]
        if (!id) continue
        const old = progress.current[deck]
        const current = old?.id === id ? old : { id, ms: 0 }
        progress.current[deck] = current
        if (!state[deck].playing || !library.openShow()) continue
        const before = current.ms
        current.ms += passed
        if (before < PLAYED_AFTER_MS && current.ms >= PLAYED_AFTER_MS) void library.notePlayed(id)
      }
    })
  }, [client, library, onDecks])
}
