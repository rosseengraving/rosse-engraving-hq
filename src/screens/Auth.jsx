import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { Field, Notice } from '../components/ui'

// Sign-in is by USERNAME and password — no email needed.
// A username maps to an internal sign-in address behind the scenes
// (username lowercased + @rosse-hq.local). The address is never a real
// email and no email is ever sent. The member's real email, if they have
// one, lives in the members table for contact only.
const signInEmailFor = (username) => `${username.trim().toLowerCase()}@rosse-hq.local`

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
        <Field label="Username">
          <input
            className="input"
            type="text"
            required
            autoComplete="username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="Your username"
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

      <Notice>
        New here? Ask Landon to add you to the team first — sign-in only works for
        people already on the list. Forgot your password? Ask Landon to reset it for you.
      </Notice>
    </div>
  )
}
