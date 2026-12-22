import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { makeWav } from './wav'
import type { WavOptions } from './wav'

const A_MINOR = [220, 261.63, 329.63]
const E_MINOR = [164.81, 196, 246.94]
const E_FLAT_MINOR = [155.56, 185, 233.08]

const list = (page: Page) => page.getByRole('region', { name: 'Músicas' })
const row = (page: Page, title: string) => list(page).getByRole('row').filter({ hasText: title })
const deck = (page: Page, id: 'A' | 'B') => page.getByRole('region', { name: `Deck ${id}` })
const bytes = (options: WavOptions) => Buffer.from(makeWav(options)).toString('base64')

/** Folder pickers cannot be driven by a test, so one that lives in the browser stands in. */
async function putFile(page: Page, path: string, content: string) {
  await page.evaluate(
    async ([path, content]) => {
      const parts = path.split('/')
      const name = parts.pop()!
      let folder = await navigator.storage.getDirectory()
      for (const part of parts) folder = await folder.getDirectoryHandle(part, { create: true })
      const file = await (await folder.getFileHandle(name, { create: true })).createWritable()
      await file.write(await (await fetch(`data:;base64,${content}`)).blob())
      await file.close()
    },
    [path, content],
  )
}

async function removeEntry(page: Page, path: string) {
  await page.evaluate(async (path) => {
    const parts = path.split('/')
    const name = parts.pop()!
    let folder = await navigator.storage.getDirectory()
    for (const part of parts) folder = await folder.getDirectoryHandle(part)
    await folder.removeEntry(name, { recursive: true })
  }, path)
}

async function openFolder(page: Page, name: string) {
  await page.evaluate((name) => {
    Object.assign(window, {
      showDirectoryPicker: async () =>
        (await navigator.storage.getDirectory()).getDirectoryHandle(name),
    })
  }, name)
  await page.getByRole('button', { name: 'Abrir pasta ou pendrive' }).click()
}

async function addFile(page: Page, name: string, options: WavOptions) {
  await list(page).locator('input[type=file]').setInputFiles({
    name, mimeType: 'audio/wav', buffer: Buffer.from(makeWav(options)),
  })
  await expect(row(page, name.replace(/^.* - |\.wav$/g, ''))).toBeVisible()
}

const analysed = (page: Page) =>
  expect(list(page).locator('.count')).toHaveText(/músicas?$/, { timeout: 30_000 })

const edit = (page: Page, title: string) =>
  page.getByRole('button', { name: `Editar ${title}`, exact: true }).click()
const dialog = (page: Page, name: string) => page.getByRole('dialog', { name })

const position = async (page: Page) =>
  Number(await deck(page, 'A').getByRole('slider', { name: 'Posição' }).getAttribute('aria-valuenow'))

test.beforeEach(({ page }) => page.goto('/'))

test('reads tempo and key, and the deck knows them', async ({ page }) => {
  await addFile(page, 'Ana - Batida.wav', { seconds: 30, bpm: 124 })
  await addFile(page, 'Acorde.wav', { seconds: 20, chord: A_MINOR })
  await analysed(page)
  await expect(row(page, 'Batida')).toContainText('124,0')
  await expect(row(page, 'Batida')).toContainText('Ana')
  await expect(row(page, 'Acorde')).toContainText('8A')

  await page.getByRole('button', { name: 'Carregar Batida no deck A' }).click()
  await expect(deck(page, 'A').getByLabel('BPM')).toHaveValue(/^124,0/)
  await expect(deck(page, 'A').getByText('Tempo 1 em')).toBeVisible()

  await page.getByRole('button', { name: 'Carregar Acorde no deck B' }).click()
  await expect(deck(page, 'B').getByText('8A')).toBeVisible()
  const semitones = deck(page, 'B').getByRole('spinbutton', { name: 'Semitons' })
  await semitones.fill('1')
  await semitones.press('Enter')
  await expect(deck(page, 'B').getByText('3A')).toBeVisible()
})

