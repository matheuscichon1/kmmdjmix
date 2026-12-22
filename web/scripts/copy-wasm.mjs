import { copyFileSync, mkdirSync } from 'node:fs'

const root = new URL('../../', import.meta.url)
const built = new URL('target/wasm32-unknown-unknown/release/', root)
mkdirSync(new URL('web/public/', root), { recursive: true })
copyFileSync(new URL('kmm_engine_wasm.wasm', built), new URL('web/public/engine.wasm', root))
copyFileSync(new URL('kmm_analysis.wasm', built), new URL('web/public/analysis.wasm', root))
