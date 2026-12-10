# Supabase load note — Rosse Engraving HQ

Ready to load. Run these two files in the Supabase SQL editor, **in this order**:

1. `supabase/schema.sql` — creates the tables, the role checks, and the sales price guard.
2. `supabase/seed.sql` — loads the real orders, payments, steps, and stock.

## What is in the seed (refreshed Dec 9, 2026, evening)

| Table | Rows |
|---|---|
| orders | 24 |
| payments | 16 |
| steps (production checklist lines) | 4 |
| stock_items | 2 (20oz tumbler: Black 24, Purple 7) |
| members | 0 — see below |

Verified against the live HQ tracker on Dec 9 evening. The two Dec 9 changes are in:

- **Order 14 — Fish & Game (Calvin Ell), 25 black tumblers, $726.75:** status `picked_up`, paid in full — $363.38 e-Transfer deposit + $363.37 cheque balance (Dec 9). The $363.40 Square cash entry was NOT added (Landon confirmed the deposit was e-Transfer only).
- **Order 26 — Customer T dog tag, $15.00:** status `picked_up`, $15.00 paid cash (Dec 9). Price is the new flat $15 (was $16).
- **Order 23 — Customer N, 4 purple tumblers, $155.00:** still `awaiting_payment`, $0 paid. The 4 purple cups were being engraved the night of Dec 9 — no payment or pickup has been recorded yet.
- **Stock:** 24 black + 7 purple 20oz tumblers (after Brenda's 4 purple cups).

## After the seed runs — Landon must be added as owner

Nobody can see anything until they have a row in `members` — including Landon. In the SQL editor (it runs as postgres and bypasses the row checks), run:

```sql
INSERT INTO public.members (email, name, role)
VALUES ('rosseengraving@gmail.com', 'Landon', 'owner');
```

Then add Charlene and Wade the same way, as `sales`, once Landon gives their email addresses — or add them from the app once signed in as owner.

## Also enable before anyone signs in

- **Authentication → Providers → Email** must be ON (password or magic link). The app signs in by email only.

## Two things to tidy in the HQ tracker afterwards

The seed is ahead of the HQ tracker on the two Dec 9 changes above — HQ still shows order 14 as `done` with a $363.37 balance, and order 26 as a `quote` at $16. Update HQ (record the payments and move both to `picked_up`, and set order 26's total to $15) so the tracker and the app agree.

## Known data quirks carried over as-is (not fixed in the seed)

- Order 18 (Brenda dog tags): total $26.00 but $30.00 paid cash — $4 over. That is what the tracker says; it was mirrored, not "fixed".
- Order 5 (Town, $1,211.25): the payment row says e-Transfer but the notes say paid by cheque. Contradiction is in the tracker itself.
- Orders 17 (PVL) and 22 (Carolyn) have stale notes in the tracker (PATIKIL plates, LOYORTY order) — the seed mirrors the tracker.
