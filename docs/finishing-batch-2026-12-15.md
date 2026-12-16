# Finishing batch — Dec 15, 2026 (dev, ships Sunday Dec 20 unless Landon calls it major)

Landon: "Finish setting up the app. I want you to make it like another app out there."

## Benchmark audit (Jobber, Housecall Pro, Square, Zoho, Pipedrive mobile)

What makes those feel finished, and where HQ stood:

| Trait | HQ before | Now |
|---|---|---|
| Home/today dashboard (Jobber opens on today's jobs) | Opened on the Orders list | **Today screen**: Needs attention, At a glance, Quick actions |
| Empty states with a next action | Plain grey lines, some dead ends | EmptyState with title, plain text, one action button (Orders, Contacts, Stock, Today) |
| Settings/profile screen | Sign out in header, version nowhere | **Settings** under More: account, role, version 1.1.0, help, install, sign out |
| Notifications/reminders | Nav badges only | Needs attention list = in-app reminders, worst first, tap-through filtered. No push (needs infra, see Left) |
| Loading skeletons | "Loading…" text, screen jumps | Skeleton cards shaped like the content |
| Error states with retry | Plain error line | Error box with Try again |
| Offline handling | Silent / errors | Offline banner, clears on reconnect |
| Global search | Per-screen search only | Still per-screen (Orders + Contacts). Left, see below |
| Consistent design system | Mostly there (brand, cards, pills) | Today tiles/rows reuse the same cards, colours, tap feedback |
| App icon/splash/manifest | Icons + maskable + theme done | Manifest lang/categories added; install-once auto-update already live |

## Built

- **Today home** (`src/screens/Today.jsx`, logic `src/lib/today.js`, unit tested):
  Needs attention (overdue, due today, follow-ups due, not priced, balance
  owing with total, low stock), At a glance tiles (open, in production, due
  in 3 days, balance owing), Quick actions (+ Add order with form open,
  Quote a job, Call list, Check stock). Every row/tile taps through to the
  list already filtered (one-filter-at-a-time rule kept). All caught up
  empty state with a next step. Sales sees only their own numbers (RLS).
- **Bottom bar counts unchanged** (Landon Dec 14): Owner 5 — Today, Orders,
  Contacts, Prices, More. Sales 4 — Today, Orders, Contacts, More. Stock
  moved under More for everyone; Prices under More for Sales. Both are one
  tap from Today quick actions, so nothing takes more taps from home.
- **Settings** (`src/screens/Settings.jsx`): name/email/role, what the role
  can see, team/help/install rows, app version, updates note, sign out.
- **EmptyState + SkeletonCards** (`src/components/ui.jsx`), offline banner,
  error retry, manifest lang/categories, Help entries for Today + Settings.

No database changes, no price/role/permission changes.

## Verification

- Unit: `tests/today.test.mjs` passed; batch 6 unit tests 24/24.
- Selenium phone 360x800 (Sales) + PC 1280x800 (Owner), 18/18
  (`~/workspace/rosse-engraving-pwa-tests/stress-finish.cjs`): lands on
  Today, nav counts 4/5, Sales isolation on Today, tap-through lands
  filtered, quick actions, Settings contents, offline banner on/off,
  empty state + clear, stock 24 black / 6 purple under More.
- Fixtures deleted and verified: back to 1 member (Landon), 24 orders,
  638 contacts, stock 24 + 6. Wade's approved invite untouched (he is
  invited, not yet a member; his 10 reserved contacts still reserved).

## Left (next candidates, in order)

1. Push notifications (needs a push service + permission flow; email already
   covers invites/access requests).
2. Global search across orders + contacts from Today.
3. Due-date calendar view; activity log (needs a decision on what to record).
4. Stock-sheet sync (blocked on a valid service-account key), passkey
   real-device test (Landon's phone), rotate Resend key + delete GitHub
   tokens (Landon's call, kept for now).
