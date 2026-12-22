import { expect, test, vi } from 'vitest'
import { Controls } from './controls'
import { learned, Learner, Reader, TARGETS } from './map'
import type { ControlMap } from './map'
import { PRESETS, presetFor } from './presets'

function run(map: ControlMap, messages: number[][]) {
  const heard: [string, number?][] = []
  const reader = new Reader(map, {
    press: (id) => heard.push([id]),
    move: (id, value) => heard.push([id, value]),
    turn: (id, ticks) => heard.push([id, ticks]),
  })
  for (const message of messages) reader.read(message)
  return heard
}
const learn = (id: string, messages: number[][]) => {
  const learner = new Learner(TARGETS.find((target) => target.id === id)!)
  for (const message of messages) {
    const found = learner.hear(message)
    if (found) return found
  }
  return null
}

test('a button acts once per press', () => {
  const map = [{ control: 'playA', from: '90:0b' }]
  expect(run(map, [[0x90, 11, 127], [0x90, 11, 0], [0x90, 11, 90], [0x80, 11, 64], [0x90, 11, 1], [0xf8]])).toEqual([
    ['playA'], ['playA'], ['playA'],
  ])
  expect(run([{ control: 'playA', from: 'b0:0b' }], [[0xb0, 11, 127], [0xb0, 11, 127], [0xb0, 11, 0]])).toEqual([['playA']])
})

test('faders of both kinds reach both ends and the exact middle', () => {
  const coarse = [{ control: 'volumeA', from: 'b0:13' }]
  expect(run(coarse, [0, 64, 127].map((value) => [0xb0, 0x13, value]))).toEqual([['volumeA', 0], ['volumeA', 0.5], ['volumeA', 1]])
  const fine = [{ control: 'tempoB', from: 'b1:00', fine: 'b1:20', invert: true }]
  expect(run(fine, [[0xb1, 0x20, 5], [0xb1, 0, 64], [0xb1, 0x20, 0], [0xb1, 0, 127], [0xb1, 0x20, 127]])).toEqual([
    ['tempoB', 0.5], ['tempoB', 0],
  ])
})

test('dials count in either way', () => {
  expect(run([{ control: 'jogA', from: 'b0:22', around64: true }], [[0xb0, 0x22, 66], [0xb0, 0x22, 24], [0xb0, 0x22, 64]])).toEqual([['jogA', 2], ['jogA', -40]])
  expect(run([{ control: 'browse', from: 'b6:40' }], [[0xb6, 0x40, 1], [0xb6, 0x40, 126]])).toEqual([['browse', 1], ['browse', -2]])
})

test('learns buttons, faders and dials', () => {
  expect(learn('playA', [[0xb0, 7, 3], [0x80, 5, 0], [0x92, 5, 100]])).toEqual({ control: 'playA', from: '92:05' })
  const sweep = [100, 70, 30].flatMap((value) => [[0xb3, 2, value], [0xb3, 34, 9]])
  expect(learn('volumeB', [[0x90, 1, 127], ...sweep])).toEqual({ control: 'volumeB', from: 'b3:02', fine: 'b3:22', invert: true })
  expect(learn('volumeB', [0, 40, 80].map((value) => [0xb0, 40, value]))).toEqual({ control: 'volumeB', from: 'b0:28' })
  expect(learn('jogA', Array(6).fill([0xb0, 9, 65]))).toEqual({ control: 'jogA', from: 'b0:09', around64: true })
  expect(learn('browse', Array(6).fill([0xb0, 9, 127]))).toEqual({ control: 'browse', from: 'b0:09', invert: true })
})

test('learning replaces what the control did before', () => {
  const map = [{ control: 'playA', from: '90:01' }, { control: 'syncA', from: '90:02' }, { control: 'fxA', from: '90:03' }]
  expect(learned(map, { control: 'playA', from: '90:02' })).toEqual([map[2], { control: 'playA', from: '90:02' }])
})

test('ready maps use each message once and only know real controls', () => {
  const known = new Set(TARGETS.map(({ id }) => id))
  for (const { map } of PRESETS) {
    const keys = map.flatMap(({ from, fine }) => [from, fine].filter(Boolean))
    expect(new Set(keys).size).toBe(keys.length)
    expect(map.filter(({ control }) => !known.has(control))).toEqual([])
  }
  expect(presetFor('DDJ-FLX4 MIDI 1')?.model).toBe('DDJ-FLX4')
  expect(presetFor('Traktor Kontrol S2 MK3')).toBeUndefined()
})

test('a fader waits until it meets the screen, and again after the screen moves', () => {
  const controls = new Controls()
  const move = vi.fn()
  controls.offer('volumeA', { move })
  controls.show('volumeA', 0.7)
  controls.move('volumeA', 0.1)
  controls.move('volumeA', 0.4)
  expect(move).not.toHaveBeenCalled()
  controls.move('volumeA', 0.8) // crossed 0.7
  controls.move('volumeA', 0.2)
  controls.show('volumeA', 0.8) // the screen is late
  controls.move('volumeA', 0.3)
  controls.show('volumeA', 0.3)
  expect(move.mock.calls.flat()).toEqual([0.8, 0.2, 0.3])
  controls.show('volumeA', 0.9) // moved with the mouse
  controls.move('volumeA', 0.35)
  expect(move).toHaveBeenCalledTimes(3)
  controls.move('volumeA', 0.89)
  expect(move).toHaveBeenLastCalledWith(0.89)
})
