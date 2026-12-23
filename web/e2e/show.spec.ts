import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { createReadStream } from 'node:fs'
import { readFile, stat, writeFile } from 'node:fs/promises'
import { makeWav } from './wav'

const MINUTES = Number(process.env.KMM_SHOW_MINUTES ?? 60)
/** From one track coming in to the next. Short rehearsals only try out the steps. */
const TURN = MINUTES >= 20 ? 270 : 65
const TRACK = TURN + 90
const FADE_STEPS = 10

type Id = 'A' | 'B'
const other = (id: Id): Id => (id === 'A' ? 'B' : 'A')
const deck = (page: Page, id: Id) => page.getByRole('region', { name: `Deck ${id}` })
const button = (page: Page, id: Id, name: string | RegExp) => deck(page, id).getByRole('button', { name })
const title = (i: number) => `Faixa ${String(i + 1).padStart(2, '0')}`

/** A beat over a chord that never stops, so any silence is a fault. */
function track(bpm: number, hz: number) {
  const wav = makeWav({ seconds: TRACK, bpm, sampleRate: 48000, channels: 1, volume: 0.6, chord: [80] })
  const view = new DataView(wav.buffer)
  for (let i = 0; i < (wav.length - 44) / 2; i++) {
    const t = (2 * Math.PI * i) / 48000
    const chord = Math.sin(hz * t) + Math.sin(hz * 1.5 * t)
    view.setInt16(44 + i * 2, view.getInt16(44 + i * 2, true) + Math.round(chord * 4000), true)
  }
  return wav
}

/** Reads a 16-bit stereo WAV without holding all of it. */
async function listen(path: string) {
  let at = 0
  let rest = Buffer.alloc(0)
  let quietSince = 0
  let loudest = 0
  let full = 0
  const gaps: { at: number; seconds: number }[] = []
  for await (const chunk of createReadStream(path, { start: 44 })) {
    const data = Buffer.concat([rest, chunk as Buffer])
    const frames = Math.floor(data.length / 4)
    for (let i = 0; i < frames; i++, at++) {
      const level = Math.max(Math.abs(data.readInt16LE(i * 4)), Math.abs(data.readInt16LE(i * 4 + 2)))
      if (level > loudest) loudest = level
      if (level >= 32767) full++
      if (level > 300) {
        if (at - quietSince > 0.03 * 48000) gaps.push({ at: quietSince / 48000, seconds: (at - quietSince) / 48000 })
        quietSince = at
      }
    }
    rest = data.subarray(frames * 4)
  }
  return { seconds: at / 48000, loudest: loudest / 32767, full, gaps }
}

