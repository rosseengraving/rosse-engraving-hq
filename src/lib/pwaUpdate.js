// Automatic app updates.
//
// Landon, Dec 14, 2026: "how can we make it so everytime we add
// something to the app we dont have to install it again"
//
// Installing once is enough. After every deploy the installed app
// picks the new version up on its own:
//
// 1. The service worker is registered with updateViaCache: 'none',
//    so update checks always ask the server instead of trusting the
//    HTTP cache (GitHub Pages caches sw.js for 10 minutes).
// 2. We check for a new version on load, every hour, whenever the
//    app comes back to the foreground, regains focus, or reconnects.
//    A phone app resumed from the background may not navigate for
//    days, so navigation-only checks are not enough.
// 3. The new service worker activates right away (skipWaiting +
//    clientsClaim in the generated worker). When it takes over, the
//    page reloads once so it runs the new code. Sign-in, drafts and
//    filters live in localStorage, so they survive the reload.
// 4. If someone is mid-typing when an update lands, we do not yank
//    the page away. A small "Update ready" bar appears instead and
//    the reload happens once they stop editing (or tap Refresh).
//    Order/contact drafts autosave as they type either way.

const CHECK_INTERVAL_MS = 60 * 60 * 1000 // hourly
const EDIT_IDLE_MS = 4000 // quiet time after editing before reloading

let reloadStarted = false

const isEditing = () => {
  const el = document.activeElement
  if (!el) return false
  const tag = el.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable
}

const reloadOnce = () => {
  if (reloadStarted) return
  reloadStarted = true
  window.location.reload()
}

const showUpdateBar = () => {
  if (document.getElementById('hq-update-bar')) return
  const bar = document.createElement('div')
  bar.id = 'hq-update-bar'
  bar.setAttribute('role', 'status')
  bar.style.cssText = [
    'position:fixed', 'left:12px', 'right:12px', 'bottom:12px', 'z-index:9999',
    'display:flex', 'align-items:center', 'gap:12px',
    'background:#14141c', 'color:#f2f2f5', 'border:1px solid #2c2c3a',
    'border-radius:12px', 'padding:12px 14px',
    'font:14px/1.4 system-ui, sans-serif',
    'box-shadow:0 8px 30px rgba(0,0,0,.55)'
  ].join(';')
  const text = document.createElement('span')
  text.textContent = 'Update ready. It will load when you finish typing.'
  text.style.flex = '1'
  const button = document.createElement('button')
  button.type = 'button'
  button.textContent = 'Refresh now'
  button.style.cssText = [
    'background:#f2f2f5', 'color:#050507', 'border:0', 'border-radius:8px',
    'padding:8px 12px', 'font:600 14px system-ui, sans-serif', 'cursor:pointer'
  ].join(';')
  button.addEventListener('click', reloadOnce)
  bar.append(text, button)
  document.body.appendChild(bar)
}

// A new version has taken over. Reload now unless the user is in the
// middle of typing; then wait until editing goes quiet.
const applyUpdate = () => {
  if (!isEditing()) {
    reloadOnce()
    return
  }
  showUpdateBar()
  let lastEdit = Date.now()
  const markEdit = () => { lastEdit = Date.now() }
  document.addEventListener('input', markEdit, true)
  const timer = window.setInterval(() => {
    if (!isEditing() && Date.now() - lastEdit >= EDIT_IDLE_MS) {
      window.clearInterval(timer)
      document.removeEventListener('input', markEdit, true)
      reloadOnce()
    }
  }, 1000)
}

export const registerPwaUpdates = () => {
  if (!import.meta.env.PROD) return
  if (!('serviceWorker' in navigator)) return

  // First install also fires controllerchange (clientsClaim). That
  // first claim is not an update; every takeover after it is. (On a
  // fresh install there is no controller yet when this runs, so
  // checking only at startup would miss updates in that session.)
  let seenController = Boolean(navigator.serviceWorker.controller)
  let updateApplied = false
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!seenController) {
      seenController = true
      return
    }
    if (updateApplied) return
    updateApplied = true
    applyUpdate()
  })

  const base = import.meta.env.BASE_URL
  navigator.serviceWorker
    .register(`${base}sw.js`, { scope: base, updateViaCache: 'none' })
    .then((registration) => {
      const check = () => { registration.update().catch(() => {}) }
      check()
      window.setInterval(check, CHECK_INTERVAL_MS)
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') check()
      })
      window.addEventListener('focus', check)
      window.addEventListener('online', check)
    })
    .catch(() => {
      // No service worker (old browser, blocked): the app still works
      // as a plain website and updates on the next manual reload.
    })
}
