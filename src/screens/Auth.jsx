import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { requestAccess } from '../lib/data'
import { Field, Notice } from '../components/ui'

// Sign-in is by USERNAME and password — no email needed. A username maps
// to an internal sign-in address behind the scenes (username lowercased +
// @rosse-hq.local). The address is never a real email and no email is
// ever sent. The member's real email, if they have one, lives in the
// members table for contact only.
// People who joined through the invite flow sign in with the REAL email
// they were invited with, until they finish setup (setup moves their
// sign-in email to the internal address above). So: if what was typed
// looks like an email, use it as-is; otherwise treat it as a username.
const signInEmailFor = (value) => {
  const clean = (value || '').trim().toLowerCase()
  if (clean.includes('@')) return clean
  return `${clean}@rosse-hq.local`
}

// True when this browser has the WebAuthn API at all. That only means the
// button can be shown — whether the device actually has Face ID or a
// fingerprint reader, and whether passkeys are switched on in Supabase,
// is only found out when the button is tapped, so a failed tap shows a
// plain message and the password form below stays usable.
const passkeyButtonAvailable = () =>
  typeof window !== 'undefined' && !!window.PublicKeyCredential

// Supabase's raw error text can be technical — say it in plain words.
const friendlyPasskeyError = (error) => {
  const message = error?.message || ''
  if (/browser does not support webauthn/i.test(message))
    return "This browser can't do Face ID / fingerprint sign-in. Use your username and password below."
  if (/notallowederror|aborterror|operation.*cancel|cancelled/i.test(message) || error?.name === 'NotAllowedError')
    return 'That sign-in was cancelled. Use your username and password below.'
  if (/passkey/i.test(message) && /not enabled|disabled|not found|not supported|unsupported/i.test(message))
    return "Face ID / fingerprint sign-in isn't switched on yet. Use your username and password below."
  return "Face ID / fingerprint sign-in didn't work on this device. Use your username and password below."
}

