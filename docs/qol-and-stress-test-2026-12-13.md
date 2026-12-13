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
