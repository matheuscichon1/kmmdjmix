import { expect, test } from 'vitest'
import { needsBackup, readBackup, writeBackup } from './backup'
import { newItem, newSet } from '../set/types'
import { newPlaylist } from './playlists'
import { DEFAULT_SETTINGS } from './types'
import { newVersion } from '../version/version'

const track = {
  id: 'a', title: 'Lua', artist: '', seconds: 1, format: 'MP3', kbps: 320, lossless: false,
  places: [], status: 'ready' as const, bpm: 124, firstBeat: 0, steady: true, key: 21, keySure: true,
  bpmChecked: true, keyChecked: false, lufs: null, peak: null, energy: 4, tags: ['praia'], addedAt: 0,
}

const edit = { ...track, id: 'b', version: newVersion(track) }
const even = { ...track, id: 'c', version: { ...newVersion(track), even: { beats: [0.5, 1, 1.49], bpm: 120.5 } } }
const set = { ...newSet('Sábado'), items: [newItem('a')] }
const playlist = newPlaylist([], ['a', 'b'])

test('a backup comes back as it was', () => {
  const backup = { tracks: [track, edit, even], shows: [], sets: [set], playlists: [playlist], settings: DEFAULT_SETTINGS }
  expect(readBackup(writeBackup(backup))).toEqual(backup)
})

test('reads backups from before there were sets and playlists', () => {
  const { sets: _, playlists: __, ...old } = JSON.parse(writeBackup({ tracks: [track], shows: [], sets: [set], playlists: [playlist], settings: DEFAULT_SETTINGS }))
  expect(readBackup(JSON.stringify(old))?.sets).toEqual([])
  expect(readBackup(JSON.stringify(old))?.playlists).toEqual([])
})

test('refuses anything else', () => {
  const good = JSON.parse(writeBackup({ tracks: [track], shows: [], sets: [set], playlists: [playlist], settings: DEFAULT_SETTINGS }))
  for (const bad of [
    'x', 'null', '{}',
    JSON.stringify({ ...good, tracks: [{ ...even, version: { ...even.version, even: { beats: [1, 0.5], bpm: 120 } } }] }),
    JSON.stringify({ ...good, playlists: [{ ...playlist, tracks: [1] }] }),
    JSON.stringify({ ...good, app: 'outro' }),
    JSON.stringify({ ...good, version: 99 }),
    JSON.stringify({ ...good, tracks: [{ id: 'a' }] }),
    JSON.stringify({ ...good, tracks: [{ ...track, bpm: 'rápido' }] }),
    JSON.stringify({ ...good, tracks: [{ ...track, key: 'Am' }] }),
    JSON.stringify({ ...good, tracks: [{ ...edit, version: { ...edit.version, pieces: [{ from: 0 }] } }] }),
    JSON.stringify({ ...good, sets: [{ ...set, items: [{ ...set.items[0], mix: { kind: 'x', bars: 8 } }] }] }),
  ])
    expect(readBackup(bad)).toBeNull()
})

test('reminds about a backup after a week with changes', () => {
  const day = 86_400_000
  const now = 100 * day
  const needs = (backedUpAt: number | null, changedAt: number | null, addedAt: number) =>
    needsBackup({ ...DEFAULT_SETTINGS, backedUpAt, changedAt }, [{ ...track, addedAt }], now)
  expect(needs(null, null, 0)).toBe(false)
  expect(needs(null, now, now - 6 * day)).toBe(false)
  expect(needs(null, now, now - 8 * day)).toBe(true)
  expect(needs(now - 8 * day, now - 9 * day, 0)).toBe(false)
  expect(needs(now - 8 * day, now - day, 0)).toBe(true)
  expect(needs(now - 6 * day, now - day, 0)).toBe(false)
})
