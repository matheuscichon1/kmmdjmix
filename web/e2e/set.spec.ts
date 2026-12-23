import { expect, test } from '@playwright/test'
import type { Download, Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { makeWav } from './wav'

const library = (page: Page) => page.getByRole('region', { name: 'Músicas' })
const view = (page: Page) => page.getByRole('region', { name: 'Set', exact: true })
const order = (page: Page) => view(page).getByRole('list', { name: 'Ordem do set' })
const names = (page: Page) => order(page).locator('.name').allInnerTexts()
const status = (page: Page) => view(page).getByRole('alert')
const button = (page: Page, name: string) => view(page).getByRole('button', { name, exact: true })

/** Adds clicking tracks and waits for their tempo. */
async function addTracks(page: Page, tracks: [name: string, bpm: number, seconds?: number][]) {
  // One at a time: the browser takes at most 50 MB at once.
  for (const [i, [name, bpm, seconds = 40]] of tracks.entries())
    await library(page).locator('input[type=file]').setInputFiles({
      name: `${name}.wav`, mimeType: 'audio/wav', buffer: Buffer.from(makeWav({ seconds, bpm, volume: 1 - i / 50 })), // equal files are one track
    })
  const count = tracks.length === 1 ? '1 música' : `${tracks.length} músicas`
  await expect(library(page).locator('.count')).toHaveText(count, { timeout: 45_000 })
  await page.getByRole('button', { name: 'Set', exact: true }).click()
  for (const [name] of tracks) {
    await library(page).getByRole('button', { name: `Pôr ${name} no set` }).click()
    await expect(order(page).locator('.name').last()).toHaveText(name)
  }
}

async function wavOf(download: Download) {
  const file = await readFile((await download.path())!)
  return { file, header: new DataView(file.buffer, file.byteOffset, 44) }
}

/** Seconds of each click, from the left side of 16-bit sound. */
function clicks(file: Buffer, rate: number) {
  const samples = new Int16Array(file.buffer.slice(file.byteOffset + 44, file.byteOffset + file.length))
  const times: number[] = []
  for (let i = 0; i < samples.length; i += 2)
    if (Math.abs(samples[i]) > 3000 && i / 2 / rate - (times.at(-1) ?? -1) > 0.1) times.push(i / 2 / rate)
  return times
}

// Previews play in real time.
test.describe.configure({ timeout: 120_000 })
test.beforeEach(({ page }) => page.goto('/'))

test('a set is ordered, undone and kept', async ({ page }) => {
  await addTracks(page, [['um', 120], ['dois', 125], ['três', 122]])
  expect(await names(page)).toEqual(['um', 'dois', 'três'])
  await view(page).getByRole('button', { name: 'Subir três' }).click()
  expect(await names(page)).toEqual(['um', 'três', 'dois'])
  await order(page).getByRole('listitem').first().dragTo(order(page).getByRole('listitem').last())
  expect(await names(page)).toEqual(['três', 'dois', 'um'])
  await button(page, 'Desfazer').click()
  await view(page).getByRole('button', { name: 'Tirar dois do set' }).click()
  await page.keyboard.press('Control+z')
  await page.keyboard.press('Control+Shift+z')
  expect(await names(page)).toEqual(['um', 'três'])
  await view(page).getByLabel('Nome do set').fill('Sábado')
  await view(page).getByLabel('Nome do set').press('Enter')
  // No one reloads in the same instant, before the browser has written it down.
  const kept = () =>
    page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve) => {
        const request = indexedDB.open('kmmdjmix')
        request.onsuccess = () => resolve(request.result)
      })
      const sets = await new Promise<{ name: string }[]>((resolve) => {
        const request = db.transaction('sets').objectStore('sets').getAll()
        request.onsuccess = () => resolve(request.result)
      })
      db.close()
      return sets.map(({ name }) => name)
    })
  await expect.poll(kept, { timeout: 2000 }).toEqual(['Sábado'])

  await page.reload()
  await page.getByRole('button', { name: 'Set', exact: true }).click()
  await expect(view(page).getByLabel('Set aberto').locator('option:checked')).toHaveText('Sábado')
  expect(await names(page)).toEqual(['um', 'três'])
  await button(page, 'Apagar set').click()
  await button(page, 'Apagar').click()
  await expect(view(page).getByText('para começar um set')).toBeVisible()
})

