'use strict'

// --- State ---
let selectedPack  = null
let isLaunching   = false
let currentAccount = null
let javaInstallations = []

// --- Window controls ---
document.getElementById('btn-min').addEventListener('click', () => api.minimize())
document.getElementById('btn-close').addEventListener('click', () => api.close())

// --- Auto-update (launcher itself) ---
let currentUpdateState = { status: 'idle' }
let appVersion = '1.0.0'

function fmtUpdateError(e) {
  if (!e) return ''
  const s = String(e).replace(/^Error:\s*/, '')
  return s.length > 40 ? s.slice(0, 37) + '...' : s
}

function renderUpdateButton(state) {
  currentUpdateState = state || { status: 'idle' }
  const btn   = document.getElementById('btn-launcher-update')
  const icon  = document.getElementById('update-icon')
  const label = document.getElementById('update-label')
  const sub   = document.getElementById('update-sub')

  btn.classList.remove('has-update', 'checking', 'no-update', 'error', 'dev')

  switch (currentUpdateState.status) {
    case 'checking':
      icon.textContent  = '↻'
      label.textContent = 'Sprawdzam...'
      sub.textContent   = 'v' + appVersion
      btn.classList.add('checking')
      btn.title = 'Sprawdzam dostępność aktualizacji'
      break
    case 'available':
      icon.textContent  = '⬇'
      label.textContent = 'Pobieranie...'
      sub.textContent   = currentUpdateState.info ? 'v' + currentUpdateState.info.version : ''
      btn.classList.add('has-update')
      btn.title = 'Pobieranie nowej wersji'
      break
    case 'downloading': {
      const pct = currentUpdateState.progress && typeof currentUpdateState.progress.percent === 'number'
        ? Math.round(currentUpdateState.progress.percent) : 0
      icon.textContent  = '⬇'
      label.textContent = 'Pobieranie ' + pct + '%'
      sub.textContent   = currentUpdateState.info ? 'v' + currentUpdateState.info.version : ''
      btn.classList.add('has-update')
      btn.title = 'Pobieranie nowej wersji (' + pct + '%)'
      break
    }
    case 'downloaded':
      icon.textContent  = '⚡'
      label.textContent = 'AKTUALIZUJ'
      sub.textContent   = currentUpdateState.info ? 'restart → v' + currentUpdateState.info.version : 'restart i instaluj'
      btn.classList.add('has-update')
      btn.title = 'Kliknij aby zrestartowac i zainstalowac' + (currentUpdateState.info ? ' v' + currentUpdateState.info.version : '')
      break
    case 'no-update':
      icon.textContent  = '✓'
      label.textContent = 'Aktualne'
      sub.textContent   = 'v' + appVersion
      btn.classList.add('no-update')
      btn.title = 'Launcher jest aktualny'
      break
    case 'error':
      icon.textContent  = '!'
      label.textContent = 'Blad sprawdzania'
      sub.textContent   = fmtUpdateError(currentUpdateState.error) || 'kliknij aby ponowic'
      btn.classList.add('error')
      btn.title = currentUpdateState.error || 'Sprawdzanie aktualizacji nie powiodlo sie'
      break
    case 'dev':
      icon.textContent  = '⚠'
      label.textContent = 'Tryb dev'
      sub.textContent   = 'auto-update wylaczony'
      btn.classList.add('dev')
      btn.title = 'W trybie deweloperskim (npm start) auto-update jest wylaczony. Buduj installer aby testowac.'
      break
    default: // idle
      icon.textContent  = '↻'
      label.textContent = 'Sprawdz aktualizacje'
      sub.textContent   = 'v' + appVersion
      btn.title = 'Sprawdz dostepnosc nowej wersji launchera'
  }
}

document.getElementById('btn-launcher-update').addEventListener('click', async () => {
  const s = currentUpdateState.status
  if (s === 'downloaded') {
    await api.updateInstall()
    return
  }
  if (s === 'checking' || s === 'downloading' || s === 'available' || s === 'dev') return
  await api.updateCheck()
})

api.onUpdateState(renderUpdateButton)

// --- Navigation ---
document.querySelectorAll('.nav-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const view = btn.dataset.view
    showView(view)
    document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'))
    btn.classList.add('active')
    if (view === 'settings') initSettingsView()
  })
})

function showView(name) {
  document.querySelectorAll('.view').forEach(v => {
    v.classList.toggle('hidden', v.id !== 'view-' + name)
  })
}

function goToPacks() {
  showView('packs')
  document.querySelectorAll('.nav-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.view === 'packs')
  })
}

