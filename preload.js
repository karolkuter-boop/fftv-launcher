const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('api', {
  minimize:       () => ipcRenderer.send('window-minimize'),
  close:          () => ipcRenderer.send('window-close'),
  fetchCatalog:   () => ipcRenderer.invoke('fetch-catalog'),
  launchPack:     (pack) => ipcRenderer.invoke('launch-pack', pack),
  installUpdate:  () => ipcRenderer.invoke('install-update'),

  onUpdateAvailable: (cb) => ipcRenderer.on('update-available', cb),
  onUpdateDownloaded: (cb) => ipcRenderer.on('update-downloaded', cb),
  onLaunchProgress: (cb) => ipcRenderer.on('launch-progress', (_e, data) => cb(data)),
})
