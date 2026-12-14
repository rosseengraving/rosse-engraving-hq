-- Per-member colour (Dec 13, 2026).
-- Landon assigns each team member a colour (e.g. Wade = blue) so order
-- rows show whose order it is at a glance. Stored as a hex string from
-- the app's fixed palette; NULL means "no colour picked yet" and the
-- app falls back to a default colour per member.
-- No RLS/GRANT change needed: members policies already cover this
-- column (owner all, co-owner read, sales read own row only), and the
-- authenticated GRANTs are table-level.

alter table public.members
  add column if not exists color text
  check (color is null or color ~ '^#[0-9a-fA-F]{6}$');
