import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { Field, Notice } from '../components/ui'

export default function Auth({ onSignedIn }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [mode, setMode] = useState('password') // 'password' | 'magic'
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)

  // Supabase's raw error text can be technical — say it in plain words.
  const friendlyAuthError = (message) => {
    if (!message) return 'Could not sign you in. Check your connection and try again.'
    if (/invalid login credentials/i.test(message))
      return "That email or password didn't match. Check them and try again."
    if (/email not confirmed/i.test(message))
      return "That email hasn't been confirmed yet. Check your inbox for the confirmation email."
    if (/user not found/i.test(message))
      return 'No account with that email. Ask Landon to add you to the team first.'
    if (/too many requests/i.test(message))
      return 'Too many tries — wait a few minutes, then try again.'
    return message
  }

  const signInPassword = async (e) => {
    e.preventDefault()
    setError('')
    setBusy(true)
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    setBusy(false)
    if (error) setError(friendlyAuthError(error.message))
    else onSignedIn()
  }

  const sendMagicLink = async (e) => {
    e.preventDefault()
    setError('')
    setBusy(true)
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: { emailRedirectTo: window.location.href }
    })
    setBusy(false)
    if (error) setError(friendlyAuthError(error.message))
    else setSent(true)
  }

  return (
    <div className="main">
      <div className="screen-head">
        <h1>Sign in</h1>
        <p>Use the email address Landon added for you. Sales, co-owner and owner accounts all sign in here.</p>
      </div>

      {sent ? (
        <div className="card">
          <h2>Check your email</h2>
          <p className="mt">A sign-in link was sent to <b style={{ color: '#fff' }}>{email}</b>. Tap it and you will come straight back here, signed in.</p>
          <button className="btn block mt" onClick={() => { setSent(false); setMode('password') }}>
            Back to password sign-in
          </button>
        </div>
      ) : (
        <form className="card" onSubmit={mode === 'password' ? signInPassword : sendMagicLink}>
          <Field label="Email">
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

          {mode === 'password' && (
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
          )}

          {error && <p className="error">{error}</p>}

          <button className="btn primary block" type="submit" disabled={busy}>
            {busy ? 'Signing in…' : mode === 'password' ? 'Sign in' : 'Email me a sign-in link'}
          </button>

          <button
            type="button"
            className="btn ghost block mt"
            onClick={() => { setMode(mode === 'password' ? 'magic' : 'password'); setError('') }}
          >
            {mode === 'password' ? 'No password? Email me a sign-in link instead' : 'I have a password — sign in with it'}
          </button>
        </form>
      )}

      <Notice>
        New here? Ask Landon to add your email to the team first — sign-in only works for
        people already on the list.
      </Notice>
    </div>
  )
}
