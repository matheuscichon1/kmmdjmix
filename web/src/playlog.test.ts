import { expect, test } from 'vitest'
import { PlayLog } from './playlog'

const on = (track: string | undefined, heard = true) => ({ track, heard })

test('notes a track after 30 seconds, with the time it started', () => {
  const log = new PlayLog()
  const noted = []
  for (let ms = 0; ms <= 60_000; ms += 1000)
    noted.push(...log.update(ms, [on(ms >= 5000 ? 'a' : undefined), on(undefined)]))
  expect(noted).toEqual([{ track: 'a', startedAt: 5000 }])
})

test('does not count time with the fader down or paused', () => {
  const log = new PlayLog()
  const noted = []
  for (let ms = 0; ms <= 80_000; ms += 1000)
    noted.push(...log.update(ms, [on('a', ms >= 40_000)]))
  expect(noted).toEqual([{ track: 'a', startedAt: 40_000 }])
})

test('loading the same track again notes it again only after another one', () => {
  const log = new PlayLog()
  const noted = []
  for (let ms = 0; ms <= 150_000; ms += 1000)
    noted.push(...log.update(ms, [on(ms < 50_000 || ms > 100_000 ? 'a' : 'b')]))
  expect(noted.map(({ track }) => track)).toEqual(['a', 'b', 'a'])
})
