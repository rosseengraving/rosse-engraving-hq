# Stock reservation — how it works (Dec 10, 2026)

When someone punches in an order for a stocked blank (e.g. Wade, 5 cups),
those blanks are spoken for. Available stock is what is actually free.

## The rule

**Available = on_hand − reserved**, where *reserved* is the total quantity
on open orders linked to that stock item.

An order reserves stock while its status is one of:
`quote`, `awaiting_payment`, `paid_ready`, `in_production`, `done`.

It stops reserving once it is `picked_up` or `cancelled`.

## What happens when

| Action | on_hand | reserved | Available |
|---|---|---|---|
| Order created (linked, qty 5) | unchanged | +5 | −5 |
| Order marked `picked_up` | −5 | −5 (released) | unchanged |
| Order marked `cancelled` | unchanged | −5 (released) | +5 |
| Order moved back out of `picked_up` | +5 (restored) | +5 (reserves again) | unchanged |

## Where it lives

- **Column:** `orders.stock_item_id` (nullable FK to `stock_items`,
  `ON DELETE SET NULL`). Set in the order form ("Stock item" dropdown);
  free-text item description is unchanged. A null link means the order
  reserves nothing.
- **View:** `public.stock_availability` — one row per stock item with
  `on_hand`, `reserved`, `available`. It runs as its owner
  (`security_invoker = false`), so it counts ALL open orders even for a
  Sales user who only sees their own orders. It returns only aggregate
  counts, never who ordered what.
- **Trigger:** `trg_orders_stock_fulfilment` (function
  `orders_stock_fulfilment()`, SECURITY DEFINER) — on INSERT/UPDATE of
  orders, deducts on_hand when an order enters `picked_up` and restores
  it when it leaves `picked_up`. SECURITY DEFINER so a Sales user marking
  an order picked up still deducts stock (Sales cannot write stock
  directly). `greatest(0, …)` guards on_hand from going negative.
- **Guard:** `orders_sales_guard()` also blocks a Sales user changing
  `stock_item_id` on update (they may pick it when creating the order;
  after that it is owner / co-owner only, like quantity).
- **App:** `listStock()` reads the view (falls back to `stock_items`
  with reserved 0 if the view is not there yet, so the app still loads
  before the migration is applied). Stock screen shows On hand and
  Available (+ a "reserved by open orders" note, red when Available goes
  negative). Turnaround ("Can we do it?") uses Available for its YES/NO
  verdict. Order form has the stock-item dropdown; order detail shows the
  linked blank and lets owner/co-owner change it.

## Existing orders

None are linked. The seed orders either do not name a stock item clearly
(no colour, mixed items) or the stock count may already reflect them, so
guessing a link could double-count. New orders going forward get the link;
old ones reserve nothing.

## Per-user isolation

Reserved counts ALL open orders for that item, regardless of who created
them — the cups are physically spoken for. The Stock screen is shared,
so it shows the true Available. A Sales user sees their own orders; the
reserved total is an aggregate, not a list of other people's orders, so
it does not leak who ordered what.

## Files

- `supabase/migrations/20261210_stock_reservation.sql` — the migration
  (apply once in the Supabase SQL editor; idempotent).
- `supabase/schema.sql` — same column / guard / trigger / view, for fresh
  setups. (Left uncommitted Dec 10: it also holds the access-requests
  work in progress; commit together.)
- `src/lib/data.js` — `stockItemId` on orders; `reserved`/`available` on
  stock; `listStock()` reads the view with fallback.
- `src/screens/Stock.jsx` — On hand + Available + reserved note.
- `src/screens/Turnaround.jsx` — verdict uses Available.
- `src/screens/Pipeline.jsx` — stock-item dropdown on the order form and
  in Edit; linked blank shown on the order detail; pickup hint.
- `src/App.jsx` — passes `stock` to Pipeline.

## Test plan (after the migration is applied to the live DB)

Run in the app (or SQL). Start: Black tumbler on_hand 24, Available 24.

1. **Create an order** for a customer, pick "20oz tumbler — Black",
   quantity 5. Stock screen: Black shows On hand 24, Available 19,
   "5 reserved by open orders". Turnaround for 20 Black: NO, short by 1
   (19 available, 20 needed). Turnaround for 19 Black: YES.
2. **Mark that order picked_up.** Stock screen: Black shows On hand 19,
   Available 19 (on_hand dropped by 5, reservation released, Available
   unchanged). The order no longer counts as reserved.
3. **Create another order**, 3 Black, then **cancel it.** Stock screen:
   Available goes 19 → 16 while it is open, then back to 19 after cancel.
   On hand stays 19 throughout.
4. **Sales view:** sign in as a Sales user, create an order for 5 Black.
   Stock screen still shows the true Available (it counts the owner's
   open orders too, not just the Sales user's own).
5. **Manual stock:** the +/− steppers and "Set count…" still change
   on_hand; Available follows (on_hand − reserved).

## What was tested Dec 10, 2026 (dev, before the migration is live)

- `npm run build` passes.
- Local Postgres test of the migration + the three scenarios above
  (see below for the result). If the local Postgres install did not
  finish, the DB scenarios are a parent step: apply the migration in the
  Supabase SQL editor, then run steps 1–3 above in the app.

## Local Postgres test result

Tested Dec 10, 2026 against a local PostgreSQL 16 database (schema +
migration applied fresh; Supabase auth functions stubbed). All pass.

- **Baseline:** Black 24 on hand / 0 reserved / 24 available; Purple 11 / 0 / 11.
- **Scenario 1** (order 5 Black, quote): Black 24 on hand / 5 reserved /
  19 available. Available drops by 5. ✓
- **Scenario 2** (same order → picked_up): Black 19 on hand / 0 reserved /
  19 available. on_hand drops by 5, Available unchanged. ✓
- **Scenario 3** (order 3 Black, then cancel): while open 19 / 3 / 16;
  after cancel 19 / 0 / 19. Available goes back up, on_hand untouched. ✓
- **Over-promise:** order 25 Black with 19 available → 19 / 25 / −6.
  Available goes negative and shows how short we are. ✓
- **Un-pickup:** picked_up order back to done → on_hand 24 (cups restored),
  reserved 30, available −6. ✓
- **Sales guard:** a Sales user changing `stock_item_id` is blocked with
  "Sales users may only change an order's status and notes". A Sales user
  changing status is allowed. ✓ (Found during testing: the first version
  of the migration replaced the guard function but did not re-create its
  trigger, so the guard did not run. Fixed — the migration now re-creates
  `trg_orders_sales_guard`.)
- **View:** `stock_availability` confirmed `security_invoker=false`, so it
  counts all open orders for every role.

App: `npm run build` passes; headless rig (Selenium + Firefox) loads the
sign-in screen on phone (360×800) and PC (1280×800) with no console errors.

Not yet verified (needs the migration applied to the live DB + a real
sign-in): the end-to-end flow in the app itself (create order → Stock
screen shows Available 19 → pickup → on_hand 19 → cancel → Available
back), and the Sales-user view of Available counting the owner's orders.
The parent step is: apply
`supabase/migrations/20261210_stock_reservation.sql` in the Supabase SQL
editor, then run the test plan above in the app.
