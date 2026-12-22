import { expect, test } from 'vitest'
import { camelot, foldBpm, keyMove, keyName, parseKey, shiftKey } from './camelot'
import { checkLibrary } from './check'
import { evenGain } from './loudness'
import { suggest } from './suggest'
import type { Track } from './types'

const track = (id: string, more: Partial<Track> = {}): Track => ({
  id, title: id, artist: '', seconds: 300, format: 'MP3', kbps: 320, lossless: false,
  places: [{ folder: 'f', path: `${id}.mp3`, size: 1, modified: 1 }],
  status: 'ready', bpm: 124, firstBeat: 0, steady: true, key: 21, keySure: true,
  bpmChecked: false, keyChecked: false, lufs: -9, peak: 0, energy: null, tags: [], addedAt: 0,
  ...more,
})

test('names keys and their Camelot codes', () => {
  const codes = Object.fromEntries(Array.from({ length: 24 }, (_, k) => [camelot(k), keyName(k)]))
  expect(codes['8A']).toBe('Lá menor (Am)')
  expect(codes['8B']).toBe('Dó maior (C)')
  expect(codes['9A']).toBe('Mi menor (Em)')
  expect(codes['2B']).toBe('Fá♯ maior (F♯)')
  expect(codes['1A']).toBe('Sol♯ menor (G♯m)')
  expect(Object.keys(codes)).toHaveLength(24)
})

test('reads a typed key', () => {
  expect(camelot(parseKey('8a')!)).toBe('8A')
  expect(camelot(parseKey('12B')!)).toBe('12B')
  expect(camelot(parseKey('Am')!)).toBe('8A')
  expect(camelot(parseKey('F#')!)).toBe('2B')
  expect(camelot(parseKey('Bbm')!)).toBe('3A')
  expect(parseKey('13A')).toBeNull()
  expect(parseKey('H')).toBeNull()
})

test('12 and 1 are neighbours', () => {
  const k = (code: string) => parseKey(code)!
  expect(keyMove(k('8A'), k('8A'))).toBe('same')
  expect(keyMove(k('12A'), k('1A'))).toBe('up')
  expect(keyMove(k('1A'), k('12A'))).toBe('down')
  expect(keyMove(k('8A'), k('8B'))).toBe('mood')
  expect(keyMove(k('8A'), k('9B'))).toBeNull()
  expect(keyMove(k('8A'), k('3A'))).toBeNull()
})

test('shifting by a semitone moves seven steps', () => {
  expect(camelot(shiftKey(parseKey('8A')!, 1))).toBe('3A')
  expect(camelot(shiftKey(parseKey('1A')!, -1))).toBe('6A')
  expect(camelot(shiftKey(parseKey('8B')!, 12))).toBe('8B')
})

test('folds half and double tempos into the preferred octave', () => {
  expect(foldBpm(87, 100)).toBe(174)
  expect(foldBpm(140, 70)).toBe(140)
  expect(foldBpm(140, 69)).toBe(70)
  expect(foldBpm(124, 85)).toBe(124)
})

test('suggests what fits and says why', () => {
  const now = { id: 'now', bpm: 124, key: parseKey('8A'), energy: 3 }
  const found = suggest(now, [
    track('now'),
    track('far', { bpm: 150 }),
    track('clash', { key: parseKey('3A') }),
    track('lift', { key: parseKey('9A'), bpm: 125, energy: 4 }),
    track('same', { bpm: 124, energy: 3 }),
    track('half', { bpm: 62 }),
    track('unread', { status: 'new', bpm: null, key: null }),
  ])
  expect(found.map(({ track }) => track.id)).toEqual(['same', 'half', 'lift'])
  expect(found[0].reason).toBe('Mesmo tom · mesmo BPM · mesma energia')
  expect(found[2].reason).toBe('Tom sobe · +1 BPM · sobe a energia')
})

test('the check finds what could go wrong at a show', () => {
  const place = (path: string) => ({ folder: 'f', path, size: 1, modified: 1 })
  const report = checkLibrary(
    [
      track('fine', { bpmChecked: true }),
      track('gone'),
      track('twice', { places: [place('a.mp3'), place('b.mp3')] }),
      track('v1', { title: 'Lua', artist: 'Ana' }),
      track('v2', { title: 'lua ', artist: 'ana' }),
      track('thin', { kbps: 128 }),
      track('wav', { kbps: 0, lossless: true }),
      track('loose', { steady: false }),
      track('unsure', { keySure: false }),
      track('confirmed', { keySure: false, keyChecked: true, steady: false, bpmChecked: true }),
      track('bad', { status: 'error', error: 'unreadable' }),
      track('waiting', { status: 'new' }),
    ],
    (track) => track.id !== 'gone',
  )
  const ids = Object.fromEntries(report.map(({ kind, tracks }) => [kind, tracks.map((t) => t.id)]))
  expect(ids).toEqual({
    missing: ['gone'],
    error: ['bad'],
    waiting: ['waiting'],
    repeated: ['twice', 'v1', 'v2'],
    quality: ['thin'],
    tempo: ['loose'],
    key: ['unsure'],
  })
})

test('evens out volume without touching the peak limit', () => {
  expect(evenGain(-9, 0)).toBeCloseTo(-5)
  expect(evenGain(-20, -12)).toBeCloseTo(6)
  expect(evenGain(-20, -3)).toBeCloseTo(2) // stops at -1 dBTP
  expect(evenGain(null, null)).toBe(0)
})
