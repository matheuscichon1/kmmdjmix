import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { makeWav } from './wav'
import type { WavOptions } from './wav'

const deck = (page: Page, id: 'A' | 'B') => page.getByRole('region', { name: `Deck ${id}` })

async function choose(page: Page, id: 'A' | 'B', name: string, options: WavOptions) {
  const file = { name, mimeType: 'audio/wav', buffer: Buffer.from(makeWav(options)) }
  await deck(page, id).locator('input[type=file]').setInputFiles(file)
  await shows(page, id, name.replace(/\.wav$/, '').trim())
}

const shows = (page: Page, id: 'A' | 'B', title: string) =>
  expect(deck(page, id).locator('.track')).toHaveText(title)

const position = async (page: Page, id: 'A' | 'B') =>
  Number(await deck(page, id).getByRole('slider', { name: 'Posição' }).getAttribute('aria-valuenow'))

test.beforeEach(({ page }) => page.goto('/'))

test('loads, plays and changes speed', async ({ page }) => {
  await choose(page, 'A', 'faixa.wav', { seconds: 60 })
  await deck(page, 'A').getByRole('slider', { name: 'Velocidade' }).press('End')
  await expect(deck(page, 'A').getByText('+8,0%')).toBeVisible()
  await deck(page, 'A').getByRole('button', { name: 'Tocar' }).click()
  await page.waitForTimeout(500)
  const measure = () =>
    page.evaluate(() => ({
      at: performance.now() / 1000,
      // The text has tenths; three seconds of playing makes that precise enough.
      position: Number(document.querySelector('.elapsed')!.textContent!.slice(2).replace(',', '.')),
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
  await choose(page, 'B', 'b.wav', { seconds: 21 })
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
    .locator('input[type=file]')
    .setInputFiles({ name: 'ruim.mp3', mimeType: 'audio/mpeg', buffer: Buffer.from('nada') })
  await expect(
    page.getByText('Não consegui abrir este arquivo. Tente MP3, WAV, AIFF, FLAC ou M4A.', {
      exact: true,
    }),
  ).toBeVisible()
  await shows(page, 'A', 'boa')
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
  await shows(page, 'B', 'solta')
})

test('works with keyboard only', async ({ page }) => {
  await choose(page, 'A', 'a.wav', { seconds: 20 })
  await choose(page, 'B', 'b.wav', { seconds: 21 })
  const reached = new Set<string>()
  for (let i = 0; i < 100; i++) {
    await page.keyboard.press('Tab')
    reached.add(
      await page.evaluate(() => {
        const element = document.activeElement!
        const deck = element.closest('section')?.getAttribute('aria-label') ?? ''
        const input = element as HTMLInputElement
        const named = document.getElementById(element.getAttribute('aria-labelledby') ?? '')
        const label =
          element.getAttribute('aria-label') ??
          named?.textContent ??
          input.labels?.[0]?.textContent
        return `${deck}/${(label ?? element.textContent ?? '').trim()}`
      }),
    )
  }
  const controls = [
    'Escolher música', 'Posição', 'Tocar', 'Sincronizar', 'Velocidade',
    'Manter tom', 'Semitons', 'BPM', 'Marcar tempo 1 aqui',
  ]
  for (const id of ['A', 'B'])
    for (const control of controls) expect(reached).toContain(`Deck ${id}/${control}`)
  for (const control of ['Volume A', 'Volume B', 'Crossfader'])
    expect(reached).toContain(`Mixer/${control}`)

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
  for (const control of [
    deck(page, 'A').getByRole('slider', { name: 'Posição' }),
    deck(page, 'A').getByRole('slider', { name: 'Velocidade' }),
    deck(page, 'A').getByRole('button', { name: 'Escolher música' }),
  ]) {
    const box = (await control.boundingBox())!
    expect(box.x + box.width).toBeLessThanOrEqual(panel.x + panel.width)
  }
})

test('a bad file chosen during a good load leaves the right name', async ({ page }) => {
  await choose(page, 'A', 'velha.wav', { seconds: 2 })
  const input = deck(page, 'A').locator('input[type=file]')
  const good = Buffer.from(makeWav({ seconds: 250, sampleRate: 48000, channels: 1 }))
  // The deck is empty for a moment while the new track is on its way. Only looking at every frame is sure to see it.
  const play = await deck(page, 'A').getByRole('button', { name: 'Tocar' }).elementHandle()
  const isEmpty = page.waitForFunction((button) => button!.matches(':disabled, [aria-disabled=true]'), play, { polling: 'raf' })
  await input.setInputFiles({ name: 'nova.wav', mimeType: 'audio/wav', buffer: good })
  await isEmpty
  await input.setInputFiles({ name: 'x.mp3', mimeType: 'audio/mpeg', buffer: Buffer.from('x') })
  await expect(deck(page, 'A').getByText('Não consegui abrir este arquivo.')).toBeVisible()
  await shows(page, 'A', 'nova')
  await expect(deck(page, 'A').getByText('de 4:10,0')).toBeVisible()
})

test('semitones accept a typed negative number', async ({ page }) => {
  const field = deck(page, 'A').getByRole('spinbutton', { name: 'Semitons' })
  await field.fill('-3')
  await field.press('Enter')
  await field.blur()
  await expect(field).toHaveValue('-3')
})

test('arrow keys on the position move by seconds', async ({ page }) => {
  await choose(page, 'A', 'a.wav', { seconds: 60 })
  const slider = deck(page, 'A').getByRole('slider', { name: 'Posição' })
  await slider.press('ArrowRight')
  await expect.poll(() => position(page, 'A')).toBeCloseTo(1, 1)
})

test('syncing stopped decks says the beats are not aligned yet', async ({ page }) => {
  await twoGrids(page, '124', '128')
  await deck(page, 'B').getByRole('button', { name: 'Sincronizar' }).click()
  await expect(page.getByText('sincronize com os dois decks tocando')).toBeVisible()
})

test('the speed fader reaches a sync beyond 8%', async ({ page }) => {
  await twoGrids(page, '124', '100')
  await deck(page, 'B').getByRole('button', { name: 'Sincronizar' }).click()
  await expect(deck(page, 'B').getByText('+24,0%')).toBeVisible()
  const slider = deck(page, 'B').getByRole('slider', { name: 'Velocidade' })
  await expect(slider).toHaveAttribute('aria-valuemax', '50')
  await deck(page, 'B').getByRole('button', { name: 'Zerar' }).click()
  await expect(slider).toHaveAttribute('aria-valuemax', '8')
})

test('fixing the BPM clears the old warning', async ({ page }) => {
  await twoGrids(page, '60', '170')
  await deck(page, 'B').getByRole('button', { name: 'Sincronizar' }).click()
  const warning = page.getByText('Os BPMs são distantes demais para sincronizar.', { exact: true })
  await expect(warning).toBeVisible()
  await deck(page, 'B').getByLabel('BPM').fill('62')
  await expect(warning).toBeHidden()
})

test('tracks go from the list to a deck', async ({ page }) => {
  const list = page.getByRole('region', { name: 'Músicas' })
  const file = (name: string, chord: number[]) => ({
    name,
    mimeType: 'audio/wav',
    buffer: Buffer.from(makeWav({ seconds: 2, chord })),
  })
  await list.locator('input[type=file]').setInputFiles([file('Lua.wav', [440]), file('Sol.wav', [550])])
  await list.getByRole('button', { name: 'Carregar Sol no deck B' }).click()
  await shows(page, 'B', 'Sol')
  const load = (title: string) =>
    list.getByRole('button', { name: `Carregar ${title} no deck B` })
  await expect(load('Sol')).toHaveAttribute('aria-pressed', 'true')
  await expect(load('Lua')).toHaveAttribute('aria-pressed', 'false')
  await list.getByLabel('Buscar música').fill('lua')
  await expect(list.getByRole('row', { name: /Sol/ })).toHaveCount(0)
  await expect(list.getByRole('row', { name: /Lua/ })).toBeVisible()
})

test('a track opened on a deck joins the list once', async ({ page }) => {
  await choose(page, 'A', 'a.wav', { seconds: 2 })
  const load = page.getByRole('button', { name: 'Carregar a no deck B' })
  await load.click()
  await shows(page, 'B', 'a')
  await expect(load).toHaveCount(1)
})

test('dragging the wave places the track precisely', async ({ page }) => {
  await choose(page, 'A', 'a.wav', { seconds: 60 })
  const box = (await deck(page, 'A').locator('.moving').boundingBox())!
  const y = box.y + box.height / 2
  await page.mouse.move(box.x + box.width / 2, y)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 4, y, { steps: 4 })
  await page.mouse.up()
  // A quarter of the eight visible seconds.
  await expect.poll(() => position(page, 'A')).toBeCloseTo(2, 1)
})
