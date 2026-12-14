# Rosse Engraving HQ

A phone-first app for Rosse Engraving (Bow Island, Alberta) — orders pipeline,
stock, a "Can we do it?" turnaround check, monthly review, and team access.
Built with Vite + React, data in Supabase, installable on Android and iPhone
home screens.

## What Landon must do

1. **Create the repo** on GitHub, on the `rosseengraving` account, named
   `rosse-engraving-pwa`. (The app's `base` in `vite.config.js` must match the
   repo name — it is already set to `/rosse-engraving-pwa/`.)
2. **Push this code** to that repo's `main` branch.
3. **Enable Pages:** repo Settings → Pages → Build and deployment → Source:
   **GitHub Actions**.
4. **Add Supabase secrets:** repo Settings → Secrets and variables → Actions,
   add two repository secrets:
   - `VITE_SUPABASE_URL` — the Supabase project URL
   - `VITE_SUPABASE_ANON_KEY` — the Supabase anon (public) key

   The deploy workflow passes these to the build. Without them the app still
   builds and deploys, but it shows a "Not connected yet" screen instead of
   data. Never put real keys in a file or commit them.
5. **Run the Supabase setup** in `supabase/` (schema, row level security,
   seed data) — see that folder's README.
6. **Open the site** at `https://rosseengraving.github.io/rosse-engraving-pwa/`
   and install it: Android → Chrome menu → "Add to Home screen"; iPhone →
   Safari share → "Add to Home Screen".
7. **Sign in** with your username and password. New team members ask for
   access from the sign-in screen ("Request access"); the owner approves
   them on the People tab and they get an email to set up their own
   username and password. See `docs/request-access-design.md`.

## Local development

```bash
npm install
cp .env.example .env.local   # fill in VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY
npm run dev                  # http://localhost:5173
npm run build                # production build into dist/
npm run preview              # serve the production build locally
```

Without `.env.local` the app runs and shows the "Not connected yet" state —
it never shows fake data.

## Screens

- **Orders** — pipeline with status filters and search; add an order; open one
  to change status, record a payment (e-Transfer / Cash / Card / Cheque),
  tick off production steps, and edit details.
- **Stock** — on-hand counts with tap +/− and set-count. Owner and co-owner
  only; Sales sees it read-only. Row level security in Supabase is the real
  enforcement — the hidden buttons are only the friendly part.
- **Check** (Can we do it?) — pick a blank, enter a quantity, choose Simple
  (2 min/unit) or Detailed (7 min/unit). Shows stock cover, jobs ahead, total
  engrave minutes, and a big YES or NO. It never promises or shows a date.
- **Contacts** — 638 businesses from Landon's workbook, 5 towns, his
  colour coding kept as priority (green should contact, yellow could,
  red do not contact, blue already contacted). Tap to call or text.
  Sales works their assigned contacts plus the unassigned pool; owner
  sees all and assigns. Convert turns a contact into an order.
- **Prices** — current price list and quoting rules (`src/lib/prices.js`;
  update there when a price changes).
- **Review** — monthly totals in America/Edmonton time: income received that
  month with a per-method breakdown, orders created, what was completed,
  balance still outstanding, awaiting-payment aging, and commission
  estimates (Sales sees their own; owner/co-owner sees the whole team with each rep's sales and commission owed — 15% first
  order per new customer, 10% repeats, `src/lib/commission.js`).
- **People** — team list with roles. Owner assigns each member a colour;
  their orders and contacts carry it. Owner only can invite or remove
  people. New people ask for access from the sign-in screen; the owner
  approves them here and they set up their own username and password
  from the invite email. Sales can add orders and view, but cannot delete
  orders or change prices.

## Notes for maintainers

- Data access lives in `src/lib/data.js`. Table and column names there must
  match the schema in `supabase/` — if the schema changes, update the mapping
  functions in that file.
- Money is always CAD. Dates in Review are computed in America/Edmonton time.
- Styling is the Rosse look: near-black `#050507`, blue-purple glow at the
  top, Felix Titling headings (`public/fonts/Felix_Titling_Kerned.ttf`),
  white headings, light-grey body `#BFBFBF`, white prices.
- Passkeys (Face ID / fingerprint sign-in): the passkey API in supabase-js
  is experimental and may change without notice, so the version is pinned
  exactly (`"2.120.0"`, no caret) in `package.json`. Retest the passkey
  flows — sign in, register, list, rename, delete — whenever the library
  is upgraded. Passkeys must also be enabled in the Supabase dashboard
  (Authentication → Passkeys, RP ID `rosseengraving.github.io`); if the app
  ever moves off GitHub Pages to a custom domain, every passkey must be
  re-enrolled. Username + password stays as the fallback sign-in.
- PWA: manifest and service worker are generated by `vite-plugin-pwa`
  (see `vite.config.js`). Icons in `public/icons/` were made from the Rosse
  logo, white on near-black.
