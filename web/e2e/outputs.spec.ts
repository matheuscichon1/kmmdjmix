import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { makeWav } from './wav'

/** Loudest sample per channel when the mix is 0.5 and the headphones are 0.25. */
const route = (page: Page, mode: string, channels: number) =>
  page.evaluate(
    async ([mode, channels]) => {
      const { Router } = await import('/src/audio/outputs.ts' as string)
      const context = new OfflineAudioContext(channels as number, 4800, 48_000)
      // A splitter has numbered outputs, as the engine does.
      const merger = context.createChannelMerger(2)
      const splitter = context.createChannelSplitter(2)
      for (const [i, value] of [0.5, 0.25].entries()) {
        const source = new ConstantSourceNode(context, { offset: value })
        source.connect(merger, 0, i)
        source.start()
      }
      merger.connect(splitter)
      const problem = await new Router(context, splitter)
        .set({ mode, main: '', phones: '' })
        .then(() => '', (error: { problem: string }) => error.problem)
      const sound = await context.startRendering()
      const levels = Array.from({ length: sound.numberOfChannels }, (_, i) => sound.getChannelData(i)[4000])
      return { problem, levels }
    },
    [mode, channels] as const,
  )

const mixer = (page: Page) => page.getByRole('region', { name: 'Mixer' })
const outputs = (page: Page) => page.getByRole('dialog', { name: 'Saídas de som' })

test('each way of wiring keeps the headphones apart from the speakers', async ({ page }) => {
  await page.goto('/e2e/harness.html')
  expect(await route(page, 'single', 2)).toEqual({ problem: '', levels: [0.5, 0.5] })
  expect(await route(page, 'split', 2)).toEqual({ problem: '', levels: [0.5, 0.25] })
  // Mono sources fill only the left of each pair here.
  const four = await route(page, 'four', 4)
  expect(four.problem).toBe('')
  expect([four.levels[0], four.levels[2]]).toEqual([0.5, 0.25])
  expect(await route(page, 'four', 2)).toEqual({ problem: 'stereoOnly', levels: [0.5, 0.5] })
})

test('the choice is remembered, and the headphone button works from then on', async ({ page }) => {
  await page.goto('/')
  await mixer(page).getByRole('button', { name: 'Fone A' }).click()
  await outputs(page).getByRole('radio', { name: 'Cabo divisor' }).check()
  await outputs(page).getByRole('button', { name: 'Testar fone' }).click()
  await page.screenshot({ path: 'test-results/outputs.png' })
  await outputs(page).getByRole('button', { name: 'Fechar' }).last().click()
  await mixer(page).getByRole('button', { name: 'Fone A' }).click()
  await expect(mixer(page).getByRole('button', { name: 'Fone A' })).toHaveAttribute('aria-pressed', 'true')
  await page.screenshot({ path: 'test-results/mixer-phones.png' })
  await page.reload()
  await page.getByRole('button', { name: 'Saídas' }).click()
  await expect(outputs(page).getByRole('radio', { name: 'Cabo divisor' })).toBeChecked()
})

test('a recording survives the app closing without warning', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('region', { name: 'Deck A' }).locator('input[type=file]').setInputFiles({
    name: 'um.wav', mimeType: 'audio/wav', buffer: Buffer.from(makeWav({ seconds: 20, bpm: 120, volume: 0.5 })),
  })
  await page.getByRole('region', { name: 'Deck A' }).getByRole('button', { name: 'Tocar' }).click()
  await page.getByRole('button', { name: 'Gravar' }).click()
  await expect(page.getByRole('button', { name: 'Parar gravação 00:00:07' })).toBeVisible({ timeout: 15_000 })
  page.on('dialog', (dialog) => void dialog.accept())
  await page.reload()
  const found = page.getByRole('dialog', { name: 'Gravação recuperada' })
  await expect(found.getByText(/00:00:0[4-7] de mixagem/)).toBeVisible()
  await found.getByRole('button', { name: 'Fechar' }).click()
  await found.getByRole('button', { name: 'Fechar e apagar' }).click()
  await expect(found).toBeHidden()
  await page.reload()
  await expect(page.getByRole('button', { name: 'Gravar' })).toBeVisible()
  await expect(found).toBeHidden()
})
