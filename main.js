'use strict'

var electron   = require('electron')
var app        = electron.app
var BrowserWindow = electron.BrowserWindow
var ipcMain    = electron.ipcMain
var dialog     = electron.dialog
var shell      = electron.shell
var autoUpdater = require('electron-updater').autoUpdater
var path       = require('path')
var https      = require('https')
var fs         = require('fs')
var spawn      = require('child_process').spawn
var os         = require('os')

var auth     = require('./main/auth')
var settings = require('./main/settings')
var java     = require('./main/java')

var CATALOG_URL = 'https://karolkuter-boop.github.io/fftv-modpacks/catalog.json'
var mainWindow

// --- Window ---
function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1020, height: 640, minWidth: 820, minHeight: 540,
    frame: false, backgroundColor: '#0f0f0f',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false,
    },
  })
  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'))
}

app.whenReady().then(function() { createWindow(); setupUpdater() })
app.on('window-all-closed', function() { if (process.platform !== 'darwin') app.quit() })
app.on('activate', function() { if (!BrowserWindow.getAllWindows().length) createWindow() })

// --- Auto-updater ---
function setupUpdater() {
  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.on('update-available',  function() { mainWindow && mainWindow.webContents.send('update-available') })
  autoUpdater.on('update-downloaded', function() { mainWindow && mainWindow.webContents.send('update-downloaded') })
  autoUpdater.on('error', function(e) { console.log('[updater]', e.message) })
  autoUpdater.checkForUpdatesAndNotify().catch(function() {})
  setInterval(function() { autoUpdater.checkForUpdatesAndNotify().catch(function() {}) }, 30 * 60 * 1000)
}

ipcMain.handle('install-update', function() { autoUpdater.quitAndInstall() })

// --- Window controls ---
ipcMain.on('window-minimize', function() { mainWindow && mainWindow.minimize() })
ipcMain.on('window-close',    function() { mainWindow && mainWindow.close() })

// --- HTTP helper ---
function httpsGet(url, redirects) {
  redirects = redirects || 0
  return new Promise(function(resolve, reject) {
    if (redirects > 5) return reject(new Error('Too many redirects'))
    https.get(url, { headers: { 'User-Agent': 'FFTV-Launcher/' + app.getVersion() } }, function(res) {
      if (res.statusCode === 301 || res.statusCode === 302)
        return resolve(httpsGet(res.headers.location, redirects + 1))
      var d = ''
      res.on('data', function(c) { d += c })
      res.on('end',  function()  { resolve(d) })
      res.on('error', reject)
    }).on('error', reject)
  })
}

// --- Catalog ---
ipcMain.handle('fetch-catalog', async function() {
  var text = await httpsGet(CATALOG_URL)
  return JSON.parse(text)
})

// --- Account IPC ---
ipcMain.handle('account-get', function() {
  return auth.getActiveAccount()
})
ipcMain.handle('account-list', function() {
  return auth.listAccounts()
})
ipcMain.handle('account-login', function() {
  auth.openPrismForLogin()
  // Return current account state after opening Prism
  return auth.getActiveAccount()
})
ipcMain.handle('account-logout', function() {
  // Accounts managed in Prism - just open it
  auth.openPrismForLogin()
  return auth.getActiveAccount()
})
ipcMain.handle('account-refresh', function() {
  return auth.getActiveAccount()
})

// --- Settings IPC ---
ipcMain.handle('settings-get', function() { return settings.loadSettings() })
ipcMain.handle('settings-save', function(_e, patch) { settings.saveSettings(patch); return true })
ipcMain.handle('java-detect', function() { return java.detectJavaInstallations() })
ipcMain.handle('java-browse', async function() {
  var result = await dialog.showOpenDialog(mainWindow, {
    title: 'Wybierz java.exe',
    filters: [{ name: 'java', extensions: ['exe', '*'] }],
    properties: ['openFile'],
  })
  return result.canceled ? null : result.filePaths[0]
})

