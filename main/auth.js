'use strict'

var path  = require('path')
var os    = require('os')
var fs    = require('fs')
var spawn = require('child_process').spawn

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

module.exports = { getActiveAccount, listAccounts, openPrismForLogin }
