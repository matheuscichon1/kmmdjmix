import { EngineClient } from '../audio/client'
import type { Track } from '../library/types'
import { splice, tempoOf } from './version'
import type { Version } from './version'

let engine: Promise<EngineClient> | undefined
/** Apart from the decks and from the set, so that it leaves them as they are. */
const getEngine = () =>
  (engine ??= EngineClient.create().catch((error) => {
    engine = undefined
    throw error
  }))

/** Plays a version before it is made. */
export class VersionPreview {
  /** Work begun before the latest `play` or `stop` must not be heard. */
  private turn = 0
  private stopListening: (() => void) | undefined

  /** `onPosition` gets seconds of the version, then null at the end. */
  async play(
    samples: Float32Array,
    version: Version,
    source: Track,
    from: number,
    onPosition: (seconds: number | null) => void,
  ) {
    this.stop()
    const turn = ++this.turn // so that the stop leaves the sound card awake
    const client = await getEngine()
    if (turn !== this.turn) return
    const loaded = await client.load('A', splice(samples, client.context.sampleRate, version))
    if (!loaded || turn !== this.turn) return
    await client.send({ type: 'gain', deck: 'A', value: 10 ** (version.gain / 20) })
    await client.send({ type: 'tempo', deck: 'A', rate: tempoOf(version, source) })
    await client.send({ type: 'semitones', deck: 'A', value: version.semitones })
    await client.send({ type: 'seek', deck: 'A', seconds: from })
    if (turn !== this.turn) return
    await client.send({ type: 'play', deck: 'A' })
    if (turn !== this.turn) return
    let started = false
    this.stopListening = client.onState(({ A }) => {
      if (A.playing) started = true
      else if (started) {
        this.stop()
        return onPosition(null)
      }
      if (started) onPosition(A.position)
    })
  }

  stop() {
    this.turn++
    this.stopListening?.()
    this.stopListening = undefined
    const { turn } = this
    void engine?.then(async (client) => {
      await client.send({ type: 'pause', deck: 'A' })
      if (turn === this.turn) await client.context.suspend()
    })
  }
}
