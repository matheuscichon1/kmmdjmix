import { expect, test } from 'vitest'
import { shortcut, SHORTCUTS } from './keyboard'

test('each key does one thing', () => {
  expect(new Set(SHORTCUTS.map(({ code }) => code)).size).toBe(SHORTCUTS.length)
})

test('both decks have the same actions', () => {
  const actions = (deck: string) =>
    SHORTCUTS.filter((s) => s.deck === deck).map((s) => JSON.stringify(s.action)).sort()
  expect(actions('A')).toEqual(actions('B'))
})

test('finds the action of a key', () => {
  expect(shortcut('Digit3')).toMatchObject({ deck: 'A', action: { type: 'cue', slot: 2 } })
  expect(shortcut('KeyP')).toMatchObject({ deck: 'B', action: { type: 'cue', slot: 7 } })
  expect(shortcut('F5')).toBeUndefined()
})
