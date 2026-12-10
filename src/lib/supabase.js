import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

// True only when both values are present. When false the app shows a
// "not connected yet" state instead of crashing or showing fake data.
export const isConfigured = Boolean(url && anonKey)

// Passkeys (Face ID / fingerprint sign-in) are opted in here.
// NOTE: in supabase-js 2.120.0 this flag is deprecated and ignored —
// passkeys are on by default in the library. It is kept so the opt-in is
// explicit, and because the flag will be removed in the next major version
// the passkey flows must be retested whenever supabase-js is upgraded.
// Passkeys also need enabling in the Supabase dashboard
// (Authentication → Passkeys, RP ID rosseengraving.github.io) before they
// work end to end — until then the passkey calls fail and the app falls
// back to username + password with a plain message.
export const supabase = isConfigured
  ? createClient(url, anonKey, { auth: { experimental: { passkey: true } } })
  : null
