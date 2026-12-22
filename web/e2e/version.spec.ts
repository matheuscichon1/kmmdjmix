import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { makeWav } from './wav'

const list = (page: Page) => page.getByRole('region', { name: 'Músicas' })
const row = (page: Page, title: string) => list(page).getByRole('row').filter({ has: page.getByTitle(title, { exact: true }) })
const dialog = (page: Page) => page.getByRole('dialog')
const about = (page: Page) => dialog(page).getByTestId('about')
const press = (page: Page, name: string) => dialog(page).getByRole('button', { name, exact: true }).last().click() // the header has a Fechar too

async function open(page: Page) {
  await page.goto('/')
  await list(page).locator('input[type=file]').setInputFiles({
    name: 'base.wav', mimeType: 'audio/wav', buffer: Buffer.from(makeWav({ seconds: 40, bpm: 120, volume: 0.5 })),
  })
  await expect(row(page, 'base')).toContainText('120,00', { timeout: 45_000 })
  await row(page, 'base').getByRole('button', { name: 'Editar base' }).click()
  await press(page, 'Criar nova versão')
  await expect(dialog(page).getByRole('button', { name: 'Repetir trecho' })).toBeEnabled()
}

/** Seconds of each click, from the left side of 24-bit sound. */
function clicks(file: Buffer) {
  const times: number[] = []
  for (let at = 44; at + 6 <= file.length; at += 6) {
    const time = (at - 44) / 6 / 48_000
    if (Math.abs(file.readInt16LE(at + 1)) > 3000 && time - (times.at(-1) ?? -1) > 0.1) times.push(time)
  }
  return times
}

test.describe.configure({ timeout: 90_000 })

test('a version is made, kept, changed and deleted, and the original stays', async ({ page }) => {
  await open(page)
  await expect(about(page)).toContainText('Duração 0:40')
  await press(page, 'Repetir trecho') // the first 8 bars, 16 s
  await expect(about(page)).toContainText('Duração 0:56')
  await press(page, 'Cortar trecho')
  await expect(about(page)).toContainText('Duração 0:40')
  await press(page, 'Desfazer')
  await expect(about(page)).toContainText('Duração 0:56')
  await dialog(page).getByLabel('BPM, sem mudar o tom').fill('126')
  await dialog(page).getByLabel('BPM, sem mudar o tom').press('Enter')
  await expect(about(page)).toContainText('126,00 BPM')
  await press(page, 'Salvar como nova versão')
  await expect(dialog(page)).toBeHidden({ timeout: 40_000 })
  await expect(row(page, 'base (edit)')).toContainText('126,00')
  await expect(row(page, 'base (edit)')).toContainText('0:53')
  await expect(row(page, 'base')).toContainText('120,00')

  // The version is kept by the browser; the loose original is not.
  await page.reload()
  const load = row(page, 'base (edit)').getByRole('button', { name: /no deck A/ })
  await load.click()
  await expect(page.getByRole('region', { name: 'Deck A' })).toContainText('de 0:53')
  await list(page).getByRole('button', { name: 'Editar base (edit)' }).click()
  await press(page, 'Mudar esta versão')
  await expect(dialog(page).locator('p[role=status]')).toContainText('Não encontrei o arquivo')
  await expect(dialog(page).getByText('está em um deck')).toBeVisible()
  await press(page, 'Fechar')
  await list(page).getByRole('button', { name: 'Editar base (edit)' }).click()
  await press(page, 'Tirar da lista')
  await press(page, 'Apagar esta versão de vez')
  await expect(list(page).locator('.count')).toHaveText('1 música')
})

test('the exported version stays on the beat across a cut', async ({ page }) => {
  await open(page)
  const from = dialog(page).getByRole('group', { name: 'Trecho de' })
  await from.getByRole('button', { name: '+1 compasso', exact: true }).click()
  await press(page, 'Cortar trecho') // 2 s to 16 s
  await expect(about(page)).toContainText('Duração 0:26')
  const saved = page.waitForEvent('download', { timeout: 40_000 })
  await press(page, 'Exportar WAV')
  const download = await saved
  expect(download.suggestedFilename()).toBe('base (edit).wav')
  const file = await readFile((await download.path())!)
  expect((file.length - 44) / 6 / 48_000).toBeCloseTo(26, 2)
  const times = clicks(file)
  expect(times.length).toBe(52)
  times.forEach((time, i) => expect(Math.abs(time - times[0] - i / 2)).toBeLessThan(0.004))
})

test('a version can be heard, selected by hand, and does not play over a deck', async ({ page }) => {
  await open(page)
  const wave = dialog(page).locator('.version-wave')
  const box = (await wave.boundingBox())!
  await page.mouse.move(box.x + box.width * 0.5, box.y + 50)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.7, box.y + 50, { steps: 4 })
  await page.mouse.up()
  await expect(dialog(page).locator('.version-select').getByText('4 compassos', { exact: true })).toBeVisible()
  await press(page, 'Ouvir do trecho em diante')
  const needle = wave.locator('i')
  await expect(needle).toBeVisible()
  const at = () => needle.evaluate((element: HTMLElement) => parseFloat(element.style.left))
  const first = await at()
  expect(first).toBeGreaterThan(48)
  await expect.poll(at).toBeGreaterThan(first)
  await press(page, 'Parar')
  await expect(needle).toBeHidden()
  await press(page, 'Fechar')

  await row(page, 'base').getByRole('button', { name: /no deck A/ }).click()
  const deck = page.getByRole('region', { name: 'Deck A' })
  await expect(deck).toContainText('de 0:40')
  await deck.getByRole('button', { name: 'Tocar', exact: true }).click()
  await row(page, 'base').getByRole('button', { name: 'Editar base' }).click()
  await press(page, 'Criar nova versão')
  await press(page, 'Ouvir do trecho em diante')
  await expect(dialog(page).locator('p[role=status]')).toContainText('Pause os decks')
})
