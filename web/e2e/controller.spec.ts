import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { makeWav } from './wav'

/** Stands in for a controller on the USB port. */
async function plug(page: Page, name: string) {
  await page.addInitScript((name) => {
    const input = { name, state: 'connected', onmidimessage: null as ((event: object) => void) | null }
    const lights: Record<string, number> = {}
    const output = { name, state: 'connected', send: ([status, first, value]: number[]) => (lights[`${status}:${first}`] = value) }
    const access = { inputs: new Map([['i', input]]), outputs: new Map([['o', output]]) }
    Object.assign(navigator, { requestMIDIAccess: async () => access })
    Object.assign(window, { lights, play: (data: number[]) => input.onmidimessage?.({ data: Uint8Array.from(data) }) })
  }, name)
  await page.goto('/')
}
const send = (page: Page, ...messages: number[][]) =>
  page.evaluate(async (messages) => {
    for (const data of messages) {
      ;(window as unknown as { play(data: number[]): void }).play(data)
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
  }, messages)
const lit = (page: Page, key: string) =>
  page.evaluate((key) => (window as unknown as { lights: Record<string, number> }).lights[key], key)
const fine = (status: number, first: number, value: number) => [[status, first, value >> 7], [status, first + 32, value & 127]]

const list = (page: Page) => page.getByRole('region', { name: 'Músicas' })
const deck = (page: Page, id: string) => page.getByRole('region', { name: `Deck ${id}` })
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Controladora' })
const press = (page: Page, name: string) => dialog(page).getByRole('button', { name, exact: true }).last().click()
async function connect(page: Page) {
  await page.getByRole('button', { name: 'Controladora' }).click()
  await press(page, 'Conectar')
}
async function add(page: Page, ...names: string[]) {
  await list(page).locator('input[type=file]').setInputFiles(names.map((name, i) => ({
    name: `${name}.wav`, mimeType: 'audio/wav', buffer: Buffer.from(makeWav({ seconds: 40, bpm: 120 + 4 * i, volume: 0.5 })),
  })))
  await expect(list(page).locator('.count')).toHaveText(/músicas?$/, { timeout: 45_000 })
}
const position = async (page: Page, id: string) =>
  Number(await deck(page, id).getByRole('slider', { name: 'Posição' }).getAttribute('aria-valuenow'))

test.describe.configure({ timeout: 90_000 })

test('a DDJ-FLX4 browses, loads, plays and mixes at once', async ({ page }) => {
  await plug(page, 'DDJ-FLX4 MIDI 1')
  await add(page, 'um', 'dois')
  await connect(page)
  await expect(dialog(page).getByText('Usando o mapa pronto da DDJ-FLX4.')).toBeVisible()
  await press(page, 'Fechar')

  await send(page, [0xb6, 0x40, 1], [0xb6, 0x40, 1])
  await expect(list(page).locator('tr[aria-current]')).toHaveCount(1)
  await send(page, [0x96, 0x46, 127], [0x96, 0x46, 0])
  await expect(deck(page, 'A').getByRole('button', { name: 'Tocar' })).toBeEnabled({ timeout: 15_000 })

  await send(page, [0x90, 0x0b, 127], [0x90, 0x0b, 0])
  await expect(deck(page, 'A').getByRole('button', { name: 'Pausar' })).toBeVisible()
  await expect.poll(() => lit(page, '144:11')).toBe(127)

  // The fader is at 0 and the screen at 70%: nothing until they meet.
  const volume = page.getByRole('region', { name: 'Mixer' }).locator('[data-deck=A] output')
  await send(page, ...fine(0xb0, 0x13, 0), ...fine(0xb0, 0x13, 4000))
  await expect(volume).toHaveText('70%')
  await send(page, ...fine(0xb0, 0x13, 11_600), ...fine(0xb0, 0x13, 8192))
  await expect(volume).toHaveText('50%')
  await send(page, ...fine(0xb0, 0, 8192), ...fine(0xb0, 0, 12_288))
  await expect(deck(page, 'A').locator('.pitch output')).toHaveText('+4,0%')
  await send(page, ...fine(0xb6, 0x1f, 8192), ...fine(0xb6, 0x1f, 16_383))
  await expect(page.getByRole('slider', { name: 'Crossfader' })).toHaveAttribute('aria-valuenow', '100')

  // The jog pushes, and lets go by itself.
  await send(page, ...Array(20).fill([0xb0, 0x21, 70]))
  await page.waitForTimeout(300)
  await expect(deck(page, 'A').locator('.pitch output')).toHaveText('+4,0%')

  await send(page, [0x97, 1, 127], [0x97, 1, 0]) // cue 2 exists: suggested
  await send(page, [0x90, 0x4d, 127], [0x90, 0x4d, 0])
  await expect.poll(() => lit(page, '144:77')).toBe(127)
  await send(page, [0x90, 0x0c, 127], [0x90, 0x0c, 0])
  await expect(deck(page, 'A').getByRole('button', { name: 'Tocar' })).toBeVisible()
  await expect.poll(() => position(page, 'A')).toBeLessThan(1)

  // Paused, the jog winds.
  await send(page, ...Array(40).fill([0xb0, 0x22, 84]))
  await expect.poll(() => position(page, 'A')).toBeGreaterThan(3)
})

test('an unknown controller is taught, and remembered', async ({ page }) => {
  await plug(page, 'Mesa Qualquer')
  await add(page, 'um')
  await connect(page)
  await press(page, 'Ensinar um por um')
  await expect(dialog(page).getByText('Aperte o botão para: Tocar ou pausar.')).toBeVisible()
  await send(page, [0x95, 3, 127], [0x95, 3, 0])
  await expect(dialog(page).getByText('Aperte o botão para: CUE')).toBeVisible()
  await press(page, 'Pular')
  await press(page, 'Parar')
  await press(page, 'Ensinar Volume')
  await send(page, [0xb5, 9, 0], [0xb5, 9, 30], [0xb5, 9, 90])
  await expect(dialog(page).locator('li', { hasText: 'Volume' })).toContainText('Pronto')
  await expect(dialog(page).getByText('Usando o mapa que você ensinou.')).toBeVisible()
  await page.screenshot({ path: 'test-results/controller.png' })

  await page.reload()
  await connect(page)
  await expect(dialog(page).locator('li', { hasText: 'Tocar ou pausar' })).toContainText('Pronto')
  await press(page, 'Apagar este mapa')
  await press(page, 'Apagar de vez')
  await expect(dialog(page).locator('li', { hasText: 'Volume' })).toContainText('Sem controle')
})

test('pages that block controllers say so', async ({ page }) => {
  await page.addInitScript(() =>
    Object.assign(navigator, {
      requestMIDIAccess: () => Promise.reject(new DOMException('Midi has been disabled in this document by permissions policy.', 'SecurityError')),
    }),
  )
  await page.goto('/')
  await connect(page)
  await expect(dialog(page).locator('p[role=alert]')).toContainText('Esta página não deixa')
})