test('a folder comes back after reopening, with everything done to its tracks', async ({ page }) => {
  await putFile(page, 'show/noite/Lua.wav', bytes({ seconds: 10, bpm: 120 }))
  await putFile(page, 'show/leia-me.txt', '')
  await openFolder(page, 'show')
  await expect(row(page, 'Lua')).toBeVisible()
  await analysed(page)
  await expect(list(page).locator('.count')).toHaveText('1 música')
  await edit(page, 'Lua')
  await dialog(page, 'Editar música').getByLabel('Tags').fill('praia, fim de noite, praia')
  await dialog(page, 'Editar música').getByRole('radio', { name: '4' }).click()
  await dialog(page, 'Editar música').getByRole('button', { name: 'Dobro' }).click()
  await page.getByRole('button', { name: 'Pronto' }).click()
  await expect(row(page, 'Lua')).toContainText('praia, fim de noite')

  await page.reload()
  await expect(row(page, 'Lua')).toContainText('praia, fim de noite')
  await expect(row(page, 'Lua')).toContainText(/2(40|39),/)
  const load = page.getByRole('button', { name: 'Carregar Lua no deck A' })
  await expect(load).toBeEnabled()
  await load.click()
  await expect(deck(page, 'A').locator('.track')).toHaveText('Lua')
})

test('a missing drive leaves its tracks in the list until it returns', async ({ page }) => {
  const music = bytes({ seconds: 5, bpm: 120 })
  await putFile(page, 'pendrive/Sol.wav', music)
  await openFolder(page, 'pendrive')
  await expect(row(page, 'Sol')).toBeVisible()
  await analysed(page)
  await removeEntry(page, 'pendrive')
  await page.reload()
  await expect(list(page).getByText('pendrive (desconectado)')).toBeVisible()
  const load = page.getByRole('button', { name: 'Carregar Sol no deck A' })
  await expect(load).toBeDisabled()
  await putFile(page, 'pendrive/Sol.wav', music)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(load).toBeEnabled()
})

test('the same music in two places is one track, and moving it keeps the edits', async ({ page }) => {
  const music = bytes({ seconds: 5, bpm: 120 })
  await putFile(page, 'casa/Mar.wav', music)
  await putFile(page, 'casa/copia/Mar.wav', music)
  await openFolder(page, 'casa')
  await expect(row(page, 'Mar')).toBeVisible()
  await analysed(page)
  await expect(list(page).locator('.count')).toHaveText('1 música')
  await page.getByRole('button', { name: 'Conferir' }).click()
  await expect(page.getByRole('region', { name: 'Repetidas' })).toBeVisible()
  await page.keyboard.press('Escape')

  await removeEntry(page, 'casa/Mar.wav')
  await removeEntry(page, 'casa/copia')
  await putFile(page, 'casa/nova/Outro nome.wav', music)
  await page.reload()
  await expect(page.getByRole('button', { name: 'Carregar Mar no deck A' })).toBeEnabled()
  await expect(list(page).locator('.count')).toHaveText('1 música')
})

test('suggests what fits the deck, and why', async ({ page }) => {
  await addFile(page, 'Agora.wav', { seconds: 20, chord: A_MINOR })
  await addFile(page, 'Vizinha.wav', { seconds: 20, chord: E_MINOR })
  await addFile(page, 'Choque.wav', { seconds: 20, chord: E_FLAT_MINOR })
  await analysed(page)
  for (const [title, bpm] of [['Agora', '124'], ['Vizinha', '126'], ['Choque', '124']]) {
    await edit(page, title)
    await dialog(page, 'Editar música').getByLabel('BPM').fill(bpm)
    await page.getByRole('button', { name: 'Pronto' }).click()
  }
  await page.getByRole('button', { name: 'Carregar Agora no deck A' }).click()
  await page.getByRole('radio', { name: 'Combinam com A' }).click()
  expect((await row(page, 'Vizinha').getByRole('cell').nth(1).boundingBox())!.width).toBeGreaterThan(150)
  await expect(row(page, 'Vizinha')).toContainText('Tom sobe · +2 BPM')
  await expect(row(page, 'Choque')).toHaveCount(0)
  await expect(row(page, 'Agora')).toHaveCount(0)
})

test('a correction made while the track is being read is kept', async ({ page }) => {
  await addFile(page, 'Longa.wav', { seconds: 240, bpm: 124, channels: 1 })
  await expect(row(page, 'Longa')).toContainText('Na fila')
  await edit(page, 'Longa')
  await dialog(page, 'Editar música').getByLabel('BPM').fill('99')
  await page.getByRole('button', { name: 'Pronto' }).click()
  await analysed(page)
  await expect(row(page, 'Longa')).toContainText('99,00')
})

test('a broken file does not stop the others', async ({ page }) => {
  await putFile(page, 'mista/a-quebrada.mp3', Buffer.from('nada').toString('base64'))
  await putFile(page, 'mista/vazia.wav', '')
  await putFile(page, 'mista/z-boa.wav', bytes({ seconds: 30, bpm: 120 }))
  await openFolder(page, 'mista')
  await expect(row(page, 'z-boa')).toBeVisible()
  await analysed(page)
  await expect(row(page, 'z-boa')).toContainText('120,')
  await expect(row(page, 'a-quebrada')).toContainText('Erro')
  await page.getByRole('button', { name: 'Conferir' }).click()
  await expect(page.getByRole('region', { name: 'Não abrem' })).toContainText('a-quebrada')
})

