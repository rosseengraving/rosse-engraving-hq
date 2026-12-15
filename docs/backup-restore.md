# Backup and restore

## Taking a backup (in the app)
Review tab → "Backup and export":
- **Orders CSV** — orders visible to your account, spreadsheet-ready.
- **Contacts CSV** — owner/co-owner only.
- **Full backup (JSON)** — orders, contacts (owner/co-owner), stock,
  members, and commission payouts visible to your account, with counts
  and the export time.

Keep the JSON file somewhere safe (Drive). Take one before any big
change and about once a month.

## What the backup is and is not
- It is a readable copy of the business data. It is **not** a
  one-click restore: there is no import button, on purpose, so a
  stray file can never overwrite live data.
- Sales exports contain only that rep's own orders (RLS). A full
  business backup must be taken from the owner account.

## Restoring
1. First check whether the data is actually gone — sign in as owner
   and look; most "lost" data is a filter, a wrong account, or the
   10-minute sign-out.
2. If rows are truly missing, re-enter them from the backup file
   (orders via + Add order, payments on the order, stock counts on
   the Stock tab, contacts via + Add contact or bulk assign).
3. For a larger loss, the Supabase project (rosse-engraving-hq,
   ca-central-1) is the source of truth; schema and migrations are in
   `supabase/` in this repo, so the database can be rebuilt and the
   backup JSON re-imported with a script written for the occasion.
   Do not run imports against live data without a fresh backup first.
