import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { makeWav } from '../web/e2e/wav.ts'

const { _electron, expect } = createRequire(new URL('../web/package.json', import.meta.url))('@playwright/test')
/** KMM_APP tests a packed program in place of the sources. */
const packed = process.env.KMM_APP
let data
let running

const start = async () => {
  const app = await _electron.launch({
    ...(packed ? { executablePath: packed } : { executablePath: createRequire(import.meta.url)('electron') }),
    // No address can be found, as in a club without internet. Containers cannot use the sandbox.
    args: [
      ...(packed ? [] : [import.meta.dirname]), `--user-data-dir=${data}`,
      '--host-resolver-rules=MAP * ~NOTFOUND', ...(process.env.CI ? ['--no-sandbox'] : []),
    ],
  })
  running = app.process()
  return { app, page: await app.firstWindow() }
}
const deck = (page) => page.getByRole('region', { name: 'Deck A' })

before(async () => (data = await mkdtemp(join(tmpdir(), 'kmm-'))))
after(async () => {
  running?.kill('SIGKILL')
  await rm(data, { recursive: true, force: true, maxRetries: 5 })
})

test('without internet it reads and plays, asks before closing, and remembers', async () => {
  let { app, page } = await start()
  const problems = []
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()))
  page.on('pageerror', (error) => problems.push(String(error)))
  await deck(page).locator('input[type=file]').setInputFiles({
    name: 'um.wav', mimeType: 'audio/wav', buffer: Buffer.from(makeWav({ seconds: 40, bpm: 124, volume: 0.5 })),
  })
  await expect(page.locator('.count')).toHaveText('1 música', { timeout: 30_000 })
  await expect(deck(page).getByRole('button', { name: 'Tocar' })).toBeEnabled()
  await deck(page).getByRole('button', { name: 'Tocar' }).click()
  await expect(deck(page).getByRole('button', { name: 'Pausar' })).toBeVisible()
  await expect(deck(page).getByRole('slider', { name: 'Posição' })).not.toHaveAttribute('aria-valuenow', '0')

  // Controllers, folders and cards by name need no question here.
  assert.doesNotMatch(await page.evaluate(() => navigator.requestMIDIAccess().then(() => 'ok', String)), /NotAllowed|Security/)
  assert.equal(await page.evaluate(() => typeof window.showDirectoryPicker), 'function')
  assert.equal(await page.evaluate(() => typeof window.require), 'undefined')
  const { version } = createRequire(import.meta.url)('./package.json')
  assert.equal(await page.evaluate(() => window.kmmProgram.version), version)

  page.on('dialog', () => {}) // the program answers it, not the test
  const ask = (answer) =>
    app.evaluate(({ dialog, BrowserWindow }, answer) => {
      globalThis.asked = 0
      dialog.showMessageBoxSync = () => (globalThis.asked++, answer)
      BrowserWindow.getAllWindows()[0].close()
    }, answer)
  await ask(0)
  await expect.poll(() => app.evaluate(() => globalThis.asked)).toBe(1)
  await expect(deck(page).getByRole('button', { name: 'Pausar' })).toBeVisible()
  const closed = app.waitForEvent('close')
  await ask(1).catch(() => {})
  await closed
  assert.deepEqual(problems, [])

  ;({ app, page } = await start())
  await expect(page.locator('.count')).toHaveText('1 música', { timeout: 15_000 })
  await app.close()
})
