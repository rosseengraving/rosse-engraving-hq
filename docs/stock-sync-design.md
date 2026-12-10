# Stock sync design — HQ PWA (Supabase) ↔ "Estimate Sheet & Stock" (Google Drive)

Status: **design + implementation ready for review. Nothing is live.**
Nothing in this design has been deployed, nothing has been committed,
the Drive sheet has not been modified, and the live Supabase
`stock_items` table has not been written to. All work is on the `dev`
branch, uncommitted, for review.

## 1. What was actually read

### 1.1 The sheet (read 2026-12-10, read-only)

File: **"Estimate Sheet & Stock"**, Drive file ID `1iF-u7YBu_hblzNhXkXcbBwGNXb7TlB-6`
(last modified **2026-09-22** — the file is ~2½ months stale vs the app).

It is an **.xlsx, NOT a native Google Sheet**
(`application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`).
That one fact drives most of this design. Proof: the Sheets API
refused it outright — `400: "This operation is not supported for this
document. The document must not be an Office file. Please use the Drive
API to access this file."` The contents below were read by downloading
a copy and parsing it locally (read-only; the Drive file was untouched).

Tabs: `Price Sheet`, `Assumptions`, `In Stock Items`, `Custom Order`,
`Materials Inventory`. Only `Materials Inventory` is in scope. (The
other two one-row tabs are Google Forms response headers, empty.)

**Materials Inventory — full contents** (columns B–L; column A is an
empty margin. Rows 1–2 are title/instructions, row 3 blank, row 4
headers, rows 5–10 data, rows 11–17 blank template rows, row 19 an
example, row 20 the total):

| Row | Material / Item | Category | Unit | Current Stock | Reorder Point | Reorder Qty | Cost per Unit ($) | Total Value ($) | Supplier / Order Link | Last Restocked | Status |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 5 | Business Card Blanks | Business Cards | card | 100 | 50 | 200 | $0.2204 *formula* | $22.04 *formula* | Bulk Order Here → Amazon.ca | — | OK *formula* |
| 6 | Slate Coasters | Slate Coasters | coaster | 29 | 10 | 50 | $1.3611 *formula* | $39.47 *formula* | Bulk Order Here → Amazon.ca | — | OK *formula* |
| 7 | Cups / Tumblers | Cups / Tumblers | tumbler | **30** | 5 | 24 | $6.9167 *formula* | $207.50 *formula* | Bulk Order Here → Amazon.ca | 2026-09-08 | OK *formula* |
| 8 | Key Chain Blanks | Key Chains | keychain blank | **19** | 20 | 60 | $1.26 *formula* | $23.94 *formula* | — | 2026-09-18 | **REORDER** *formula* |
| 9 | Pen Blanks | Pens | pen | 8 | 5 | 50 | $1.3987 *formula* | $11.19 *formula* | Bulk Order Here → Amazon.ca | — | OK *formula* |
| 10 | Coaster holder | Coaster Holder | — | 3 | 3 | 12 | $0.00 | $0.00 *formula* | — | — | **REORDER** *formula* |
| 11–17 | *(blank template rows — formulas pre-filled in H, I, L)* | | | | | | $0.00 | *formula* | | | *formula* |
| 19 | Example: "Acrylic Sheets 12x12" | Custom / Other | sheet | 24 | 10 | 30 | (leave 0, no Price Sheet link) | — | ABC Supply Co link | 08/01/2026 | |
| 20 | **TOTAL INVENTORY VALUE** | | | | | | | **$304.14** *formula* | | | |

Formula details (why the sync must never write H, I, or L):
- **Cost per Unit (H)** is a formula pulling from the Price Sheet
  (e.g. H5 = `'Price Sheet'!C9/'Price Sheet'!C10`). The sheet's own
  instruction row says: *"Cost per Unit pulls live from the Price
  Sheet — do not hardcode it."*
