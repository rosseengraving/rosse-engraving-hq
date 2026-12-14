#!/usr/bin/env node
// Keep-alive ping for the Supabase free tier.
//
// Free projects pause after about a week with no API activity, and a
// paused backend means nobody can sign in (it happened Dec 13, 2026).
// This makes one lightweight authenticated REST request with the anon
// key, which counts as activity. It reads no business data: the
// stock_availability view requires a signed-in user, so the anon key
// gets a 401 — that response still proves the project is awake and
// resets the inactivity clock.
//
// Run it every 2 days from cron on Knox's machine, and/or from the
// GitHub Actions schedule in .github/workflows/keepalive.yml (that
// one only starts once the repo is pushed). Either alone is enough;
// both together cover a machine being off.
//
// Credentials come from the environment, never from this file:
//   SUPABASE_URL       https://<ref>.supabase.co
//   SUPABASE_ANON_KEY  the public anon key (same one in the app)

const url = process.env.SUPABASE_URL
const key = process.env.SUPABASE_ANON_KEY
if (!url || !key) {
  console.error('Set SUPABASE_URL and SUPABASE_ANON_KEY first.')
  process.exit(1)
}

const res = await fetch(`${url.replace(/\/$/, '')}/rest/v1/stock_availability?select=id&limit=1`, {
  headers: { apikey: key, Authorization: `Bearer ${key}` }
})
// 200 = awake and readable, 401/403 = awake, correctly refusing anon.
// Anything else (5xx, network error) means the project may be paused.
console.log(`keepalive ${new Date().toISOString()} status=${res.status}`)
if (res.status >= 500) process.exit(1)
