import { expect, test } from 'vitest'
import type { Track } from '../library/types'
import { makePlan } from '../set/plan'
import { newItem, newSet } from '../set/types'
import { endsIn, findFiles, locate, LOOSE, pointsOf } from './pack'
import { isFullPath, locationOf, versionNames } from './paths'
import { writeXml } from './xml'

test('turns folders into locations', () => {
  expect(locationOf('"D:\\Músicas\\House"', 'a & b/Água #1.mp3')).toBe(
    'file://localhost/D:/M%C3%BAsicas/House/a%20%26%20b/%C3%81gua%20%231.mp3',
  )
  expect(locationOf('E:\\', 'x.wav')).toBe('file://localhost/E:/x.wav')
  expect(locationOf('/Volumes/PEN DRIVE/', 'x.wav')).toBe('file://localhost/Volumes/PEN%20DRIVE/x.wav')
  expect(['Músicas', '', 'House/Lentas', '\\\\pc\\som', '//pc/som', 'D:Músicas'].filter(isFullPath)).toEqual([])
})

test('gives every version its own file name', () => {
  const names = versionNames([{ id: 'a', title: 'Lua: edit' }, { id: 'b', title: 'lua- edit' }, { id: 'c', title: '...' }])
  expect([...names.values()]).toEqual(['Lua- edit.wav', 'lua- edit 2.wav', 'versão.wav'])
})

const track = {
  id: 'a', title: 'Você & <eu>', artist: '"Dj"\u0001', seconds: 200.6, format: 'MP3', kbps: 320, bpm: 120, firstBeat: 4.5,
  key: 18, energy: 4, tags: ['praia'],
} as Track
const entry = {
  track, location: 'file://localhost/D:/a.mp3', size: 9, points: [{ name: 'Entra', position: 8.5 }],
  cues: [{ name: 'Intro', position: 0.5 }, null, { name: 'Volta', position: 8.5, length: 2 }],
}

test('writes grid, cues, loops and playlists', () => {
  const xml = writeXml([entry], [{ name: 'Sábado', tracks: ['a', 'gone', 'a'] }], { memory: true, mp3Shift: 0 })
  expect(xml).toContain('Name="Você &amp; &lt;eu&gt;" Artist="&quot;Dj&quot;"')
  expect(xml).toContain('Tonality="F#m"')
  expect(xml).toContain('<TEMPO Inizio="0.500" Bpm="120.00" Metro="4/4" Battito="1"/>')
  expect(xml).toContain('<POSITION_MARK Name="Intro" Type="0" Start="0.500" Num="0" Red="168" Green="230" Blue="53"/>')
  expect(xml).toContain('Name="Volta" Type="4" Start="8.500" End="10.500" Num="2"')
  // Memory cues in order. The point of the set takes the place of the cue at the same moment.
  expect([...xml.matchAll(/Name="(\w+)" Type="\d" Start="[\d.]+"(?: End="[\d.]+")? Num="-1"/g)].map((m) => m[1])).toEqual(['Intro', 'Entra'])
  expect(xml).toContain('<NODE Name="Sábado" Type="1" KeyType="0" Entries="2">')
})

test('shifts only MP3 files, and never before the start', () => {
  const shifted = (format: string, mp3Shift: number) =>
    writeXml([{ ...entry, track: { ...track, format } }], [], { memory: false, mp3Shift })
  expect(shifted('MP3', 26)).toContain('Inizio="0.526"')
  expect(shifted('MP3', 26)).toContain('Start="0.526"')
  expect(shifted('WAV', 26)).toContain('Inizio="0.500"')
  // The bar line before the start gives way to the next one.
  expect(shifted('MP3', -600)).toContain('Inizio="1.900"')
  expect(shifted('MP3', -600)).toContain('Start="0.000"')
})

const file = (id: string, places: [string | null, string][], more = {}) =>
  ({ ...track, id, places: places.map(([folder, path]) => ({ folder, path, size: 5, modified: 0 })), ...more }) as Track

test('finds each file, and gives versions a folder of their own', () => {
  const files = findFiles(
    [file('a', [['gone', 'x.mp3'], [null, 'a.mp3'], ['f', 'b/a.mp3']]), file('b', [[null, 'b.mp3']]), file('c', []),
      file('v', [], { title: 'Lua', version: {}, addedAt: 1 })],
    [{ id: 'f' }],
  )
  expect(files.get('a')).toEqual({ group: 'f', path: 'b/a.mp3', size: 5 })
  expect(files.get('b')?.group).toBe(LOOSE)
  expect(files.has('c')).toBe(false)
  expect(files.get('v')?.path).toBe('kmmdjmix/Lua.wav')
  expect(locate(files.get('a')!, { f: 'D:\\Som' })).toBe('file://localhost/D:/Som/b/a.mp3')
  expect(locate(files.get('b')!, { f: 'D:\\Som' })).toBeNull()
})

test('marks where the set enters and leaves', () => {
  const tracks = new Map([['a', { ...track, seconds: 200 }], ['b', { ...track, id: 'b', seconds: 200 }]])
  const set = { ...newSet('S'), items: [{ ...newItem('a'), exit: 100.5 }, newItem('b')] }
  const points = pointsOf([{ name: 'S', plan: makePlan(set, tracks, false) }])
  expect(points.get('a')).toEqual([{ name: 'Entra', position: 0.5 }, { name: 'Sai', position: 100.5 }])
  expect(points.get('b')).toEqual([{ name: 'Entra', position: 0.5 }])
})

test('notices a path to another folder', () => {
  expect(endsIn('D:\\Som\\Casa\\', 'casa')).toBe(true)
  expect(endsIn('D:\\Som', 'Casa')).toBe(false)
  expect(endsIn('E:\\', 'E:\\')).toBe(true)
  expect(endsIn('D:\\Som', '')).toBe(true)
})
