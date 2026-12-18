import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react'
import { isConfigured, supabase } from './lib/supabase'
import { getAccessRequestForEmail, getMemberByAuthId, getMemberByEmail, listBookkeepingEntries, listCommissionPayouts, listContacts, listMembers, listOrders, listStock, setPreviewSandbox } from './lib/data'
import { roleLabel } from './lib/format'
import { useInstallPrompt } from './lib/useInstallPrompt'
import InstallButton from './components/InstallButton'
import { SkeletonCards } from './components/ui'
import Auth from './screens/Auth'
import Setup from './screens/Setup'
// Screens load on demand so the first paint (sign-in, then Orders)
// does not wait on every tab's code. Chunks are precached by the
// service worker, so they still work offline after first load.
const Help = lazy(() => import('./screens/Help'))
const HelpBubble = lazy(() => import('./screens/Help').then((m) => ({ default: m.HelpBubble })))
const Install = lazy(() => import('./screens/Install'))
const Pipeline = lazy(() => import('./screens/Pipeline'))
const Stock = lazy(() => import('./screens/Stock'))
const Review = lazy(() => import('./screens/Review'))
const People = lazy(() => import('./screens/People'))
const Contacts = lazy(() => import('./screens/Contacts'))
const Prices = lazy(() => import('./screens/Prices'))
const More = lazy(() => import('./screens/More'))
const Today = lazy(() => import('./screens/Today'))
const Settings = lazy(() => import('./screens/Settings'))
const Money = lazy(() => import('./screens/Money'))

// Read a value out of the URL hash (e.g. #access-request=<id> or
// #access_token=...&type=invite). The hash is used for both the invite
// tokens and the deep link to a request.
const hashParam = (name) => {
  if (typeof window === 'undefined') return null
  const hash = window.location.hash || ''
  const match = hash.match(new RegExp(`(?:[?&#])${name}=([^&#]*)`))
  if (!match) return null
  try { return decodeURIComponent(match[1]) } catch { return match[1] }
}

// Bottom bar: five clear destinations for the owner, four for Sales
// (Landon, Dec 14: "a lot of bs on the bottom... simplify it" and
// "make sure the sales is super simple"). Everything else — Review,
// People, Help, Install, and Stock for Sales — lives one tap in
// under More.
// Today is the home screen (Dec 15 finishing batch): what needs
// attention first, like Jobber/Square open. Bottom bar counts stay
// Landon's Dec 14 rule — five owner, four Sales. Stock and, for
// Sales, Prices live one tap in under More and on Today's quick
// actions, so nothing takes more taps than before from home.
const OWNER_TABS = [
  { id: 'today', label: 'Today', icon: '⌂' },
  { id: 'pipeline', label: 'Orders', icon: '▦' },
  { id: 'contacts', label: 'Contacts', icon: '☎' },
  { id: 'prices', label: 'Prices', icon: '$' },
  { id: 'more', label: 'More', icon: '•••' }
]
const SALES_TABS = [
  { id: 'today', label: 'Today', icon: '⌂' },
  { id: 'pipeline', label: 'Orders', icon: '▦' },
  { id: 'contacts', label: 'Contacts', icon: '☎' },
  { id: 'more', label: 'More', icon: '•••' }
]
// Screens reached through More; the More button stays lit on them.
const MORE_SCREENS = ['review', 'people', 'help', 'install', 'stock', 'settings', 'money']
const ALL_SCREENS = ['today', 'pipeline', 'contacts', 'stock', 'prices', 'more', ...MORE_SCREENS]

