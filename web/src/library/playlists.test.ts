import { expect, test } from 'vitest'
import { add, moveBefore, newPlaylist, remove, step } from './playlists'

test('each track is in a playlist once, in the order it came', () => {
  expect(add(['a', 'b'], ['c', 'a', 'd', 'c'])).toEqual(['a', 'b', 'c', 'd'])
  expect(remove(['a', 'b', 'c'], ['b', 'x'])).toEqual(['a', 'c'])
})

test('tracks move together to where they are dropped', () => {
  const all = ['a', 'b', 'c', 'd', 'e']
  expect(moveBefore(all, ['d', 'b'], 'a')).toEqual(['b', 'd', 'a', 'c', 'e'])
  expect(moveBefore(all, ['a'], null)).toEqual(['b', 'c', 'd', 'e', 'a'])
  // Dropped on one of themselves, they gather there.
  expect(moveBefore(all, ['a', 'c'], 'c')).toEqual(['b', 'a', 'c', 'd', 'e'])
  expect(moveBefore(all, ['x'], 'a')).toEqual(all)
})

test('a step moves each track past one neighbour', () => {
  const all = ['a', 'b', 'c', 'd', 'e']
  expect(step(all, ['c', 'd'], -1)).toEqual(['a', 'c', 'd', 'b', 'e'])
  expect(step(all, ['b', 'd'], 1)).toEqual(['a', 'c', 'b', 'e', 'd'])
  // The ones already at the end wait for the others.
  expect(step(all, ['a', 'b', 'd'], -1)).toEqual(['a', 'b', 'd', 'c', 'e'])
  expect(step(all, ['d', 'e'], 1)).toEqual(all)
})

test('new playlists get a free name', () => {
  const one = newPlaylist([], ['a'])
  expect(one).toMatchObject({ name: 'Playlist 1', tracks: ['a'] })
  expect(newPlaylist([{ ...one, name: 'Playlist 2' }]).name).toBe('Playlist 1')
  expect(newPlaylist([one]).name).toBe('Playlist 2')
  const house = newPlaylist([one], [], 'House')
  expect(house.name).toBe('House')
  expect(newPlaylist([one, house], [], 'House').name).toBe('House 2')
})