export default function Auth({ onSignedIn }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [passkeyError, setPasskeyError] = useState('')
  // Request-access form, shown instead of the sign-in form.
  const [showRequest, setShowRequest] = useState(false)
  // After a password sign-in, if the user has no passkey yet, offer to set
  // one up. Shown once per sign-in, never forced, never shown again once
  // a passkey exists.
  const [showPasskeyPrompt, setShowPasskeyPrompt] = useState(false)
  const [promptError, setPromptError] = useState('')
  const [passkeySupported] = useState(passkeyButtonAvailable)

  // Supabase's raw error text can be technical — say it in plain words.
  const friendlyAuthError = (message) => {
    if (!message) return 'Could not sign you in. Check your connection and try again.'
    if (/invalid login credentials/i.test(message))
      return "That username or password didn't match. Check them and try again."
    if (/too many requests/i.test(message))
      return 'Too many tries — wait a few minutes, then try again.'
    return message
  }

  const signInWithPasskey = async () => {
    setPasskeyError('')
    setError('')
    setBusy(true)
    try {
      const { error } = await supabase.auth.signInWithPasskey()
      if (error) setPasskeyError(friendlyPasskeyError(error))
      else onSignedIn()
    } catch (e) {
      setPasskeyError(friendlyPasskeyError(e))
    } finally {
      setBusy(false)
    }
  }

  const signIn = async (e) => {
    e.preventDefault()
    setError('')
    setPasskeyError('')
    setBusy(true)
    const { error } = await supabase.auth.signInWithPassword({
      email: signInEmailFor(username),
      password,
    })
    setBusy(false)
    if (error) {
      setError(friendlyAuthError(error.message))
      return
    }
    // Signed in with a password. If the user has no passkey yet, offer to
    // set one up so next time is Face ID / fingerprint. If the list call
    // fails (e.g. passkeys not switched on in Supabase yet) skip the
    // prompt silently — the password sign-in already worked.
    try {
      const { data, error: listError } = await supabase.auth.passkey.list()
      if (listError || !Array.isArray(data) || data.length > 0) {
        onSignedIn()
      } else {
        setShowPasskeyPrompt(true)
      }
    } catch {
      onSignedIn()
    }
  }

  const setUpPasskeyNow = async () => {
    setPromptError('')
    setBusy(true)
    try {
      const { error } = await supabase.auth.registerPasskey()
      if (error) {
        setPromptError(friendlyPasskeyError(error))
      } else {
        onSignedIn()
      }
    } catch (e) {
      setPromptError(friendlyPasskeyError(e))
    } finally {
      setBusy(false)
    }
  }

  if (showPasskeyPrompt) {
    return (
      <div className="main">
        <div className="screen-head">
          <h1>Set up Face ID / fingerprint sign-in</h1>
          <p>Set it up now so you can sign in without typing your password next time.</p>
        </div>

        <div className="card">
          <p style={{ margin: '0 0 16px' }}>
            Your phone or computer will ask for your Face ID or fingerprint.
            It only works on this device — your password still works everywhere
            else.
          </p>
          {promptError && <p className="error">{promptError}</p>}
          <div className="btnrow">
            <button className="btn ghost" type="button" disabled={busy} onClick={onSignedIn}>
              Not now
            </button>
            <button className="btn primary" type="button" disabled={busy} onClick={setUpPasskeyNow}>
              {busy ? 'Waiting for Face ID / fingerprint…' : 'Set up Face ID / fingerprint'}
            </button>
          </div>
        </div>
      </div>
    )
  }

  if (showRequest) {
    return (
      <div className="main">
        <div className="screen-head">
          <h1>Request access</h1>
          <p>Ask Landon to add you to the team. If he approves, you get an email to set up your own username and password.</p>
        </div>
        <RequestAccessForm onBack={() => setShowRequest(false)} />
      </div>
    )
  }

  return (
    <div className="main">
      <div className="screen-head">
        <h1>Sign in</h1>
        <p>Sign in with Face ID or your fingerprint — or use the username and password Landon gave you. Owner, co-owner and sales accounts all sign in here.</p>
      </div>

      {passkeySupported ? (
        <div className="card">
          <button className="btn primary block" type="button" disabled={busy} onClick={signInWithPasskey}>
            {busy ? 'Waiting for Face ID / fingerprint…' : 'Sign in with Face ID / fingerprint'}
          </button>
          {passkeyError && <p className="error">{passkeyError}</p>}
          <p style={{ margin: '10px 0 0', fontSize: 12, color: 'var(--muted)' }}>
            Uses your device&apos;s Face ID or fingerprint — no password to type.
          </p>
        </div>
      ) : (
        <Notice>
          Face ID / fingerprint sign-in isn&apos;t available in this browser.
          Sign in with your username and password below.
        </Notice>
      )}

      <h2 className="mt">Or sign in with your username and password</h2>

      <form className="card" onSubmit={signIn}>
        <Field label="Username or email">
          <input
            className="input"
            type="text"
            required
            autoComplete="username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="Your username, or the email you were invited with"
          />
        </Field>

        <Field label="Password">
          <input
            className="input"
            type="password"
            required
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Your password"
          />
        </Field>

        {error && <p className="error">{error}</p>}

        <button className="btn primary block" type="submit" disabled={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </form>

      <p className="center" style={{ marginTop: 16 }}>
        <button className="btn ghost" type="button" onClick={() => setShowRequest(true)}>
          Don&apos;t have an account? Request access
        </button>
      </p>

      <Notice>
        New here? Ask Landon to add you to the team first — sign-in only works for
        people already on the list. Forgot your password? Ask Landon to reset it for you.
      </Notice>
    </div>
  )
}

// The public request form. Anyone may submit it; it creates a request
// row and nothing else. No account is created and no access is granted
// until Landon approves it.
function RequestAccessForm({ onBack }) {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [role, setRole] = useState('sales')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)
  const [emailSent, setEmailSent] = useState(true)

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    setBusy(true)
    try {
      const result = await requestAccess({ name, email, requestedRole: role })
      setEmailSent(result.emailSent)
      setSent(true)
    } catch (err) {
      if (err?.code === 'ALREADY_REQUESTED' || err?.message === 'ALREADY_REQUESTED') {
        setSent(true)
        setEmailSent(true)
      } else {
        setError(err?.message || 'Could not send the request. Check your connection and try again.')
      }
    } finally {
      setBusy(false)
    }
  }

  if (sent) {
    return (
      <div className="card">
        <h2>Request sent</h2>
        <p style={{ margin: '8px 0 0' }}>
          Landon will review it. If he approves, you get an email to set up
          your own username and password.
        </p>
        {!emailSent && (
          <p style={{ margin: '8px 0 0', fontSize: 14 }}>
            The email to Landon could not be sent just now, but your request
            is saved and he will see it in the app.
          </p>
        )}
        <div className="btnrow" style={{ marginTop: 16 }}>
          <button className="btn primary block" type="button" onClick={onBack}>
            Back to sign in
          </button>
        </div>
      </div>
    )
  }

  return (
    <form className="card" onSubmit={submit}>
      <Field label="Your name">
        <input
          className="input"
          type="text"
          required
          autoComplete="name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Charlene Rosse"
        />
      </Field>

      <Field label="Your email" hint="Landon approves from his email, and your setup link is sent here.">
        <input
          className="input"
          type="email"
          required
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@example.com"
        />
      </Field>

      <Field label="What do you need to do?">
        <select className="input" value={role} onChange={(e) => setRole(e.target.value)}>
          <option value="sales">Sales — add orders, record payments, add steps</option>
          <option value="co_owner">Co-owner — almost everything the owner can do</option>
        </select>
        <div className="hint">Landon decides the final role when he approves.</div>
      </Field>

      {error && <p className="error">{error}</p>}

      <div className="btnrow">
        <button className="btn ghost" type="button" disabled={busy} onClick={onBack}>
          Back
        </button>
        <button className="btn primary" type="submit" disabled={busy}>
          {busy ? 'Sending…' : 'Send request'}
        </button>
      </div>
    </form>
  )
}
