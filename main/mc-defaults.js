'use strict'

var fs   = require('fs')
var path = require('path')

// Domyslne ustawienia FFTV stosowane TYLKO przy swiezej instalacji paczki.
// Nigdy nie nadpisujemy istniejacych plikow (gracz mogl juz cos zmienic).

var DEFAULT_OPTIONS = {
  fov:                  90,        // 30-110, default 70
  gamma:                1.0,       // 0.0 - 1.0, max jasnosc
  soundCategory_master: 0.5,       // wszystkie dzwieki na 50%
  soundCategory_music:  0.0,       // muzyka wyciszona
  narrator:             0,         // 0=OFF, 1=All, 2=Chat, 3=System
  enableVsync:          false,     // VSync OFF
  maxFps:               260,       // 10-260, 260 = "Unlimited" w UI
}

var DEFAULT_SERVERS = [
  { name: 'FFTV1', ip: 'fftv.csrv.gg' },
  { name: 'FFTV2', ip: 'fuckersi.csrv.gg' },
]

// ─── options.txt ────────────────────────────────────────────────────────────
// MC parsuje key:value per linia. Wpisuje tylko nasze klucze — MC dopisze
// reszte z defaultami przy pierwszym wyjsciu z gry.

function writeDefaultOptionsTxt(mcDir) {
  var file = path.join(mcDir, 'options.txt')
  if (fs.existsSync(file)) return false
  var lines = []
  for (var k in DEFAULT_OPTIONS) lines.push(k + ':' + DEFAULT_OPTIONS[k])
  fs.mkdirSync(mcDir, { recursive: true })
  fs.writeFileSync(file, lines.join('\n') + '\n', 'utf8')
  return true
}

// ─── servers.dat (NBT) ──────────────────────────────────────────────────────
// Format: uncompressed NBT z root TAG_Compound zawierajacym TAG_List "servers".
// https://minecraft.wiki/w/Servers.dat_format

function encodeServersDat(servers) {
  var parts = []
  function pushByte(b)   { var x = Buffer.alloc(1); x.writeUInt8(b, 0);   parts.push(x) }
  function pushInt16(n)  { var x = Buffer.alloc(2); x.writeInt16BE(n, 0); parts.push(x) }
  function pushInt32(n)  { var x = Buffer.alloc(4); x.writeInt32BE(n, 0); parts.push(x) }
  function pushString(s) {
    var enc = Buffer.from(String(s), 'utf8')
    pushInt16(enc.length)
    parts.push(enc)
  }
  function tagHeader(type, name) { pushByte(type); pushString(name) }
  function tagString(name, val)  { pushByte(0x08); pushString(name); pushString(val) }

  // Root: TAG_Compound, no name
  tagHeader(0x0a, '')

  // TAG_List "servers" of TAG_Compound
  tagHeader(0x09, 'servers')
  pushByte(0x0a)             // list element type = TAG_Compound
  pushInt32(servers.length)

  for (var i = 0; i < servers.length; i++) {
    var s = servers[i]
    // each compound element (no name header inside list)
    tagString('name', s.name)
    tagString('ip',   s.ip)
    pushByte(0x00)           // TAG_End for entry compound
  }

  pushByte(0x00)             // TAG_End for root compound
  return Buffer.concat(parts)
}

function writeDefaultServersDat(mcDir) {
  var file = path.join(mcDir, 'servers.dat')
  if (fs.existsSync(file)) return false
  fs.mkdirSync(mcDir, { recursive: true })
  fs.writeFileSync(file, encodeServersDat(DEFAULT_SERVERS))
  return true
}

// ─── Apply both ─────────────────────────────────────────────────────────────

function applyFreshDefaults(mcDir) {
  var written = []
  if (writeDefaultOptionsTxt(mcDir)) written.push('options.txt')
  if (writeDefaultServersDat(mcDir)) written.push('servers.dat')
  return written
}

module.exports = {
  applyFreshDefaults,
  writeDefaultOptionsTxt,
  writeDefaultServersDat,
  DEFAULT_OPTIONS,
  DEFAULT_SERVERS,
}