// Inactivity logout: 10 minutes with no activity signs you out, but at
// 9 minutes the app asks "Are you still there?" first. Tapping yes
// resets the timer. The timer keeps running while the app is minimised
// (that counts as inactive), and the last-activity time is kept in
// localStorage, so coming back after 10+ minutes — minimised, closed,
// or reloaded — asks you to sign in again instead of leaving business
// data open on a shared phone. (Landon, Dec 13: "Once there is like 10
// minutes of inactivity close and make them sign in again.")
// Test override: localStorage hq-idle-warn-ms / hq-idle-limit-ms shorten
// the timers for stress tests. Bounded so a stray value can never lock
// anyone out instantly or disable the logout.
const idleOverride = (key, fallback) => {
  try {
    const v = Number(window.localStorage.getItem(key))
    return v >= 2000 && v <= fallback ? v : fallback
  } catch { return fallback }
}
const IDLE_WARN_MS = idleOverride('hq-idle-warn-ms', 9 * 60 * 1000)
const IDLE_LIMIT_MS = Math.max(IDLE_WARN_MS + 1000, idleOverride('hq-idle-limit-ms', 10 * 60 * 1000))
const SESSION_TIMEOUT_MS = 8000

export default function App() {
  const [tab, setTab] = useState(() => {
    // Stay on the same screen when the app is minimised and reopened:
    // remember the tab so a restart lands back where you were.
    try {
      const saved = window.localStorage.getItem('hq-tab')
      return saved && ALL_SCREENS.includes(saved) ? saved : 'today'
    } catch {
      return 'today'
    }
  })
  const [user, setUser] = useState(null)
  const [member, setMember] = useState(null)
  const [authChecked, setAuthChecked] = useState(false)
  const [orders, setOrders] = useState([])
  const [contacts, setContacts] = useState([])
  const [payouts, setPayouts] = useState([])
  const [bookkeeping, setBookkeeping] = useState([])
  const [bookkeepingSetupPending, setBookkeepingSetupPending] = useState(false)
  const [stock, setStock] = useState([])
  const [members, setMembers] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [roleWarning, setRoleWarning] = useState(false)
  const [memberChecked, setMemberChecked] = useState(false)
  const [showInstall, setShowInstall] = useState(false) // install help before sign-in
  const [showHelp, setShowHelp] = useState(false) // Ask Knox help before sign-in
  // Set up your account (invite flow): shown when a signed-in person has
  // no member row yet but has an approved access request.
  const [needsSetup, setNeedsSetup] = useState(false)
  // The request id from the email link (#access-request=<id>), so People
  // can highlight it for the owner.
  const [highlightRequestId, setHighlightRequestId] = useState(null)
  // Inactivity warning: seconds left before the 30-minute sign-out.
  const [idleLeft, setIdleLeft] = useState(null)
  // Tap-through presets from Today: open Orders/Contacts already
  // filtered to the row that was tapped. Cleared once applied.
  const [ordersPreset, setOrdersPreset] = useState('')
  // View switcher (owner only, Dec 15): preview holds the role being
  // previewed — { role: 'co_owner' } or { role: 'sales', memberId }.
  // UI-only — auth and RLS never change. Since Dec 16 the preview is
  // fully usable: every control that role has works against a local
  // sandbox copy (see lib/data.js), nothing saves to Supabase, and
  // exiting discards the copy and reloads the real data.
  const [preview, setPreview] = useState(null)
  // Pristine real data captured when preview starts, so switching
  // between Co-owner and Sales reseeds clean instead of carrying
  // sandbox edits across.
  const previewSeedRef = useRef(null)
  const [contactsPreset, setContactsPreset] = useState('')
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine)
  const lastActivityRef = useRef(Date.now())
  const lastUserIdRef = useRef(null)
  const dataGenRef = useRef(0)
  const install = useInstallPrompt()

  // Offline banner: say so plainly instead of spinning or erroring.
  useEffect(() => {
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => {
      window.removeEventListener('online', on)
      window.removeEventListener('offline', off)
    }
  }, [])

  // Open a screen, optionally with a Today preset filter applied.
  const openScreen = useCallback((target, preset = '') => {
    if (target === 'pipeline') setOrdersPreset(preset)
    if (target === 'contacts') setContactsPreset(preset)
    setTab(target)
  }, [])

  // Remember the tab so a restart (e.g. after minimising) lands back here.
  useEffect(() => {
    try {
      window.localStorage.setItem('hq-tab', tab)
    } catch {
      // Storage unavailable — the tab just resets to Orders next time.
    }
  }, [tab])

  const refresh = useCallback(async () => {
    const gen = ++dataGenRef.current
    setLoading(true)
    setError('')
    try {
      const [o, s, m, c, p] = await Promise.all([listOrders(), listStock(), listMembers(), listContacts().catch(() => null), listCommissionPayouts().catch(() => null)])
      // A slow refresh from a previous sign-in must never repopulate
      // the screen after sign-out or a different user signing in.
      if (gen !== dataGenRef.current) return
      setOrders(o)
      setStock(s)
      setMembers(m)
      if (c) setContacts(c)
      if (p) setPayouts(p)
    } catch (e) {
      if (gen === dataGenRef.current) {
        setError(e.message || 'Could not load data. Check your connection and try again.')
      }
    } finally {
      if (gen === dataGenRef.current) setLoading(false)
    }
  }, [])

  // Contacts-only refresh (the Contacts tab refresh button) and
  // in-place patching, so marking a contact contacted updates that
  // one row instead of refetching orders, stock, members and all
  // 638 contacts.
  const refreshContacts = useCallback(async () => {
    try { setContacts(await listContacts()) } catch { /* keep current list */ }
  }, [])
  const patchContacts = useCallback((updater) => {
    setContacts((prev) => updater(prev))
  }, [])
  const refreshBookkeeping = useCallback(async () => {
    try { setBookkeeping(await listBookkeepingEntries()); setBookkeepingSetupPending(false) }
    catch { setBookkeeping([]); setBookkeepingSetupPending(true) }
  }, [])
  const refreshPayouts = useCallback(async () => {
    try { setPayouts(await listCommissionPayouts()) } catch { /* keep current */ }
  }, [])

  const loadSession = useCallback(async () => {
    try {
      // Never hang on the black "Loading…" screen: if the session check
      // does not answer in a few seconds (slow network, app just reopened
      // after being minimised), fall through to the sign-in screen.
      const { data } = await Promise.race([
        supabase.auth.getSession(),
        new Promise((resolve) => setTimeout(() => resolve({ data: { session: null }, timedOut: true }), SESSION_TIMEOUT_MS))
      ])
      const sessionUser = data?.session?.user || null
      if (sessionUser && sessionUser.id !== lastUserIdRef.current) setMemberChecked(false)
      setUser(sessionUser)
      if (sessionUser?.email) {
        try {
          // Look the member up by auth user id first: a member's sign-in
          // email can be an internal address (<username>@rosse-hq.local)
          // while their member email is their real address, so an email
          // lookup misses them. Fall back to email for older rows.
          let m = await getMemberByAuthId(sessionUser.id)
          if (!m) m = await getMemberByEmail(sessionUser.email)
          setMember(m)
          setRoleWarning(!m)
          // No member row yet: if this person has an approved access
          // request (they clicked the invite link), send them to Setup
          // to pick a username and set a password.
          if (!m) {
            try {
              const req = await getAccessRequestForEmail(sessionUser.email)
              setNeedsSetup(!!req && req.status === 'approved')
            } catch {
              setNeedsSetup(false)
            }
          } else {
            setNeedsSetup(false)
          }
        } catch {
          setMember(null)
          setRoleWarning(true)
          setNeedsSetup(false)
        }
      } else {
        setMember(null)
        setRoleWarning(false)
        setNeedsSetup(false)
      }
      if (sessionUser) refresh()
    } catch {
      // Session check failed (e.g. offline) — fall through to the sign-in screen.
      setUser(null)
      setMember(null)
      setNeedsSetup(false)
    } finally {
      setAuthChecked(true)
      setMemberChecked(true)
    }
  }, [refresh])

  // Deep link from the approval email: #access-request=<id>. Remember it
  // so People can highlight that request for the owner.
  useEffect(() => {
    const id = hashParam('access-request')
    if (id) setHighlightRequestId(id)
  }, [])

  useEffect(() => {
    if (!isConfigured) {
      setAuthChecked(true)
      return
    }
    loadSession()
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      const u = session?.user || null
      // Different person on a shared device: never show the previous
      // person's orders while the new session loads.
      if (u && lastUserIdRef.current && u.id !== lastUserIdRef.current) {
        setMember(null); setOrders([]); setStock([]); setMembers([])
        setContacts([]); setPayouts([]); setBookkeeping([]); setPreview(null); previewSeedRef.current = null; setPreviewSandbox(null)
      }
      lastUserIdRef.current = u?.id || null
      setUser(u)
      if (!u) {
        dataGenRef.current += 1
        setMember(null)
        setOrders([])
        setStock([])
        setMembers([])
        setContacts([])
        setPayouts([])
        setBookkeeping([])
        setPreview(null)
        previewSeedRef.current = null
        setPreviewSandbox(null)
      } else {
        loadSession()
      }
    })
    return () => listener.subscription.unsubscribe()
  }, [loadSession])

  const signOut = async () => {
    dataGenRef.current += 1
    await supabase.auth.signOut()
    // Clear any cached Supabase API responses so business data does not
    // linger in Cache Storage after sign-out (e.g. on a shared device).
    try {
      if ('caches' in window) await caches.delete('supabase-api')
    } catch {
      // Cache clearing is best-effort; sign-out still proceeds.
    }
    setUser(null)
    setMember(null)
    setOrders([])
    setStock([])
    setMembers([])
    setContacts([])
    setPayouts([])
    setBookkeeping([])
    setError('')
    setOrdersPreset('')
    setContactsPreset('')
    setPreview(null)
    previewSeedRef.current = null
    setPreviewSandbox(null)
    setNeedsSetup(false)
    setHighlightRequestId(null)
    setIdleLeft(null)
    try {
      // Drafts and remembered filters belong to the person signing
      // out; the next person on this device starts clean.
      for (const k of ['hq-last-activity', 'hq-order-draft', 'hq-contact-draft',
        'hq-open-add', 'hq-contacts-filters', 'hq-orders-quick',
        'hq-orders-status', 'hq-orders-sort', 'hq-tab']) {
        window.localStorage.removeItem(k)
      }
    } catch { /* ignore */ }
    setTab('today')
  }

  // Inactivity logout. Only runs while signed in. Any tap, keypress or
  // scroll resets the clock. At 9 quiet minutes the app asks "Are you
  // still there?" with the time left; tapping yes resets the clock. At
  // 10 quiet minutes it signs you out. The clock is timestamp-based and
  // persisted, so it keeps counting while the app is minimised or
  // closed and catches up the moment you come back.
  const markActive = useCallback(() => {
    const now = Date.now()
    if (now - lastActivityRef.current > 1000) {
      try { window.localStorage.setItem('hq-last-activity', String(now)) } catch { /* ignore */ }
    }
    lastActivityRef.current = now
    setIdleLeft(null)
  }, [])

  useEffect(() => {
    if (!user) {
      setIdleLeft(null)
      return
    }
    // Resume the clock from before a reload/close: if the app sat idle
    // past the limit while away, sign out instead of resuming signed in.
    let stored = 0
    let storedUser = null
    try {
      stored = Number(window.localStorage.getItem('hq-last-activity')) || 0
      storedUser = window.localStorage.getItem('hq-last-activity-user')
    } catch { stored = 0 }
    // A fresh sign-in (or a different person) starts a fresh clock —
    // never instant sign-out from a stale timestamp.
    if (storedUser !== user.id || stored > Date.now()) stored = 0
    if (stored && Date.now() - stored >= IDLE_LIMIT_MS) {
      signOut()
      return
    }
    lastActivityRef.current = stored || Date.now()
    try {
      window.localStorage.setItem('hq-last-activity', String(lastActivityRef.current))
      window.localStorage.setItem('hq-last-activity-user', user.id)
    } catch { /* ignore */ }
    const events = ['pointerdown', 'keydown', 'touchstart', 'scroll']
    const onActivity = () => markActive()
    events.forEach((e) => window.addEventListener(e, onActivity, { passive: true }))
    const tick = setInterval(() => {
      const quietMs = Date.now() - lastActivityRef.current
      if (quietMs >= IDLE_LIMIT_MS) {
        clearInterval(tick)
        signOut()
      } else if (quietMs >= IDLE_WARN_MS) {
        setIdleLeft(Math.max(0, Math.ceil((IDLE_LIMIT_MS - quietMs) / 1000)))
      }
    }, 1000)
    return () => {
      events.forEach((e) => window.removeEventListener(e, onActivity))
      clearInterval(tick)
    }
  }, [user, markActive])

  // Coming back after being minimised: re-check the clock right away so
  // the warning (or sign-out) shows immediately instead of waiting for
  // the next tick.
  useEffect(() => {
    if (!user) return
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      const quietMs = Date.now() - lastActivityRef.current
      if (quietMs >= IDLE_LIMIT_MS) {
        signOut()
      } else if (quietMs >= IDLE_WARN_MS) {
        setIdleLeft(Math.max(0, Math.ceil((IDLE_LIMIT_MS - quietMs) / 1000)))
      }
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onVisible)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onVisible)
    }
  }, [user])

  // A signed-in user with no member row is not on the team — do not
  // default them to Sales. They get no permissions (every canX check
  // is false for a null role) and the header shows "Not on team".
  // NOTE: this and the effect below must live above every early return.
  // React requires the same hooks in the same order on every render; a
  // useEffect placed after an early return only runs on some renders and
  // crashes the app with "Rendered more hooks than during the previous
  // render" (the Dec 10 login black screen).
  const role = member?.role || null
  // Preview is owner-only. Sales previews a real Sales member (their
  // exact scoped data); Co-owner previews that role's menus and
  // permissions over the full shop data, as a co-owner would load it.
  const salesMembers = members.filter((m) => m.role === 'sales')
  const coOwnerMember = members.find((m) => m.role === 'co_owner') || null
  const previewMember = role === 'owner' && preview?.role === 'sales'
    ? salesMembers.find((m) => m.id === preview.memberId) || null
    : null
  const previewing = role === 'owner' && Boolean(preview) &&
    (preview.role === 'co_owner' || Boolean(previewMember))
  const viewRole = previewing ? preview.role : role
  const viewMember = !previewing ? member
    : preview.role === 'sales' ? previewMember
    : coOwnerMember || { name: 'Co-owner', email: '', role: 'co_owner', authId: null }
  const viewUserId = !previewing ? user?.id
    : preview.role === 'sales' ? previewMember.authId
    : coOwnerMember?.authId || null
  // What the previewed role would actually load under RLS. Sales:
  // their own orders, the shared contact board with private notes
  // only where Sales may read them (own assigned + unassigned pool),
  // their own member row and payouts. Co-owner: everything the
  // owner loads. Stock and prices are shared either way.
  const salesPreview = previewing && preview.role === 'sales'
  const viewOrders = salesPreview
    ? orders.filter((o) => o.createdBy && o.createdBy === previewMember.authId)
    : orders
  const viewContacts = salesPreview
    ? contacts.map((x) => {
        const canReadPrivate = !x.assignedTo || x.assignedTo === previewMember.authId
        return canReadPrivate
          ? { ...x, canEdit: true }
          : { ...x, notes: null, nextStep: null, nextTouchDate: null, canEdit: false }
      })
    : contacts
  const viewMembers = salesPreview ? [previewMember] : members
  const viewPayouts = salesPreview
    ? payouts.filter((x) => x.memberAuthId === previewMember.authId)
    : payouts
  const startPreview = (next) => {
    if (!previewSeedRef.current) {
      previewSeedRef.current = { orders, contacts, stock, members, payouts }
    }
    const seed = previewSeedRef.current
    const actor = next.role === 'sales'
      ? seed.members.find((m) => m.id === next.memberId) || null
      : seed.members.find((m) => m.role === 'co_owner') || member
    setPreviewSandbox({
      ...seed,
      actorAuthId: actor?.authId || null,
      actorName: actor?.name || null,
      actorColor: actor?.color || null
    })
    setPreview(next)
    setTab('today')
    // Reload through the sandbox so every screen shows the copy.
    refresh()
  }
  const exitPreview = () => {
    setPreview(null)
    previewSeedRef.current = null
    setPreviewSandbox(null)
    try {
      // A half-typed preview form must not greet the owner afterwards.
      window.localStorage.removeItem('hq-order-draft')
      window.localStorage.removeItem('hq-contact-draft')
      window.localStorage.removeItem('hq-open-add')
    } catch { /* ignore */ }
    setTab('settings')
    // Real data back, exactly as it was — preview edits are gone.
    refresh()
  }

  useEffect(() => {
    if (role === 'owner' && !previewing) refreshBookkeeping()
    else setBookkeeping([])
  }, [role, previewing, refreshBookkeeping])

  // The approval email deep-links to a request (#access-request=<id>).
  // When the owner opens it, land under More, then People with that request
  // highlighted.
  useEffect(() => {
    if (highlightRequestId && role === 'owner') setTab('people')
  }, [highlightRequestId, role])

  // --- not connected yet ---
  if (!isConfigured) {
    return (
      <div className="app">
        <header className="topbar">
          <div className="brand">
            <img src="./icons/icon-192.png" alt="Rosse Engraving logo" />
            <h1>Rosse Engraving HQ</h1>
          </div>
        </header>
        <main className="main">
          <div className="screen-head">
            <h1>Not connected yet</h1>
            <p>This app isn&apos;t connected to its database yet, so it can&apos;t show orders or stock.</p>
          </div>
          <div className="card">
            <p style={{ marginBottom: 0 }}>
              Landon: the setup steps are in the README that came with this app.
              Nothing here is real data — the app will not show orders until it is connected.
            </p>
          </div>
        </main>
      </div>
    )
  }

  if (!authChecked) {
    return (
      <div className="app">
        <main className="main"><SkeletonCards label="Loading Rosse Engraving HQ" /></main>
      </div>
    )
  }

  if (!user) {
    return (
      <div className="app">
        <header className="topbar">
          <div className="brand">
            <img src="./icons/icon-192.png" alt="Rosse Engraving logo" />
            <h1>Rosse Engraving HQ</h1>
          </div>
          <InstallButton install={install} small onShowHelp={() => setShowInstall(true)} />
        </header>
        {showInstall ? (
          <main className="main">
            <Suspense fallback={<p className="loading">Loading…</p>}>
              <Install install={install} onBack={() => setShowInstall(false)} />
            </Suspense>
          </main>
        ) : showHelp ? (
          <main className="main">
            <Suspense fallback={<p className="loading">Loading…</p>}>
              <Help onBack={() => setShowHelp(false)} />
            </Suspense>
          </main>
        ) : (
          <>
            <Auth onSignedIn={loadSession} />
            <div className="main" style={{ paddingTop: 0 }}>
              <p className="center">
                <button className="btn ghost" onClick={() => setShowHelp(true)}>
                  Need help?
                </button>
              </p>
            </div>
          </>
        )}
      </div>
    )
  }

  const visibleTabs = viewRole === 'sales' ? SALES_TABS : viewRole ? OWNER_TABS : []
  // Prices is a bottom tab for owner/co-owner but lives under More
  // for Sales, so Sales gets the back button and lit More there.
  const moreScreens = viewRole === 'sales' ? [...MORE_SCREENS, 'prices'] : MORE_SCREENS
  const overdueCount = viewOrders.filter((o) =>
    o.dueDate && o.status !== 'picked_up' && o.status !== 'cancelled' &&
    new Date(o.dueDate + 'T23:59:59') < new Date()).length
  // Follow-ups due: nextTouchDate only arrives where RLS allows
  // (assignee + owner/co-owner), so the badge is personal.
  const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Edmonton' })
  const followUpDueCount = viewContacts.filter((x) =>
    x.nextTouchDate && x.nextTouchDate <= todayStr &&
    x.status !== 'customer' && x.status !== 'do_not_call').length
  // A tab the previewed rep does not have (or the removed check
  // screen remembered from an older version) lands on Today.
  const effectiveTab = tab === 'money' && viewRole !== 'owner' ? 'today'
    : tab === 'install' && install.installed ? 'more'
    : !ALL_SCREENS.includes(tab) ? 'today' : tab

  // Invited person, signed in but not on the team yet: finish setting
  // up their account (username + password) before anything else.
  if (user && needsSetup) {
    return (
      <div className="app">
        <header className="topbar">
          <div className="brand">
            <img src="./icons/icon-192.png" alt="Rosse Engraving logo" />
            <h1>Rosse Engraving HQ</h1>
          </div>
          <div className="userchip">
            <span>{user.email}</span>
            <button className="btn small ghost" onClick={signOut} style={{ minHeight: 44 }}>Sign out</button>
          </div>
        </header>
        <main className="main">
          <Setup user={user} onSignedIn={loadSession} />
        </main>
      </div>
    )
  }

  // Signed in, member lookup still running: show loading, never the
  // app shell with an unknown role.
  if (user && !memberChecked) {
    return (
      <div className="app">
        <main className="main"><SkeletonCards label="Loading Rosse Engraving HQ" /></main>
      </div>
    )
  }

  // Signed in but not on the team: no navigation, no data, one
  // plain explanation. Never the owner screens.
  if (user && !role && roleWarning) {
    return (
      <div className="app">
        <header className="topbar">
          <div className="brand">
            <img src="./icons/icon-192.png" alt="Rosse Engraving logo" />
            <h1>Rosse Engraving HQ</h1>
          </div>
          <div className="userchip">
            <span>{user.email}</span>
            <button className="btn small ghost" onClick={signOut} style={{ minHeight: 44 }}>Sign out</button>
          </div>
        </header>
        <main className="main">
          <div className="screen-head">
            <h1>Not on the team yet</h1>
            <p>Signed in as {user.email}, but that email is not on the team list yet.</p>
          </div>
          <div className="card">
            <p style={{ marginBottom: 0 }}>
              You cannot see orders or contacts until Landon adds you.
              If you were invited, open the invite email from hq@rosseengraving.ca
              and finish setting up from that link. Check spam or junk if you
              do not see it.
            </p>
          </div>
        </main>
      </div>
    )
  }

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <img src="./icons/icon-192.png" alt="Rosse Engraving logo" />
          <h1>Rosse Engraving HQ</h1>
        </div>
        <div className="userchip">
          <span>
            {viewMember?.name || user.email} · {viewRole ? roleLabel(viewRole) : 'Not on team'}
          </span>
          <button className="btn small ghost" onClick={signOut} style={{ minHeight: 44 }}>Sign out</button>
        </div>
      </header>

      <main className="main">
        {roleWarning && (
          <div className="notice warn" style={{ marginTop: 8 }}>
            Signed in as {user.email}, but that email is not on the team list yet.
            You can&apos;t see any orders until Landon adds you under More, then People.
          </div>
        )}
        {!online && (
          <p className="offline-bar">You are offline. Showing what is already loaded; new changes need a connection.</p>
        )}
        {previewing && (
          <div className="preview-bar" role="status">
            <span>
              {preview.role === 'sales'
                ? <>Previewing as Sales — {previewMember.name || previewMember.email}. This is their view.</>
                : <>Previewing as Co-owner. Everything except managing people.</>}
              {' '}Preview — changes don&apos;t save.
            </span>
            <span className="preview-actions">
              {preview.role !== 'co_owner' && (
                <button className="btn small" onClick={() => startPreview({ role: 'co_owner' })}>Co-owner</button>
              )}
              {preview.role !== 'sales' && salesMembers.map((m) => (
                <button key={m.id} className="btn small" onClick={() => startPreview({ role: 'sales', memberId: m.id })}>
                  Sales{salesMembers.length > 1 ? ` — ${m.name || m.email}` : ''}
                </button>
              ))}
              <button className="btn small primary" onClick={exitPreview}>Exit preview</button>
            </span>
          </div>
        )}
        {error && (
          <div className="notice warn" style={{ marginTop: 8 }}>
            <p style={{ margin: '0 0 10px' }}>{error}</p>
            <button className="btn small" onClick={() => refresh()}>Try again</button>
          </div>
        )}
        {loading && orders.length === 0 && contacts.length === 0 && !error ? (
          <SkeletonCards label="Loading orders" />
        ) : (
        <>
        {moreScreens.includes(effectiveTab) && (
          <p style={{ margin: '8px 0 0' }}>
            <button className="btn small ghost" onClick={() => setTab('more')} style={{ minHeight: 44 }}>‹ More</button>
          </p>
        )}
        <Suspense fallback={<SkeletonCards />}>
        {effectiveTab === 'today' && <Today orders={viewOrders} contacts={viewContacts} stock={stock} member={viewMember} members={viewMembers} role={viewRole} onOpen={openScreen} />}
        {effectiveTab === 'more' && <More role={viewRole} installed={install.installed} onOpen={setTab} canPreview={role === 'owner' && !previewing} salesMembers={salesMembers} onPreview={startPreview} />}
        {effectiveTab === 'pipeline' && <Pipeline orders={viewOrders} contacts={viewContacts} stock={stock} members={viewMembers} role={viewRole} currentUserId={viewUserId} refresh={refresh} preset={ordersPreset} clearPreset={() => setOrdersPreset('')} />}
        {effectiveTab === 'stock' && <Stock stock={stock} role={viewRole} refresh={refresh} />}
        {effectiveTab === 'prices' && <Prices role={viewRole} />}
        {effectiveTab === 'review' && <Review orders={viewOrders} members={viewMembers} role={viewRole} currentUserId={viewUserId} payouts={viewPayouts} refreshPayouts={refreshPayouts} contacts={viewContacts} stock={stock} />}
        {effectiveTab === 'contacts' && <Contacts contacts={viewContacts} members={viewMembers} role={viewRole} currentUserId={viewUserId} refreshContacts={refreshContacts} patchContacts={patchContacts} goOrders={() => setTab('pipeline')} preset={contactsPreset} clearPreset={() => setContactsPreset('')} />}
        {effectiveTab === 'people' && <People members={viewMembers} contacts={viewContacts} role={viewRole} refresh={refresh} currentEmail={salesPreview ? previewMember.email : user.email} currentUserId={viewUserId} highlightRequestId={previewing ? null : highlightRequestId} previewing={previewing} />}
        {effectiveTab === 'help' && <Help role={viewRole} onNavigate={openScreen} />}
        {effectiveTab === 'install' && <Install install={install} onBack={() => setTab('more')} />}
        {effectiveTab === 'money' && viewRole === 'owner' && <Money entries={bookkeeping} orders={orders} refresh={refreshBookkeeping} setupPending={bookkeepingSetupPending} />}
        {effectiveTab === 'settings' && <Settings member={viewMember} user={user} role={viewRole} installed={install.installed} onOpen={setTab} onSignOut={signOut} canPreview={role === 'owner'} salesMembers={salesMembers} onPreview={startPreview} previewing={previewing} previewRole={previewing ? preview.role : null} onExitPreview={exitPreview} />}
        </Suspense>
        </>
        )}
      </main>

      <Suspense fallback={null}>
        <HelpBubble role={viewRole} onNavigate={openScreen} />
      </Suspense>

      <nav className="bottomnav" aria-label="Main">
        {visibleTabs.map((t) => (
          <button
            key={t.id}
            className={(effectiveTab === t.id || (t.id === 'more' && moreScreens.includes(effectiveTab))) ? 'on' : ''}
            onClick={() => setTab(t.id)}
            aria-current={effectiveTab === t.id ? 'page' : undefined}
          >
            <span className="ic" aria-hidden="true">{t.icon}</span>
            {t.label}
            {t.id === 'pipeline' && overdueCount > 0 && (
              <span className="nav-badge" aria-label={`${overdueCount} overdue`}>{overdueCount}</span>
            )}
            {t.id === 'contacts' && followUpDueCount > 0 && (
              <span className="nav-badge" aria-label={`${followUpDueCount} follow-ups due`}>{followUpDueCount}</span>
            )}
          </button>
        ))}
      </nav>

      {idleLeft !== null && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Are you still there?">
          <div className="card" style={{ maxWidth: 340, margin: '0 16px', textAlign: 'center' }}>
            <h2 style={{ marginTop: 0 }}>Are you still there?</h2>
            <p style={{ margin: '8px 0 16px' }}>
              You&apos;ll be signed out in {Math.floor(idleLeft / 60)}:{String(idleLeft % 60).padStart(2, '0')}.
            </p>
            <button className="btn primary block" type="button" onClick={markActive}>
              Yes, I&apos;m still here
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
