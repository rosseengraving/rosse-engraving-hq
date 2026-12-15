# Automatic updates — install once

Dec 14, 2026. Landon: "how can we make it so everytime we add
something to the app we dont have to install it again"

Installing once is enough. After a deploy, the installed app picks
the new version up on its own:

- `src/lib/pwaUpdate.js` registers the service worker with
  `updateViaCache: 'none'`, so update checks bypass the HTTP cache
  (GitHub Pages caches `sw.js` for 10 minutes).
- Update checks run on load, hourly, when the app returns to the
  foreground, regains focus, or reconnects. A phone app resumed from
  the background may not navigate for days, so navigation-only
  checks were not enough.
- The new worker activates immediately (`skipWaiting` +
  `clientsClaim` in `vite.config.js` — explicit, because with
  `injectRegister: false` the plugin no longer adds them).
- When the new worker takes over, the page reloads once. Sign-in,
  autosaved drafts and filters live in localStorage and survive.
  The 10-minute inactivity sign-out still applies as before.
- Mid-typing, the reload waits: an "Update ready" bar appears with
  a Refresh now button, and the reload happens once editing stops.
- Navigations revalidate (`fetchOptions: { cache: 'no-cache' }`)
  so a cached `index.html` cannot point at a deleted bundle.
- `cleanupOutdatedCaches` drops old precaches after each deploy.

One-time step: an app installed before this change gets this fix
the next time it is opened with a connection (the old worker
already updates on navigation). After that, no reinstalling, no
cache clearing.

Verified Dec 14, 2026 with simulated deploys
(`~/workspace/rosse-engraving-pwa-tests/stress-pwa-update.cjs`,
12/12 phone + PC, server sending `Cache-Control: max-age=600`):
auto-reload to the new version, draft survives, update bar while
typing, reload after editing ends, no black screen.

Update cadence (Landon, Dec 14, 2026): ship app updates on Sundays
unless major. This fix shipped right away because it makes future
Sunday updates land without reinstalling.
