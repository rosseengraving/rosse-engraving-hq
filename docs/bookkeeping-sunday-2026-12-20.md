# Bookkeeping — Sunday Dec 20, 2026 batch (dev only)

Landon, Dec 16: add bookkeeping to the app for owner, and keep auto-adding from email. Nothing ships or imports before Sunday; money drafts need his approval.

## Design
- More → Money, owner only. Sales and co-owner have no menu, route, fetch, Help topic, or RLS policy. Owner preview of Sales/Co-owner hides Money and clears loaded entries.
- One `bookkeeping_entries` ledger: income / expense / refund; draft / posted / rejected; date, customer/vendor, description, category, sheet payment method, CAD amount (nullable only for quote drafts), receipt/invoice #, notes, source/source_ref, optional order/payment links.
- Month + all-time income, expenses after refunds, net, categories, search/type filter, add/edit/delete, CSV. Full backup includes bookkeeping only for owner (only owner can load it).
- Sheet labels preserved: Bank Transfer (e-Transfer), Credit Card (Card), Check (Cheque), Cash, Debit Card, PayPal, Other.
- Order payments are linkable, not auto-posted: app order payments and sheet income can describe the same money, so auto-posting both would double-count. Sunday import is the historical ledger; new order payments can be approved/linked as drafts in a later step if Landon wants.

## Sheet reconciliation (read Dec 16, 2026)
- Income: 56 entries, $11,060.74. Expenses: 87, $9,440.11. Refunds: 9, $269.11.
- Monthly Summary expenses $9,171.00 = expenses − refunds; net $1,889.74. App uses the same rule.
- Issues preserved/flagged, not silently fixed: Brenda Liggett $155 method blank (Interac email proves Bank Transfer, Landon approves fix); four Amazon expenses blank description (Dec 4 $22.19, Dec 14 $119.69, Dec 15 $69.81/$58.84); `Software & Subscriptions` used 5 times though Lists has `Software & Design Tools` — both kept as categories so totals reconcile.
- Monarch $323 is not in the sheet yet. Calvin Ell $363.35 Square payment Dec 9 appears to be half of the $726.75 already logged Nov 29 — duplicate/partial flag, do not auto-post.

## Email auto-add pipeline
Recommended: existing Google Apps Script (Gmail access already there) scans every 15 minutes → secret-guarded Supabase Edge Function `bookkeeping-email-ingest` → draft entries only → Landon approves/edits/rejects in Money.
- Website quote emails (`orders@rosseengraving.ca`, RE ref): draft income, amount blank if no price, exactly preserving old auto-log fields; approval/pricing before it counts.
- Interac received, Square paid: draft income. Amazon/Cloudflare/Etsy order/invoice/payment: draft expense. Refund issued/processed: draft refund.
- Dedupe: Gmail message ID in `source_ref` (unique), receipt/invoice # check, plus amount+party+near-date duplicate warning before approval. Interac + Square for same invoice must collapse to one draft (Monarch case).
- Ignored: shipping, delivery, return-request/drop-off, promos, sign-in, self-transfers.
- Secrets: ingest secret in Apps Script Properties + Supabase function secret; service role never leaves Supabase. Rotate secret if exposed.
- Alternatives rejected: Gmail connector cron in Knox (not always-on product path), direct Apps Script→Postgres service key (too much power in script), silent posting (violates money approval rule).

### Dry-run, business Gmail Dec 1–15 (read-only)
Would draft: Monarch/Steve income $323 Bank Transfer Dec 14 (Interac+Square = one); Etsy expense $27 Website & Listing Fees Dec 5; VEGOND refund $8.66 Dec 14.
Suppressed as already in sheet/duplicates: Brenda $155, Calvin $363.35, Amazon board/light-box orders, PATIKIL $39.39 and magnetic-tag $35.69 refunds. Ignored: $600 self-transfer, shipping/return notices. No website quote emails in that window.

