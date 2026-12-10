-- Rosse Engraving HQ — stock sync state table.
-- Run ONCE in the Supabase SQL editor (Dashboard -> SQL Editor), AFTER
-- the sheet has been converted to a native Google Sheet and the baseline
-- disagreement (tumblers 30 vs 31) has been settled by hand.
--
-- What it is: the sync job's memory. One row per synced item, recording
-- the last value BOTH sides agreed on. The conflict rule compares each
-- side's current value against this baseline, so the job can tell which
-- side changed, whether both changed, and whether they converged.
--
--   key                   'item:<normalized name>' for single items,
--                         'agg:20oz tumbler' for the tumbler aggregate
--   last_synced_on_hand   the count both sides agreed on at the last sync
--   last_synced_at        when that agreement was recorded (UTC)
--   sheet_row             the Materials Inventory row number (5-17), so a
--                         rename on the sheet can be detected by row
--   app_ids               the stock_items ids this key covers (1 id, or
--                         several for the tumbler aggregate)
--   kind                  'single' | 'aggregate'
--
-- SECURITY: RLS is enabled and NO policies are created on purpose. The
-- app never reads this table — only the sync job touches it, using the
-- service_role key, which bypasses RLS. No app user (owner, co-owner or
-- sales) can read or change the sync baseline, so nobody can silently
-- re-point the sync. The table holds stock counts only — no customer
-- data, no prices, no credentials.
--
-- This table is tiny (one row per stock line, ~6 rows today). It does not
-- grow with sync runs: rows are upserted, never appended. There is no
-- separate run-history table on purpose — every run logs JSON lines to
-- the GitHub Actions run log instead, so history lives where the job
-- runs and nothing accumulates in the database.

create table if not exists public.stock_sync_state (
  key                 text primary key,
  last_synced_on_hand int not null check (last_synced_on_hand >= 0),
  last_synced_at      timestamptz not null default now(),
  sheet_row           int,
  app_ids             bigint[],
  kind                text not null check (kind in ('single', 'aggregate')),
  notes               text not null default ''
);

alter table public.stock_sync_state enable row level security;

-- Intentionally no policies: service_role only (see header comment).
-- Verify with: select * from public.stock_sync_state;  -- should be empty
-- until the first --init-baseline run.
