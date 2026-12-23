import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { makeWav } from './wav'

const list = (page: Page) => page.getByRole('region', { name: 'Músicas' })
const nav = (page: Page) => page.getByRole('navigation', { name: 'Playlists e pastas' })
const row = (page: Page, title: string) => list(page).getByRole('row').filter({ hasText: title })
const pick = (page: Page, title: string) => page.getByRole('checkbox', { name: `Escolher ${title}`, exact: true })
const open = (page: Page, name: string) => nav(page).getByRole('button', { name: new RegExp(`^${name} ?\\d+$`) })
const options = (page: Page, name: string) => nav(page).getByRole('button', { name: `Opções de ${name}` })
const titles = (page: Page) => list(page).locator('tbody tr:not([aria-hidden]) td:nth-child(3)')
const wav = (name: string, bpm: number, seconds = 12) => ({
  name, mimeType: 'audio/wav', buffer: Buffer.from(makeWav({ seconds, bpm, volume: 0.5 })),
})
const files = (page: Page) => list(page).locator('input[type=file]')

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1000 })
  await page.goto('/')
  await files(page).setInputFiles([wav('Ana.wav', 120), wav('Bia.wav', 122), wav('Cid.wav', 124), wav('Duda.wav', 126)])
  await expect(list(page).locator('.count')).toHaveText('4 músicas', { timeout: 45_000 })
})

test('makes a playlist by choosing, orders it, and keeps it', async ({ page }, info) => {
  await pick(page, 'Bia').click()
  await pick(page, 'Duda').click({ modifiers: ['Shift'] })
  await expect(list(page).getByText('3 escolhidas')).toBeVisible()
  await list(page).getByRole('button', { name: 'Pôr em uma playlist' }).click()
  await page.getByRole('menuitem', { name: 'Nova playlist' }).click()
  await options(page, 'Playlist 1').click()
  await page.getByRole('menuitem', { name: 'Mudar o nome' }).click()
  await nav(page).getByLabel('Nome da playlist').fill('Sunset')
  await page.keyboard.press('Enter')
  await open(page, 'Sunset').click()
  await expect(titles(page)).toHaveText(['Bia', 'Cid', 'Duda'])

  await pick(page, 'Duda').click()
  await page.screenshot({ path: info.outputPath('playlist.png') })
  await list(page).getByRole('button', { name: 'Subir' }).click()
  await expect(titles(page)).toHaveText(['Bia', 'Duda', 'Cid'])
  await list(page).getByRole('button', { name: 'Limpar escolha' }).click()
  await row(page, 'Bia').dragTo(row(page, 'Cid'), { targetPosition: { x: 200, y: 30 } })
  await expect(titles(page)).toHaveText(['Duda', 'Cid', 'Bia'])
  await row(page, 'Bia').dragTo(row(page, 'Duda'), { targetPosition: { x: 200, y: 4 } })
  await expect(titles(page)).toHaveText(['Bia', 'Duda', 'Cid'])

  // Sorted or searched, the places on screen are not the ones in the playlist.
  await pick(page, 'Cid').click()
  await list(page).getByRole('button', { name: 'BPM' }).click()
  await expect(list(page).getByRole('button', { name: 'Subir' })).toBeDisabled()
  await list(page).getByRole('button', { name: 'Tirar da playlist' }).click()
  await expect(titles(page)).toHaveText(['Bia', 'Duda'])

  await page.reload()
  await expect(titles(page)).toHaveCount(4)
  await open(page, 'Sunset').click()
  await expect(titles(page)).toHaveText(['Bia', 'Duda'])

  await options(page, 'Sunset').click()
  await page.getByRole('menuitem', { name: 'Apagar playlist' }).click()
  await nav(page).getByRole('button', { name: 'Apagar' }).click()
  await expect(open(page, 'Sunset')).toHaveCount(0)
  await expect(titles(page)).toHaveCount(4)
})

test('takes tracks dragged from the list, and new files while open', async ({ page }) => {
  await nav(page).getByRole('button', { name: 'Nova playlist' }).click()
  await page.keyboard.press('Escape')
  await expect(list(page).getByText('Esta playlist está vazia')).toBeVisible()
  await files(page).setInputFiles(wav('Eva.wav', 128))
  await expect(titles(page)).toHaveText(['Eva'])
  // The set is another list: what is added there is not for the playlist.
  await page.getByRole('radio', { name: 'Do set' }).click()
  await files(page).setInputFiles(wav('Fia.wav', 130, 13))
  await expect(open(page, 'Biblioteca')).toHaveText(/6$/)
  await expect(open(page, 'Playlist 1')).toHaveText(/1$/)

  await open(page, 'Biblioteca').click()
  await pick(page, 'Ana').click()
  await pick(page, 'Cid').click()
  await row(page, 'Cid').dragTo(open(page, 'Playlist 1'))
  await row(page, 'Bia').dragTo(open(page, 'Playlist 1'))
  await row(page, 'Bia').dragTo(open(page, 'Playlist 1'))
  await expect(open(page, 'Playlist 1')).toHaveText(/4$/)
  await open(page, 'Playlist 1').click()
  await expect(titles(page)).toHaveText(['Eva', 'Ana', 'Cid', 'Bia'])

  const deck = page.getByRole('region', { name: 'Deck A' })
  await row(page, 'Cid').dragTo(deck)
  await expect(deck.locator('.track')).toContainText('Cid')
  // The keyboard still plays the deck after a choice in the list.
  await pick(page, 'Ana').click()
  await page.keyboard.press('a')
  await expect(deck.getByRole('button', { name: 'Pausar' })).toBeVisible()
})

test('turns into a set and goes to rekordbox', async ({ page }) => {
  for (const title of ['Cid', 'Ana']) await pick(page, title).click()
  await list(page).getByRole('button', { name: 'Pôr em uma playlist' }).click()
  await page.getByRole('menuitem', { name: 'Nova playlist' }).click()

  await page.getByRole('button', { name: 'Levar para o rekordbox' }).click()
  const dialog = page.getByRole('dialog', { name: 'Levar para o rekordbox' })
  await dialog.getByRole('combobox', { name: 'O que levar' }).click()
  await page.getByRole('option', { name: 'Playlist: Playlist 1' }).click()
  await dialog.getByLabel(/^Caminho da pasta das músicas avulsas \(2 músicas\)/).fill('D:\\Musicas')
  const saved = page.waitForEvent('download', { timeout: 30_000 })
  await dialog.getByRole('button', { name: 'Criar o arquivo' }).click()
  const xml = await readFile((await (await saved).path())!, 'utf8')
  expect(xml).toMatch(/<NODE[^>]*Name="Playlist 1"[^>]*Entries="2"/)
  await dialog.getByRole('button', { name: /Fechar|Close/ }).last().click()

  await options(page, 'Playlist 1').click()
  await page.getByRole('menuitem', { name: 'Criar um set com ela' }).click()
  await expect(page.getByLabel('Set aberto')).toContainText('Playlist 1')
  await expect(page.locator('.set-items li')).toHaveCount(2)
})