test('points and transitions change the length', async ({ page }) => {
  await addTracks(page, [['um', 120], ['dois', 120]])
  const total = view(page).locator('.set-total')
  await order(page).getByRole('button', { name: /um/ }).first().click()
  const seconds = async () => {
    const [hours, minutes, rest] = (await total.innerText()).split(':').map(Number)
    return hours * 3600 + minutes * 60 + rest
  }
  await view(page).getByLabel('Duração da transição').selectOption('2')
  const long = await seconds()
  await view(page).getByLabel('Duração da transição').selectOption('4')
  await expect.poll(async () => long - (await seconds())).toBe(4) // two bars more together
  await view(page).getByLabel('Tipo de transição').selectOption('cut')
  await expect.poll(async () => (await seconds()) - long).toBe(4)
  const exit = view(page).getByRole('group', { name: 'Começa a sair em' })
  await exit.getByRole('button', { name: '−8 compassos' }).click()
  const before = await exit.locator('output').innerText()
  await exit.getByRole('button', { name: /voltar ao sugerido/ }).click()
  await expect(exit.locator('output')).not.toHaveText(before)
})

test('plays a transition, and never over a playing deck', async ({ page }) => {
  await addTracks(page, [['um', 120], ['dois', 125]])
  await order(page).getByRole('button', { name: /um/ }).first().click()
  await view(page).getByLabel('Duração da transição').selectOption('2')
  await button(page, 'Ouvir a transição').click()
  const position = view(page).getByRole('slider', { name: 'Ouvir a partir de' })
  await expect(button(page, 'Parar')).toBeVisible()
  await expect(position).toHaveAttribute('aria-valuetext', '00:00:36', { timeout: 40_000 })
  await expect(button(page, 'Ouvir o set')).toBeVisible({ timeout: 30_000 }) // stops by itself

  await button(page, 'Ouvir o set').click()
  await expect(position).toHaveAttribute('aria-valuetext', '00:00:02', { timeout: 15_000 })
  await view(page).getByLabel('Duração da transição').selectOption('4')
  await expect(button(page, 'Ouvir o set')).toBeVisible() // what played is no longer the set

  await page.getByRole('button', { name: 'Mixar' }).click()
  await library(page).getByRole('button', { name: 'Carregar um no deck A' }).click()
  await page.getByRole('region', { name: 'Deck A' }).getByRole('button', { name: 'Tocar' }).click()
  await page.getByRole('button', { name: 'Set', exact: true }).click()
  await button(page, 'Ouvir o set').click()
  await expect(status(page)).toHaveText('Pause os decks antes de ouvir o set.')
})

test('reading new tracks waits while the set plays', async ({ page }) => {
  await addTracks(page, [['um', 120]])
  await button(page, 'Ouvir o set').click()
  const position = view(page).getByRole('slider', { name: 'Ouvir a partir de' })
  await expect(position).toHaveAttribute('aria-valuetext', '00:00:01', { timeout: 15_000 })
  await library(page).locator('input[type=file]').setInputFiles({
    name: 'dois.wav', mimeType: 'audio/wav', buffer: Buffer.from(makeWav({ seconds: 20, bpm: 125 })),
  })
  const count = library(page).locator('.count')
  await expect(count).toContainText('falta 1')
  await page.waitForTimeout(8000)
  await expect(count).toContainText('falta 1')
  await button(page, 'Parar').click()
  await expect(count).toHaveText('2 músicas', { timeout: 20_000 })
})

test('rehearses every transition and stops', async ({ page }) => {
  await addTracks(page, [['um', 120, 60], ['dois', 125, 60], ['três', 122, 60]])
  for (const name of [/um/, /dois/]) {
    await order(page).getByRole('button', { name }).first().click()
    await view(page).getByLabel('Duração da transição').selectOption('1')
  }
  await button(page, 'Ensaiar transições').click()
  const time = async () =>
    Number(await view(page).getByRole('slider', { name: 'Ouvir a partir de' }).inputValue())
  await expect.poll(time, { timeout: 15_000 }).toBeGreaterThan(40)
  // The second mix is near 115 s, so it must skip there.
  await expect.poll(time, { timeout: 45_000 }).toBeGreaterThan(95)
  await expect(button(page, 'Ouvir o set')).toBeVisible({ timeout: 50_000 })
  await expect(status(page)).toHaveCount(0)
})