test(`a show of ${MINUTES} minutes @show`, async ({ page, browser }, info) => {
  const count = Math.ceil((MINUTES * 60) / TURN) + 1
  test.setTimeout((MINUTES + 15) * 60_000)
  const crashes: string[] = []
  page.on('pageerror', (error) => crashes.push(error.message))
  await page.goto('http://localhost:5198/app/index.html')

  const list = page.getByRole('region', { name: 'Músicas' })
  for (let i = 0; i < count; i++) {
    const path = info.outputPath(`${title(i)}.wav`)
    const bpm = 122 + ((i * 5) % 7)
    await writeFile(path, track(bpm, 200 + 20 * i))
    await list.locator('input[type=file]').setInputFiles(path)
  }
  await expect(list.locator('.count')).toHaveText(`${count} músicas`, { timeout: 5 * 60_000 })

  await page.getByRole('button', { name: 'Shows' }).click()
  const shows = page.getByRole('dialog')
  await shows.getByLabel('Casa ou evento').fill('Ensaio')
  await shows.getByRole('button', { name: 'Começar show' }).click()
  await expect(shows.getByText('Gravando o histórico de Ensaio.')).toBeVisible()
  await page.keyboard.press('Escape')

  const failures = async () => Number((await page.getByText(/^Falhas de áudio/).innerText()).split(' ').at(-1))
  const cdp = await browser.newBrowserCDPSession()
  const memory = async () => {
    const { processInfo } = await cdp.send('SystemInfo.getProcessInfo')
    let total = 0
    for (const { id } of processInfo) {
      const status = await readFile(`/proc/${id}/status`, 'utf8').catch(() => '')
      total += Number(/VmRSS:\s+(\d+)/.exec(status)?.[1] ?? 0)
    }
    return Math.round(total / 1024)
  }
  const cuts: Record<string, number> = {}
  let startedAt = 0
  /** Notes in which step the sound was cut. */
  async function step(name: string, work: () => Promise<unknown>) {
    const before = await failures()
    await work()
    const more = (await failures()) - before
    if (more === 0) return
    cuts[name] = (cuts[name] ?? 0) + more
    console.log(`cut ${more}x at ${((performance.now() - startedAt) / 60_000).toFixed(1)} min: ${name}`)
  }
  const load = async (id: Id, i: number) => {
    await list.getByRole('button', { name: new RegExp(`${title(i)}.* ${id}$`) }).click()
    await expect(deck(page, id).locator('.track')).toHaveText(title(i), { timeout: 30_000 })
  }
  const knob = (name: string) => page.getByRole('slider', { name, exact: true })
  const lock = page.getByRole('switch', { name: 'Trava' })
  const crossfader = page.getByRole('slider', { name: 'Crossfader' })

  await load('A', 0)
  await crossfader.press('Home')
  await page.getByRole('button', { name: 'Modo palco' }).click()
  await page.getByRole('button', { name: 'Gravar' }).click()
  await expect(page.getByRole('button', { name: /^Parar gravação/ })).toBeVisible()
  startedAt = performance.now()
  await button(page, 'A', 'Tocar').click()

  let on: Id = 'A'
  const used: number[] = []
  const late: number[] = []
  for (let i = 1; i < count; i++) {
    const from = on
    const to = other(on)
    const due = startedAt + i * TURN * 1000
    await step('load', () => load(to, i))
    // Time that a person would spend listening and preparing.
    await step('play', () => page.waitForTimeout(Math.max(0, due - performance.now() - 40_000)))
    await step('loop', async () => {
      await button(page, from, 'Loop de 4 tempos').click()
      await page.waitForTimeout(4000)
      await button(page, from, 'Loop de 4 tempos').click()
    })
    await step('sync', async () => {
      await button(page, to, 'Tocar').click()
      await button(page, to, 'Sincronizar').click()
      await page.waitForTimeout(1500)
    })
    await expect(deck(page, to).locator('.foot [role=alert]')).toHaveCount(0)
    await step('fade', async () => {
      await knob(`Grave ${to}`).press('Home')
      for (let s = 0; s < FADE_STEPS; s++) {
        await crossfader.press(to === 'B' ? 'PageUp' : 'PageDown')
        if (s === FADE_STEPS / 2) {
          await knob(`Grave ${from}`).press('Home')
          await knob(`Grave ${to}`).dblclick()
        }
        await page.waitForTimeout(1500)
      }
      await crossfader.press(to === 'B' ? 'End' : 'Home')
    })
    await step('effect', async () => {
      await button(page, to, 'FX').click()
      await page.waitForTimeout(3000)
      await button(page, to, 'FX').click()
    })
    await step('stop', async () => {
      await lock.click()
      await button(page, from, 'Pausar').click()
      await lock.click()
      await knob(`Grave ${from}`).dblclick()
    })
    late.push(Math.round((performance.now() - due) / 1000))
    used.push(await memory())
    console.log(`${title(i)} on ${to}: ${await failures()} cuts, ${used.at(-1)} MB`)
    on = to
  }
  const wall = (performance.now() - startedAt) / 1000
  const played = await failures()
  await page.screenshot({ path: info.outputPath('end.png') })
  await page.getByRole('button', { name: /^Parar gravação/ }).click()
  const finished = page.getByRole('dialog')
  const saving = page.waitForEvent('download', { timeout: 120_000 })
  await finished.getByRole('button', { name: 'Baixar WAV' }).click()
  const download = await saving
  const path = info.outputPath('show.wav')
  await download.saveAs(path)
  const tracklist = await finished.locator('.tracklist').innerText()
  const heard = await listen(path)
  console.log(JSON.stringify({ wall, played, cuts, used, late, bytes: (await stat(path)).size, ...heard }))
  console.log(tracklist)

  expect(crashes).toEqual([])
  // Recording starts a moment before the music.
  // The recording has exactly what was played, for as long as it was played.
  expect(Math.abs(heard.seconds - wall)).toBeLessThan(2)
  expect(heard.gaps.filter(({ at }) => at > 0)).toEqual([])
  expect(tracklist.trim().split('\n').map((line) => line.slice(9))).toEqual(Array.from({ length: count - 1 }, (_, i) => title(i)))
})
