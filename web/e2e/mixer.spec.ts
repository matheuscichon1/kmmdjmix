import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { makeWav } from './wav'
import type { WavOptions } from './wav'

const deck = (page: Page, id: 'A' | 'B') => page.getByRole('region', { name: `Deck ${id}` })
const button = (page: Page, id: 'A' | 'B', name: string | RegExp) =>
  deck(page, id).getByRole('button', { name })

async function choose(page: Page, id: 'A' | 'B', name: string, options: WavOptions) {
  const file = { name: `${name}.wav`, mimeType: 'audio/wav', buffer: Buffer.from(makeWav(options)) }
  await deck(page, id).locator('input[type=file]').setInputFiles(file)
  await expect(deck(page, id).locator('.track')).toHaveText(name)
}

/** 120 BPM from the very start, so a beat is half a second. */
async function withGrid(page: Page, id: 'A' | 'B', name: string, seconds = 60) {
  await choose(page, id, name, { seconds, bpm: 120 })
  await deck(page, id).getByLabel('BPM').fill('120')
  await button(page, id, 'Marcar tempo 1 aqui').click()
}

const seconds = async (page: Page, id: 'A' | 'B') => {
  const [minutes, rest] = (await deck(page, id).locator('.elapsed').innerText()).split(':')
  return Number(minutes) * 60 + Number(rest.replace(',', '.'))
}

test.beforeEach(({ page }) => page.goto('/'))

test('cues are set on the beat, jump, and survive a reload', async ({ page }) => {
  await withGrid(page, 'A', 'faixa')
  // The suggestions become the person's own cues with the first change.
  await expect(button(page, 'A', /^Cue 1: Intro.*sugerido$/)).toBeVisible()
  await deck(page, 'A').getByRole('slider', { name: 'Posição' }).press('PageUp')
  await expect.poll(() => seconds(page, 'A')).toBeGreaterThan(1)
  const placed = await seconds(page, 'A')
  await button(page, 'A', 'Marcar cue 8 aqui').click()
  const cue = button(page, 'A', /^Cue 8: Cue 8 em/)
  await expect(cue).toBeVisible()
  await button(page, 'A', /^Cue 1: Intro/).click()
  await expect.poll(() => seconds(page, 'A')).toBe(0)
  await cue.click()
  await expect.poll(async () => Math.abs((await seconds(page, 'A')) - placed)).toBeLessThan(0.3)

  await page.reload()
  await choose(page, 'A', 'faixa', { seconds: 60, bpm: 120 })
  await expect(button(page, 'A', /^Cue 8: Cue 8 em/)).toBeVisible()
  await expect(button(page, 'A', /^Cue 1: Intro em 0:00,0$/)).toBeVisible()
  await deck(page, 'A').locator('.pad').nth(7).hover()
  await button(page, 'A', 'Apagar cue 8').click()
  await expect(button(page, 'A', 'Marcar cue 8 aqui')).toBeVisible()
})

test('a loop holds the track until it is released', async ({ page }) => {
  await withGrid(page, 'A', 'faixa')
  await button(page, 'A', 'Tocar').click()
  await page.waitForTimeout(700)
  const loop = button(page, 'A', 'Loop de 2 tempos')
  await loop.click()
  await expect(loop).toHaveAttribute('aria-pressed', 'true')
  const from = await seconds(page, 'A')
  await page.waitForTimeout(3000)
  expect(await seconds(page, 'A')).toBeLessThan(from + 1.3)
  await loop.click()
  await expect(loop).toHaveAttribute('aria-pressed', 'false')
  await expect.poll(() => seconds(page, 'A')).toBeGreaterThan(from + 2)
})

test('loops need a BPM and must fit', async ({ page }) => {
  await choose(page, 'A', 'sem grid', { seconds: 21 })
  await expect(button(page, 'A', 'Loop de 4 tempos')).toBeDisabled()
  await withGrid(page, 'B', 'curta', 5)
  await button(page, 'B', 'Loop de 32 tempos').click()
  await expect(page.getByText('Não cabe um loop deste tamanho aqui.', { exact: true })).toBeVisible()
})

test('knobs turn with keys and by dragging, and go back with a double click', async ({ page }) => {
  const low = page.getByRole('slider', { name: 'Grave A' })
  await low.press('Home')
  await expect(low).toHaveAttribute('aria-valuetext', 'cortado')
  await low.dblclick()
  await expect(low).toHaveAttribute('aria-valuetext', '0 dB')
  const box = (await low.boundingBox())!
  await page.mouse.move(box.x + 10, box.y + 10)
  await page.mouse.down()
  await page.mouse.move(box.x + 10, box.y - 200)
  await page.mouse.up()
  await expect(low).toHaveAttribute('aria-valuetext', '+6 dB')
})

test('the keyboard drives the decks, but not while typing', async ({ page }) => {
  await withGrid(page, 'A', 'faixa')
  await deck(page, 'A').getByLabel('BPM').press('a')
  await expect(button(page, 'A', 'Tocar')).toBeVisible()
  await deck(page, 'A').getByLabel('BPM').fill('120')
  await deck(page, 'A').getByLabel('BPM').blur()
  await page.keyboard.press('a')
  await expect(button(page, 'A', 'Pausar')).toBeVisible()
  await page.keyboard.press('d')
  await expect(button(page, 'A', 'Loop de 4 tempos')).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('f')
  await expect(button(page, 'A', 'FX')).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Atalhos' }).click()
  await page.keyboard.press('a')
  await page.keyboard.press('Escape')
  await expect(button(page, 'A', 'Pausar')).toBeVisible()
})

