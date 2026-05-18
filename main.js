const { app, BrowserWindow, ipcMain } = require('electron')
const { autoUpdater } = require('electron-updater')
const path = require('path')
const https = require('https')
const fs = require('fs')
const { spawn } = require('child_process')
const os = require('os')

const CATALOG_URL = 'https://karolkuter-boop.github.io/fftv-modpacks/catalog.json'

let mainWindow

// ─── Window ────────────────────────────────────────────────────────────────

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 960,
    height: 620,
    minWidth: 800,
    minHeight: 520,
    frame: false,
    backgroundColor: '#111111',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'))
}

app.whenReady().then(() => {
  createWindow()
  setupUpdater()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow()
})

// ─── Auto-updater ──────────────────────────────────────────────────────────

function setupUpdater() {
  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = true

  autoUpdater.on('update-available', () => {
    mainWindow.webContents.send('update-available')
  })
  autoUpdater.on('update-downloaded', () => {
    mainWindow.webContents.send('update-downloaded')
  })
  autoUpdater.on('error', (e) => {
    console.log('Updater error:', e.message)
  })

  // Sprawdzaj co 30 minut
  autoUpdater.checkForUpdatesAndNotify().catch(() => {})
  setInterval(() => autoUpdater.checkForUpdatesAndNotify().catch(() => {}), 30 * 60 * 1000)
}

ipcMain.handle('install-update', () => {
  autoUpdater.quitAndInstall()
})

// ─── Window controls ───────────────────────────────────────────────────────

ipcMain.on('window-minimize', () => mainWindow?.minimize())
ipcMain.on('window-close', () => mainWindow?.close())

// ─── Catalog ───────────────────────────────────────────────────────────────

function httpsGet(url, redirects = 0) {
  return new Promise((resolve, reject) => {
    if (redirects > 5) return reject(new Error('Too many redirects'))
    https.get(url, { headers: { 'User-Agent': 'FFTV-Launcher/' + app.getVersion() } }, (res) => {
      if (res.statusCode === 301 || res.statusCode === 302) {
        return resolve(httpsGet(res.headers.location, redirects + 1))
      }
      let data = ''
      res.on('data', (c) => (data += c))
      res.on('end', () => resolve(data))
      res.on('error', reject)
    }).on('error', reject)
  })
}

ipcMain.handle('fetch-catalog', async () => {
  const text = await httpsGet(CATALOG_URL)
  return JSON.parse(text)
})

// ─── Paths ────────────────────────────────────────────────────────────────

function getPrismInstancesDir() {
  if (process.platform === 'win32')
    return path.join(os.homedir(), 'AppData', 'Roaming', 'PrismLauncher', 'instances')
  if (process.platform === 'darwin')
    return path.join(os.homedir(), 'Library', 'Application Support', 'PrismLauncher', 'instances')
  return path.join(os.homedir(), '.local', 'share', 'PrismLauncher', 'instances')
}

function getPrismExe() {
  if (process.platform === 'win32') {
    for (const p of [
      path.join('C:\\Program Files', 'PrismLauncher', 'prismlauncher.exe'),
      path.join(os.homedir(), 'AppData', 'Local', 'Programs', 'PrismLauncher', 'prismlauncher.exe'),
      path.join(os.homedir(), 'scoop', 'apps', 'prismlauncher', 'current', 'prismlauncher.exe'),
    ]) { if (fs.existsSync(p)) return p }
    return 'prismlauncher'
  }
  if (process.platform === 'darwin') {
    for (const p of [
      '/Applications/PrismLauncher.app/Contents/MacOS/prismlauncher',
      path.join(os.homedir(), 'Applications', 'PrismLauncher.app', 'Contents', 'MacOS', 'prismlauncher'),
    ]) { if (fs.existsSync(p)) return p }
    return 'prismlauncher'
  }
  return 'prismlauncher'
}

function getBootstrapJar() {
  const inPkg = path.join(process.resourcesPath ?? '', 'packwiz-installer-bootstrap.jar')
  const inDev = path.join(__dirname, 'resources', 'packwiz-installer-bootstrap.jar')
  return fs.existsSync(inPkg) ? inPkg : inDev
}

// ─── Pack.toml parser ─────────────────────────────────────────────────────

function parsePackToml(text) {
  const result = {}
  let inVersions = false
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    if (line === '[versions]') { inVersions = true; continue }
    if (line.startsWith('[')) { inVersions = false; continue }
    const kv = line.match(/^(\w+)\s*=\s*"([^"]+)"/)
    if (!kv) continue
    if (!inVersions && kv[1] === 'name') result.name = kv[2]
    if (inVersions) result[kv[1]] = kv[2]
  }
  return result
}