// --- Account sidebar ---
function avatarUrl(uuid) {
  if (!uuid) return ''
  return 'https://crafatar.com/avatars/' + uuid.replace(/-/g,'') + '?size=34&overlay=true'
}

function updateAccountSidebar(account) {
  const nameEl   = document.getElementById('account-name')
  const statusEl = document.getElementById('account-status')
  const avatarEl = document.getElementById('account-avatar')
  const phEl     = document.getElementById('account-avatar-placeholder')

  if (account) {
    nameEl.textContent     = account.username
    statusEl.textContent   = 'Konto aktywne ✅'
    avatarEl.src           = avatarUrl(account.uuid)
    avatarEl.style.display = 'block'
    phEl.style.display     = 'none'
    avatarEl.onerror = () => {
      avatarEl.style.display = 'none'
      phEl.style.display     = 'flex'
      phEl.textContent       = (account.username[0] || '?').toUpperCase()
    }
  } else {
    nameEl.textContent     = 'Nie zalogowano'
    statusEl.textContent   = 'Kliknij aby sie zalogowac'
    avatarEl.src           = ''
    avatarEl.style.display = 'none'
    phEl.style.display     = 'flex'
    phEl.textContent       = '?'
  }
}

async function loadAccount() {
  currentAccount = await api.accountGet()
  updateAccountSidebar(currentAccount)
}

async function refreshAccount() {
  currentAccount = await api.accountRefresh()
  updateAccountSidebar(currentAccount)
  return currentAccount
}

// --- Account modal ---
const modal        = document.getElementById('account-modal')
const modalOut     = document.getElementById('modal-logged-out')
const modalIn      = document.getElementById('modal-logged-in')
const modalLoading = document.getElementById('modal-loading')
const loginError   = document.getElementById('login-error')

function openModal() {
  modal.classList.remove('hidden')
  loginError.classList.add('hidden')
  setModalState(currentAccount ? 'in' : 'out')
}
function closeModal() { modal.classList.add('hidden') }

function setModalState(state) {
  modalOut.classList.toggle('hidden',     state !== 'out')
  modalIn.classList.toggle('hidden',      state !== 'in')
  modalLoading.classList.toggle('hidden', state !== 'loading')
  if (state === 'in' && currentAccount) {
    document.getElementById('modal-username').textContent = currentAccount.username
    document.getElementById('modal-uuid').textContent     = currentAccount.uuid || ''
    const av = document.getElementById('modal-avatar')
    av.src     = avatarUrl(currentAccount.uuid)
    av.onerror = () => { av.style.display = 'none' }
  }
}

document.getElementById('account-card').addEventListener('click', openModal)
document.getElementById('btn-modal-close').addEventListener('click', closeModal)
modal.addEventListener('click', e => { if (e.target === modal) closeModal() })

// Open Prism Launcher button (logged-out state)
document.getElementById('btn-open-prism').addEventListener('click', async () => {
  loginError.classList.add('hidden')
  setModalState('loading')
  document.getElementById('modal-loading-msg').textContent = 'Otwieranie Prism Launcher...'
  await api.accountLogin()
  // After opening Prism, show the out state with instructions
  setModalState('out')
})

// Refresh account button (logged-out state)
document.getElementById('btn-account-refresh').addEventListener('click', async () => {
  loginError.classList.add('hidden')
  setModalState('loading')
  document.getElementById('modal-loading-msg').textContent = 'Sprawdzam konto...'
  const account = await refreshAccount()
  if (account) {
    setModalState('in')
  } else {
    loginError.textContent = 'Nie znaleziono konta. Zaloguj sie w Prism Launcher i spróbuj ponownie.'
    loginError.classList.remove('hidden')
    setModalState('out')
  }
})

// Manage in Prism button (logged-in state)
document.getElementById('btn-manage-prism').addEventListener('click', async () => {
  setModalState('loading')
  document.getElementById('modal-loading-msg').textContent = 'Otwieranie Prism Launcher...'
  await api.accountLogout()
  setModalState('loading')
  document.getElementById('modal-loading-msg').textContent = 'Sprawdzam konto...'
  const account = await refreshAccount()
  setModalState(account ? 'in' : 'out')
})

// Refresh from logged-in state
document.getElementById('btn-account-refresh2').addEventListener('click', async () => {
  setModalState('loading')
  document.getElementById('modal-loading-msg').textContent = 'Sprawdzam konto...'
  const account = await refreshAccount()
  setModalState(account ? 'in' : 'out')
})

