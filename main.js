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

var auth        = require('./main/auth')
var settings    = require('./main/settings')
var java        = require('./main/java')
var mcDefaults  = require('./main/mc-defaults')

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

app.whenReady().then(function() {
  createWindow()
  setupUpdater()
  // Startup sync — wpisz nasze instancje do grupy "FFTV Launcher", ale
  // tylko jezeli Prism nie jest uruchomiony (inaczej nadpisze przy quit'cie).
  try {
    if (!auth.isPrismRunning()) {
      var r = ensureAllFftvInGroup()
      if (r.ok && r.addedNow > 0) console.log('[group] startup: dopisano ' + r.addedNow + ' instancji do FFTV Launcher')
    }
  } catch(e) { console.log('[group] startup skipped:', e.message) }
})
app.on('window-all-closed', function() { if (process.platform !== 'darwin') app.quit() })
app.on('activate', function() { if (!BrowserWindow.getAllWindows().length) createWindow() })

// --- Auto-updater ---
// Status flow: idle -> checking -> (available -> downloading -> downloaded) | no-update | error
// In dev (npm start) electron-updater nie dziala — status: 'dev'.
var updateState = { status: 'idle', info: null, progress: null, error: null }

function emitUpdateState() {
  if (mainWindow && !mainWindow.isDestroyed())
    mainWindow.webContents.send('update-state', updateState)
}

function setUpdateState(patch) {
  updateState = Object.assign({ status: 'idle', info: null, progress: null, error: null }, updateState, patch)
  emitUpdateState()
}

function setupUpdater() {
  if (!app.isPackaged) {
    setUpdateState({ status: 'dev', info: null, progress: null, error: null })
    return
  }
  autoUpdater.autoDownload          = true
  autoUpdater.autoInstallOnAppQuit  = true
  autoUpdater.on('checking-for-update', function() {
    setUpdateState({ status: 'checking', progress: null, error: null })
  })
  autoUpdater.on('update-available', function(info) {
    setUpdateState({ status: 'available', info: info, progress: null, error: null })
  })
  autoUpdater.on('update-not-available', function(info) {
    setUpdateState({ status: 'no-update', info: info, progress: null, error: null })
  })
  autoUpdater.on('download-progress', function(progress) {
    setUpdateState({ status: 'downloading', progress: progress, error: null })
  })
  autoUpdater.on('update-downloaded', function(info) {
    setUpdateState({ status: 'downloaded', info: info, progress: null, error: null })
  })
  autoUpdater.on('error', function(e) {
    setUpdateState({ status: 'error', error: (e && e.message) || String(e) })
    console.log('[updater]', e && e.message)
  })

  // Check at startup + every 30 min
  autoUpdater.checkForUpdates().catch(function() {})
  setInterval(function() { autoUpdater.checkForUpdates().catch(function() {}) }, 30 * 60 * 1000)
}

ipcMain.handle('update-check', async function() {
  if (!app.isPackaged) return updateState
  if (updateState.status === 'checking' || updateState.status === 'downloading') return updateState
  try { await autoUpdater.checkForUpdates() }
  catch(e) { /* error handler above already sets state */ }
  return updateState
})

ipcMain.handle('update-state-get', function() { return updateState })

ipcMain.handle('update-install', function() {
  if (updateState.status !== 'downloaded') return false
  setImmediate(function() { autoUpdater.quitAndInstall() })
  return true
})

ipcMain.handle('app-version', function() { return app.getVersion() })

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

// --- Catalog status helper ---
// Compare catalog metadata vs installed state file.
// Returns: 'not_installed' | 'up_to_date' | 'update_available' | 'unknown'
function computePackStatus(pack, instanceDir) {
  if (!fs.existsSync(instanceDir)) return 'not_installed'
  var state = readInstanceState(instanceDir)
  if (!state) return 'unknown'  // legacy instance — assume OK, no badge

  // Compare fields available in catalog. Any mismatch = update available.
  var fields = ['pack_version', 'mc', 'loader', 'loader_version', 'index_hash']
  var anyCatalogMeta = false
  for (var i = 0; i < fields.length; i++) {
    var f = fields[i]
    if (pack[f]) {
      anyCatalogMeta = true
      if (state[f] !== pack[f]) return 'update_available'
    }
  }
  // Catalog has no metadata → can't tell, but instance exists & has state → call it OK
  return anyCatalogMeta ? 'up_to_date' : 'unknown'
}

