import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'

/** Lets the program settle first. */
const WAIT_MS = 5000

/** Only the installer leaves an uninstaller. The ZIP and the sources cannot replace themselves. */
export const canUpdate = (program, platform = process.platform) =>
  platform === 'win32' && existsSync(join(dirname(program), 'Uninstall kmmdjmix.exe'))

/**
 * Looks for a newer version once and tells the page. Nothing is downloaded or
 * installed unless the person asks, so a show is never interrupted.
 */
export function offerUpdates({ updater, ipcMain, window, waitMs = WAIT_MS }) {
  let state = { phase: 'none' }
  const tell = (next) => {
    state = next
    if (!window.isDestroyed()) window.webContents.send('update-state', state)
  }
  updater.autoDownload = false
  updater.autoInstallOnAppQuit = false
  updater.on('error', () => {
    // Without internet there is nothing to say. A download that fails was asked for.
    if (state.phase === 'downloading') tell({ phase: 'failed', version: state.version })
  })
  updater.on('update-available', ({ version }) => tell({ phase: 'available', version }))
  updater.on('download-progress', ({ percent }) => {
    if (state.phase === 'downloading') tell({ ...state, percent: Math.floor(percent) })
  })
  updater.on('update-downloaded', ({ version }) => tell({ phase: 'ready', version }))

  ipcMain.handle('update-state', () => state)
  ipcMain.handle('update-download', () => {
    if (state.phase !== 'available' && state.phase !== 'failed') return
    tell({ phase: 'downloading', version: state.version, percent: 0 })
    updater.downloadUpdate().catch(() => {}) // told by the error event
  })
  let installing = false
  ipcMain.handle('update-install', () => {
    if (state.phase !== 'ready') return
    installing = true
    window.close() // asks first while music plays or a recording is not saved
  })
  window.on('closed', () => {
    if (installing) updater.quitAndInstall(true, true)
  })
  setTimeout(() => updater.checkForUpdates().catch(() => {}), waitMs)
  return { /** The person chose to go on in the program. */ stay: () => (installing = false) }
}