## Sunday ship steps
1. Re-run import dry-run; confirm counts/totals and Landon approval for Brenda method + blank descriptions.
2. Apply `20261220_bookkeeping_owner.sql`; verify RLS as owner/co-owner/sales fixtures.
3. Import sheet entries posted with deterministic source refs; reconcile in app to $11,060.74 / $9,440.11 / $269.11 / net $1,889.74.
4. Deploy Edge Function, set ingest secret, paste Apps Script, set properties + 15-min trigger; send one test draft, approve/reject it, clean up.
5. Merge dev→main, push, verify live owner Money + Sales/co-owner preview hidden, cleanup fixtures.

## Sheet import script — `scripts/import-bookkeeping.mjs` (dry-run only so far)
- Default is a read-only dry run: fetches Income/Expenses/Refunds + Lists + Monthly Summary via `hatch_gws_cli`, prints counts/totals/category breakdown/issues, writes nothing. `--json` prints the full report, `--out PATH` saves it. Dry run Dec 16: 56/$11,060.74, 87/$9,440.11, 9/$269.11, net $1,889.74, exit 0; only warnings are the known Brenda blank method, 4 blank Amazon descriptions (Expenses rows 84/88/89/90), and 5× `Software & Subscriptions` not in Lists (rows 28/29/42/63/83).
- Cross-checks built in: each tab's TOTAL formula row far below the data (Income row 403, Expenses/Refunds row 404) is detected, excluded, and must equal the computed sum; Monthly Summary per-month + Year Total must match (expenses net of refunds); counts/totals must match the Dec 16 snapshot above or exit 2. Header-row changes, unparseable/negative amounts, and payment methods the migration's check constraint rejects (e.g. `Venmo`, which Lists offers but the constraint does not) are errors that block apply. $0 rows (gift tumbler, $0 Cloudflare invoices) import as $0 so counts/history reconcile.
- Apply (Sunday, after migration + Landon approval) needs both gates: `BOOKKEEPING_IMPORT_APPLY=1 node scripts/import-bookkeeping.mjs --apply`. Totals differing from the snapshot refuse apply unless `--allow-changed` (or re-baseline with `--expected-*-count/total`). Service creds come from env `SUPABASE_URL`/`SUPABASE_SERVICE_KEY` or `~/.config/rosse-engraving-pwa/supabase.env` (`SUPABASE_URL`/`SUPABASE_SERVICE_ROLE_KEY`); values are never printed.
- Payload matches `20261220_bookkeeping_owner.sql` exactly: `kind`, `status='posted'`, `entry_date`, `party`, `description`, `category`, `payment_method`, `amount_cad`, `receipt_no`, `notes` (Income col H only; Expenses col H is a scratch cell, ignored), `source='sheet'`, `source_ref='sheet:<tab>:row:<n>'`, `updated_at`. Blank text goes as `''` (NOT NULL columns); `order_id`/`payment_id` stay null. Upsert on `source_ref` in batches of 100, then a readback reconciles DB counts/totals/status vs the sheet and lists orphan sheet-sourced rows (never auto-deleted).
- Caveats: inserting/deleting sheet rows above data re-keys `source_ref`s below — fix sheet issues in place, don't insert rows, between dry run and apply; a mid-apply failure can leave a partial import, but re-running is idempotent (upsert). Rollback if needed is Landon's call: delete `where source='sheet'` rows.

## Also in Sunday batch: new-customer contact info on orders (Dec 18)
- Landon: "on the app for new orders make it so we can add contact info to new customers" — then Sunday batch, dev only.
- Add-order form: tick "New customer — save their contact info" for person/phone/email/town (customer name or business is the contact). Saving creates the Contacts row (status customer, blue already-contacted, assigned to the Sales person who took the order; owner/co-owner orders leave it unassigned) and links the order via `orders.contact_id`. Duplicate warning matches Contacts (business+town, phone, email, person+business), Save anyway on second tap. Unticked = old flow unchanged. Converting a contact to an order, duplicating, or "New order for…" carries the link. Order detail shows linked contact info; customer history matches by contact first, then name. Preview (View as) creates contact+order in the sandbox only.
- Sunday ship: apply `20261220_order_contact_link.sql` BEFORE merging dev→main (new code sends `contact_id` on insert). Then stress owner + Sales: new-customer order creates assigned contact + linked order, duplicate warning, existing convert links, preview saves nothing; clean fixtures, verify counts.