- **Total Value (I)** is `=E*H`. **Status (L)** is
  `=IF(E<=F,"REORDER","OK")`. Both recalculate themselves.
- **Supplier (J)** "Bulk Order Here" cells are hyperlinks to Amazon.ca
  product pages (same ASIN for rows 5–7; a different one for row 9).
  The sync never touches column J, so the links survive.
- **Last Restocked (K)** is a plain date, filled only for tumblers
  (2026-09-08) and keychains (2026-09-18). Everything else is blank.

### 1.2 The app (read 2026-12-10)

Supabase table `stock_items` (`supabase/schema.sql`): columns `id`,
`item`, `colour`, `on_hand` (≥ 0), `updated_at` (stamped by trigger
on every update). Seed (`supabase/seed.sql`):

| id | item | colour | on_hand | updated_at |
|---|---|---|---|---|
| 1 | 20oz tumbler | Black | 24 | 2026-12-09T19:00:00Z |
| 2 | 20oz tumbler | Purple | 7 | 2026-12-09T19:00:00Z |

Verified live (read-only): the project answers at the URL in the
repo's `.env`, the table exists, and an anonymous REST read is refused
with `401 permission denied` — RLS works as designed, anon gets
nothing. (That refusal is itself the proof the sync cannot use the
anon key; see §4.)

How the app uses stock today (`src/screens/Stock.jsx`,
`src/screens/Turnaround.jsx`, `src/lib/data.js`):
- **Stock screen**: one card per `stock_items` row showing item,
  colour, on-hand count, with +/− steppers and a "Set count…" box
  (owner/co-owner only; Sales is read-only). An "Add stock item" form
  takes item + colour + on-hand.
- **Turnaround ("Can we do it?")**: a dropdown of every stock row
  (`item — colour (n on hand)`), a quantity, simple/detailed
  (2/7 min per unit), and a YES/NO verdict from on-hand cover plus
  engraving minutes ahead. It works for any blank, not just tumblers.
- `setStockCount()` writes `on_hand` and stamps `updated_at`; the DB
  trigger stamps `updated_at` on any update too.

**Live discrepancy to settle before the first sync:** the sheet says
**30 tumblers** (as of 2026-09-22); the app says **24 black + 7
purple = 31** (as of 2026-12-09). The app is newer, so the sheet
should become 31 — but that is Landon's call, not the sync's. The
first-run procedure (§6) settles it by hand first.

**Privacy note (Dec 10):** per-user isolation now applies to orders,
payments, steps and members — but stock is explicitly the ONE thing
shared with everyone (read for all, write owner/co-owner only). The
sync only reads/writes `stock_items`, so it is consistent with that
rule. It never touches orders, payments, steps, or members.

## 2. Chosen approach

### 2.1 Step zero (one-time): convert the .xlsx to a native Google Sheet

The Sheets API cannot read or write an .xlsx at all (proven above).
So before any sync can run, the file must become a native Google
Sheet. The conversion is a Drive API `files.copy` with
`mimeType: application/vnd.google-apps.spreadsheet` — it creates a NEW
file and leaves the original .xlsx untouched, so nothing is lost if
the conversion looks wrong. Then:

1. Open the converted copy and check it: all 5 tabs, the formulas in
   H/I/L, the hyperlinks in J, the TOTAL in row 20, and the numbers in
   §1.1. Google's converter normally carries formulas across, but
   this must be eyeballed once.
2. If it checks out, Landon renames the old .xlsx to
   `ARCHIVE — Estimate Sheet & Stock (.xlsx)` and uses the converted
   Sheet from then on. The converted Sheet gets a NEW file ID; the sync
   takes the ID from an environment variable, so no code changes.
3. If the conversion mangles anything, stop — the .xlsx route (§2.3,
   option B) is the fallback, and the sync stays off.

This is the only step that changes how Landon works, and it is a
one-time file swap, not a new habit: he keeps opening the same sheet
and editing the same cells.

