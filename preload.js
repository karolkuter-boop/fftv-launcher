const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('api', {
  // Window
  minimize: () => ipcRenderer.send('window-minimize'),
  close:    () => ipcRenderer.send('window-close'),

  // Auto-update (launcher itself)
  updateCheck:   () => ipcRenderer.invoke('update-check'),
  updateInstall: () => ipcRenderer.invoke('update-install'),
  updateState:   () => ipcRenderer.invoke('update-state-get'),
  onUpdateState: (cb) => ipcRenderer.on('update-state', (_e, s) => cb(s)),
  appVersion:    () => ipcRenderer.invoke('app-version'),

  // Catalog
  fetchCatalog:   () => ipcRenderer.invoke('fetch-catalog'),
  packInstalled:  (packId) => ipcRenderer.invoke('pack-installed', packId),
  packStatus:     (pack)   => ipcRenderer.invoke('pack-status', pack),

  // Launch
  launchPack:       (pack) => ipcRenderer.invoke('launch-pack', pack),
  onLaunchProgress: (cb)   => ipcRenderer.on('launch-progress', (_e, d) => cb(d)),

  // Account (reads from Prism Launcher accounts.json)
  accountGet:     () => ipcRenderer.invoke('account-get'),
  accountList:    () => ipcRenderer.invoke('account-list'),
  accountLogin:   () => ipcRenderer.invoke('account-login'),   // opens Prism
  accountLogout:  () => ipcRenderer.invoke('account-logout'),  // opens Prism
  accountRefresh: () => ipcRenderer.invoke('account-refresh'), // re-reads Prism

  // Settings
  settingsGet:  () => ipcRenderer.invoke('settings-get'),
  settingsSave: (patch) => ipcRenderer.invoke('settings-save', patch),

  // Java
  javaDetect: () => ipcRenderer.invoke('java-detect'),
  javaBrowse: () => ipcRenderer.invoke('java-browse'),

  // Misc
  openUrl: (url) => ipcRenderer.send('open-url', url),
})