test('a backup restores what was done, on another computer', async ({ page, browser }) => {
  const options = { seconds: 5, bpm: 120 }
  await addFile(page, 'Rio.wav', options)
  await analysed(page)
  await edit(page, 'Rio')
  await dialog(page, 'Editar música').getByLabel('Tags').fill('carnaval')
  await page.getByRole('button', { name: 'Pronto' }).click()
  await expect(row(page, 'Rio')).toContainText('carnaval')
  await page.getByRole('button', { name: 'Ajustes' }).click()
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Baixar backup' }).click(),
  ])
  const buffer = await readFile(await download.path())

  const other = await (await browser.newContext({ baseURL: 'http://localhost:5199' })).newPage()
  await other.goto('/')
  await other.getByRole('button', { name: 'Ajustes' }).click()
  const choose = (name: string, buffer: Buffer) =>
    dialog(other, 'Ajustes').locator('input[type=file]')
      .setInputFiles({ name, mimeType: 'application/json', buffer })
  await choose('foto.json', Buffer.from('{}'))
  await expect(other.getByText('Este arquivo não é um backup')).toBeVisible()
  await choose('backup.json', buffer)
  await expect(other.getByText('Backup restaurado.')).toBeVisible()
  await other.keyboard.press('Escape')
  await expect(row(other, 'Rio')).toContainText('carnaval')
  await expect(other.getByRole('button', { name: 'Carregar Rio no deck A' })).toBeDisabled()
  await addFile(other, 'Rio.wav', options)
  await expect(other.getByRole('button', { name: 'Carregar Rio no deck A' })).toBeEnabled()
  await expect(row(other, 'Rio')).toHaveCount(1)
  await other.context().close()
})

test('a show writes down what played for 30 seconds', async ({ page }) => {
  test.setTimeout(60_000)
  await addFile(page, 'Abertura.wav', { seconds: 60 })
  await page.getByRole('button', { name: 'Shows' }).click()
  await page.getByLabel('Casa ou evento').fill('Clube Azul')
  await page.getByRole('button', { name: 'Começar show' }).click()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Carregar Abertura no deck A' }).click()
  await deck(page, 'A').getByRole('button', { name: 'Tocar' }).click()
  await page.waitForTimeout(25_000)
  await page.getByRole('button', { name: 'Show: Clube Azul' }).click()
  const show = page.getByRole('region', { name: 'Clube Azul' })
  await expect(show).toContainText('Nenhuma música ainda.')
  await expect(show).toContainText('Abertura', { timeout: 10_000 })
  await page.getByRole('button', { name: 'Encerrar show' }).click()
  await expect(page.getByLabel('Casa ou evento')).toBeVisible()
})

test('only one tab opens the library', async ({ page, context }) => {
  await expect(page.getByRole('button', { name: 'Ajustes' })).toBeVisible()
  const second = await context.newPage()
  await second.goto('/')
  await expect(second.getByText('já está aberto em outra aba')).toBeVisible()
})

test('works where the browser forbids saving, and says so', async ({ page }) => {
  await page.addInitScript(() => {
    const forbid = () => Promise.reject(new DOMException('', 'SecurityError'))
    Object.assign(navigator.locks, { request: forbid })
    Object.assign(navigator.storage, { persist: forbid })
  })
  await page.reload()
  await expect(page.getByText('Neste endereço nada fica salvo.')).toBeVisible()
  await addFile(page, 'Lua.wav', { seconds: 10, bpm: 120 })
  await analysed(page)
  await expect(row(page, 'Lua')).toContainText('1')
})

