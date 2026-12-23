import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { makeWav } from './wav'

type Fake = Window & { asked: string[]; tell: (state: unknown) => void }
const tell = (page: Page, state: unknown) => page.evaluate((state) => (window as unknown as Fake).tell(state), state)
const asked = (page: Page) => page.evaluate(() => (window as unknown as Fake).asked)

test.beforeEach(async ({ page }) => {
  // Stands in for the installed program.
  await page.addInitScript(() => {
    const fake = window as unknown as Fake & { kmmProgram: unknown }
    fake.asked = []
    fake.kmmProgram = {
      version: '0.8.0',
      onUpdate: (listener: (state: unknown) => void) => {
        fake.tell = listener
        listener({ phase: 'none' })
      },
      // The real bridge refuses what it cannot copy, such as a click event.
      download: (...given: unknown[]) => (structuredClone(given), fake.asked.push('download')),
      install: (...given: unknown[]) => (structuredClone(given), fake.asked.push('install')),
    }
  })
  await page.goto('/')
})

test('a newer version is offered, downloaded and installed step by step', async ({ page }) => {
  const offer = page.getByRole('button', { name: 'Versão 0.9.0 disponível' })
  await expect(page.getByRole('button', { name: 'Modo palco' })).toBeVisible()
  await expect(offer).toHaveCount(0)
  await tell(page, { phase: 'available', version: '0.9.0' })
  await offer.click()
  const dialog = page.getByRole('dialog', { name: 'Versão 0.9.0' })
  await expect(dialog.getByText('Você usa a 0.8.0.')).toBeVisible()
  await dialog.getByRole('button', { name: 'Baixar' }).click()
  await tell(page, { phase: 'downloading', version: '0.9.0', percent: 41 })
  await expect(dialog.getByText('Baixando: 41%')).toBeVisible()
  await tell(page, { phase: 'failed', version: '0.9.0' })
  await dialog.getByRole('button', { name: 'Tentar de novo' }).click()
  await tell(page, { phase: 'ready', version: '0.9.0' })
  await dialog.getByRole('button', { name: 'Reiniciar e instalar' }).click()
  expect(await asked(page)).toEqual(['download', 'download', 'install'])
})

test('nothing is offered while music plays or on stage', async ({ page }) => {
  const offer = page.getByRole('button', { name: 'Versão 0.9.0 disponível' })
  const deck = page.getByRole('region', { name: 'Deck A' })
  await deck.locator('input[type=file]').setInputFiles({
    name: 'um.wav', mimeType: 'audio/wav', buffer: Buffer.from(makeWav({ seconds: 30, bpm: 120 })),
  })
  await deck.getByRole('button', { name: 'Tocar' }).click()
  await expect(deck.getByRole('button', { name: 'Pausar' })).toBeVisible()
  await tell(page, { phase: 'available', version: '0.9.0' })
  await page.waitForTimeout(500)
  await expect(offer).toHaveCount(0)
  await deck.getByRole('button', { name: 'Pausar' }).click()
  await expect(offer).toBeVisible()
  await page.getByRole('button', { name: 'Modo palco' }).click()
  await expect(offer).toHaveCount(0)
})
