import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { makeWav } from './wav'
import type { WavOptions } from './wav'

const deck = (page: Page, id: 'A' | 'B') => page.getByRole('region', { name: `Deck ${id}` })

async function choose(page: Page, id: 'A' | 'B', name: string, options: WavOptions) {
  const file = { name, mimeType: 'audio/wav', buffer: Buffer.from(makeWav(options)) }
  await deck(page, id).getByLabel('Escolher música').setInputFiles(file)
  await expect(deck(page, id).getByText(name)).toBeVisible()
}

const position = async (page: Page, id: 'A' | 'B') =>
  Number(await deck(page, id).getByLabel('Posição').inputValue())

test.beforeEach(({ page }) => page.goto('/'))

test('loads, plays and changes speed', async ({ page }) => {
  await choose(page, 'A', 'faixa.wav', { seconds: 60 })
  await deck(page, 'A').getByLabel('Velocidade').fill('8')
  await expect(deck(page, 'A').getByText('+8,0%')).toBeVisible()
  await deck(page, 'A').getByRole('button', { name: 'Tocar' }).click()
  await page.waitForTimeout(500)
  const measure = () =>
    page.evaluate(() => ({
      at: performance.now() / 1000,
      position: Number(document.querySelector<HTMLInputElement>('[aria-label="Posição"]')!.value),
    }))
  const before = await measure()
  await page.waitForTimeout(3000)
  const after = await measure()
  const rate = (after.position - before.position) / (after.at - before.at)
  expect(Math.abs(rate - 1.08)).toBeLessThan(0.05)
  await deck(page, 'A').getByRole('button', { name: 'Pausar' }).click()
  await expect(deck(page, 'A').getByRole('button', { name: 'Tocar' })).toBeVisible()
})

test('sync explains missing BPM', async ({ page }) => {
  await choose(page, 'A', 'a.wav', { seconds: 20 })
  await choose(page, 'B', 'b.wav', { seconds: 20 })
  await deck(page, 'B').getByRole('button', { name: 'Sincronizar' }).click()
  await expect(
    page.getByText('Informe o BPM e marque o tempo 1 nos dois decks.', { exact: true }),
  ).toBeVisible()
  await expect(deck(page, 'B').getByText('0,0%')).toBeVisible()
})

async function twoGrids(page: Page, a: string, b: string) {
  for (const [id, bpm] of [['A', a], ['B', b]] as const) {
    await choose(page, id, `${id}.wav`, { seconds: 30, bpm: Number(bpm) })
    await deck(page, id).getByLabel('BPM').fill(bpm)
    await deck(page, id).getByRole('button', { name: 'Marcar tempo 1 aqui' }).click()
  }
}

test('sync aligns two decks', async ({ page }) => {
  await twoGrids(page, '124', '128')
  await deck(page, 'A').getByRole('button', { name: 'Tocar' }).click()
  await page.waitForTimeout(300)
  await deck(page, 'B').getByRole('button', { name: 'Tocar' }).click()
  await deck(page, 'B').getByRole('button', { name: 'Sincronizar' }).click()
  await expect(deck(page, 'B').getByText('-3,1%')).toBeVisible()
  await expect(deck(page, 'A').getByText('0,0%')).toBeVisible()
})

test('sync refuses distant BPMs', async ({ page }) => {
  await twoGrids(page, '60', '170')
  await deck(page, 'B').getByRole('button', { name: 'Sincronizar' }).click()
  await expect(
    page.getByText('Os BPMs são distantes demais para sincronizar.', { exact: true }),
  ).toBeVisible()
})

test('changing the BPM after marking the first beat still syncs', async ({ page }) => {
  await twoGrids(page, '124', '100')
  await deck(page, 'B').getByLabel('BPM').fill('128,0')
  await deck(page, 'B').getByRole('button', { name: 'Sincronizar' }).click()
  await expect(deck(page, 'B').getByText('-3,1%')).toBeVisible()
})

test('bad file keeps previous track', async ({ page }) => {
  await choose(page, 'A', 'boa.wav', { seconds: 5 })
  await deck(page, 'A')
    .getByLabel('Escolher música')
    .setInputFiles({ name: 'ruim.mp3', mimeType: 'audio/mpeg', buffer: Buffer.from('nada') })
  await expect(
    page.getByText('Não consegui abrir este arquivo. Tente MP3, WAV, FLAC ou M4A.', {
      exact: true,
    }),
  ).toBeVisible()
  await expect(deck(page, 'A').getByText('boa.wav')).toBeVisible()
  await expect(deck(page, 'A').getByRole('button', { name: 'Tocar' })).toBeEnabled()
})

test('accepts a dropped file', async ({ page }) => {
  const bytes = [...makeWav({ seconds: 1, sampleRate: 8000, channels: 1 })]
  const data = await page.evaluateHandle((content) => {
    const transfer = new DataTransfer()
    transfer.items.add(new File([new Uint8Array(content)], 'solta.wav', { type: 'audio/wav' }))
    return transfer
  }, bytes)
  await deck(page, 'B').dispatchEvent('drop', { dataTransfer: data })
  await expect(deck(page, 'B').getByText('solta.wav')).toBeVisible()
})

test('works with keyboard only', async ({ page }) => {
  await choose(page, 'A', 'a.wav', { seconds: 20 })
  await choose(page, 'B', 'b.wav', { seconds: 20 })
  const reached = new Set<string>()
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press('Tab')
    reached.add(
      await page.evaluate(() => {
        const element = document.activeElement!
        const deck = element.closest('section')?.getAttribute('aria-label') ?? ''
        const input = element as HTMLInputElement
        const label = element.getAttribute('aria-label') ?? input.labels?.[0]?.textContent
        return `${deck}/${(label ?? element.textContent ?? '').trim()}`
      }),
    )
  }
  const controls = [
    'Escolher música', 'Posição', 'Tocar', 'Sincronizar', 'Velocidade',
    'Manter tom', 'Semitons', 'BPM', 'Marcar tempo 1 aqui', 'Volume',
  ]
  for (const id of ['A', 'B'])
    for (const control of controls) expect(reached).toContain(`Deck ${id}/${control}`)
  expect([...reached].some((name) => name.endsWith('/Crossfader'))).toBe(true)

  await deck(page, 'A').getByRole('button', { name: 'Tocar' }).focus()
  await page.keyboard.press('Space')
  await expect.poll(() => position(page, 'A')).toBeGreaterThan(0.2)
})

test('explains unsupported browsers', async ({ page }) => {
  await page.addInitScript(() => {
    delete (Window.prototype as { showOpenFilePicker?: unknown }).showOpenFilePicker
    delete (window as { showOpenFilePicker?: unknown }).showOpenFilePicker
  })
  await page.reload()
  await expect(page.getByText('Abra no Chrome ou no Edge, no computador.')).toBeVisible()
})

test('a long track name does not push controls out of the deck', async ({ page }) => {
  await choose(page, 'A', `${'Nome comprido '.repeat(12)}.wav`, { seconds: 2 })
  const panel = (await deck(page, 'A').boundingBox())!
  for (const label of ['Posição', 'Velocidade', 'Volume', 'Escolher música']) {
    const control = (await deck(page, 'A').getByLabel(label).boundingBox())!
    expect(control.x + control.width).toBeLessThanOrEqual(panel.x + panel.width)
  }
})
