import { useEffect, useRef } from 'react'
import type { EngineClient } from './audio/client'
import { DECKS } from './audio/protocol'
import type { DeckId } from './audio/protocol'
import type { Library } from './library/library'
import { AUDIBLE, PlayLog } from './playlog'

/** Writes down each track that plays for a while, if a show is open. */
export function useShowLog(
  client: EngineClient,
  library: Library,
  onDecks: Record<DeckId, string | undefined>,
) {
  const log = useRef<PlayLog>(undefined)
  useEffect(
    () =>
      client.onState((state) => {
        if (!library.openShow()) {
          log.current = undefined
          return
        }
        log.current ??= new PlayLog()
        const decks = DECKS.map((id) => ({
          track: onDecks[id],
          heard: state[id].playing && state[id].level > AUDIBLE,
        }))
        for (const { track } of log.current.update(performance.now(), decks))
          void library.notePlayed(track)
      }),
    [client, library, onDecks],
  )
}
