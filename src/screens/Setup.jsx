// Set up your account — the page an invited person lands on from the
// invite email, and the page a signed-in person without a team member
// row sees when they have an approved access request.
//
// The invite link's tokens in the URL hash are picked up automatically
// by the Supabase client, which signs the person in. This screen then:
//   1. lets them pick a username and set a password,
//   2. sets the password with updateUser({ password }),
//   3. finishes setup with completeAccessSetup(username) — the Edge
//      Function moves their sign-in email to <username>@rosse-hq.local,
//      creates their member row, and marks the request completed.
// Landon never sees or sets their password.
//
// The invite link is single-use and expires (Email OTP Expiration).
// If setup is retried after a partial failure (password set, member row
// not created), this screen is still reachable: a signed-in user with no
// member row and an approved request lands here again.
import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import {
  completeAccessSetup,
  getAccessRequestForEmail,
  isValidUsername,
} from '../lib/data'
import { Field, Notice } from '../components/ui'

export default function Setup({ user, onSignedIn }) {
  const [request, setRequest] = useState(null) // their approved request, if any
  const [checked, setChecked] = useState(false)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const [passkeyError, setPasskeyError] = useState('')
  const [passkeyDone, setPasskeyDone] = useState(false)
  const [passkeySupported] = useState(
    () => typeof window !== 'undefined' && !!window.PublicKeyCredential,
  )

  // The invite tokens arrive in the URL hash. Once the session is
  // established, strip them from the address bar so they do not linger
  // (and are not copied if the link is shared).
  useEffect(() => {
    if (typeof window === 'undefined') return
    if (window.location.hash.includes('type=invite') || window.location.hash.includes('access_token=')) {
      try {
        window.history.replaceState(null, '', window.location.pathname + window.location.search)
      } catch {
        // Non-fatal: the tokens just stay in the address bar.
      }
    }
  }, [])

  // Find their approved request, so the screen can show their name and
  // the role Landon approved. Works off their sign-in email.
  useEffect(() => {
    let cancelled = false
    const load = async () => {
      if (!user?.email) {
        setChecked(true)
        return
      }
      try {
        const req = await getAccessRequestForEmail(user.email)
        if (!cancelled) setRequest(req)
      } catch {
        if (!cancelled) setRequest(null)
      } finally {
        if (!cancelled) setChecked(true)
      }
    }
    load()
    return () => { cancelled = true }
  }, [user?.email])

  const setUpPasskey = async () => {
    setPasskeyError('')
    setBusy(true)
    try {
      const { error: regError } = await supabase.auth.registerPasskey()
      if (regError) setPasskeyError("Face ID / fingerprint sign-in didn't work on this device. Your password still works — you can set it up later from People.")
      else setPasskeyDone(true)
    } catch {
      setPasskeyError("Face ID / fingerprint sign-in didn't work on this device. Your password still works — you can set it up later from People.")
    } finally {
      setBusy(false)
    }
  }

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    const cleanUsername = (username || '').trim().toLowerCase()
    if (!isValidUsername(cleanUsername)) {
      setError('Pick a username with 3 to 20 letters, numbers or underscores.')
      return
    }
    if (!password || password.length < 12 || !/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/[0-9]/.test(password)) {
      setError('Pick a password with at least 12 characters, including upper and lower case letters and a number.')
      return
    }
    if (password !== confirm) {
      setError("The two passwords don't match.")
      return
    }
    setBusy(true)
    try {
      // Set their password on the invited account.
      const { error: pwError } = await supabase.auth.updateUser({ password })
      if (pwError) throw new Error(pwError.message || 'Could not set the password. Try again.')
      // Finish setup: move their sign-in email to <username>@rosse-hq.local,
      // create their member row, mark the request completed.
      await completeAccessSetup(cleanUsername)
      // Sync the updated sign-in email into this session.
      try {
        await supabase.auth.refreshSession()
      } catch {
        // Non-fatal: the next session load picks it up.
      }
      setDone(true)
    } catch (err) {
      setError(err?.message || 'Could not finish setting up your account. Try again.')
    } finally {
      setBusy(false)
    }
  }

  // No session yet (e.g. the invite link was opened in a fresh browser
  // and the tokens are still being processed, or the link expired).
  if (!user) {
    return (
      <div className="main">
        <div className="screen-head">
          <h1>Set up your account</h1>
          <p>Open the invite link from your email to set up your username and password.</p>
        </div>
        <Notice>
          If the link has expired, ask Landon to approve your request again —
          he can send a fresh invite from More, then People.
        </Notice>
      </div>
    )
  }

  if (done) {
    return (
      <div className="main">
        <div className="screen-head">
          <h1>Your account is ready</h1>
          <p>
            You are signed in as <strong>{username.trim().toLowerCase()}</strong>.
            {request?.approvedRole ? ` Your role is ${request.approvedRole === 'co_owner' ? 'Co-owner' : request.approvedRole === 'owner' ? 'Owner' : 'Sales'}.` : ''}
          </p>
        </div>
        <div className="card">
          {passkeySupported && !passkeyDone ? (
            <>
              <p style={{ margin: '0 0 16px' }}>
                Set up Face ID or your fingerprint so you can sign in without
                typing your password next time. It only works on this device.
              </p>
              {passkeyError && <p className="error">{passkeyError}</p>}
              <div className="btnrow">
                <button className="btn ghost" type="button" disabled={busy} onClick={onSignedIn}>
                  Skip for now
                </button>
                <button className="btn primary" type="button" disabled={busy} onClick={setUpPasskey}>
                  {busy ? 'Waiting for Face ID / fingerprint…' : 'Set up Face ID / fingerprint'}
                </button>
              </div>
            </>
          ) : (
            <>
              {passkeyDone && (
                <p style={{ margin: '0 0 16px' }}>
                  Face ID / fingerprint sign-in is set up on this device.
                </p>
              )}
              <button className="btn primary block" type="button" onClick={onSignedIn}>
                Continue to the app
              </button>
            </>
          )}
        </div>
      </div>
    )
  }

  // Signed in, but no approved request was found for this email. They
  // may be waiting on Landon, or the request was declined.
  if (checked && !request) {
    return (
      <div className="main">
        <div className="screen-head">
          <h1>Set up your account</h1>
          <p>No approved access request was found for {user.email}.</p>
        </div>
        <Notice>
          Landon has not approved your request yet, or it was declined.
          Ask him about it — he approves requests from More, then People.
        </Notice>
      </div>
    )
  }

  return (
    <div className="main">
      <div className="screen-head">
        <h1>Set up your account</h1>
        <p>
          {request
            ? `Hi ${request.name} — Landon approved you${request.approvedRole ? ` as ${request.approvedRole === 'co_owner' ? 'Co-owner' : request.approvedRole === 'owner' ? 'Owner' : 'Sales'}` : ''}. Pick a username and set a password. Only you will know the password.`
            : 'Pick a username and set a password. Only you will know the password.'}
        </p>
      </div>

      <form className="card" onSubmit={submit}>
        <Field label="Username" hint="3 to 20 letters, numbers or underscores. This is what you sign in with.">
          <input
            className="input"
            type="text"
            required
            autoComplete="username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="e.g. charlene"
          />
        </Field>

        <Field label="Password" hint="At least 12 characters with upper and lower case letters and a number. Only you will know it — Landon never sees it.">
          <input
            className="input"
            type="password"
            required
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Your password"
          />
        </Field>

        <Field label="Confirm password">
          <input
            className="input"
            type="password"
            required
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            placeholder="Type it again"
          />
        </Field>

        {error && <p className="error">{error}</p>}

        <button className="btn primary block" type="submit" disabled={busy}>
          {busy ? 'Setting up…' : 'Set up my account'}
        </button>
      </form>
    </div>
  )
}
