'use strict'

// ─── State ────────────────────────────────────────────────────────────────
let selectedPack = null
let isLaunching  = false

// ─── Window controls ──────────────────────────────────────────────────────
document.getElementById('btn-min').addEventListener('click', () => api.minimize())
document.getElementById('btn-close').addEventListener('click', () => api.close())

// ─── Auto-update ──────────────────────────────────────────────────────────
api.onUpdateAvailable(() => document.getElementById('update-bar').classList.remove('hidden'))
api.onUpdateDownloaded(() => document.getElementById('update-bar').classList.remove('hidden'))
document.getElementById('btn-update').addEventListener('click', () => api.installUpdate())

// ─── Catalog ──────────────────────────────────────────────────────────────
async function loadCatalog() {
  showList()
  setPackList('<div class="state-msg">⏳ Ładowanie listy odcinków...</div>')
  document.getElementById('pack-counter').textContent = '...'

  try {
    const catalog = await api.fetchCatalog()
    renderPacks(catalog.packs)
    const n = catalog.packs.length
    document.getElementById('pack-counter').textContent =
      `${n} ${n === 1 ? 'odcinek' : n < 5 ? 'odcinki' : 'odcinków'}`
  } catch (err) {
    setPackList(`<div class="state-msg error">❌ Nie można pobrać listy:<br>${err.message}</div>`)
    document.getElementById('pack-counter').textContent = 'błąd'
  }
}

function renderPacks(packs) {
  if (!packs.length) {
    setPackList('<div class="state-msg">Brak aktywnych odcinków.<br>Sprawdź Notion — dodaj Packwiz URL i ustaw status WIP lub Planowane.</div>')
    return
  }

  const html = packs.map((pack, i) => {
    const statusSlug = pack.status.toLowerCase().replace(/ /g, '-')
    const statusTag  = `<span class="tag ${statusSlug}">${pack.status}</span>`
    const serieTags  = (pack.series || []).map(s => `<span class="tag">${s}</span>`).join('')
    return `
      <div class="pack-card" data-i="${i}" role="button" tabindex="0">
        <div>
          <div class="pack-name">${escHtml(pack.title)}</div>
          <div class="pack-tags">${statusTag}${serieTags}</div>
        </div>
        <span class="pack-arrow">›</span>
      </div>`
  }).join('')

  setPackList(html)

  document.querySelectorAll('.pack-card').forEach(el => {
    el.addEventListener('click', () => openLaunch(packs[+el.dataset.i]))
    el.addEventListener('keydown', e => e.key === 'Enter' && openLaunch(packs[+el.dataset.i]))
  })
}

function setPackList(html) {
  document.getElementById('pack-list').innerHTML = html
}

// ─── Views ────────────────────────────────────────────────────────────────
function showList() {
  document.getElementById('view-list').classList.remove('hidden')
  document.getElementById('view-launch').classList.add('hidden')
}

function showLaunch() {
  document.getElementById('view-list').classList.add('hidden')
  document.getElementById('view-launch').classList.remove('hidden')
}

function openLaunch(pack) {
  selectedPack = pack
  isLaunching  = false

  document.getElementById('launch-title').textContent = pack.title
  document.getElementById('launch-meta').textContent  =
    `Status: ${pack.status}  ·  Seria: ${(pack.series || []).join(', ') || '—'}`
  document.getElementById('launch-log').innerHTML = ''

  const btn = document.getElementById('btn-play')
  btn.disabled    = false
  btn.textContent = '▶  GRAJ'

  showLaunch()
}

document.getElementById('btn-back').addEventListener('click', () => {
  if (isLaunching) return
  selectedPack = null
  showList()
})

// ─── Launch ───────────────────────────────────────────────────────────────
document.getElementById('btn-play').addEventListener('click', async () => {
  if (!selectedPack || isLaunching) return

  isLaunching = true
  const btn   = document.getElementById('btn-play')
  btn.disabled    = true
  btn.textContent = '⏳  Uruchamianie...'
  document.getElementById('launch-log').innerHTML = ''

  const result = await api.launchPack(selectedPack)

  if (result.success) {
    btn.textContent = '🎮  Gra uruchomiona!'
  } else {
    btn.disabled    = false
    btn.textContent = '▶  SPRÓBUJ PONOWNIE'
    isLaunching = false
  }
})

api.onLaunchProgress(({ msg, type }) => {
  const log  = document.getElementById('launch-log')
  const line = document.createElement('div')
  line.className = `log-line ${type || ''}`
  line.textContent = msg
  log.appendChild(line)
  log.scrollTop = log.scrollHeight
})

// ─── Refresh ──────────────────────────────────────────────────────────────
document.getElementById('btn-refresh').addEventListener('click', loadCatalog)

// ─── Helpers ──────────────────────────────────────────────────────────────
function escHtml(s) {
  return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')
}

// ─── Init ─────────────────────────────────────────────────────────────────
loadCatalog()
