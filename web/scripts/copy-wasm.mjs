import { copyFileSync, mkdirSync } from 'node:fs'

const root = new URL('../../', import.meta.url)
mkdirSync(new URL('web/public/', root), { recursive: true })
copyFileSync(
  new URL('target/wasm32-unknown-unknown/release/kmm_engine_wasm.wasm', root),
  new URL('web/public/engine.wasm', root),
)
