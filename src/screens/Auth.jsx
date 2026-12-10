import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { Field, Notice } from '../components/ui'

// Sign-in is by USERNAME and password — no email needed.
// A username maps to an internal sign-in address behind the scenes
// (username lowercased + @rosse-hq.local). The address is never a real
// email and no email is ever sent. The member's real email, if they have
// one, lives in the members table for contact only.
const signInEmailFor = (username) => `${username.trim().toLowerCase()}@rosse-hq.local`

export default function Auth({ onSignedIn }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  // Supabase's raw error text can be technical — say it in plain words.
  const friendlyAuthError = (message) => {
    if (!message) return 'Could not sign you in. Check your connection and try again.'
    if (/invalid login credentials/i.test(message))
      return "That username or password didn't match. Check them and try again."
    if (/too many requests/i.test(message))
      return 'Too many tries — wait a few minutes, then try again.'
    return message
  }

  const signIn = async (e) => {
    e.preventDefault()
    setError('')
    setBusy(true)
    const { error } = await supabase.auth.signInWithPassword({
      email: signInEmailFor(username),
      password,
    })
    setBusy(false)
    if (error) setError(friendlyAuthError(error.message))
    else onSignedIn()
  }

  return (
    <div className="main">
      <div className="screen-head">
        <h1>Sign in</h1>
        <p>Use the username and password Landon gave you. Owner, co-owner and sales accounts all sign in here.</p>
      </div>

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
