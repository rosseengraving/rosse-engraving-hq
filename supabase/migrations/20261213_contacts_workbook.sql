-- Contacts workbook fields (Dec 13, 2026).
-- Master source is Landon's Bow_Island_Contact_List.xlsx (634 businesses,
-- 5 towns) with his colour coding preserved as `priority`:
--   should_contact (green) / could_contact (yellow) /
--   do_not_contact (red) / already_contacted (blue, follow up only).
-- Town is a plain text field so a Calgary list can be added later
-- without a schema change.

alter table public.contacts add column if not exists town text;
alter table public.contacts add column if not exists category text;
alter table public.contacts add column if not exists contact_method text;
alter table public.contacts add column if not exists priority text
  check (priority is null or priority in
    ('should_contact','could_contact','do_not_contact','already_contacted'));