// --- Catalog ---
async function loadCatalog() {
  goToPacks()
  document.getElementById('pack-list').innerHTML =
    '<div class="state-msg">Ladowanie listy odcinkow...</div>'
  document.getElementById('pack-counter').textContent = '...'
  try {
    const catalog = await api.fetchCatalog()
    renderPacks(catalog.packs)
    const n = catalog.packs.length
    document.getElementById('pack-counter').textContent =
      n + ' ' + (n === 1 ? 'odcinek' : n < 5 ? 'odcinki' : 'odcinkow')
  } catch (err) {
    document.getElementById('pack-list').innerHTML =
      '<div class="state-msg error">Nie mozna pobrac listy:<br>' + esc(err.message) + '</div>'
    document.getElementById('pack-counter').textContent = 'blad'
  }
}

function renderIcon(icon) {
  if (!icon) return '<div class="pack-icon empty"></div>'
  if (/^https?:\/\//i.test(icon))
    return '<div class="pack-icon"><img src="' + esc(icon) + '" alt="" onerror="this.style.display=\'none\'"></div>'
  // emoji or plain text
  return '<div class="pack-icon">' + esc(icon) + '</div>'
}

function statusBadge(pack) {
  if (pack.install_status === 'up_to_date')
    return '<span class="tag status-ok" title="Lokalna kopia odpowiada zdalnej paczce">&#x2713; AKTUALNA</span>'
  if (pack.install_status === 'update_available')
    return '<span class="tag status-update" title="Zdalna paczka jest nowsza - kliknij AKTUALIZUJ">&#x2191; AKTUALIZACJA</span>'
  if (pack.install_status === 'unknown')
    return '<span class="tag status-unknown" title="Instancja istnieje, ale brak metadanych do porownania">ZAINSTALOWANA</span>'
  return ''
}

function actionButton(pack, i) {
  if (pack.install_status === 'update_available')
    return '<button class="btn-action btn-update" data-action="launch" data-i="' + i + '">&#x21BB; AKTUALIZUJ</button>'
  if (pack.installed)
    return '<button class="btn-action btn-run" data-action="launch" data-i="' + i + '">&#x25BA; URUCHOM</button>'
  return '<button class="btn-action btn-install" data-action="launch" data-i="' + i + '">&#x2B07; INSTALUJ</button>'
}

function packTooltip(pack) {
  var lines = []
  if (pack.pack_version) lines.push('Wersja: ' + pack.pack_version)
  if (pack.mc) {
    var line = 'Minecraft ' + pack.mc
    if (pack.loader) line += ' + ' + pack.loader + (pack.loader_version ? ' ' + pack.loader_version : '')
    lines.push(line)
  }
  var st = pack.installed_state
  if (st) {
    if (st.last_sync_at) {
      try { lines.push('Ostatni sync: ' + new Date(st.last_sync_at).toLocaleString('pl-PL')) }
      catch(e) {}
    }
    if (pack.status === 'update_available') {
      if (pack.pack_version && st.pack_version && pack.pack_version !== st.pack_version)
        lines.push('  pack: ' + st.pack_version + ' -> ' + pack.pack_version)
      if (pack.mc && st.mc && pack.mc !== st.mc)
        lines.push('  MC: ' + st.mc + ' -> ' + pack.mc)
      if (pack.loader_version && st.loader_version && pack.loader_version !== st.loader_version)
        lines.push('  loader: ' + st.loader_version + ' -> ' + pack.loader_version)
    }
  }
  return lines.join('\n')
}

function renderPacks(packs) {
  if (!packs.length) {
    document.getElementById('pack-list').innerHTML =
      '<div class="state-msg">Brak aktywnych odcinkow.</div>'
    return
  }
  const html = packs.map((pack, i) => {
    const slug   = (pack.status || '').toLowerCase().replace(/ /g, '-')
    const editorial = pack.status
      ? '<span class="tag ' + slug + '">' + esc(pack.status) + '</span>'
      : ''
    const series = (pack.series || []).map(s => '<span class="tag">' + esc(s) + '</span>').join('')
    const planBtn = pack.notion_url
      ? '<button class="btn-action btn-plan" data-action="plan" data-i="' + i + '" title="Otworz w Notion">PLAN</button>'
      : ''
    const action  = actionButton(pack, i)
    const tooltip = packTooltip(pack)
    return '<div class="pack-card"' + (tooltip ? ' title="' + esc(tooltip) + '"' : '') + '>' +
      renderIcon(pack.icon) +
      '<div class="pack-info">' +
        '<div class="pack-name">' + esc(pack.title) + '</div>' +
        '<div class="pack-tags">' + editorial + series + statusBadge(pack) + '</div>' +
      '</div>' +
      '<div class="pack-actions">' + planBtn + action + '</div>' +
    '</div>'
  }).join('')
  document.getElementById('pack-list').innerHTML = html
  document.querySelectorAll('[data-action="plan"]').forEach(el => {
    el.addEventListener('click', e => {
      e.stopPropagation()
      const p = packs[+el.dataset.i]
      if (p.notion_url) api.openUrl(p.notion_url)
    })
  })
  document.querySelectorAll('[data-action="launch"]').forEach(el => {
    el.addEventListener('click', e => {
      e.stopPropagation()
      openLaunch(packs[+el.dataset.i])
      // auto-start the install/launch pipeline
      setTimeout(() => document.getElementById('btn-play').click(), 0)
    })
  })
}

// --- Launch ---
function openLaunch(pack) {
  selectedPack = pack
  isLaunching  = false
  document.getElementById('launch-title').textContent = pack.title
  document.getElementById('launch-meta').textContent  =
    'Status: ' + pack.status + '  ·  Seria: ' + ((pack.series || []).join(', ') || '—')
  document.getElementById('launch-log').innerHTML = ''

  // Icon
  const iconEl = document.getElementById('launch-icon')
  iconEl.innerHTML = ''
  iconEl.classList.toggle('empty', !pack.icon)
  if (pack.icon) {
    if (/^https?:\/\//i.test(pack.icon)) {
      const img = document.createElement('img')
      img.src = pack.icon
      img.alt = ''
      img.onerror = () => { img.style.display = 'none' }
      iconEl.appendChild(img)
    } else {
      iconEl.textContent = pack.icon
    }
  }

  // PLAN button
  const planBtn = document.getElementById('btn-launch-plan')
  planBtn.classList.toggle('hidden', !pack.notion_url)

  // Play button — label based on install + sync status
  const btn = document.getElementById('btn-play')
  btn.disabled = false
  if (pack.install_status === 'update_available') {
    btn.innerHTML = '↻  AKTUALIZUJ I URUCHOM'
  } else if (pack.installed) {
    btn.innerHTML = '►  URUCHOM'
  } else {
    btn.innerHTML = '⬇  INSTALUJ I URUCHOM'
  }

  // Meta line with status hint
  const meta = document.getElementById('launch-meta')
  let metaParts = []
  if (pack.status) metaParts.push('Status: ' + pack.status)
  if (pack.series && pack.series.length) metaParts.push('Seria: ' + pack.series.join(', '))
  if (pack.install_status === 'update_available') metaParts.push('AKTUALIZACJA DOSTĘPNA')
  else if (pack.install_status === 'up_to_date') metaParts.push('lokalnie aktualna')
  meta.textContent = metaParts.join('  ·  ')

  showView('launch')
}

document.getElementById('btn-back').addEventListener('click', () => {
  if (isLaunching) return
  selectedPack = null
  goToPacks()
})

document.getElementById('btn-launch-plan').addEventListener('click', () => {
  if (selectedPack && selectedPack.notion_url) api.openUrl(selectedPack.notion_url)
})

document.getElementById('btn-play').addEventListener('click', async () => {
  if (!selectedPack || isLaunching) return
  if (!currentAccount) { openModal(); return }
  isLaunching = true
  const btn = document.getElementById('btn-play')
  btn.disabled    = true
  btn.textContent = 'Uruchamianie...'
  document.getElementById('launch-log').innerHTML = ''
  const result = await api.launchPack(selectedPack)
  if (result.success) {
    btn.textContent = 'Gra uruchomiona!'
    selectedPack.installed = true
    selectedPack.install_status = 'up_to_date'
    // Refresh catalog in background so badges/labels reflect the new state next time user goes back
    loadCatalog().catch(() => {})
  } else {
    btn.disabled  = false
    btn.innerHTML = '↻  SPROBUJ PONOWNIE'
    isLaunching   = false
  }
})

api.onLaunchProgress(({ msg, type }) => {
  const log  = document.getElementById('launch-log')
  const line = document.createElement('div')
  line.className   = 'log-line ' + (type || '')
  line.textContent = msg
  log.appendChild(line)
  log.scrollTop = log.scrollHeight
})

// --- Settings ---
let settingsReady = false

async function initSettingsView() {
  if (settingsReady) return
  settingsReady = true

  const s = await api.settingsGet()
  const sliderMin = document.getElementById('slider-mem-min')
  const sliderMax = document.getElementById('slider-mem-max')
  const labelMin  = document.getElementById('label-mem-min')
  const labelMax  = document.getElementById('label-mem-max')

  sliderMin.value = s.memMin || 2048
  sliderMax.value = s.memMax || 8192
  labelMin.textContent = fmtMem(sliderMin.value)
  labelMax.textContent = fmtMem(sliderMax.value)
  document.getElementById('input-jvm-args').value = s.jvmArgs || ''

  sliderMin.addEventListener('input', () => {
    if (parseInt(sliderMin.value) > parseInt(sliderMax.value)) sliderMax.value = sliderMin.value
    labelMin.textContent = fmtMem(sliderMin.value)
    labelMax.textContent = fmtMem(sliderMax.value)
  })
  sliderMax.addEventListener('input', () => {
    if (parseInt(sliderMax.value) < parseInt(sliderMin.value)) sliderMin.value = sliderMax.value
    labelMin.textContent = fmtMem(sliderMin.value)
    labelMax.textContent = fmtMem(sliderMax.value)
  })

  await refreshJavaList(s.javaPath)

  document.getElementById('java-select').addEventListener('change', updateJavaPathDisplay)

  document.getElementById('btn-java-browse').addEventListener('click', async () => {
    const p = await api.javaBrowse()
    if (!p) return
    const sel = document.getElementById('java-select')
    if (![...sel.options].some(o => o.value === p)) {
      const opt = document.createElement('option')
      opt.value = p
      opt.textContent = p
      sel.appendChild(opt)
    }
    sel.value = p
    updateJavaPathDisplay()
  })

  document.getElementById('btn-settings-save').addEventListener('click', saveSettingsUI)
}

async function saveSettingsUI() {
  const patch = {
    javaPath: document.getElementById('java-select').value,
    memMin:   parseInt(document.getElementById('slider-mem-min').value),
    memMax:   parseInt(document.getElementById('slider-mem-max').value),
    jvmArgs:  document.getElementById('input-jvm-args').value.trim(),
  }
  await api.settingsSave(patch)
  const msg = document.getElementById('settings-saved-msg')
  msg.classList.remove('hidden')
  setTimeout(() => msg.classList.add('hidden'), 2500)
  settingsReady = false
}

async function refreshJavaList(savedPath) {
  const sel = document.getElementById('java-select')
  sel.innerHTML = '<option value="">Wykrywam Jawe...</option>'
  try { javaInstallations = await api.javaDetect() } catch { javaInstallations = [] }
  sel.innerHTML = ''

  // Always offer Auto as the first option
  const auto = document.createElement('option')
  auto.value = ''
  auto.textContent = javaInstallations.length
    ? '⚡ Auto — dobierz wersje pasujaca do paczki (rekomendowane)'
    : '⚡ Auto — brak Javy wykrytej, kliknij Przegladaj'
  sel.appendChild(auto)

  for (const j of javaInstallations) {
    const o = document.createElement('option')
    o.value = j.path
    o.textContent = 'Java ' + j.version + '  —  ' + j.label
    sel.appendChild(o)
  }
  if (savedPath && !javaInstallations.some(j => j.path === savedPath)) {
    const o = document.createElement('option')
    o.value = savedPath
    o.textContent = savedPath
    sel.appendChild(o)
  }
  sel.value = savedPath || ''
  updateJavaPathDisplay()
}

function updateJavaPathDisplay() {
  const sel = document.getElementById('java-select')
  const hint = document.getElementById('java-path-display')
  if (!sel.value) {
    const versions = javaInstallations.map(j => j.version).sort((a,b) => b-a).join(', ')
    hint.textContent = versions
      ? 'Auto: launcher wybierze pasujaca do paczki (wykryto: ' + versions + ')'
      : 'Auto: brak Javy wykrytej — packwiz/Prism moze nie wystartowac'
  } else {
    hint.textContent = sel.value
  }
}

// --- Refresh catalog ---
document.getElementById('btn-refresh').addEventListener('click', loadCatalog)

// --- Helpers ---
function esc(s) {
  return String(s)
    .replace(/&/g,'&amp;').replace(/</g,'&lt;')
    .replace(/>/g,'&gt;').replace(/"/g,'&quot;')
}
function fmtMem(mb) {
  const n = parseInt(mb)
  return n >= 1024 ? (n / 1024).toFixed(n % 1024 === 0 ? 0 : 1) + ' GB' : n + ' MB'
}

// --- Init ---
;(async () => {
  try {
    appVersion = await api.appVersion()
    document.getElementById('app-version').textContent = appVersion
  } catch(e) {}
  try {
    const st = await api.updateState()
    renderUpdateButton(st)
  } catch(e) { renderUpdateButton({ status: 'idle' }) }

  await loadAccount()
  await loadCatalog()
})()