// ─── Instance creator ─────────────────────────────────────────────────────

function createInstance(instancesDir, packId, packTitle, mc, loaderType, loaderVer) {
  const dir = path.join(instancesDir, `fftv-${packId}`)
  fs.mkdirSync(path.join(dir, '.minecraft'), { recursive: true })

  fs.writeFileSync(
    path.join(dir, 'instance.cfg'),
    ['InstanceType=OneSix', `name=FFTV — ${packTitle}`, 'iconKey=default'].join('\n'),
    'utf8'
  )

  const components = [
    { cachedName: 'Minecraft', cachedVersion: mc, important: true, uid: 'net.minecraft', version: mc },
  ]
  if (loaderType === 'neoforge')
    components.push({ cachedName: 'NeoForge', uid: 'net.neoforged', version: loaderVer,
      cachedRequires: [{ equals: mc, uid: 'net.minecraft' }] })
  else if (loaderType === 'fabric')
    components.push({ cachedName: 'Fabric Loader', uid: 'net.fabricmc.fabric-loader', version: loaderVer })
  else if (loaderType === 'forge')
    components.push({ cachedName: 'Forge', uid: 'net.minecraftforge', version: loaderVer })

  fs.writeFileSync(
    path.join(dir, 'mmc-pack.json'),
    JSON.stringify({ components, formatVersion: 1 }, null, 2),
    'utf8'
  )
  return dir
}

// ─── Launch ───────────────────────────────────────────────────────────────

ipcMain.handle('launch-pack', async (_event, pack) => {
  const log = (msg, type = 'info') =>
    mainWindow.webContents.send('launch-progress', { msg, type })

  try {
    log(`🔍 ${pack.title}`)

    // 1. Pobierz pack.toml
    log('📥 Pobieram konfigurację paczki...')
    const tomlText = await httpsGet(pack.packwiz_url)
    const info = parsePackToml(tomlText)
    const mc = info.minecraft || '1.21.1'
    const loaderType = info.neoforge ? 'neoforge' : info.fabric ? 'fabric' : info.forge ? 'forge' : 'neoforge'
    const loaderVer = info.neoforge || info.fabric || info.forge || '21.1.228'
    log(`🎮 Minecraft ${mc} + ${loaderType} ${loaderVer}`)

    // 2. Instancja Prisma
    const instancesDir = getPrismInstancesDir()
    const instanceId = `fftv-${pack.id}`
    const instanceDir = path.join(instancesDir, instanceId)

    if (!fs.existsSync(instanceDir)) {
      log('🆕 Tworzę instancję Prism Launcher...')
      createInstance(instancesDir, pack.id, pack.title, mc, loaderType, loaderVer)
      log('✅ Instancja utworzona')
    } else {
      log('📁 Instancja już istnieje — aktualizuję mody')
    }

    // 3. packwiz-installer
    const jar = getBootstrapJar()
    if (!fs.existsSync(jar))
      throw new Error('Brak packwiz-installer-bootstrap.jar. Skontaktuj się z adminem.')

    const mcDir = path.join(instanceDir, '.minecraft')
    fs.mkdirSync(mcDir, { recursive: true })

    log('🔄 Synchronizuję mody...')
    await new Promise((resolve, reject) => {
      const proc = spawn('java', ['-jar', jar, '-g', '-s', 'server', pack.packwiz_url], { cwd: mcDir })
      proc.stdout.on('data', (d) => { const s = d.toString().trim(); if (s) log(`  ${s}`) })
      proc.stderr.on('data', (d) => { const s = d.toString().trim(); if (s) log(`  ${s}`) })
      proc.on('close', (code) => code === 0 ? resolve() : reject(new Error(`packwiz-installer błąd (kod ${code})`)))
      proc.on('error', (e) => reject(new Error(`Java nie znaleziona: ${e.message}`)))
    })
    log('✅ Mody zsynchronizowane!')

    // 4. Uruchom Prism
    log('🚀 Uruchamiam Prism Launcher...')
    const prism = getPrismExe()
    spawn(prism, ['--launch', instanceId], { detached: true, stdio: 'ignore' }).unref()
    log('🎮 Gra uruchomiona! Miłej zabawy!', 'success')

    return { success: true }
  } catch (err) {
    log(`❌ ${err.message}`, 'error')
    return { success: false, error: err.message }
  }
})
