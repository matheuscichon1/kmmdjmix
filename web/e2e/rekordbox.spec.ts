import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { readFile, writeFile } from 'node:fs/promises'
import { makeWav } from './wav'

const list = (page: Page) => page.getByRole('region', { name: 'Músicas' })
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Levar para o rekordbox' })
const wav = (name: string, bpm: number) => ({
  name, mimeType: 'audio/wav', buffer: Buffer.from(makeWav({ seconds: 40, bpm, volume: 0.5 })),
})

test('takes a set, its cues and a saved loop to rekordbox', async ({ page }, info) => {
  test.setTimeout(90_000)
  await page.goto('/')
  await list(page).locator('input[type=file]').setInputFiles([wav('um & dois.wav', 120), wav('três.wav', 124)])
  await expect(list(page).locator('.count')).toHaveText('2 músicas', { timeout: 45_000 })

  const deck = page.getByRole('region', { name: 'Deck A' })
  await page.getByRole('button', { name: 'Carregar um & dois no deck A' }).click()
  await expect(deck.getByRole('button', { name: /^Cue 1: Intro/ })).toBeVisible({ timeout: 15_000 })
  await deck.getByRole('button', { name: 'Loop de 4 tempos' }).click()
  await deck.getByRole('button', { name: 'Guardar este loop no cue 8' }).click()
  await deck.getByRole('button', { name: 'Loop de 4 tempos' }).click() // off
  await deck.getByRole('button', { name: /^Loop 8:/ }).click()
  await expect(deck.getByRole('button', { name: 'Loop de 4 tempos' })).toHaveAttribute('aria-pressed', 'true')

  await page.getByRole('button', { name: 'Set', exact: true }).click()
  for (const title of ['três', 'um & dois']) await page.getByRole('button', { name: `Pôr ${title} no set` }).click()
  await page.getByRole('button', { name: 'Levar para o rekordbox' }).click()
  const create = dialog(page).getByRole('button', { name: 'Criar o arquivo' })
  await expect(create).toBeDisabled()
  const path = dialog(page).getByLabel(/^Caminho da pasta das músicas avulsas/)
  await path.fill('Músicas')
  await expect(dialog(page).locator('p[role=alert]')).toContainText('caminho completo')
  await path.fill('"D:\\Músicas"')
  await expect(dialog(page).locator('p[role=alert]')).toBeHidden()
  const saved = page.waitForEvent('download', { timeout: 30_000 })
  await create.click()
  const xml = await readFile((await (await saved).path())!, 'utf8')
  if (process.env.KEEP_XML) await writeFile(process.env.KEEP_XML, xml)
  await page.screenshot({ path: info.outputPath('dialog.png') })
  await expect(dialog(page).getByText('Pronto: rekordbox.xml, com 2 músicas.')).toBeVisible()

  const found = await page.evaluate((xml) => {
    const file = new DOMParser().parseFromString(xml, 'text/xml')
    const all = (query: string, name: string) => [...file.querySelectorAll(query)].map((node) => node.getAttribute(name))
    return {
      locations: all('COLLECTION > TRACK', 'Location'), titles: all('COLLECTION > TRACK', 'Name'),
      bpm: all('TEMPO', 'Bpm').map(Number), order: all('NODE[Type="1"] > TRACK', 'Key'),
      loops: all('POSITION_MARK[Type="4"][Num="7"]', 'Name'), intros: all('POSITION_MARK[Num="0"]', 'Name'),
      enters: all('POSITION_MARK[Num="-1"]', 'Name').filter((name) => name === 'Entra').length,
    }
  }, xml)
  expect(found.titles).toEqual(['três', 'um & dois'])
  expect(found.locations).toEqual(['file://localhost/D:/M%C3%BAsicas/tr%C3%AAs.wav', 'file://localhost/D:/M%C3%BAsicas/um%20%26%20dois.wav'])
  expect(found.bpm[0]).toBeCloseTo(124, 1)
  expect(found.bpm[1]).toBeCloseTo(120, 1)
  expect(found).toMatchObject({ order: ['1', '2'], loops: ['Loop 8'], intros: ['Intro', 'Intro'], enters: 2 })
})

test('saves versions in a folder and remembers the paths', async ({ page }) => {
  test.setTimeout(90_000)
  await page.goto('/')
  await list(page).locator('input[type=file]').setInputFiles(wav('base.wav', 120))
  await expect(list(page).getByRole('row').nth(1)).toContainText('120,00', { timeout: 45_000 })
  await page.getByRole('button', { name: 'Editar base' }).click()
  await page.getByRole('button', { name: 'Criar nova versão' }).click()
  await page.getByRole('button', { name: 'Cortar trecho' }).click()
  await page.getByRole('button', { name: 'Salvar como nova versão' }).click()
  await expect(list(page).locator('.count')).toHaveText('2 músicas', { timeout: 40_000 })
  await page.evaluate(() =>
    Object.assign(window, {
      showDirectoryPicker: async () => (await navigator.storage.getDirectory()).getDirectoryHandle('Show', { create: true }),
    }),
  )
  await page.getByRole('button', { name: 'Levar para o rekordbox' }).click()
  await dialog(page).getByRole('button', { name: 'Salvar versões em uma pasta' }).click()
  await expect(dialog(page).getByText('cole abaixo o caminho da pasta Show')).toBeVisible()
  await dialog(page).getByLabel(/^Caminho da pasta das versões/).fill('/Volumes/Show')
  const saved = page.waitForEvent('download', { timeout: 30_000 })
  await dialog(page).getByRole('button', { name: 'Criar o arquivo' }).click()
  const xml = await readFile((await (await saved).path())!, 'utf8')
  await expect(dialog(page).getByText('Ficaram de fora, sem caminho: 1 música.')).toBeVisible()
  const size = await page.evaluate(async () => {
    const show = await (await navigator.storage.getDirectory()).getDirectoryHandle('Show')
    const folder = await show.getDirectoryHandle('kmmdjmix')
    return (await (await folder.getFileHandle('base (edit).wav')).getFile()).size
  })
  expect(size).toBeGreaterThan(1_000_000)
  expect(xml).toContain(`Size="${size}"`)
  expect(xml).toContain('Location="file://localhost/Volumes/Show/kmmdjmix/base%20(edit).wav"')
  await page.reload()
  await page.getByRole('button', { name: 'Levar para o rekordbox' }).click()
  await expect(dialog(page).getByLabel(/^Caminho da pasta das versões/)).toHaveValue('/Volumes/Show')
})
