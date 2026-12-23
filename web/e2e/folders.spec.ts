import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { makeWav } from './wav'

const list = (page: Page) => page.getByRole('region', { name: 'Músicas' })
const nav = (page: Page) => page.getByRole('navigation', { name: 'Playlists e pastas' })
const open = (page: Page, name: string) => nav(page).getByRole('button', { name: new RegExp(`^${name} ?\\d+$`) })
const titles = (page: Page) => list(page).locator('tbody tr:not([aria-hidden]) td:nth-child(3)')

test('goes through the folders of a drive, and makes a playlist of one', async ({ page }, info) => {
  await page.setViewportSize({ width: 1280, height: 1000 })
  await page.goto('/')
  const files = [
    ['House/2 Sol.wav', 5], ['House/10 Mar.wav', 6], ['House/Deep/Lua.wav', 7], ['Rio.wav', 8],
  ].map(([path, seconds]) => ({
    path: String(path),
    content: Buffer.from(makeWav({ seconds: Number(seconds), bpm: 120, channels: 1 })).toString('base64'),
  }))
  await page.evaluate(async (files) => {
    for (const { path, content } of files) {
      const parts = `musicas/${path}`.split('/')
      const name = parts.pop()!
      let folder = await navigator.storage.getDirectory()
      for (const part of parts) folder = await folder.getDirectoryHandle(part, { create: true })
      const file = await (await folder.getFileHandle(name, { create: true })).createWritable()
      await file.write(await (await fetch(`data:;base64,${content}`)).blob())
      await file.close()
    }
    Object.assign(window, {
      showDirectoryPicker: async () => (await navigator.storage.getDirectory()).getDirectoryHandle('musicas'),
    })
  }, files)
  await page.getByRole('button', { name: 'Abrir pasta ou pendrive' }).click()
  await expect(open(page, 'musicas')).toHaveText(/4$/)
  await expect(open(page, 'House')).toHaveCount(0)

  await nav(page).getByRole('button', { name: 'Subpastas de musicas' }).click()
  await open(page, 'House').click()
  await expect(titles(page)).toHaveText(['2 Sol', '10 Mar', 'Lua'])
  await nav(page).getByRole('button', { name: 'Subpastas de House' }).click()
  await page.screenshot({ path: info.outputPath('folders.png') })
  await open(page, 'Deep').click()
  await expect(titles(page)).toHaveText(['Lua'])

  await nav(page).getByRole('button', { name: 'Opções de House' }).click()
  await page.getByRole('menuitem', { name: 'Criar playlist com ela' }).click()
  // It opens, so its order can be changed right away.
  await expect(titles(page)).toHaveText(['2 Sol', '10 Mar', 'Lua'])
  await list(page).getByRole('checkbox', { name: 'Escolher Lua' }).click()
  await list(page).getByRole('button', { name: 'Subir' }).click()
  await expect(titles(page)).toHaveText(['2 Sol', 'Lua', '10 Mar'])

  await open(page, 'musicas').click()
  await expect(list(page).getByRole('button', { name: 'Subir' })).toHaveCount(0)
  await nav(page).getByRole('button', { name: 'Opções de musicas' }).click()
  await page.getByRole('menuitem', { name: 'Tirar esta pasta' }).click()
  await expect(open(page, 'musicas')).toHaveCount(0)
  await expect(titles(page)).toHaveCount(4)
})
