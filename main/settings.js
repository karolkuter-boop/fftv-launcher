'use strict'

var app  = require('electron').app
var fs   = require('fs')
var path = require('path')

function settingsPath() {
  return path.join(app.getPath('userData'), 'settings.json')
}

function loadSettings() {
  try {
    return JSON.parse(fs.readFileSync(settingsPath(), 'utf8'))
  } catch(e) {
    return { javaPath: '', memMin: 1024, memMax: 4096, jvmArgs: '' }
  }
}

function saveSettings(patch) {
  var current = loadSettings()
  var merged  = {}
  var k
  for (k in current) merged[k] = current[k]
  for (k in patch)   merged[k] = patch[k]
  fs.writeFileSync(settingsPath(), JSON.stringify(merged, null, 2), 'utf8')
}

module.exports = { loadSettings, saveSettings }
