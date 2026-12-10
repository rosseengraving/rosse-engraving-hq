import { useCallback, useEffect, useState } from 'react'
import { isConfigured, supabase } from './lib/supabase'
import { getAccessRequestForEmail, getMemberByAuthId, getMemberByEmail, listMembers, listOrders, listStock } from './lib/data'
import { roleLabel } from './lib/format'
import { useInstallPrompt } from './lib/useInstallPrompt'
import InstallButton from './components/InstallButton'
import Auth from './screens/Auth'
import Help from './screens/Help'
import Install from './screens/Install'
import Pipeline from './screens/Pipeline'
import Setup from './screens/Setup'
import Stock from './screens/Stock'
import Turnaround from './screens/Turnaround'
import Review from './screens/Review'
import People from './screens/People'

// Read a value out of the URL hash (e.g. #access-request=<id> or
// #access_token=...&type=invite). The hash is used for both the invite
// tokens and the deep link to a request.
const hashParam = (name) => {
  if (typeof window === 'undefined') return null
  const hash = window.location.hash || ''
  const match = hash.match(new RegExp(`(?:[?&#])${name}=([^&#]*)`))
  return match ? decodeURIComponent(match[1]) : null
}

const TABS = [
  { id: 'pipeline', label: 'Orders', icon: '▦' },
  { id: 'stock', label: 'Stock', icon: '▤' },
  { id: 'check', label: 'Can we do it?', icon: '?' },
  { id: 'review', label: 'Review', icon: '≡' },
  { id: 'people', label: 'People', icon: '◉' },
  { id: 'help', label: 'Help', icon: '✦' },
  { id: 'install', label: 'Install', icon: '↓' }
]

export default function App() {
  const [tab, setTab] = useState('pipeline')
  const [user, setUser] = useState(null)
  const [member, setMember] = useState(null)
  const [authChecked, setAuthChecked] = useState(false)
  const [orders, setOrders] = useState([])
  const [stock, setStock] = useState([])
  const [members, setMembers] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [roleWarning, setRoleWarning] = useState(false)
  const [showInstall, setShowInstall] = useState(false) // install help before sign-in
  const [showHelp, setShowHelp] = useState(false) // Ask Knox help before sign-in
  // Set up your account (invite flow): shown when a signed-in person has
  // no member row yet but has an approved access request.
  const [needsSetup, setNeedsSetup] = useState(false)
  // The request id from the email link (#access-request=<id>), so People
  // can highlight it for the owner.
  const [highlightRequestId, setHighlightRequestId] = useState(null)
  const install = useInstallPrompt()

  const refresh = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [o, s, m] = await Promise.all([listOrders(), listStock(), listMembers()])
      setOrders(o)
      setStock(s)
      setMembers(m)
    } catch (e) {
      setError(e.message || 'Could not load data. Check your connection and try again.')
    } finally {
      setLoading(false)
    }
  }, [])

  const loadSession = useCallback(async () => {
    try {
      const { data } = await supabase.auth.getSession()
      const sessionUser = data?.session?.user || null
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
      setUser(u)
      if (!u) {
        setMember(null)
        setOrders([])
        setStock([])
        setMembers([])
      } else {
        loadSession()
      }
    })
    return () => listener.subscription.unsubscribe()
  }, [loadSession])

  const signOut = async () => {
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
    setNeedsSetup(false)
    setHighlightRequestId(null)
    setTab('pipeline')
  }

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
        <main className="main"><p className="loading">Loading…</p></main>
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
            <Install install={install} onBack={() => setShowInstall(false)} />
          </main>
        ) : showHelp ? (
          <main className="main">
            <Help onBack={() => setShowHelp(false)} />
          </main>
        ) : (
          <>
            <Auth onSignedIn={loadSession} />
            <div className="main" style={{ paddingTop: 0 }}>
              <p className="center">
                <button className="btn ghost" onClick={() => setShowHelp(true)}>
                  Need help? Ask Knox
                </button>
              </p>
            </div>
          </>
        )}
      </div>
    )
  }

  // A signed-in user with no member row is not on the team — do not
  // default them to Sales. They get no permissions (every canX check
  // is false for a null role) and the header shows "Not on team".
  const role = member?.role || null
  // Once installed, the Install tab hides itself — nothing left to install.
  const visibleTabs = TABS.filter((t) => t.id !== 'install' || !install.installed)
  const effectiveTab = tab === 'install' && install.installed ? 'pipeline' : tab

  // The approval email deep-links to a request (#access-request=<id>).
  // When the owner opens it, land on the People tab with that request
  // highlighted.
  useEffect(() => {
    if (highlightRequestId && role === 'owner') setTab('people')
  }, [highlightRequestId, role])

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

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <img src="./icons/icon-192.png" alt="Rosse Engraving logo" />
          <h1>Rosse Engraving HQ</h1>
        </div>
        <div className="userchip">
          <span>
            {member?.name || user.email} · {role ? roleLabel(role) : 'Not on team'}
          </span>
          <button className="btn small ghost" onClick={signOut} style={{ minHeight: 44 }}>Sign out</button>
        </div>
      </header>

      <main className="main">
        {roleWarning && (
          <div className="notice warn" style={{ marginTop: 8 }}>
            Signed in as {user.email}, but that email is not on the team list yet.
            You can&apos;t see any orders until Landon adds you on the People tab.
          </div>
        )}
        {error && <p className="error">{error}</p>}
        {loading && orders.length === 0 && !error && <p className="loading">Loading orders…</p>}

        {effectiveTab === 'pipeline' && <Pipeline orders={orders} stock={stock} role={role} refresh={refresh} />}
        {effectiveTab === 'stock' && <Stock stock={stock} role={role} refresh={refresh} />}
        {effectiveTab === 'check' && <Turnaround stock={stock} orders={orders} role={role} />}
        {effectiveTab === 'review' && <Review orders={orders} />}
        {effectiveTab === 'people' && <People members={members} role={role} refresh={refresh} currentEmail={user.email} highlightRequestId={highlightRequestId} />}
        {effectiveTab === 'help' && <Help />}
        {effectiveTab === 'install' && <Install install={install} onBack={() => setTab('pipeline')} />}
      </main>

      <nav className="bottomnav" aria-label="Main">
        {visibleTabs.map((t) => (
          <button
            key={t.id}
            className={effectiveTab === t.id ? 'on' : ''}
            onClick={() => setTab(t.id)}
            aria-current={effectiveTab === t.id ? 'page' : undefined}
          >
            <span className="ic" aria-hidden="true">{t.icon}</span>
            {t.label}
          </button>
        ))}
      </nav>
    </div>
  )
}