test('on stage, the lock protects a playing deck only', async ({ page }) => {
  await withGrid(page, 'A', 'faixa')
  await button(page, 'A', 'Tocar').click()
  await page.getByRole('button', { name: 'Modo palco' }).click()
  await expect(button(page, 'A', 'Pausar')).toBeDisabled()
  await page.keyboard.press('a')
  await expect(page.getByText(/trava ligada/).first()).toBeVisible()
  const other = page.getByRole('region', { name: 'Músicas' }).getByRole('button', { name: 'Carregar faixa no deck A' })
  await other.click()
  await page.waitForTimeout(500)
  await expect(button(page, 'A', 'Pausar')).toBeVisible()
  await choose(page, 'B', 'outra', { seconds: 20 })
  await expect(button(page, 'B', 'Tocar')).toBeEnabled()
  await page.getByRole('switch', { name: 'Trava' }).click()
  await button(page, 'A', 'Pausar').click()
  await expect(button(page, 'A', 'Tocar')).toBeVisible()
  await page.getByRole('button', { name: 'Sair do modo palco' }).click()
  await expect(page.getByRole('button', { name: 'Atalhos' })).toBeVisible()
})

test('on stage, the lock lets go of a playing deck that nobody hears', async ({ page }) => {
  await choose(page, 'A', 'faixa', { seconds: 60 })
  await button(page, 'A', 'Tocar').click()
  await page.getByRole('button', { name: 'Modo palco' }).click()
  const pause = button(page, 'A', 'Pausar')
  const crossfader = page.getByRole('slider', { name: 'Crossfader' })
  const volume = page.getByRole('slider', { name: 'Volume A' })
  await expect(pause).toBeDisabled()

  await crossfader.press('End')
  await expect(pause).toBeEnabled()
  await crossfader.press('PageDown') // Heard again, however softly.
  await expect(pause).toBeDisabled()

  await crossfader.press('Home')
  await expect(pause).toBeDisabled()
  await volume.press('Home')
  await expect(pause).toBeEnabled()
  await page.keyboard.press('a')
  await expect(button(page, 'A', 'Tocar')).toBeVisible()
})

test('on stage, a notebook screen shows several tracks of the list at once', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  await page.getByRole('button', { name: 'Modo palco' }).click()
  const rows = (await page.locator('.rows').boundingBox())!
  const [header, row] = [32, 36]
  expect(rows.height).toBeGreaterThanOrEqual(header + 5 * row)
  expect(rows.y + rows.height).toBeLessThanOrEqual(768)
  const faders = (await page.getByRole('region', { name: 'Mixer' }).boundingBox())!
  expect(faders.y + faders.height).toBeLessThanOrEqual(rows.y)
})

test('a cue gets another name, and keeps it', async ({ page }) => {
  await withGrid(page, 'A', 'faixa')
  await button(page, 'A', 'Marcar cue 3 aqui').click()
  const field = deck(page, 'A').getByRole('textbox', { name: 'Nome do cue 3' })
  await button(page, 'A', /^Cue 3: Cue 3/).click({ button: 'right' })
  await expect(field).toBeFocused()
  await field.fill('Vocal')
  await field.press('Escape')
  await button(page, 'A', /^Cue 3: Cue 3/).press('F2')
  await field.fill('  Refrão ')
  await field.press('Enter')
  await expect(button(page, 'A', /^Cue 3: Refrão em/)).toBeVisible()
  await button(page, 'A', /^Cue 3: Refrão em/).press('F2')
  await field.fill(' ')
  await field.press('Enter')
  await expect(button(page, 'A', /^Cue 3: Refrão em/)).toBeVisible()
})

test('records the mix with its tracklist', async ({ page }) => {
  test.setTimeout(90_000)
  await choose(page, 'A', 'primeira', { seconds: 60 })
  await page.getByRole('button', { name: 'Gravar' }).click()
  await page.waitForTimeout(2000)
  await button(page, 'A', 'Tocar').click()
  await page.waitForTimeout(32_000)
  await page.getByRole('button', { name: /^Parar gravação/ }).click()
  await expect(page.locator('.tracklist')).toHaveText(/^00:00:0[2-3] primeira\s*$/)
  const wait = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Baixar WAV' }).click()
  const file = await readFile((await (await wait).path())!)
  const samples = new Int16Array(file.buffer, file.byteOffset + 44, (file.length - 44) >> 1)
  const length = samples.length / 2 / 48_000
  expect(length).toBeGreaterThan(33)
  expect(length).toBeLessThan(37)
  const loudest = (from: number, to: number) =>
    samples.subarray(from * 96_000, to * 96_000).reduce((peak, x) => Math.max(peak, Math.abs(x)), 0)
  expect(loudest(0, 1)).toBe(0)
  // Even volume brings this loud tone down.
  expect(loudest(20, 21)).toBeGreaterThan(2000)
  await page.getByRole('button', { name: 'Fechar', exact: true }).click()
  await page.getByRole('button', { name: 'Fechar e apagar' }).click()
  await expect(page.getByRole('button', { name: 'Gravar' })).toBeVisible()
})
