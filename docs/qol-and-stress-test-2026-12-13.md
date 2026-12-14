# QOL features + stress test — Dec 13, 2026

Landon directed: stress test the app, add QOL features for both parties
(Owner and Sales — Wade joining as Sales, Charlene may too).

## Incident found first: backend down

Supabase auth + REST were UNHEALTHY (526 on every keyed request); the live
app could not sign in. Project showed ACTIVE_HEALTHY in the management API
but auth/rest health checks failed. A project restart via the management
API restored both services in under a minute. Likely free-tier partial
pause. Mitigation still open: stock-sync keep-alive job or Supabase Pro.
The personal access token used expires Dec 17, 2026.

## Bug fixed

**Add order without notes always failed.** `orders.notes` is NOT NULL but
`createOrder` sent `null` for empty notes; the raw Postgres error showed in
the UI. Now sends `''`. Same fix in `updateOrder`. Anyone adding an order
with no notes hit this — including Sales.

Also: raw network errors on sign-in ("NetworkError when attempting to
fetch resource") now read "Can't reach the server. Check your connection
and try again."

## QOL — Sales

- **Prices tab**: full current price list + quoting rules, in-app.
- **Commission estimate** on Review: 15% first order per new customer,
  10% repeats. Earned (paid in full) vs pending vs unpriced, per-order
  lines. Estimate only; agreement wins.
- **Add-order stock check**: picking a blank shows available count and a
  "Short by N" warning before saving. Save still allowed.
- **+ Add order** button at the top of Orders as well as the bottom.

## QOL — Owner / co-owner

- **Commission owed by rep** on Review (Sales-role members only).
- **Awaiting-payment aging**: oldest first, days outstanding, amber at
  7+ days, red at 14+.
- **Low-stock warnings**: banner when any blank is short (available < 0)
  or running low (available ≤ 5); available count turns amber/red.
- **Overdue / due-soon flags** on order rows.

## Help tone

Adult-tone audit of `helpKB.js`: removed "Here is how to…" framing,
shortened install answers, added Prices / Commission / Reserved-stock
entries, updated suggestion chips. Empty intros no longer render a blank
line in Help.

## Stress test

Rig: `~/workspace/rosse-engraving-pwa-tests/stress-qol.cjs` (Selenium +
Firefox, phone 360×800 and PC 1280×800, fresh profiles). Throwaway
fixtures (Sales, Co-owner, Not-on-team users; ZZ test stock/orders)
created via service role and deleted after, deletion verified.

38/38 passed: fresh load, wrong password, request-access validation,
help answers, Sales isolation (own orders only, own member row only),
Prices/Stock/Review/Check/People/Help tabs, commission math in UI
($109.01 earned / $30 pending / 1 unpriced), aging, stock-short warning,
no price field for Sales, order creation reserving stock, no delete for
Sales, disabled step checkbox, tab persistence across reload,
minimize-resume, sign-out cache clear, co-owner sees all + commission by
rep + delete, Not-on-team sees nothing, idle warning → Yes resets →
auto sign-out (shortened timers via bounded localStorage override).

Also verified: stock-reservation trigger (picked_up deducts on-hand,
revert restores, cancel releases), commission unit tests
(`tests/commission.test.mjs`), offline reload renders shell + cached
data on a real navigation (Firefox soft-refresh bypasses the SW; reopen
is a navigation and works), sign-in render ~0.7s local.

## Deferred

- Passkey real-device enrollment (needs Landon's phone).
- Stock-sheet sync (still blocked on service-account JSON).
- Resend email for request-access, CAPTCHA.
- Commission payout tracking (marking commission paid) — estimate only
  for now; needs a table + migration when Wade has real sales.
- Bundle is ~465 kB (129 kB gzip), mostly supabase-js. Acceptable;
  code-splitting deferred.

## Round 2 — same day, Landon's follow-ups

- **Add order always reachable**: floating "+ Add order" button on
  Orders (thumb zone, stays on screen at any scroll depth) plus the top
  button. Form opens at the top. Bottom duplicate button removed.
- **Team view** on Review (owner/co-owner): every member with colour
  dot, order count, sold total, paid total, commission owed
  (earned/pending/unpriced) for Sales reps. Sales never sees it.
- **Member colours**: owner assigns from an 8-colour palette in People
  (`members.color`, migration 20261213_member_color.sql, applied live
  and verified; default colour per member until assigned). Order rows
  show a coloured left border + creator chip.
- **10-minute idle sign-out** (was 30): warning at 9 minutes with
  countdown, Yes resets. Last-activity persisted, so returning after
  10+ minutes minimised/closed/reloaded signs out instead of resuming.
- **Autosave**: add-order form keeps a local draft as you type
  (restored after close/reload, cleared on save or Cancel); order notes
  and contact notes save on their own with a "Saved." indicator.
  Status/steps already saved immediately.
- **From other apps** (Jobber/Housecall Pro/Square/Shopify patterns):
  duplicate order, share order summary (native share / copy), undo
  toast on status change, visible Refresh button, overdue badge on the
  Orders tab, bigger tap targets. Skipped: swipe actions (hidden,
  undiscoverable), pull-to-refresh (gesture conflicts in a PWA; visible
  Refresh instead), photo attachments (storage + RLS cost), customer
  call/text on orders (no contact fields on orders — Contacts has it),
  recently-viewed and skeleton screens (bloat at this size).
- **Contacts tab**: seeded from Landon's workbook
  `Bow_Island_Contact_List.xlsx` — 634 businesses, 5 towns, his colour
  coding kept as priority (green should contact 262, yellow could 330,
  red do not contact 37, blue already contacted 5). Outreach list
  merged where businesses matched (76 of 80; the other 4 added, incl.
  Denise Fode and Frank Loewen do-not-call). Integra Tires flagged
  do-not-call. Total 638 contacts, all unassigned. Town filter,
  priority/status filters, search, tap-to-call and tap-to-text (Wade
  works Calgary by phone/text; no paid calling tools), claim/assign,
  convert to order with prefill. RLS: Sales sees own + unassigned only.
  Migrations 20261213_contacts.sql + 20261213_contacts_workbook.sql
  applied live, policies/grants verified.
- **Copy audit**: all user-facing copy checked — plain, direct, no
  AI filler, no exclamation enthusiasm. Stock intro is now role-aware.
- **Templatable**: business name/owner/commission rates in
  `src/lib/config.js`, prices in `src/lib/prices.js`. See
  `docs/template-transfer.md` for what building this for another
  business (e.g. Doug) involves.
- Bug fixed along the way: Edit-order form referenced undefined
  `picked`/`shortBy` and would have crashed on open.

Backend note: Supabase disconnected on writes again during seeding and
was restarted via the management API; healthy after. Free-tier pause
risk stands until keep-alive or Pro.
