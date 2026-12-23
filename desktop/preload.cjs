const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('kmmProgram', {
  version: process.argv.find((arg) => arg.startsWith('--kmm-version='))?.split('=')[1] ?? '',
  /** Calls back now and with each change. */
  onUpdate(listener) {
    ipcRenderer.on('update-state', (_, state) => listener(state))
    ipcRenderer.invoke('update-state').then(listener, () => {}) // no handler where there are no updates
  },
  download: () => ipcRenderer.invoke('update-download'),
  install: () => ipcRenderer.invoke('update-install'),
})
