-- ============================================================================
-- Rosse Engraving HQ — Supabase schema
-- Run this FIRST in the Supabase SQL editor, then seed.sql.
--
-- ROLE MODEL
-- --------
-- Sign-in is by USERNAME and password — no email needed. A username maps
-- to an internal sign-in address behind the scenes (username lowercased +
-- @rosse-hq.local). That address is never a real email and no email is
-- ever sent. A person's role lives in the `members` table, linked to
-- their sign-in account by `auth_id` (the Supabase auth user id), with
-- the email address kept as a fallback match:
--
--   owner    — Landon. Full access to everything, including members.
--   co_owner — Near-full: everything on orders / payments / steps /
--              stock_items including delete, but NO changes to members.
--   sales    — Charlene and Wade. PER-USER ONLY: a sales user sees
--              ONLY the orders they created, the payments and steps
--              belonging to those orders, and their OWN member row.
--              They can ADD orders / payments / steps, and update an
--              order's status and notes only. NO deletes anywhere, NO
--              price changes, NO member or stock management. A sales
--              order is created with NO price (Landon prices it later)
--              and always as a quote; a sales step is never pre-marked
--              done. They never see another sales user's orders, and
--              they never see the full team list.
--
-- PER-USER ISOLATION (Dec 10, 2026 — Landon's rule)
-- ------------------
-- The ONLY thing shared with everyone is stock: every signed-in user
-- can read stock_items (shared inventory for the turnaround check),
-- but only owner/co-owner can change it. Everything else is per-user:
--   orders    — `created_by` (auth user id) marks who created it.
--               Sales see only rows where created_by = auth.uid().
--   payments  — visible to Sales only when the parent order is theirs
--               (EXISTS check on the parent order's created_by).
--   steps     — same as payments, via the parent order.
--   members   — Sales see only their OWN row (auth_id = auth.uid()).
-- Owner and co-owner see everything on all four tables.
-- `current_role()` is SECURITY DEFINER, so the role lookup reads
-- `members` as the function owner and is NOT blocked by the RLS on
-- `members` — a sales user who can only SELECT their own member row
-- still gets their role resolved correctly.
--
-- Anonymous (not signed in) users get NOTHING: every policy below is
-- scoped `TO authenticated`, and Row Level Security is enabled on all
-- tables, so there is no policy at all that an anonymous user can use.
--
-- How the role is checked: `public.current_role()` reads the signed-in
-- user's id from the JWT (auth.uid()) and looks up their role in
-- `members` by `auth_id`, falling back to matching their email. It is
-- SECURITY DEFINER so the lookup itself is not blocked by RLS on `members`.
--
-- BOOTSTRAP PROBLEM: until a person has a row in `members`, they have no
-- role and therefore no access — including Landon. After running this
-- file and seed.sql, Landon must insert his own owner row from the SQL
-- editor (which runs as postgres and bypasses RLS), using the exact email
-- he will sign in with, plus his username and auth user id:
--
--   INSERT INTO public.members (email, username, auth_id, name, role)
--   VALUES ('rosseengraving@gmail.com', 'Rengrave', '<auth user id>', 'Landon', 'owner');
--
-- The auth user itself is created in Supabase Auth (Admin API or dashboard)
-- with the internal address <username-lowercased>@rosse-hq.local and the
-- password Landon chose. Then add Charlene and Wade as 'sales' the same way
-- (or from the app, once signed in as owner). A person whose username is not
-- in `members` can sign in but will see an empty app.
--
-- SALES PRICE GUARD: a sales user may update an order's status and notes
-- only. That is enforced twice — by the RLS policy (UPDATE allowed) and
-- by the BEFORE UPDATE trigger `trg_orders_sales_guard`, which raises an
-- exception if a sales user tries to change ANY other column, including
-- total_cad. The trigger also stamps updated_at on every order update.
-- At creation, a sales order must have total_cad NULL and status 'quote'
-- (enforced by the INSERT policy below — Charlene never quotes prices,
-- Landon prices every order). A sales step must not be pre-marked done.
-- ============================================================================

-- Extensions ----------------------------------------------------------------
create extension if not exists pgcrypto;  -- gen_random_uuid()

-- Tables --------------------------------------------------------------------
create table if not exists public.members (
  id         uuid primary key default gen_random_uuid(),
  email      text not null unique,
  username   text unique,
  auth_id    uuid unique,
  name       text,
  role       text not null check (role in ('owner', 'co_owner', 'sales')),
  created_at timestamptz not null default now()
);

create table if not exists public.orders (
  id               bigint generated by default as identity primary key,
  created_by       uuid default auth.uid(),
  customer_name    text,
  item_description text,
  quantity         int check (quantity >= 0),
  total_cad        numeric(10,2) check (total_cad >= 0),
  status           text check (status in ('quote','awaiting_payment','paid_ready','in_production','done','picked_up','cancelled')),
  due_date         date,
  notes            text not null default '',
  created_at       timestamptz,
  updated_at       timestamptz
);

create table if not exists public.payments (
  id         bigint generated by default as identity primary key,
  order_id   bigint not null references public.orders(id) on delete cascade,
  amount_cad numeric(10,2) check (amount_cad >= 0),
  method     text,
  note       text not null default '',
  paid_at    timestamptz
);

create table if not exists public.steps (
  id         bigint generated by default as identity primary key,
  order_id   bigint not null references public.orders(id) on delete cascade,
  label      text,
  done       boolean not null default false,
  sort_order int,
  created_at timestamptz default now()
);

create table if not exists public.stock_items (
  id         bigint generated by default as identity primary key,
  item       text,
  colour     text,
  on_hand    int check (on_hand >= 0),
  updated_at timestamptz
);

-- Helper: role of the currently signed-in user ------------------------------
-- Defined AFTER the tables: a SQL-language function is validated against
-- the tables it references when it is created, so members must exist first.
create or replace function public.current_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select role from public.members
  where auth_id = auth.uid()
     or lower(email) = lower(auth.email())
  limit 1;
$$;

-- Sales price guard + updated_at stamp --------------------------------------
-- A sales user may change ONLY status, notes (and updated_at, which this
-- trigger sets itself). Any other column change by a sales user raises.
-- That includes created_by: a sales user can never reassign an order to
-- someone else (or to themselves) by updating it.
create or replace function public.orders_sales_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.current_role() = 'sales' then
    -- Only status and notes may differ; anything else is a price/data change.
    if old.customer_name  is distinct from new.customer_name
      or old.item_description is distinct from new.item_description
      or old.quantity      is distinct from new.quantity
      or old.total_cad     is distinct from new.total_cad
      or old.due_date      is distinct from new.due_date
      or old.created_at    is distinct from new.created_at
      or old.created_by    is distinct from new.created_by
    then
      raise exception 'Sales users may only change an order''s status and notes (price changes are not allowed).';
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_orders_sales_guard on public.orders;
create trigger trg_orders_sales_guard
  before update on public.orders
  for each row execute function public.orders_sales_guard();

-- Stock updated_at stamp -----------------------------------------------------
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_stock_items_touch on public.stock_items;
create trigger trg_stock_items_touch
  before update on public.stock_items
  for each row execute function public.touch_updated_at();

-- Row Level Security ---------------------------------------------------------
alter table public.members    enable row level security;
alter table public.orders     enable row level security;
alter table public.payments   enable row level security;
alter table public.steps      enable row level security;
alter table public.stock_items enable row level security;

-- No policies are created for the anon role: anonymous users have no access.

-- OWNER: full access to every table -----------------------------------------
create policy members_owner_all    on public.members     to authenticated using (public.current_role() = 'owner') with check (public.current_role() = 'owner');
create policy orders_owner_all     on public.orders      to authenticated using (public.current_role() = 'owner') with check (public.current_role() = 'owner');
create policy payments_owner_all   on public.payments    to authenticated using (public.current_role() = 'owner') with check (public.current_role() = 'owner');
create policy steps_owner_all      on public.steps       to authenticated using (public.current_role() = 'owner') with check (public.current_role() = 'owner');
create policy stock_owner_all      on public.stock_items to authenticated using (public.current_role() = 'owner') with check (public.current_role() = 'owner');

-- CO-OWNER: full on orders/payments/steps/stock (incl. delete); members read-only
create policy orders_co_owner_all   on public.orders      for all to authenticated using (public.current_role() = 'co_owner') with check (public.current_role() = 'co_owner');
create policy payments_co_owner_all on public.payments    for all to authenticated using (public.current_role() = 'co_owner') with check (public.current_role() = 'co_owner');
create policy steps_co_owner_all    on public.steps       for all to authenticated using (public.current_role() = 'co_owner') with check (public.current_role() = 'co_owner');
create policy stock_co_owner_all    on public.stock_items for all to authenticated using (public.current_role() = 'co_owner') with check (public.current_role() = 'co_owner');
create policy members_co_owner_read on public.members     for select to authenticated using (public.current_role() = 'co_owner');

-- SALES: per-user only (see PER-USER ISOLATION above). A sales user
-- sees ONLY their own orders (created_by = auth.uid()), the payments
-- and steps belonging to those orders (EXISTS on the parent order),
-- and their own member row (auth_id = auth.uid()). Stock is the one
-- shared read. No deletes, no member or stock writes. Insert checks:
-- a sales order is created as a quote with no price (total_cad must be
-- NULL) and attributed to themselves (created_by must be auth.uid(),
-- so a user cannot create an order in someone else's name — the column
-- DEFAULT auth.uid() fills it in when the app does not send it); a
-- sales step is never pre-marked done, and a sales payment/step can
-- only be added to one of their own orders. Order updates are
-- status + notes only — enforced by trg_orders_sales_guard.
create policy members_sales_read  on public.members     for select to authenticated using (public.current_role() = 'sales' and auth_id = auth.uid());
create policy orders_sales_read   on public.orders      for select to authenticated using (public.current_role() = 'sales' and created_by = auth.uid());
create policy orders_sales_insert on public.orders      for insert to authenticated with check (public.current_role() = 'sales' and status = 'quote' and total_cad is null and created_by = auth.uid());
create policy orders_sales_update on public.orders      for update to authenticated using (public.current_role() = 'sales' and created_by = auth.uid()) with check (public.current_role() = 'sales' and created_by = auth.uid());
create policy payments_sales_read   on public.payments  for select to authenticated using (public.current_role() = 'sales' and exists (select 1 from public.orders o where o.id = payments.order_id and o.created_by = auth.uid()));
create policy payments_sales_insert on public.payments  for insert to authenticated with check (public.current_role() = 'sales' and exists (select 1 from public.orders o where o.id = payments.order_id and o.created_by = auth.uid()));
create policy steps_sales_read      on public.steps     for select to authenticated using (public.current_role() = 'sales' and exists (select 1 from public.orders o where o.id = steps.order_id and o.created_by = auth.uid()));
create policy steps_sales_insert    on public.steps     for insert to authenticated with check (public.current_role() = 'sales' and done is not true and exists (select 1 from public.orders o where o.id = steps.order_id and o.created_by = auth.uid()));
create policy stock_sales_read      on public.stock_items for select to authenticated using (public.current_role() = 'sales');
