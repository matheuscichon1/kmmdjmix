import { expect, test } from '@playwright/test'
import { makeWav } from './wav'

test('the built app reads and plays a track', async ({ page }) => {
  await page.goto('http://localhost:5198/app/index.html')
  const list = page.getByRole('region', { name: 'Músicas' })
  await list.locator('input[type=file]').setInputFiles({
    name: 'Lua.wav',
    mimeType: 'audio/wav',
    buffer: Buffer.from(makeWav({ seconds: 30, bpm: 124 })),
  })
  await expect(list.getByRole('row').filter({ hasText: 'Lua' })).toContainText('124,0', {
    timeout: 20_000,
  })
  await list.getByRole('button', { name: 'Carregar Lua no deck A' }).click()
  const deck = page.getByRole('region', { name: 'Deck A' })
  await deck.getByRole('button', { name: 'Tocar' }).click()
  const position = deck.getByRole('slider', { name: 'Posição' })
  await expect.poll(async () => Number(await position.getAttribute('aria-valuenow'))).toBeGreaterThan(0.5)
})
