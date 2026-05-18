'use strict'

// --- State ---
let selectedPack  = null
let isLaunching   = false
let currentAccount = null
let javaInstallations = []

// --- Window controls ---
document.getElementById('btn-min').addEventListener('click', () => api.minimize())
document.getElementById('btn-close').addEventListener('click', () => api.close())

// --- Auto-update ---
api.onUpdateAvailable(() => document.getElementById('update-bar').classList.remove('hidden'))
api.onUpdateDownloaded(() => document.getElementById('update-bar').classList.remove('hidden'))
document.getElementById('btn-update').addEventListener('click', () => api.installUpdate())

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

function renderPacks(packs) {
  if (!packs.length) {
    document.getElementById('pack-list').innerHTML =
      '<div class="state-msg">Brak aktywnych odcinkow.</div>'
    return
  }
  const html = packs.map((pack, i) => {
    const slug   = pack.status.toLowerCase().replace(/ /g, '-')
    const status = '<span class="tag ' + slug + '">' + esc(pack.status) + '</span>'
    const series = (pack.series || []).map(s => '<span class="tag">' + esc(s) + '</span>').join('')
    return '<div class="pack-card" data-i="' + i + '" role="button" tabindex="0">' +
      '<div><div class="pack-name">' + esc(pack.title) + '</div>' +
      '<div class="pack-tags">' + status + series + '</div></div>' +
      '<span class="pack-arrow">&#x203A;</span></div>'
  }).join('')
  document.getElementById('pack-list').innerHTML = html
  document.querySelectorAll('.pack-card').forEach(el => {
    el.addEventListener('click',   () => openLaunch(packs[+el.dataset.i]))
    el.addEventListener('keydown', e => e.key === 'Enter' && openLaunch(packs[+el.dataset.i]))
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
  const btn = document.getElementById('btn-play')
  btn.disabled    = false
  btn.textContent = '►  GRAJ'
  showView('launch')
}

document.getElementById('btn-back').addEventListener('click', () => {
  if (isLaunching) return
  selectedPack = null
  goToPacks()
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
  } else {
    btn.disabled    = false
    btn.textContent = '►  SPROBUJ PONOWNIE'
    isLaunching     = false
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

  sliderMin.value = s.memMin || 1024
  sliderMax.value = s.memMax || 4096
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

  document.getElementById('java-select').addEventListener('change', e => {
    document.getElementById('java-path-display').textContent = e.target.value || ''
  })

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
    document.getElementById('java-path-display').textContent = p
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
  if (!javaInstallations.length) {
    const o = document.createElement('option')
    o.value = ''
    o.textContent = 'Nie znaleziono Javy - kliknij Przegladaj'
    sel.appendChild(o)
  }
  for (const j of javaInstallations) {
    const o = document.createElement('option')
    o.value = j.path
    o.textContent = 'Java ' + j.version + '  -  ' + j.label
    sel.appendChild(o)
  }
  if (savedPath && !javaInstallations.some(j => j.path === savedPath)) {
    const o = document.createElement('option')
    o.value = savedPath
    o.textContent = savedPath
    sel.appendChild(o)
  }
  sel.value = savedPath || (javaInstallations[0] ? javaInstallations[0].path : '')
  document.getElementById('java-path-display').textContent = sel.value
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
  await loadAccount()
  await loadCatalog()
})()