// --- Paths ---
function getPrismDataDir() {
  if (process.platform === 'win32')
    return path.join(os.homedir(), 'AppData', 'Roaming', 'PrismLauncher')
  if (process.platform === 'darwin')
    return path.join(os.homedir(), 'Library', 'Application Support', 'PrismLauncher')
  return path.join(os.homedir(), '.local', 'share', 'PrismLauncher')
}
function getPrismInstancesDir() { return path.join(getPrismDataDir(), 'instances') }
function getPrismExe() {
  if (process.platform === 'win32') {
    var candidates = [
      path.join('C:\\Program Files', 'PrismLauncher', 'prismlauncher.exe'),
      path.join(os.homedir(), 'AppData', 'Local', 'Programs', 'PrismLauncher', 'prismlauncher.exe'),
      path.join(os.homedir(), 'scoop', 'apps', 'prismlauncher', 'current', 'prismlauncher.exe'),
    ]
    for (var i = 0; i < candidates.length; i++) {
      if (fs.existsSync(candidates[i])) return candidates[i]
    }
    return 'prismlauncher'
  }
  if (process.platform === 'darwin') {
    var macs = [
      '/Applications/PrismLauncher.app/Contents/MacOS/prismlauncher',
      path.join(os.homedir(), 'Applications', 'PrismLauncher.app', 'Contents', 'MacOS', 'prismlauncher'),
    ]
    for (var j = 0; j < macs.length; j++) {
      if (fs.existsSync(macs[j])) return macs[j]
    }
    return 'prismlauncher'
  }
  return 'prismlauncher'
}
function getBootstrapJar() {
  var inPkg = path.join(process.resourcesPath || '', 'packwiz-installer-bootstrap.jar')
  var inDev = path.join(__dirname, 'resources', 'packwiz-installer-bootstrap.jar')
  return fs.existsSync(inPkg) ? inPkg : inDev
}

// --- pack.toml parser ---
function parsePackToml(text) {
  var result  = {}
  var section = ''
  var lines   = text.split('\n')
  for (var i = 0; i < lines.length; i++) {
    var line     = lines[i].trim()
    var secMatch = line.match(/^\[(\w+)\]$/)
    if (secMatch) { section = secMatch[1]; continue }
    var kv = line.match(/^(\w+)\s*=\s*"([^"]+)"/)
    if (!kv) continue
    var key = section ? section + '.' + kv[1] : kv[1]
    result[key] = kv[2]
  }
  return result
}

// --- Instance creator ---
function createInstance(instancesDir, packId, packTitle, mc, loaderType, loaderVer, s) {
  var dir    = path.join(instancesDir, 'fftv-' + packId)
  fs.mkdirSync(path.join(dir, '.minecraft'), { recursive: true })
  var minMem  = s.memMin || 1024
  var maxMem  = s.memMax || 4096
  var extra   = s.jvmArgs ? ' ' + s.jvmArgs : ''
  var jvmArgs = '-Xms' + minMem + 'm -Xmx' + maxMem + 'm' + extra
  var javaPath = java.resolveJavaExe(s.javaPath)
  var cfgLines = [
    'InstanceType=OneSix',
    'name=FFTV - ' + packTitle,
    'iconKey=default',
    'OverrideJavaLocation=true',
    'JavaPath=' + javaPath,
    'OverrideJavaArgs=true',
    'JvmArgs=' + jvmArgs,
    'MinMemAlloc=' + minMem,
    'MaxMemAlloc=' + maxMem,
  ]
  fs.writeFileSync(path.join(dir, 'instance.cfg'), cfgLines.join('\n'), 'utf8')
  var components = [
    { cachedName: 'Minecraft', cachedVersion: mc, important: true, uid: 'net.minecraft', version: mc },
  ]
  if (loaderType === 'neoforge')
    components.push({ cachedName: 'NeoForge', uid: 'net.neoforged', version: loaderVer,
      cachedRequires: [{ equals: mc, uid: 'net.minecraft' }] })
  else if (loaderType === 'fabric')
    components.push({ cachedName: 'Fabric Loader', uid: 'net.fabricmc.fabric-loader', version: loaderVer })
  else if (loaderType === 'forge')
    components.push({ cachedName: 'Forge', uid: 'net.minecraftforge', version: loaderVer })
  fs.writeFileSync(path.join(dir, 'mmc-pack.json'),
    JSON.stringify({ components: components, formatVersion: 1 }, null, 2), 'utf8')
  return dir
}

