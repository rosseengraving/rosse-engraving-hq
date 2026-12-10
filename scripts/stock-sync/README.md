# Stock sync — `scripts/stock-sync/`

Two-way sync between the HQ PWA's Supabase `stock_items` table and the
"Estimate Sheet & Stock" Google Sheet, Materials Inventory tab.
Full design, mapping table, conflict rule and test plan:
`docs/stock-sync-design.md` (read that first).

## Files

| File | What it is |
|---|---|
| `sync.mjs` | The sync itself. Zero dependencies, Node 20+. Pure `reconcile()` logic (unit-tested) + Supabase REST + Google Sheets API via service-account JWT. |
| `mapping.json` | The sheet/app mapping: tab, rows, columns, the tumbler aggregate, which columns the sync may write. Edit this, not the code, if a name changes. |
| `test.mjs` | 19 offline tests (`node --test test.mjs`). No network, no credentials. |
| `fixtures/real-data-2026-12-10.json` | Local copies of the real sheet rows + app stock as read 2026-12-10, used by the tests. No credentials. |
| `README.md` | This file. |

Also part of the sync (outside this folder):
- `supabase/migrations/20261210_stock_sync_state.sql` — the `stock_sync_state` baseline table. Apply once in the Supabase SQL editor.
- `.github/workflows/stock-sync.yml` — runs the sync every 15 minutes on GitHub Actions (free, public repo). Inert until merged to `main`.

## Credentials (environment variables only — never in a file)

```
SUPABASE_URL                   e.g. https://xyzcompany.supabase.co
SUPABASE_SERVICE_KEY           service_role key (NOT the anon key — anon
                               gets nothing from stock_items by design)
GOOGLE_SERVICE_ACCOUNT_JSON    service-account key JSON as one string
                               (or GOOGLE_SERVICE_ACCOUNT_JSON_B64)
GOOGLE_SHEET_ID                the NATIVE Google Sheet id (after the
                               .xlsx is converted — see the design doc)
```

In GitHub Actions these are repo secrets. Locally, export them in your
shell. Never paste them in chat, never write them to a file, never
commit them. The script prints counts and row numbers only — never a key.

## Running it

```sh
# Tests (offline, no credentials needed)
node --test scripts/stock-sync/test.mjs

# See what WOULD change, writing nothing anywhere
node scripts/stock-sync/sync.mjs --dry-run

# Read-only check: exit 0 = clean, exit 2 = conflicts/notices pending
node scripts/stock-sync/sync.mjs --check

# First run only: record current values as the baseline, write nothing
# to either side. Do this AFTER settling any live disagreement by hand
# (today: sheet tumblers 30 vs app 31 — the app is newer, set the
# sheet to 31 first).
node scripts/stock-sync/sync.mjs --init-baseline

# Normal run (what the workflow does every 15 minutes)
node scripts/stock-sync/sync.mjs

# Local testing without Supabase: keep state in a JSON file
node scripts/stock-sync/sync.mjs --dry-run --state-file /tmp/sync-state.json
```

## What it will and will not do

- Writes ONLY sheet columns E (Current Stock) and K (Last Restocked),
  on Materials Inventory rows 5–17. Never H/I/L (formulas), never any
  other tab, never the TOTAL row.
- Writes ONLY `stock_items.on_hand` (and `updated_at`) in Supabase.
  Never orders, payments, steps, or members.
- Never deletes anything on either side. A deleted/renamed/blanked item
  is logged and flagged for a human.
- A sheet-side change to the tumbler total is never pushed into the app
  (the colour split is unknowable) — it is flagged instead.
- If both sides changed the same item to different values, NOTHING is
  written to either side; the conflict is logged and re-reported every
  run until a human makes the two sides agree.
- If a run fails halfway, the baseline is NOT saved, so the next run
  retries the same plan. No half-synced state.
