import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { Core } from '../audio/core'
import type { Track } from '../library/types'
import { makePlan } from './plan'
import { newItem, newSet } from './types'
import type { DjSet } from './types'

const RATE = 48_000
const BLOCK = 128
const SECONDS = 14
// Made by `npm run build:wasm`.
const engine = new WebAssembly.Module(readFileSync('public/engine.wasm'))

test('the engine plays a set at the planned times', () => {
  const tracks = new Map(
    ([['a', 120], ['b', 125], ['c', 122]] as const).map(([id, bpm]) => [
      id,
      { id, title: id, seconds: SECONDS, bpm, firstBeat: 0.9, key: null, lufs: null, peak: null } as Track,
    ]),
  )
  const set: DjSet = {
    ...newSet(''),
    items: [...tracks.keys()].map((id) => ({ ...newItem(id), mix: { kind: 'fade', bars: 1 } })),
  }
  const plan = makePlan(set, tracks, true)
  const core = new Core(engine, RATE)
  const load = (index: number) => {
    const slot = plan.slots.at(index)
    if (!slot) return
    const { part } = slot
    core.beginTrack(part.deck, SECONDS * RATE)
    for (let i = 0; i < SECONDS; i++) core.pushSamples(part.deck, new Float32Array(RATE * 2).fill(0.1))
    core.finishTrack(part.deck)
    core.conduct(part)
  }
  load(0)
  load(1)
  core.startSet(plan.slots[0].part.entry)

  let time = 0
  let part = 0
  const mixEnds: number[] = []
  for (;;) {
    core.render(BLOCK)
    const state = core.setState()
    if (state.phase !== 'starting') time += BLOCK / RATE
    if (state.phase === 'finished' || time > plan.total + 5) break
    if (state.part === part) continue
    part = state.part
    mixEnds.push(time)
    load(part + 1)
  }
  expect(mixEnds).toHaveLength(2)
  mixEnds.forEach((end, i) => expect(Math.abs(end - plan.slots[i].mixEnd)).toBeLessThan(0.02))
  expect(Math.abs(time - plan.total)).toBeLessThan(0.02)
}, 30_000)
