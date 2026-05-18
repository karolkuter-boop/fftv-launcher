'use strict'

const { execSync } = require('child_process')
const path = require('path')
const fs   = require('fs')
const os   = require('os')

// ─── Version probe ─────────────────────────────────────────────────────────

function probeVersion(javaExe) {
  try {
    const out = execSync(`"${javaExe}" -version 2>&1`, { encoding: 'utf8', timeout: 4000 })
    const m   = out.match(/version "([^"]+)"/)
    if (!m) return null
    const raw = m[1]
    // Normalize: "1.8.0_351" → 8, "21.0.2" → 21
    const major = raw.startsWith('1.') ? parseInt(raw.split('.')[1]) : parseInt(raw.split('.')[0])
    return isNaN(major) ? null : major
  } catch {
    return null
  }
}

function addIfNew(list, exePath, label) {
  if (!exePath || list.some(e => e.path === exePath)) return
  if (!fs.existsSync(exePath)) return
  const ver = probeVersion(exePath)
  if (ver !== null) list.push({ path: exePath, version: ver, label: label || `Java ${ver}` })
}

// ─── Detect ────────────────────────────────────────────────────────────────

function detectJavaInstallations() {
  const found = []
  const exe = name => process.platform === 'win32' ? `${name}.exe` : name

  // JAVA_HOME env
  if (process.env.JAVA_HOME) {
    addIfNew(found, path.join(process.env.JAVA_HOME, 'bin', exe('java')), `JAVA_HOME (Java ?)`)
  }

  // ── Windows ────────────────────────────────────────────────────────────
  if (process.platform === 'win32') {
    const regRoots = [
      'HKLM\\SOFTWARE\\JavaSoft\\Java Runtime Environment',
      'HKLM\\SOFTWARE\\JavaSoft\\JDK',
      'HKLM\\SOFTWARE\\JavaSoft\\Java Development Kit',
      'HKLM\\SOFTWARE\\WOW6432Node\\JavaSoft\\JDK',
      'HKLM\\SOFTWARE\\Eclipse Foundation\\JDK',
      'HKLM\\SOFTWARE\\Eclipse Adoptium\\JRE',
      'HKLM\\SOFTWARE\\Eclipse Adoptium\\JDK',
      'HKLM\\SOFTWARE\\Microsoft\\JDK',
      'HKLM\\SOFTWARE\\Amazon Corretto\\JDK',
    ]

    for (const root of regRoots) {
      try {
        // List sub-keys (versions)
        const list = execSync(`reg query "${root}" 2>nul`, { encoding: 'utf8', timeout: 2000 })
        for (const sub of list.split('\n').filter(l => l.trim().startsWith(root))) {
          try {
            const home = execSync(`reg query "${sub.trim()}" /v JavaHome 2>nul`, { encoding: 'utf8', timeout: 1000 })
            const m = home.match(/JavaHome\s+REG_SZ\s+(.+)/)
            if (m) addIfNew(found, path.join(m[1].trim(), 'bin', 'java.exe'), `Java (Registry)`)
          } catch {}
        }
      } catch {}
    }

    // Common install directories
    const dirs = [
      'C:\\Program Files\\Java',
      'C:\\Program Files\\Eclipse Adoptium',
      'C:\\Program Files\\Microsoft',
      'C:\\Program Files\\Amazon Corretto',
      'C:\\Program Files\\Azul Systems',
      path.join(os.homedir(), '.jdks'),
      path.join(os.homedir(), 'AppData', 'Local', 'Programs', 'Java'),
    ]
    for (const dir of dirs) {
      if (!fs.existsSync(dir)) continue
      for (const sub of fs.readdirSync(dir)) {
        addIfNew(found, path.join(dir, sub, 'bin', 'java.exe'), `Java (${sub})`)
      }
    }
  }

  // ── macOS ──────────────────────────────────────────────────────────────
  if (process.platform === 'darwin') {
    try {
      const jh = execSync('/usr/libexec/java_home -V 2>&1', { encoding: 'utf8', timeout: 3000 })
      for (const line of jh.split('\n')) {
        const m = line.match(/\s+[\d.]+.*?"[^"]*"\s+(.+)$/)
        if (m) addIfNew(found, path.join(m[1].trim(), 'bin', 'java'), 'Java (macOS)')
      }
    } catch {}

    const macDirs = [
      '/Library/Java/JavaVirtualMachines',
      path.join(os.homedir(), 'Library/Java/JavaVirtualMachines'),
    ]
    for (const dir of macDirs) {
      if (!fs.existsSync(dir)) continue
      for (const jvm of fs.readdirSync(dir)) {
        addIfNew(found, path.join(dir, jvm, 'Contents/Home/bin/java'), `Java (${jvm})`)
      }
    }
  }

  // PATH fallback
  try {
    const cmd = process.platform === 'win32' ? 'where java' : 'which java'
    const bin = execSync(cmd, { encoding: 'utf8', timeout: 2000 }).split('\n')[0].trim()
    if (bin) addIfNew(found, bin, 'Java (PATH)')
  } catch {}

  // Sort by preferred version: 21 > 17 > 11 > 8 > rest
  const pref = [21, 17, 11, 8]
  found.sort((a, b) => {
    const ai = pref.indexOf(a.version)
    const bi = pref.indexOf(b.version)
    if (ai !== -1 && bi !== -1) return ai - bi
    if (ai !== -1) return -1
    if (bi !== -1) return 1
    return b.version - a.version
  })

  // Deduplicate paths
  const seen = new Set()
  return found.filter(e => {
    if (seen.has(e.path)) return false
    seen.add(e.path)
    return true
  })
}

// ─── Resolve best java exe ─────────────────────────────────────────────────

function resolveJavaExe(customPath) {
  if (customPath && fs.existsSync(customPath)) return customPath
  const list = detectJavaInstallations()
  return list[0]?.path ?? 'java'   // fallback to PATH
}

// ─── MC version → required Java major ──────────────────────────────────────
// https://minecraft.wiki/w/Java_Edition_version_history (Java requirements)

function requiredJavaMajor(mc) {
  const m = String(mc || '').match(/^(\d+)\.(\d+)(?:\.(\d+))?/)
  if (!m) return 21  // unknown → assume modern
  const major = +m[1], minor = +m[2], patch = +(m[3] || 0)
  if (major !== 1) return 21
  // 1.20.5+ and 1.21+ require Java 21
  if (minor >= 21) return 21
  if (minor === 20 && patch >= 5) return 21
  // 1.18 – 1.20.4 require Java 17
  if (minor >= 18) return 17
  // 1.17 requires Java 16 (17 also works)
  if (minor === 17) return 17
  // 1.16 and below: Java 8
  return 8
}

// Pick best installed Java for the given MC version.
// 1) exact major match, 2) higher major (compatible for modern MC), 3) any.
// Returns { path, version, label } or null.
function pickJavaForMinecraft(mc) {
  const required = requiredJavaMajor(mc)
  const all = detectJavaInstallations()
  if (!all.length) return null

  const exact = all.find(j => j.version === required)
  if (exact) return exact

  // For modern MC (≥1.17) a higher Java major works (e.g. Java 21 runs 1.20)
  if (required >= 16) {
    const newer = all.find(j => j.version >= required)
    if (newer) return newer
  }

  // Last resort
  return all[0]
}

module.exports = {
  detectJavaInstallations,
  resolveJavaExe,
  requiredJavaMajor,
  pickJavaForMinecraft,
}