test('thousands of tracks stay quick', async ({ page }) => {
  await expect(page.getByRole('button', { name: 'Ajustes' })).toBeVisible()
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const request = indexedDB.open('kmmdjmix')
      request.onsuccess = () => resolve(request.result)
    })
    const transaction = db.transaction('tracks', 'readwrite')
    for (let i = 0; i < 5000; i++)
      transaction.objectStore('tracks').put({
        id: `t${i}`, title: `Faixa ${i}`, artist: `Artista ${i % 90}`, seconds: 300, format: 'MP3',
        kbps: 320, lossless: false, places: [], status: 'ready', bpm: 100 + (i % 50), firstBeat: 0,
        steady: true, key: i % 24, keySure: true, bpmChecked: false, keyChecked: false, lufs: -9,
        peak: 0, energy: null, tags: [], addedAt: i,
      })
    await new Promise((resolve) => (transaction.oncomplete = resolve))
  })
  await page.reload()
  await expect(list(page).locator('.count')).toHaveText('5000 músicas')
  expect(await list(page).getByRole('row').count()).toBeLessThan(100)
  const start = Date.now()
  await page.getByRole('textbox', { name: 'Buscar música' }).fill('faixa 4999')
  await expect(row(page, 'Faixa 4999')).toBeVisible()
  await page.getByRole('textbox', { name: 'Buscar música' }).fill('')
  await list(page).getByRole('button', { name: /BPM/ }).click()
  await expect(list(page).getByRole('row').nth(1)).toContainText('100,00')
  expect(Date.now() - start).toBeLessThan(2000)
})

test('evens out the volume of loud and quiet tracks', async ({ page }) => {
  await page.evaluate(() => {
    const gains: number[] = []
    Object.assign(window, { gains })
    const post = MessagePort.prototype.postMessage
    MessagePort.prototype.postMessage = function (message: unknown, ...rest: never[]) {
      const text = JSON.stringify(message, (_, value) => (ArrayBuffer.isView(value) ? 0 : value))
      const gain = /"type":"gain","deck":"A","value":([\d.]+)/.exec(text ?? '')
      if (gain) gains.push(Number(gain[1]))
      post.call(this, message, ...rest)
    }
  })
  const lastGain = () => page.evaluate(() => (window as unknown as { gains: number[] }).gains.at(-1))
  await addFile(page, 'Alta.wav', { seconds: 10, volume: 1 })
  await addFile(page, 'Baixa.wav', { seconds: 10, volume: 0.25 })
  await analysed(page)
  await page.getByRole('button', { name: 'Carregar Alta no deck A' }).click()
  await expect.poll(lastGain).toBeLessThan(1)
  const loud = (await lastGain())!
  await page.getByRole('button', { name: 'Carregar Baixa no deck A' }).click()
  await expect.poll(async () => (await lastGain())! / loud).toBeCloseTo(4, 1)
  await page.getByRole('button', { name: 'Ajustes' }).click()
  await page.getByLabel('Igualar o volume das músicas').click()
  await expect.poll(lastGain).toBe(1) // the volume fader is apart
})

test('a new track on a playing deck is read at once', async ({ page }) => {
  await addFile(page, 'Um.wav', { seconds: 60, bpm: 124 })
  await page.getByRole('button', { name: 'Carregar Um no deck A' }).click()
  await deck(page, 'A').getByRole('button', { name: 'Tocar' }).click()
  await deck(page, 'B').locator('input[type=file]').setInputFiles({
    name: 'Nova.wav', mimeType: 'audio/wav', buffer: Buffer.from(makeWav({ seconds: 30, bpm: 110 })),
  })
  await expect(deck(page, 'B').getByLabel('BPM')).toHaveValue(/^110,/, { timeout: 15_000 })
  await expect(deck(page, 'A').getByRole('button', { name: 'Pausar' })).toBeVisible()
})

test('reading waits while a deck plays', async ({ page }) => {
  await addFile(page, 'Um.wav', { seconds: 60, bpm: 124 })
  await analysed(page)
  await page.getByRole('button', { name: 'Carregar Um no deck A' }).click()
  await deck(page, 'A').getByRole('button', { name: 'Tocar' }).click()
  const count = list(page).locator('.count')
  await expect.poll(() => position(page)).toBeGreaterThan(0.1)
  await addFile(page, 'Nova.wav', { seconds: 10, bpm: 110 })
  await page.waitForTimeout(3000)
  await expect(count).toContainText('A leitura de BPM e tom espera você pausar: falta 1')
  await deck(page, 'A').getByRole('button', { name: 'Pausar' }).click()
  await expect(row(page, 'Nova')).toContainText('110,')
})

test('a backup the person did not save does not count', async ({ page }) => {
  await page.evaluate(() => {
    // As in a page that shows the app inside it.
    ;(window as any).claude = { use: async () => ({ save: () => Promise.reject({ code: 'declined' }) }) }
  })
  await page.getByRole('button', { name: 'Ajustes' }).click()
  await page.getByRole('button', { name: 'Baixar backup' }).click()
  await expect(page.getByText('O arquivo não foi salvo.')).toBeVisible()
  await expect(page.getByText('Você ainda não fez nenhum.')).toBeVisible()
})
