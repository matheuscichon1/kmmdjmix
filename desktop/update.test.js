// Updates the installed program for real. For a throwaway Windows only: it changes what is installed.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createReadStream, existsSync, statSync } from 'node:fs'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'

const { _electron } = createRequire(new URL('../web/package.json', import.meta.url))('@playwright/test')
/** The installed program, and a folder with the installer of version `KMM_NEXT_VERSION`. */
const { KMM_APP: program, KMM_NEXT: next, KMM_NEXT_VERSION: version } = process.env
const shell = (command) => execFileSync('powershell', ['-NoProfile', '-Command', command]).toString().trim()

test('finds a newer version, installs it when asked, and opens again', { timeout: 300_000 }, async (t) => {
  const server = createServer((request, response) => {
    const file = join(next, basename(new URL(request.url, 'http://x').pathname))
    if (!existsSync(file)) return response.writeHead(404).end()
    response.writeHead(200, { 'content-length': statSync(file).size })
    createReadStream(file).pipe(response)
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.closeAllConnections()
    server.close()
    shell('Stop-Process -Name kmmdjmix -Force -ErrorAction SilentlyContinue; exit 0')
  })
  await writeFile(
    join(dirname(program), 'resources', 'app-update.yml'),
    `provider: generic\nurl: http://127.0.0.1:${server.address().port}\nupdaterCacheDirName: kmmdjmix-updater\n`,
  )
  const data = await mkdtemp(join(tmpdir(), 'kmm-'))
  const app = await _electron.launch({ executablePath: program, args: [`--user-data-dir=${data}`, '--no-sandbox'] })
  for (const stream of [app.process().stdout, app.process().stderr])
    stream.on('data', (text) => console.log(`program: ${String(text).trim()}`))
  const page = await app.firstWindow()
  await page.getByRole('button', { name: `Versão ${version} disponível` }).click({ timeout: 60_000 })
  await page.getByRole('button', { name: 'Baixar' }).click()
  const install = page.getByRole('button', { name: 'Reiniciar e instalar' })
  await install.waitFor({ timeout: 120_000 })
  const closed = app.waitForEvent('close', { timeout: 60_000 })
  await install.click()
  await closed

  let found = ''
  for (let i = 0; i < 60 && !found.startsWith(version); i++) {
    await wait(2000)
    if (existsSync(program)) found = shell(`(Get-Item '${program}').VersionInfo.ProductVersion`)
  }
  assert.ok(found.startsWith(version), `still ${found}`)
  let isOpen = false
  for (let i = 0; i < 30 && !isOpen; i++) {
    await wait(1000)
    isOpen = Number(shell('@(Get-Process kmmdjmix -ErrorAction SilentlyContinue).Count')) > 0
  }
  assert.ok(isOpen, 'the program did not open again')
})
