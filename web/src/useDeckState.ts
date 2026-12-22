import { useEffect, useState } from 'react'
import type { EngineClient } from './audio/client'
import type { DeckId, DeckState } from './audio/protocol'

const looksTheSame = (a: DeckState, b: DeckState) =>
  // While a track is on its way its duration grows, which nobody sees.
  (!a.loaded && !b.loaded) ||
  (a.loaded === b.loaded &&
    a.playing === b.playing &&
    a.duration === b.duration &&
    a.tempo === b.tempo &&
    a.loop?.from === b.loop?.from &&
    a.loop?.to === b.loop?.to &&
    Math.floor(a.position * 10) === Math.floor(b.position * 10))

/**
 * The deck's state, for the screen. The engine reports 30 times a second, but
 * the clock shows tenths, so most reports would redraw the deck for nothing.
 */
export function useDeckState(client: EngineClient, id: DeckId) {
  const [state, setState] = useState<DeckState>()
  useEffect(
    () =>
      client.onState((all) =>
        setState((old) => (old && looksTheSame(old, all[id]) ? old : all[id])),
      ),
    [client, id],
  )
  return state
}
