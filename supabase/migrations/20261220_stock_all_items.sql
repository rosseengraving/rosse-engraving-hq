-- All stock items (Landon, Dec 15, 2026: "Add all the stock items to
-- the stock part as well"). Prepared Dec 15, held for the Sunday
-- Dec 20, 2026 app update: seeding these rows makes them visible in
-- the live Stock screen immediately, so apply with that deploy.
--
-- Quantities sourced, not invented:
--   Stock Google Sheet "Materials Inventory" tab (read Dec 15, 2026):
--     Business Card Blanks 100, Slate Coasters 29, Cups/Tumblers 30
--     (already in app as Black 24 + Purple 6), Key Chain Blanks 19,
--     Pen Blanks 8, Coaster holder 3.
--   Pricing workbook Stock tab (stale, Oct-Nov 2026 — recount):
--     Pet tag blank 48, Wood slice blank 30, Journal blank (A5) 6,
--     Tumbler gift box 0 (72 on the way when written).
--   Unknown quantity, seeded 0 until Landon counts:
--     Black house keychain tags / chain kits (100 tags + 50 kits
--     ordered Dec 4, out for delivery Dec 14, arrival unconfirmed),
--     Hip flasks (bought Sept 2026, count unknown).
--   Metal card 0.2mm/0.4mm split is unknown, so one combined row.
--
-- Idempotent: skips any item+colour already present. Existing tumbler
-- rows are untouched. No schema/RLS/GRANT change: stock_items is
-- already shared-read, owner/co-owner write.

insert into public.stock_items (item, colour, on_hand)
select v.item, v.colour, v.on_hand
from (values
  ('Metal business card blanks', 'Dark blue', 100),
  ('Slate coasters', '', 29),
  ('Keychain blanks', '', 19),
  ('Black house keychain tags', 'Black', 0),
  ('Black keychain chain kits', 'Black', 0),
  ('Pet tag blanks', '', 48),
  ('Pen blanks', 'Black/gold', 8),
  ('Coaster holders', '', 3),
  ('Wood slice blanks', '', 30),
  ('Journal blanks (A5)', '', 6),
  ('Tumbler gift boxes', 'Black', 0),
  ('Hip flasks', '', 0)
) as v(item, colour, on_hand)
where not exists (
  select 1 from public.stock_items s
  where s.item = v.item and coalesce(s.colour, '') = v.colour
);