// --- Catalog ---
ipcMain.handle('fetch-catalog', async function() {
  var text = await httpsGet(CATALOG_URL)
  var catalog = JSON.parse(text)
  var instancesDir = getPrismInstancesDir()
  if (Array.isArray(catalog.packs)) {
    catalog.packs = catalog.packs.map(function(p) {
      var instanceDir = path.join(instancesDir, 'fftv-' + p.id)
      p.installed      = fs.existsSync(instanceDir)
      p.install_status = computePackStatus(p, instanceDir)
      p.installed_state = p.installed ? readInstanceState(instanceDir) : null
      if (!p.notion_url && p.notion_id) {
        p.notion_url = 'https://www.notion.so/' + String(p.notion_id).replace(/-/g, '')
      }
      return p
    })
  }
  return catalog
})

ipcMain.handle('pack-installed', function(_e, packId) {
  return fs.existsSync(path.join(getPrismInstancesDir(), 'fftv-' + packId))
})

ipcMain.handle('pack-status', function(_e, pack) {
  var instanceDir = path.join(getPrismInstancesDir(), 'fftv-' + pack.id)
  return {
    install_status:  computePackStatus(pack, instanceDir),
    installed:       fs.existsSync(instanceDir),
    installed_state: readInstanceState(instanceDir),
  }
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

// --- Prism instance groups (instgroups.json) ---
// Prism czyta grupy z <data>/instgroups.json. Wpinamy nasze instancje do
// dedykowanej grupy "FFTV Launcher" zeby nie mieszaly sie z innymi.
var FFTV_GROUP = 'FFTV Launcher'

function getInstGroupsFile() {
  return path.join(getPrismDataDir(), 'instgroups.json')
}

function listFftvInstanceIds() {
  var dir = getPrismInstancesDir()
  if (!fs.existsSync(dir)) return []
  try {
    return fs.readdirSync(dir, { withFileTypes: true })
      .filter(function(e) { return e.isDirectory() && e.name.indexOf('fftv-') === 0 })
      .map(function(e) { return e.name })
  } catch(e) { return [] }
}

// Wpinamy WSZYSTKIE istniejace fftv-* instancje do grupy. Wywolywane:
//  1) przy starcie launchera (jezeli Prism zamkniety — inaczej nadpisze przy quit'cie)
//  2) przed kazdym '--launch' (po zabiciu Prisma, gwarantowanie bezpieczne)
function ensureAllFftvInGroup(groupName) {
  groupName = groupName || FFTV_GROUP
  var ids = listFftvInstanceIds()
  if (!ids.length) return { ok: false, count: 0 }

  var file = getInstGroupsFile()
  var data = { formatVersion: '1', groups: {} }
  if (fs.existsSync(file)) {
    try {
      var parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
      if (parsed && typeof parsed === 'object') data = parsed
    } catch(e) {
      console.log('[group] instgroups.json malformed, pomijam:', e.message)
      return { ok: false, count: 0 }
    }
  }
  if (!data.groups || typeof data.groups !== 'object') data.groups = {}
  if (!data.formatVersion) data.formatVersion = '1'
  if (!data.groups[groupName] || typeof data.groups[groupName] !== 'object')
    data.groups[groupName] = { hidden: false, instances: [] }
  var grp = data.groups[groupName]
  if (!Array.isArray(grp.instances)) grp.instances = []

  // Idem przez wszystkie fftv-* — usun z innych grup, dodaj do naszej.
  var addedNow = 0
  for (var i = 0; i < ids.length; i++) {
    var id = ids[i]
    for (var name in data.groups) {
      if (name === groupName) continue
      var g = data.groups[name]
      if (g && Array.isArray(g.instances))
        g.instances = g.instances.filter(function(x) { return x !== id })
    }
    if (grp.instances.indexOf(id) === -1) {
      grp.instances.push(id)
      addedNow++
    }
  }

  // Defensywnie: dedupe + filtruj nieistniejace instancje z grupy
  var existing = {}
  for (var j = 0; j < ids.length; j++) existing[ids[j]] = true
  grp.instances = grp.instances.filter(function(id, idx, arr) {
    return arr.indexOf(id) === idx && existing[id]
  })

  try {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8')
    return { ok: true, count: grp.instances.length, addedNow: addedNow }
  } catch(e) {
    console.log('[group] save fail:', e.message)
    return { ok: false, count: 0 }
  }
}

// --- Instance state file ---
var STATE_FILE = '.fftv-launcher.json'

function readInstanceState(instanceDir) {
  try { return JSON.parse(fs.readFileSync(path.join(instanceDir, STATE_FILE), 'utf8')) }
  catch(e) { return null }
}

function writeInstanceState(instanceDir, state) {
  fs.writeFileSync(path.join(instanceDir, STATE_FILE), JSON.stringify(state, null, 2), 'utf8')
}

// --- mmc-pack.json builder ---
function buildMmcComponents(mc, loaderType, loaderVer) {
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
  return components
}

function writeMmcPack(instanceDir, mc, loaderType, loaderVer) {
  fs.writeFileSync(path.join(instanceDir, 'mmc-pack.json'),
    JSON.stringify({ components: buildMmcComponents(mc, loaderType, loaderVer), formatVersion: 1 }, null, 2), 'utf8')
}

// Strip -Xms/-Xmx (and -XX:NewSize-like duplicates of mem) from user JvmArgs —
// Prism warns when JvmArgs steers memory; that's the role of MinMemAlloc/MaxMemAlloc.
function cleanJvmArgs(s) {
  return String(s || '')
    .replace(/-Xm[sx]\S+/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
}

// --- Instance creator ---
function createInstance(instancesDir, packId, packTitle, mc, loaderType, loaderVer, s, javaPath) {
  var dir = path.join(instancesDir, 'fftv-' + packId)
  fs.mkdirSync(path.join(dir, '.minecraft'), { recursive: true })
  var minMem  = s.memMin || 2048
  var maxMem  = s.memMax || 8192
  var jvmArgs = cleanJvmArgs(s.jvmArgs)
  var cfgLines = [
    'InstanceType=OneSix',
    'name=FFTV - ' + packTitle,
    'iconKey=default',
    'OverrideJavaLocation=true',
    'JavaPath=' + javaPath,
    'OverrideMemory=true',
    'MinMemAlloc=' + minMem,
    'MaxMemAlloc=' + maxMem,
  ]
  if (jvmArgs) {
    cfgLines.push('OverrideJavaArgs=true')
    cfgLines.push('JvmArgs=' + jvmArgs)
  } else {
    cfgLines.push('OverrideJavaArgs=false')
  }
  fs.writeFileSync(path.join(dir, 'instance.cfg'), cfgLines.join('\n'), 'utf8')
  writeMmcPack(dir, mc, loaderType, loaderVer)
  // Fresh install: zapisz nasze defaultowe ustawienia gracza + lista serwerow
  // (tylko gdy .minecraft jest pusty — istniejace pliki nigdy nie sa nadpisywane).
  mcDefaults.applyFreshDefaults(path.join(dir, '.minecraft'))
  return dir
}

// --- Update instance settings ---
function updateInstanceSettings(instanceDir, s, javaPath) {
  var cfgFile = path.join(instanceDir, 'instance.cfg')
  if (!fs.existsSync(cfgFile)) return
  var minMem  = s.memMin || 2048
  var maxMem  = s.memMax || 8192
  var jvmArgs = cleanJvmArgs(s.jvmArgs)
  var cfg = fs.readFileSync(cfgFile, 'utf8')
  function setKey(key, val) {
    var re = new RegExp('^' + key + '=.*$', 'm')
    cfg = re.test(cfg) ? cfg.replace(re, key + '=' + val) : cfg + '\n' + key + '=' + val
  }
  function removeKey(key) {
    var re = new RegExp('^' + key + '=.*\\n?', 'm')
    cfg = cfg.replace(re, '')
  }
  setKey('OverrideJavaLocation', 'true')
  setKey('JavaPath', javaPath)
  setKey('OverrideMemory', 'true')
  setKey('MinMemAlloc', minMem)
  setKey('MaxMemAlloc', maxMem)
  if (jvmArgs) {
    setKey('OverrideJavaArgs', 'true')
    setKey('JvmArgs', jvmArgs)
  } else {
    setKey('OverrideJavaArgs', 'false')
    removeKey('JvmArgs')
  }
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

    // Java — auto-pick per pack unless user explicitly overrode globally
    var s = settings.loadSettings()
    var requiredJava = java.requiredJavaMajor(mc)
    var javaExe
    if (s.javaPath && fs.existsSync(s.javaPath)) {
      javaExe = s.javaPath
      log('Java (override z ustawien): ' + s.javaPath)
    } else {
      var picked = java.pickJavaForMinecraft(mc)
      if (!picked) {
        throw new Error('Nie znaleziono Javy ' + requiredJava + ' wymaganej dla Minecraft ' + mc +
          '. Zainstaluj Eclipse Temurin z https://adoptium.net/temurin/releases/?version=' + requiredJava)
      }
      javaExe = picked.path
      var matchNote = picked.version === requiredJava ? '' : ' (kompatybilna z wymaganej ' + requiredJava + ')'
      log('Java auto: ' + picked.label + ' [' + picked.version + ']' + matchNote)
    }

    // Prism instance — create or update
    var instancesDir = getPrismInstancesDir()
    var instanceId   = 'fftv-' + pack.id
    var instanceDir  = path.join(instancesDir, instanceId)
    var prevState    = fs.existsSync(instanceDir) ? readInstanceState(instanceDir) : null

    if (!fs.existsSync(instanceDir)) {
      log('Tworze instancje Prism Launcher...')
      createInstance(instancesDir, pack.id, pack.title, mc, loaderType, loaderVer, s, javaExe)
      log('Instancja utworzona')
    } else {
      log('Aktualizuje ustawienia instancji (Java / RAM)...')
      updateInstanceSettings(instanceDir, s, javaExe)

      // Detect MC / loader version drift vs previous state → regenerate mmc-pack.json
      var changes = []
      if (prevState) {
        if (prevState.mc !== mc)
          changes.push('Minecraft ' + prevState.mc + ' -> ' + mc)
        if (prevState.loader !== loaderType)
          changes.push('Loader ' + prevState.loader + ' -> ' + loaderType)
        else if (prevState.loader_version !== loaderVer)
          changes.push(loaderType + ' ' + prevState.loader_version + ' -> ' + loaderVer)
        if (prevState.pack_version && info.version && prevState.pack_version !== info.version)
          changes.push('pack ' + prevState.pack_version + ' -> ' + info.version)
      }
      if (!prevState) {
        // Legacy instance bez state — bezpiecznie regeneruj mmc-pack.json
        writeMmcPack(instanceDir, mc, loaderType, loaderVer)
        log('Stara instancja bez metadanych — regeneruje mmc-pack.json')
      } else if (changes.length) {
        log('Wykryta aktualizacja paczki: ' + changes.join(', '), 'success')
        writeMmcPack(instanceDir, mc, loaderType, loaderVer)
        log('Komponenty Minecraft/loader zaktualizowane')
      } else {
        log('Paczka aktualna — synchronizuje mody na wszelki wypadek')
      }
    }

    // packwiz-installer (zawsze — synchronizuje mody do najnowszego stanu)
    var jar = getBootstrapJar()
    if (!fs.existsSync(jar))
      throw new Error('Brak packwiz-installer-bootstrap.jar. Skontaktuj sie z adminem.')
    var mcDir = path.join(instanceDir, '.minecraft')
    fs.mkdirSync(mcDir, { recursive: true })
    log('Synchronizuje mody (packwiz)...')
    await new Promise(function(resolve, reject) {
      var proc = spawn(javaExe, ['-jar', jar, '-g', '-s', 'client', pack.packwiz_url], { cwd: mcDir })
      proc.stdout.on('data', function(d) { var t = d.toString().trim(); if (t) log('  ' + t) })
      proc.stderr.on('data', function(d) { var t = d.toString().trim(); if (t) log('  ' + t) })
      proc.on('close', function(code) {
        if (code === 0) resolve()
        else reject(new Error('packwiz-installer blad (kod ' + code + ')'))
      })
      proc.on('error', function(e) { reject(new Error('Java nie znaleziona: ' + e.message)) })
    })
    log('Mody zsynchronizowane!')

    // Save fresh state — paczka jest teraz dokladnie taka jak na zdalnym
    writeInstanceState(instanceDir, {
      pack_id:         pack.id,
      pack_version:    info.version || '',
      mc:              mc,
      loader:          loaderType,
      loader_version:  loaderVer,
      index_hash:      info['index.hash'] || '',
      packwiz_url:     pack.packwiz_url,
      last_sync_at:    new Date().toISOString(),
    })

    // Launch Prism — close it first so it picks up new/updated instances on startup
    if (auth.isPrismRunning()) {
      log('Zamykam Prism Launcher zeby zaladowac nowa instancje...')
      await auth.closePrismAndWait(5000)
    }

    // Po zamknieciu Prisma bezpiecznie wpisz WSZYSTKIE fftv-* instancje
    // do grupy "FFTV Launcher" (zywy Prism nadpisalby plik przy quit'cie).
    var grpRes = ensureAllFftvInGroup()
    if (grpRes.ok) log('Grupa: FFTV Launcher (' + grpRes.count + ' instancji)')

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
