import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { zip } from './zip'

test('other programs open the file', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'zip-'))
  try {
    const file = join(folder, 'a.zip')
    writeFileSync(file, Buffer.from(await (await zip(new Blob(['123456789']), 'Sábado.wav')).arrayBuffer()))
    const script = 'import sys,zipfile;z=zipfile.ZipFile(sys.argv[1]);print(ascii([z.testzip(),z.namelist(),z.read(z.namelist()[0])]))'
    expect(execFileSync('python3', ['-I', '-c', script, file]).toString().trim()).toBe(
      "[None, ['S\\xe1bado.wav'], b'123456789']",
    )
  } finally {
    rmSync(folder, { recursive: true })
  }
})
