import { cpSync, rmSync } from 'node:fs'

const to = new URL('app/', import.meta.url)
rmSync(to, { recursive: true, force: true })
cpSync(new URL('../web/dist/', import.meta.url), to, { recursive: true })