// --- Update instance settings ---
function updateInstanceSettings(instanceDir, s) {
  var cfgFile = path.join(instanceDir, 'instance.cfg')
  if (!fs.existsSync(cfgFile)) return
  var minMem   = s.memMin || 1024
  var maxMem   = s.memMax || 4096
  var extra    = s.jvmArgs ? ' ' + s.jvmArgs : ''
  var jvmArgs  = '-Xms' + minMem + 'm -Xmx' + maxMem + 'm' + extra
  var javaPath = java.resolveJavaExe(s.javaPath)
  var cfg = fs.readFileSync(cfgFile, 'utf8')
  function setKey(key, val) {
    var re = new RegExp('^' + key + '=.*$', 'm')
    cfg = re.test(cfg) ? cfg.replace(re, key + '=' + val) : cfg + '\n' + key + '=' + val
  }
  setKey('OverrideJavaLocation', 'true')
  setKey('JavaPath', javaPath)
  setKey('OverrideJavaArgs', 'true')
  setKey('JvmArgs', jvmArgs)
  setKey('MinMemAlloc', minMem)
  setKey('MaxMemAlloc', maxMem)
  fs.writeFileSync(cfgFile, cfg, 'utf8')
}

// --- Launch ---
ipcMain.handle('launch-pack', async function(_event, pack) {
  function log(msg, type) {
    mainWindow && mainWindow.webContents.send('launch-progress', { msg: msg, type: type || 'info' })
  }
  try {
    log('Ladowanie: ' + pack.title)

    // Check account via Prism
    var account = auth.getActiveAccount()
    if (!account) throw new Error('Nie jestes zalogowany. Zaloguj sie w Prism Launcher, a nastepnie kliknij Odswierz konto.')
    log('Konto: ' + account.username)

    // pack.toml
    log('Pobieram konfiguracje paczki...')
    var tomlText = await httpsGet(pack.packwiz_url)
    var info     = parsePackToml(tomlText)
    var mc       = info['versions.minecraft'] || info['minecraft'] || '1.21.1'
    var loaderType = info['versions.neoforge'] ? 'neoforge'
                   : info['versions.fabric']   ? 'fabric'
                   : info['versions.forge']    ? 'forge'
                   : 'neoforge'
    var loaderVer = info['versions.' + loaderType] || '21.1.228'
    log('Minecraft ' + mc + ' + ' + loaderType + ' ' + loaderVer)

    // Prism instance
    var s           = settings.loadSettings()
    var instancesDir = getPrismInstancesDir()
    var instanceId   = 'fftv-' + pack.id
    var instanceDir  = path.join(instancesDir, instanceId)
    if (!fs.existsSync(instanceDir)) {
      log('Tworze instancje Prism Launcher...')
      createInstance(instancesDir, pack.id, pack.title, mc, loaderType, loaderVer, s)
      log('Instancja utworzona')
    } else {
      log('Aktualizuje ustawienia instancji (Java / RAM)...')
      updateInstanceSettings(instanceDir, s)
    }

    // packwiz-installer
    var jar = getBootstrapJar()
    if (!fs.existsSync(jar))
      throw new Error('Brak packwiz-installer-bootstrap.jar. Skontaktuj sie z adminem.')
    var mcDir   = path.join(instanceDir, '.minecraft')
    var javaExe = java.resolveJavaExe(s.javaPath)
    fs.mkdirSync(mcDir, { recursive: true })
    log('Synchronizuje mody (packwiz)...')
    await new Promise(function(resolve, reject) {
      var proc = spawn(javaExe, ['-jar', jar, '-g', '-s', 'server', pack.packwiz_url], { cwd: mcDir })
      proc.stdout.on('data', function(d) { var t = d.toString().trim(); if (t) log('  ' + t) })
      proc.stderr.on('data', function(d) { var t = d.toString().trim(); if (t) log('  ' + t) })
      proc.on('close', function(code) {
        if (code === 0) resolve()
        else reject(new Error('packwiz-installer blad (kod ' + code + ')'))
      })
      proc.on('error', function(e) { reject(new Error('Java nie znaleziona: ' + e.message)) })
    })
    log('Mody zsynchronizowane!')

    // Launch Prism
    log('Uruchamiam Prism Launcher...')
    var prism = getPrismExe()
    spawn(prism, ['--launch', instanceId], { detached: true, stdio: 'ignore' }).unref()
    log('Gra uruchomiona! Milej zabawy!', 'success')
    return { success: true }
  } catch(err) {
    log(err.message, 'error')
    return { success: false, error: err.message }
  }
})

ipcMain.on('open-url', function(_e, url) { shell.openExternal(url) })
