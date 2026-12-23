import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { offerUpdates } from './updates.js'

function setUp() {
  const calls = []
  const handlers = {}
  const updater = Object.assign(new EventEmitter(), {
    checkForUpdates: async () => void calls.push('check'),
    downloadUpdate: async () => void calls.push('download'),
    quitAndInstall: (...how) => calls.push(['install', ...how]),
  })
  const sent = []
  const window = Object.assign(new EventEmitter(), {
    isDestroyed: () => false,
    webContents: { send: (_, state) => sent.push(state) },
    close: () => calls.push('close'),
  })
  const ipcMain = { handle: (name, work) => (handlers[name] = work) }
  const offer = offerUpdates({ updater, ipcMain, window, waitMs: 0 })
  return { calls, handlers, updater, window, sent, offer }
}

test('looks once, and downloads and installs only when asked', async () => {
  const { calls, handlers, updater, window, sent } = setUp()
  assert.equal(updater.autoDownload, false)
  assert.equal(updater.autoInstallOnAppQuit, false)
  await wait(5)
  updater.emit('update-available', { version: '9.0.0' })
  assert.deepEqual(calls, ['check'])
  handlers['update-install']()
  assert.deepEqual(calls, ['check'])

  handlers['update-download']()
  handlers['update-download']()
  updater.emit('download-progress', { percent: 41.7 })
  assert.deepEqual(sent.at(-1), { phase: 'downloading', version: '9.0.0', percent: 41 })
  updater.emit('update-downloaded', { version: '9.0.0' })
  assert.deepEqual(handlers['update-state'](), { phase: 'ready', version: '9.0.0' })

  handlers['update-install']()
  assert.deepEqual(calls, ['check', 'download', 'close'])
  window.emit('closed')
  assert.deepEqual(calls.at(-1), ['install', true, true])
})

test('closing later does not install, once the person chose to stay', () => {
  const { calls, handlers, updater, window, offer } = setUp()
  updater.emit('update-downloaded', { version: '9.0.0' })
  handlers['update-install']()
  offer.stay()
  window.emit('closed')
  assert.deepEqual(calls, ['close'])
})

test('says nothing without internet, and lets a failed download be tried again', () => {
  const { calls, handlers, updater, sent } = setUp()
  updater.emit('error', new Error('offline'))
  assert.deepEqual(sent, [])
  updater.emit('update-available', { version: '9.0.0' })
  handlers['update-download']()
  updater.emit('error', new Error('cut off'))
  assert.deepEqual(sent.at(-1), { phase: 'failed', version: '9.0.0' })
  handlers['update-download']()
  assert.equal(calls.filter((call) => call === 'download').length, 2)
})
