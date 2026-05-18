'use strict'

var path     = require('path')
var os       = require('os')
var fs       = require('fs')
var cp       = require('child_process')
var spawn    = cp.spawn
var execSync = cp.execSync

function getPrismDataDir() {
  if (process.platform === 'win32')
    return path.join(os.homedir(), 'AppData', 'Roaming', 'PrismLauncher')
  if (process.platform === 'darwin')
    return path.join(os.homedir(), 'Library', 'Application Support', 'PrismLauncher')
  return path.join(os.homedir(), '.local', 'share', 'PrismLauncher')
}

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

function readPrismAccountsFile() {
  try {
    var accFile = path.join(getPrismDataDir(), 'accounts.json')
    if (!fs.existsSync(accFile)) return { accounts: [], activeAccount: '' }
    return JSON.parse(fs.readFileSync(accFile, 'utf8'))
  } catch(e) {
    return { accounts: [], activeAccount: '' }
  }
}

function getActiveAccount() {
  var data = readPrismAccountsFile()
  if (!data.accounts || !data.accounts.length) return null
  var active = data.accounts.find(function(a) { return a.profileId === data.activeAccount })
  if (!active) active = data.accounts[0]
  if (!active) return null
  var name = active.profileName
    || (active.minecraftProfile && active.minecraftProfile.name)
    || 'Unknown'
  var uuid = active.profileId || ''
  return { uuid: uuid, username: name }
}

function listAccounts() {
  var data = readPrismAccountsFile()
  if (!data.accounts) return []
  return data.accounts.map(function(a) {
    return {
      uuid: a.profileId || '',
      username: a.profileName
        || (a.minecraftProfile && a.minecraftProfile.name)
        || 'Unknown',
    }
  })
}

function openPrismForLogin() {
  var exe = getPrismExe()
  try { spawn(exe, [], { detached: true, stdio: 'ignore' }).unref() } catch(e) {}
}

function isPrismRunning() {
  try {
    if (process.platform === 'win32') {
      var out = execSync('tasklist /fi "imagename eq prismlauncher.exe" /nh /fo csv', { encoding: 'utf8', timeout: 3000 })
      return /prismlauncher\.exe/i.test(out)
    }
    if (process.platform === 'darwin' || process.platform === 'linux') {
      execSync('pgrep -x prismlauncher', { timeout: 3000 })
      return true
    }
  } catch(e) {}
  return false
}

function killPrism(force) {
  try {
    if (process.platform === 'win32') {
      execSync('taskkill /im prismlauncher.exe' + (force ? ' /f' : '') + ' /t', { timeout: 3000, stdio: 'ignore' })
    } else {
      execSync('pkill ' + (force ? '-9 ' : '') + '-x prismlauncher', { timeout: 3000, stdio: 'ignore' })
    }
  } catch(e) {}
}

function sleep(ms) { return new Promise(function(r) { setTimeout(r, ms) }) }

async function closePrismAndWait(timeoutMs) {
  if (!isPrismRunning()) return true
  killPrism(false)
  var deadline = Date.now() + (timeoutMs || 5000)
  while (Date.now() < deadline) {
    if (!isPrismRunning()) return true
    await sleep(200)
  }
  // still alive — force
  killPrism(true)
  deadline = Date.now() + 2000
  while (Date.now() < deadline) {
    if (!isPrismRunning()) return true
    await sleep(150)
  }
  return !isPrismRunning()
}

module.exports = { getActiveAccount, listAccounts, openPrismForLogin, isPrismRunning, closePrismAndWait }
