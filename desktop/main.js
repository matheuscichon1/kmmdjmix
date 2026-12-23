import { app, BrowserWindow, dialog, Menu, powerSaveBlocker, protocol, session, ipcMain } from 'electron'
import { readFile } from 'node:fs/promises'
import { extname, join, resolve, sep } from 'node:path'
import { canUpdate, offerUpdates } from './updates.js'

const ROOT = join(import.meta.dirname, 'app')
const HOME = 'app://kmmdjmix/'
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
}
const POLICY = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob: mediastream:",
  "worker-src 'self' blob:",
  "connect-src 'self' blob: data:",
].join('; ')
/** Folders, controllers, sound cards, and a screen that stays on. Electron asks for `midiSysex` in any case. */
const ALLOWED = new Set([
  'fileSystem', 'midi', 'midiSysex', 'media', 'speaker-selection', 'fullscreen', 'screen-wake-lock', 'clipboard-sanitized-write',
])

// The library and the folders belong to this address, so it must never change.
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
])

async function serve({ url }) {
  const path = resolve(ROOT, `.${decodeURIComponent(new URL(url).pathname)}`)
  if (path !== ROOT && !path.startsWith(ROOT + sep)) return new Response(null, { status: 403 })
  const file = path === ROOT ? join(ROOT, 'index.html') : path
  try {
    return new Response(await readFile(file), {
      headers: {
        'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
        'content-security-policy': POLICY,
      },
    })
  } catch {
    return new Response(null, { status: 404 })
  }
}

let window
let updates

function open() {
  window = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    backgroundColor: '#1a1a1c',
    // A mix goes on while another program is in front.
    webPreferences: {
      backgroundThrottling: false,
      preload: join(import.meta.dirname, 'preload.cjs'),
      additionalArguments: [`--kmm-version=${app.getVersion()}`],
    },
  })
  const { webContents } = window
  webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  webContents.on('will-navigate', (event) => {
    if (!event.url.startsWith(HOME)) event.preventDefault()
  })
  // The page objects while music plays or a recording is not saved.
  webContents.on('will-prevent-unload', (event) => {
    const answer = dialog.showMessageBoxSync(window, {
      type: 'warning',
      message: 'Fechar o kmmdjmix?',
      detail: 'Há música tocando ou uma gravação que você ainda não salvou.',
      buttons: ['Continuar no app', 'Fechar'],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    })
    if (answer === 1) event.preventDefault() // this lets it close
    else updates?.stay()
  })
  webContents.on('render-process-gone', (_, { reason }) => {
    if (reason !== 'clean-exit') webContents.reload()
  })
  void window.loadURL(HOME)
}

if (app.requestSingleInstanceLock()) {
  app.on('second-instance', () => {
    if (window?.isMinimized()) window.restore()
    window?.focus()
  })
  app.on('window-all-closed', () => app.quit())
  void app.whenReady().then(() => {
    protocol.handle('app', serve)
    // It would download dictionaries.
    session.defaultSession.setSpellCheckerEnabled(false)
    const isOurs = (url) => url?.startsWith(HOME) ?? false
    session.defaultSession.setPermissionCheckHandler((contents, permission) =>
      ALLOWED.has(permission) && (!contents || isOurs(contents.getURL())),
    )
    session.defaultSession.setPermissionRequestHandler((contents, permission, answer) =>
      answer(ALLOWED.has(permission) && isOurs(contents.getURL())),
    )
    // Its shortcuts would reload or close the app in the middle of a set. macOS needs one to quit and paste.
    Menu.setApplicationMenu(
      process.platform === 'darwin' ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }]) : null,
    )
    powerSaveBlocker.start('prevent-display-sleep')
    open()
    if (canUpdate(app.getPath('exe')))
      void import('electron-updater').then(({ default: { autoUpdater } }) => {
        updates = offerUpdates({ updater: autoUpdater, ipcMain, window })
      })
  })
} else app.quit()