### 2.2 The sync: scheduled GitHub Actions job, every 15 minutes

A zero-dependency Node script (`scripts/stock-sync/sync.mjs`) runs on
GitHub Actions on a cron (`7,22,37,52 * * * *` — every 15 min, off
the top of the hour when GitHub's scheduler is most congested).
Each run: read the Sheet range `Materials Inventory!B4:L17`, read
Supabase `stock_items`, compare both against the `stock_sync_state`
baseline table, apply one-sided changes per the conflict rule (§5),
log every decision as a JSON line in the Actions run log, save the new
baseline. Latency is ≤ ~15 minutes plus runner delay.

Why this, over the alternatives (comparison table in §2.3):

- **$0.** The repo is public, so Actions minutes are free. Supabase
  Free covers the API calls (unlimited API requests) and the tiny
  state table. Google Sheets/Drive APIs are free at this volume.
- **Nothing manual from Landon after setup.** No new app to open, no
  button to press, no export/import. He edits the sheet or the app
  exactly as he does today.
- **No server to run, no code in the app bundle.** The script lives
  in `scripts/stock-sync/`, outside `src/`, so it is never shipped to
  users' phones and cannot break the PWA. The PWA stays a static site.
- **Cell-level writes, no clobber risk.** The Sheets API updates only
  the cells the sync owns (E and K). Landon can have the sheet open
  while the sync runs; his other edits are untouched. (The .xlsx
  whole-file-rewrite alternative cannot say this.)
- **Secrets stay in GitHub Actions secrets.** The service-account JSON
  and the Supabase service key never enter the repo, the app, or any
  chat. The script reads them only from environment variables.
- **A missed run is harmless.** Runs can be delayed or occasionally
  dropped by GitHub; the next run compares against the same baseline
  and applies whatever is still pending. There is no "live" state to
  lose.
- **Side benefit:** the job hits Supabase every 15 minutes, which
  keeps the Free-plan project from being paused after 7 days of
  inactivity.

### 2.3 Approaches considered and rejected

| Approach | Reliability | Cost | Latency | Credentials | Verdict |
|---|---|---|---|---|---|
| **A. Scheduled job (GitHub Actions) + native Sheet — CHOSEN** | High. Best-effort schedule; missed runs self-heal next run. | $0 | ≤ ~15 min | Service account (Sheets) + Supabase service key, both as Actions secrets | **Chosen.** Simplest thing that is actually reliable; nothing manual after setup. |
| B. Keep the .xlsx; job downloads it, edits with a library, re-uploads the whole file | Low. Full-file replace can clobber Landon's in-progress edits in the Drive web editor; round-tripping through openpyxl/ExcelJS drops cached formula values (H/I/L show stale/0 until recalc) and risks mangling formatting and the J hyperlinks. | $0 | ≤ ~15 min | Service account (Drive) + service key | **Rejected.** The clobber risk on Landon's live working file is unacceptable, and the formula-cache problem corrupts the numbers he reads. Fallback only if conversion fails. |
| C. Supabase webhook → Edge Function on stock change | Medium-high for app→sheet, but sheet→app still needs polling: Sheets has no outbound webhook, and Apps Script `onEdit` triggers fire only on human UI edits, never on API edits. So this becomes TWO mechanisms (webhook + poller) with two failure modes. Also needs Google creds as Edge Function secrets. Free tier allows it (500k invocations/mo), but it buys ~15 min of latency at the cost of double the moving parts. | $0 | Near-real-time app→sheet; polled sheet→app | Service account in Edge Function secrets + service key | **Rejected.** Complexity without a real payoff for a stock list that changes a few times a day. Revisit only if Landon ever needs sub-minute sync. |
| D. Apps Script `onEdit` trigger bound to the Sheet | One direction only (sheet→app); cannot do app→sheet. Cannot attach to an .xlsx at all. Storing a Supabase service key in Script Properties is workable but the one-direction limit kills it as the whole solution. | $0 | Near-real-time one way | Service key in Script Properties | **Rejected as the core sync.** Could be added later as a speed-up for sheet→app only — not needed now. |
| E. Sync inside the PWA (browser calls the Sheets API) | Impossible as designed: the browser would need the Google credential, and credentials must never ship in the app. | — | — | — | **Rejected.** Hard security no. |
| F. Manual export/import | Reliable if done carefully, but needs Landon every time — the opposite of what he asked for. | $0 | Whenever someone remembers | None | **Rejected.** Violates "nothing manual after setup". |

## 3. Field mapping

### 3.1 The granularity problem, settled

The app tracks tumblers **by colour** (Black 24, Purple 7). The sheet
tracks **one line**: "Cups / Tumblers" = 30. The mapping is:

- **Sheet tumbler total = sum of all app rows whose item is
  "20oz tumbler"**, whatever colours exist. A new colour added in the
  app (e.g. White) joins the sum automatically — the mapping is by
  item name, not by a fixed colour list.
- **App → sheet is the only automatic direction for tumblers.** The
  sync writes the sum into the sheet's Current Stock.
- **Sheet → app is NOT automatic for tumblers.** If Landon changes
  the sheet total, the sync cannot know which colour changed, so it
  never guesses. It logs an "ambiguous — needs colour split" conflict
  and leaves both sides alone until Landon fixes the count in the app
  (per colour) or sets the sheet total back to the app sum.
- Every other item maps 1:1 by name.

### 3.2 Column ↔ field table

Sheet = Materials Inventory tab, rows 5–17 (data). App = `stock_items`.

| Sheet col | Sheet field | App field | Direction | Notes |
|---|---|---|---|---|
| B | Material / Item | `item` | Both | Match key: name, case-insensitive, whitespace-collapsed. Tumblers aggregate (see §3.1). |
| C | Category | — (no app field) | Sheet only | Kept in the sheet; recorded in `mapping.json` notes only. Future app work could add a category column — not needed for sync. |
| D | Unit of Measure | — (no app field) | Sheet only | Same as Category. |
| E | Current Stock | `on_hand` | Both | The synced value. Tumblers: sum of colours (§3.1). |
| F | Reorder Point | — (no app field) | Sheet only | The app has no reorder concept yet. Sheet keeps owning it. A low-stock hint in the app is a future feature, not part of this sync. |
| G | Reorder Qty | — (no app field) | Sheet only | Same as Reorder Point. |
| H | Cost per Unit ($) | — (no app field) | **Never written** | FORMULA from the Price Sheet. The sync reads it for the log only. Never hardcode it (the sheet says so itself). |
| I | Total Value on Hand ($) | — | **Never written** | FORMULA `=E*H`. Recalculates when E changes. |
| J | Supplier / Order Link | — (no app field) | **Never written** | Contains Amazon hyperlinks. The sync never touches this column, so the links survive. |
| K | Last Restocked | — (no app field) | Sync writes, app has no equivalent | Written ONLY when the sync pushes an app→sheet change that INCREASES a count (a restock signal), stamped with today's date in America/Edmonton. Decreases (usage) do not touch it. Sheet→app changes leave it alone. |
| L | Status | — | **Never written** | FORMULA `=IF(E<=F,"REORDER","OK")`. Recalculates when E changes — so a sync-driven stock change correctly flips REORDER on its own. |
| — | — | `colour` | App only | The sheet has no colour column. Non-tumbler items created in the app from the sheet get `colour = NULL` (the DB column allows it). Display consequence: the Stock screen shows a blank where the colour goes, and Turnaround shows `Item —  (n on hand)`. A one-line UI tweak (hide the " — colour" when colour is empty) is queued for the polish program; the sync works either way. |
| — | — | `updated_at` | App only | Stamped by the DB trigger on every app write; the sync also sets it explicitly, matching `setStockCount()` in the app. Used only as a tie-breaker signal in logs, not as the conflict decider (the baseline is — see §5). |

**Write scope, hard limits (enforced in code, not just policy):**
- Sheet: only columns **E and K**, rows 5–17, Materials Inventory tab
  only. Never H/I/L, never row 20 (TOTAL), never any other tab.
- App: only `stock_items.on_hand` / `updated_at` (updates), `item` /
  `colour` / `on_hand` (inserts), `item` (renames). Never orders,
  payments, steps, members.
- New app items go into the **first blank template row (11–17)**,
  writing only B (name) and E (count). H/I/L already hold formulas in
  those rows and are left alone; F/G/J/K are left blank for Landon to
  fill (the sync never invents a reorder point, a supplier, or a cost).
  If rows 11–17 are all full, the sync logs "sheet full" and waits for
  Landon to add a row by hand.

### 3.3 What the app will show after the first sync

Once the sheet's six items exist in the app, the Stock screen lists
six cards (Business Card Blanks, Slate Coasters, 20oz tumbler Black,
20oz tumbler Purple, Key Chain Blanks, Pen Blanks, Coaster holder)
and Turnaround offers all of them as blanks. No app code changes are
needed for this — the screens already render whatever `stock_items`
holds. The only follow-up is the cosmetic colour tweak noted above.

## 4. Credentials & setup still needed

Nothing below exists yet. Each item names exactly what has to happen
and who does it. **No credential value goes in any file, commit, or
chat — ever.**

| # | What | Who / how |
|---|---|---|
| 1 | **Convert the .xlsx to a native Google Sheet** (Drive `files.copy` with `mimeType: application/vnd.google-apps.spreadsheet`), verify tabs/formulas/links/numbers against §1.1, then Landon renames the old .xlsx to `ARCHIVE — …` and uses the converted Sheet. | Parent agent (or Landon in Drive: File → Save as Google Sheets does the same conversion). Produces the NEW sheet ID. |
| 2 | **Google Cloud service account** with the Sheets API enabled; download its JSON key once. Share the converted Sheet with the service account's email as **Editor**. | Parent agent / Landon in Google Cloud Console. The JSON key goes straight into a GitHub Actions secret — never into the repo. |
| 3 | **Supabase service_role key** as a GitHub Actions secret (`SUPABASE_SERVICE_KEY`). The anon key CANNOT be used: the live 401 check (§1.2) proves anon gets nothing from `stock_items`. The service key already exists on Knox's machine per prior notes; it just needs to be placed in repo secrets by whoever holds it. | Parent agent (holds the key). |
| 4 | **GitHub Actions secrets** on `rosse-engraving-hq`: `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, `GOOGLE_SERVICE_ACCOUNT_JSON`, `GOOGLE_SHEET_ID` (the converted Sheet's ID from step 1). Supabase URL/anon key are already secrets for the deploy workflow; these four are separate. | Parent agent, repo Settings → Secrets. |
| 5 | **Apply the migration** `supabase/migrations/20261210_stock_sync_state.sql` once, in the Supabase SQL Editor. Creates the baseline table. RLS on, no policies on purpose — service_role only. | Parent agent, Supabase dashboard. |
| 6 | **Settle the tumbler discrepancy by hand** (sheet 30 vs app 31 — app is newer; set the sheet to 31), then run the sync once with `--init-baseline` (see §6). | Landon confirms the number; parent agent runs the command. |

What Landon himself has to do after setup: **nothing.** He keeps
editing the sheet or the app exactly as he does today. The only
ongoing human touch is resolving a conflict the sync flags (rare —
only when both sides changed the same item between runs) and adding a
blank row if the sheet ever fills up.

## 5. Conflict rule (exact)

The sync keeps a **baseline**: for each item, the last value both
sides agreed on, in `stock_sync_state` (`last_synced_on_hand`,
`last_synced_at`, plus the sheet row number and the app row id(s)).
Each run compares each side's current value against the baseline —
not against each other, and not against wall-clock timestamps alone,
because the sheet has no per-row change timestamp (its "Last
Restocked" is only set on restocks and is blank for most rows; the
file-level modified time covers all five tabs and is too coarse to
decide a single row).

For each item, per run:

| App vs baseline | Sheet vs baseline | Result |
|---|---|---|
| unchanged | unchanged | Nothing. |
| changed | unchanged | **App wins.** Write the app value to the sheet (E; plus K = today if the count went UP). Update the baseline. |
| unchanged | changed | **Sheet wins.** Write the sheet value to the app `on_hand`. Update the baseline. Exception: tumblers — see below. |
| changed, sheet changed, **both now equal** | | **Converged.** Nothing to write; update the baseline to that value. (This is how a human resolves a conflict: make one side match the other, and the next run converges on its own.) |
| changed to different values | | **CONFLICT. Nothing is written to either side.** Logged with both values and the baseline, re-reported every run, baseline untouched — so the conflict cannot be silently overwritten or forgotten. A human fixes one side; the next run converges. |
| — | — | **Tumbler aggregate, sheet-only change:** never applied to the app (colour split unknown). Logged as ambiguous; both sides left alone; baseline untouched. The sheet total is corrected by the next app→sheet write only if the app changes — otherwise it waits for a human. |

**New items:** a named sheet row with no baseline and no app match is
created in the app; an app row with no baseline and no sheet match is
appended to the first blank sheet row (11–17). If both sides already
have the same item but no baseline exists (e.g. it appeared while the
sync was off) and the values agree, the baseline is adopted silently;
if they disagree, that is a conflict (same rule as above).

**Renames:** the baseline records each item's sheet row number. If a
row's name changes and it is the ONLY row that changed name — and the
old name is gone from the sheet entirely — the sync renames the app
row to match and re-keys the baseline. If more than one row changed
name, or the old name is still present somewhere (rows were inserted
or moved), the sync applies NO renames, creates NO app rows for the
shifted names, and flags "sheet rows shifted — check by hand". This
stops a row insert in the middle of the tab from looking like a mass
rename.

**Deletes: never synced, ever.** If an app row disappears, its sheet
row stays and is flagged ("deleted in the app — kept in the sheet").
If a sheet row is blanked, its app row stays and is flagged. Nothing
is ever deleted or blanked by the sync on either side. Landon deletes
in both places by hand if a deletion was intentional.

**Failure atomicity:** if any write in a run throws, the baseline is
NOT saved, so the next run retries the exact same plan. There is no
half-synced state.

## 6. Step-by-step test plan (once credentials exist)

Do these in order. The first three need no live writes anywhere.

1. **Convert & verify (no sync yet).** Convert per §2.1. Open the
   converted Sheet; check every number in §1.1, the H/I/L formulas,
   the J hyperlinks, the row-20 total ($304.14), and that all 5 tabs
   survived. Rename the old .xlsx to `ARCHIVE — …`.
2. **Apply the migration** (§4 step 5). Confirm the table exists and
   is empty: `select * from public.stock_sync_state;`
3. **Set the secrets** (§4 step 4). Confirm the workflow file is on
   `main` (scheduled runs only fire from the default branch).
4. **Dry run.** Manually trigger the workflow (or run the script
   locally with the env vars) with `--dry-run`. Expect: a plan that
   shows the tumbler conflict (30 vs 31, no baseline yet) and NO
   writes anywhere. Check the run log.
5. **Settle the tumblers by hand.** Landon confirms 31 is right;
   set the sheet's Cups / Tumblers to 31 in the converted Sheet.
6. **Baseline.** Run once with `--init-baseline`. Expect: baseline
   rows for all six items (tumblers 31, cards 100, coasters 29,
   keychains 19, pens 8, holders 3), zero writes to either side.
   Verify in Supabase: `select * from public.stock_sync_state;`
7. **App → sheet.** In the app, tap Black tumbler −1 (24→23).
   Within ~15 min (or trigger the workflow manually): the sheet's
   Cups / Tumblers reads 30 (23+7), Last Restocked unchanged (a
   decrease is not a restock). The app still reads 23.
8. **Sheet → app.** In the sheet, set Slate Coasters 29→25. Next
   run: the app reads 25; the sheet still reads 25; Total Value
   recalculates on its own.
9. **Restock stamp.** In the app, set Pen Blanks 8→58 (a delivery).
   Next run: the sheet reads 58 AND Last Restocked is stamped with
   today's date.
10. **Conflict.** Change Key Chain Blanks on BOTH sides between runs
    (app 19→18, sheet 19→15). Next run: NEITHER side changes; the
    run log shows a conflict naming both values. Then set the sheet
    to 18 (matching the app). Next run: the conflict clears, baseline
    becomes 18, no writes needed.
11. **Tumbler ambiguity.** Set the sheet tumbler total to 28 (app
    still 31). Next run: the app is UNCHANGED; the log flags the
    ambiguous split. Set the sheet back to 31; next run is clean.
12. **New item, sheet → app.** Fill blank row 11 with a real new
    item (e.g. "Acrylic Sheets 12x12", 24). Next run: it appears as
    a card in the app's Stock screen; the sheet row is untouched
    apart from nothing (it was already filled in by hand).
13. **New item, app → sheet.** Add a stock item in the app (e.g.
    "Wine Tumbler", Black, 5). Next run: it appears in the first
    blank sheet row with name + count only; H/I/L formulas in that
    row are intact and Status computes.
14. **Rename.** Rename "Slate Coasters" to "Slate Coasters 4in" in
    the sheet. Next run: the app row is renamed, no duplicate.
15. **Delete is not synced.** Delete a test item in the app only.
    Next run: the sheet row is still there and the log flags it.
    Restore/delete by hand in both places.
16. **Let it run.** Leave the schedule on for a week; check the
    Actions logs for conflicts/notices. If a run ever fails, the log
    names the step; the baseline is not saved on failure, so the
    next run retries.

## 7. Files delivered (uncommitted, on `dev`)

| File | What it is |
|---|---|
| `docs/stock-sync-design.md` | This document. |
| `scripts/stock-sync/sync.mjs` | The sync. Zero deps, Node 20+. Pure `reconcile()` + Supabase REST + Sheets API via service-account JWT. Env vars only for credentials. |
| `scripts/stock-sync/mapping.json` | Tab/rows/columns, the tumbler aggregate, write scope. Edit this, not code, if a name changes. |
| `scripts/stock-sync/test.mjs` | 19 offline tests. Run: `node --test scripts/stock-sync/test.mjs`. |
| `scripts/stock-sync/fixtures/real-data-2026-12-10.json` | Local copies of the real sheet rows + app stock as read 2026-12-10. No credentials. |
| `scripts/stock-sync/README.md` | How to run it, flags, what it will/won't do. |
| `supabase/migrations/20261210_stock_sync_state.sql` | Baseline table migration (apply once, SQL editor). |
| `.github/workflows/stock-sync.yml` | Every-15-min schedule + manual trigger. Inert until merged to `main`. |

Nothing in `src/` was touched, so the app bundle is unchanged and
nothing can break the PWA. Pre-existing uncommitted changes in the
working tree (README, package files, Auth/People screens,
`docs/polish-program-findings.md`) are NOT part of this work and were
left alone.

## 8. What was tested, what was NOT tested

**Tested (offline, no credentials):** all 19 tests in `test.mjs`
pass — in-sync no-op; app→sheet and sheet→app one-sided changes;
tumbler sum + restock stamp; both-changed conflict (nothing written,
baseline unmoved); both-changed-to-same converges; sheet-only tumbler
change flagged ambiguous; the real 30-vs-31 first-look conflict; new
item both directions (sheet formulas untouched); single rename
propagates; double rename blocked and flagged; delete/blank never
synced; sheet-full flagged; the service-account JWT builds and
verifies as RS256; the Supabase REST call shape (stubbed fetch);
the Sheets `B4:L17` read mapping (stubbed fetch).

**Verified live (read-only):** the sheet is an .xlsx and the Sheets
API refuses it (400, quoted in §1.1); the Drive file downloads and
parses; the Supabase project answers and the `stock_items` table
exists; anonymous access is denied (401), proving the anon key cannot
run the sync.

**NOT tested — needs live credentials + the converted Sheet:**
everything that touches a real system: the service-account token
exchange; real Sheets reads/writes (including that `USER_ENTERED`
parses the Last Restocked date correctly and that writing E
recalculates I/L in the converted Sheet); real Supabase reads/writes
with the service key (including the `stock_sync_state` upsert and the
`on_conflict` handling); the GitHub Actions schedule firing; the
Drive `files.copy` conversion fidelity (formulas, hyperlinks, TOTAL).
That is exactly the test plan in §6 — run it in order once the six
setup items in §4 are done.

## 9. Judgement calls (where the docs did not give a firm answer)

1. **The sheet has no per-row change timestamp.** "Last Restocked"
   is not a change log (mostly blank, only set on restocks) and the
   file-level modified time covers all five tabs. So the conflict rule
   cannot be "newest timestamp wins" per row. The baseline-table
   design (§5) is the fix: it records the last agreed value, which
   makes "which side changed" decidable without any timestamp. The
   app's `updated_at` is therefore only a log signal, not the decider.
2. **Sheet-side tumbler edits are not auto-applied.** There is no
   documented "right" split of a total across colours. Guessing
   (e.g. all to Black, or proportional) would silently corrupt the
   per-colour counts the Turnaround screen depends on. Flagging is
   the safe call; Landon edits tumbler counts in the app.
3. **"Last Restocked" is stamped only on app→sheet increases.**
   The sheet never defines what counts as a restock. An increase is
   the only signal the sync can observe that plausibly means new
   stock arrived; a decrease is usage. If Landon restocks by editing
   the sheet, he stamps the date himself as today — the sync leaves
   K alone in that direction.
4. **New app items get `colour = NULL`.** The sheet has no colour
   concept for non-tumblers, and inventing one (e.g. copying the
   category into colour) would put wrong data in the app. NULL is
   honest; the cosmetic fallout is one small UI tweak (§3.2).
5. **New sheet items get no reorder point/qty/supplier from the
   sync.** Those are Landon's buying decisions; the sync leaves them
   blank rather than inventing numbers.
6. **Conflicts are never auto-resolved by timestamp.** "Newest wins"
   would silently discard the other side's edit — exactly the data
   loss Landon's "never silently delete / flag instead of forcing"
   rules are meant to prevent. A conflict waits for a human; the
   converge-on-agreement rule (§5) makes resolving it a one-cell
   edit.
7. **Baseline lives in Supabase, not in the repo.** Storing state as
   a committed JSON file would work, but the repo is public and the
   workflow would need write-back commits to `main` on every run
   (and scheduled workflows only run from `main` anyway). A tiny
   table next to the data it describes is the cleaner home, and the
   service key already has full access to it.
8. **15-minute schedule, not 5.** GitHub allows every 5 minutes,
   but the docs warn runs are delayed/dropped under load and the
   schedule auto-disables after 60 days without repo activity.
   Stock changes a few times a day at most; 15 minutes is plenty,
   and it halves the run count (and the log noise) vs 5.
9. **Conversion fidelity is assumed but must be verified by eye
   (§6 step 1).** Google's converter normally carries formulas and
   hyperlinks across, but the docs do not guarantee it for every
   formula form. The design does not proceed past conversion until
   a human has checked the numbers.
