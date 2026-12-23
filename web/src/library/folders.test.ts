import { expect, test } from 'vitest'
import { branches, tracksIn } from './folders'
import type { Track } from './types'

const track = (id: string, ...places: [string | null, string][]) =>
  ({ id, places: places.map(([folder, path]) => ({ folder, path, size: 1, modified: 1 })) }) as Track
const tracks = [
  track('b', ['x', 'House/2 - Sol.mp3']),
  track('c', ['x', 'House/10 - Mar.mp3']),
  track('d', ['x', 'House/Deep/Lua.mp3'], ['x', 'Set/Lua.mp3']),
  track('e', ['x', 'Rio.mp3']),
  track('f', ['y', 'House/Fora.mp3']),
  track('g', [null, 'Solta.mp3']),
]

test('shows the folders that have music, and how much', () => {
  expect(branches('x', tracks)).toEqual({
    path: '', name: '', count: 4,
    inside: [
      { path: 'House/', name: 'House', count: 3, inside: [{ path: 'House/Deep/', name: 'Deep', count: 1, inside: [] }] },
      { path: 'Set/', name: 'Set', count: 1, inside: [] },
    ],
  })
  expect(branches('z', tracks)).toEqual({ path: '', name: '', count: 0, inside: [] })
})

test('a folder lists its files by name, with the ones further inside', () => {
  const ids = (folder: string, path: string) => tracksIn(tracks, folder, path).map(({ id }) => id)
  expect(ids('x', 'House/')).toEqual(['b', 'c', 'd'])
  expect(ids('x', 'Hou')).toEqual([])
  expect(ids('x', 'Set/')).toEqual(['d'])
  expect(ids('y', '')).toEqual(['f'])
})