test('exports what was planned, on the beat', async ({ page }) => {
  // Without a place to choose, as inside another page.
  await page.evaluate(() => {
    ;(window as any).showSaveFilePicker = () => Promise.reject(new DOMException('', 'SecurityError'))
  })
  await addTracks(page, [['um', 120], ['dois', 125], ['três', 120]])
  for (const name of [/um/, /dois/]) {
    await order(page).getByRole('button', { name }).first().click()
    await view(page).getByLabel('Duração da transição').selectOption('4')
  }
  await view(page).getByLabel('Voltar ao BPM de cada música').uncheck()
  await button(page, 'Exportar').click()
  const dialog = page.getByRole('dialog')
  const planned = /00:0(\d):(\d\d)/.exec(await dialog.innerText())!
  await dialog.getByRole('button', { name: 'Exportar WAV' }).click()
  await expect(dialog.getByText('Agora baixe o arquivo')).toBeVisible({ timeout: 60_000 })
  const wait = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Baixar WAV' }).click()
  const { file, header } = await wavOf(await wait)
  expect(header.getUint32(24, true)).toBe(44_100)
  expect(header.getUint32(40, true)).toBe(file.length - 44)
  const seconds = (file.length - 44) / 4 / 44_100
  expect(Math.abs(seconds - Number(planned[1]) * 60 - Number(planned[2]))).toBeLessThan(1.1)
  const times = clicks(file, 44_100)
  expect(times.length).toBeGreaterThan(180)
  for (let i = 1; i < times.length; i++) expect(Math.abs(times[i] - times[i - 1] - 0.5)).toBeLessThan(0.012)

  const list = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Baixar tracklist' }).click()
  expect(await readFile((await (await list).path())!, 'utf8')).toMatch(/^00:00:00 um\n00:00:\d\d dois\n00:0\d:\d\d três\n$/)

  // Inside another page, which saves files for the app but takes no WAV.
  await page.evaluate(() => {
    const save = async ({ filename }: { filename: string }) => void ((window as any).saved = filename)
    ;(window as any).claude = { use: async () => ({ save }) }
  })
  await dialog.getByRole('button', { name: 'Baixar WAV' }).click()
  await expect.poll(() => page.evaluate(() => (window as any).saved)).toBe('Set 1.zip')
})

test('writes to the disk, and a cancelled export leaves nothing', async ({ page }) => {
  await page.evaluate(() => {
    ;(window as any).showSaveFilePicker = async () =>
      (await navigator.storage.getDirectory()).getFileHandle('set.wav', { create: true })
  })
  const saved = () =>
    page.evaluate(async () => {
      const file = await (await (await navigator.storage.getDirectory()).getFileHandle('set.wav')).getFile()
      const view = new DataView(await file.arrayBuffer())
      return { size: file.size, bits: file.size ? view.getUint16(34, true) : 0, data: file.size ? view.getUint32(40, true) : 0 }
    })
  await addTracks(page, [['um', 120], ['dois', 125]])
  await button(page, 'Exportar').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Exportar WAV' }).click()
  await expect(dialog.getByText(/[1-9]\d*%/)).toBeVisible()
  await dialog.getByRole('button', { name: 'Cancelar exportação' }).click()
  await expect(dialog.getByText(/cancelada/)).toBeVisible()
  expect((await saved()).size).toBe(0)

  await dialog.getByLabel('Resolução').selectOption('24')
  await dialog.getByRole('button', { name: 'Exportar WAV' }).click()
  await expect(dialog.getByText(/^Pronto/)).toBeVisible({ timeout: 45_000 })
  const { size, bits, data } = await saved()
  expect(bits).toBe(24)
  expect(data).toBe(size - 44)
  expect(size).toBeGreaterThan(44_100 * 6 * 40)
})

test('proposes a set and follows it while mixing', async ({ page }) => {
  await addTracks(page, [['um', 122, 80], ['dois', 124, 80], ['três', 126, 80], ['longe', 90, 80]])
  await button(page, 'Montar por duração').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Minutos').fill('5')
  await dialog.getByLabel('Minutos').blur()
  await dialog.getByRole('button', { name: 'Montar', exact: true }).click()
  if (await dialog.isVisible()) await dialog.getByRole('button', { name: 'Montar', exact: true }).click()
  await expect(view(page).getByLabel('Set aberto').locator('option:checked')).toHaveText('Set de 5 min')
  expect(await names(page)).toHaveLength(3)
  expect(await names(page)).not.toContain('longe')
  await page.getByRole('button', { name: 'Mixar' }).click()
  await library(page).getByText('Do set', { exact: true }).click()
  await expect(library(page).getByText(/^1ª/)).toBeVisible()
  await expect(library(page).getByRole('button', { name: /no deck A$/ })).toHaveCount(3)
})
