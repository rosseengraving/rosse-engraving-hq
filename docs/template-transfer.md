# Template transfer — building this app for another business

Landon may sell/build this app for other small businesses (Doug is a
likely first candidate). It is kept templatable where that costs
nothing. No multi-tenant work has been done, and none is needed for a
one-client-at-a-time transfer.

## Where client-specific values live

- `src/lib/config.js` — business name, app name, owner name, currency,
  commission rates.
- `src/lib/prices.js` — the price list shown on the Prices tab.
- `src/lib/colors.js` — member colour palette (generic, rarely changed).
- `src/lib/format.js` — role labels (Owner / Co-owner / Sales),
  statuses, payment methods.
- `src/lib/helpKB.js` — help answers; wording mentions the owner by
  name in places, review on transfer.
- Branding: `index.html` title/meta, `public/` icons and manifest,
  Felix Titling font and dark theme in `src/index.css`, logo assets.
- Stock items, products, and orders are data, not code — seed per client.

## What a transfer involves

1. New Supabase project for the client (their own account ideally, so
   their data is theirs). Apply `supabase/schema.sql` plus every file
   in `supabase/migrations/`, in date order. GRANTs are in schema.sql —
   do not skip them, RLS alone breaks sign-in.
2. Deploy the access-requests Edge Function to the new project and set
   its secrets (owner email, app URL, Resend key if email is wanted).
3. New GitHub repo (or fork) with the client's branding, config.js,
   and prices.js swapped. Set Actions secrets: Supabase URL + anon key.
4. GitHub Pages (or the client's domain). Passkeys are bound to the
   domain (RP ID) — set the Supabase passkey RP ID/origin to the new
   domain before anyone enrolls, or everyone re-enrolls later.
5. Seed stock items and the owner member row. Invite staff through the
   normal request-access flow.
6. Walk the owner through sign-in, passkey setup, and the People tab.

Costs stay at $0 on free tiers until volume says otherwise; the known
free-tier risk is the Supabase project pausing when idle.
