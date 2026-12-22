import { EngineClient } from '../src/audio/client'
import type { DeckId, DeckState } from '../src/audio/protocol'
import { makeWav } from './wav'

const client = await EngineClient.create()
let state: Record<DeckId, DeckState> | undefined
client.onState((s) => (state = s))

const harness = {
  client,
  state: () => state!,
  wav: (options: Parameters<typeof makeWav>[0]) => new File([makeWav(options)], 'test.wav'),
  sleep: (ms: number) => new Promise<void>((done) => setTimeout(done, ms)),
  /** How far the audio clock has fallen behind the real one since the call. */
  async clockLag(during: () => Promise<void>) {
    const audio = client.context.currentTime
    const real = performance.now()
    await during()
    return (performance.now() - real) / 1000 - (client.context.currentTime - audio)
  },
}

declare global {
  interface Window {
    harness: typeof harness
  }
}
window.harness = harness
