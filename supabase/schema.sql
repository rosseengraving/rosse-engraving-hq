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
-- total_cad and stock_item_id. The trigger also stamps updated_at on every order update.
-- At creation, a sales order must have total_cad NULL and status 'quote'
-- (enforced by the INSERT policy below — Charlene never quotes prices,
-- Landon prices every order). A sales step must not be pre-marked done.
--
-- STOCK RESERVATION (Dec 10, 2026): an order may link to a stock item
-- (orders.stock_item_id). While the order is open (status quote,
-- awaiting_payment, paid_ready, in_production or done) its quantity is
-- reserved from that item: Available = on_hand - reserved, computed by
-- the stock_availability view below. Marking the order picked_up takes
-- the cups out of on_hand (trigger trg_orders_stock_fulfilment) and
-- releases the reservation; cancelling releases it without touching
-- on_hand. The view runs as its owner so it counts ALL open orders,
-- even for a Sales user who only sees their own.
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
  -- Owner-assigned colour (hex, from the app palette) shown on the
  -- member's order rows. NULL = app default. See
  -- migrations/20261213_member_color.sql.
  color      text check (color is null or color ~ '^#[0-9a-fA-F]{6}$'),
  created_at timestamptz not null default now()
);

create table if not exists public.orders (
  id               bigint generated by default as identity primary key,
  created_by       uuid default auth.uid(),
  customer_name    text,
  item_description text,
  stock_item_id    bigint references public.stock_items(id) on delete set null,
  contact_id       bigint, -- FK added after contacts exists (below)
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

-- Access requests: people who asked to join the team. Created by an
-- anonymous visitor from the "Request access" form, reviewed by the
-- owner, and completed when the invited person sets up their own
-- username and password from the invite email. See
-- supabase/migrations/20261210_access_requests.sql and
-- docs/request-access-design.md for the full flow and security notes.
create table if not exists public.access_requests (
  id               uuid primary key default gen_random_uuid(),
  name             text not null check (length(name) >= 1 and length(name) <= 100),
  email            text not null check (email like '%@%.%' and length(email) <= 254),
  requested_role   text not null default 'sales' check (requested_role in ('sales', 'co_owner')),
  approved_role    text check (approved_role in ('owner', 'co_owner', 'sales')),
  status           text not null default 'pending' check (status in ('pending', 'approved', 'declined', 'completed')),
  requested_at     timestamptz not null default now(),
  decided_at       timestamptz,
  decided_by       uuid,
  invited_auth_id  uuid,
  invite_sent_at   timestamptz,
  notified_at      timestamptz,
  completed_at     timestamptz
);

-- One live request per email (pending or approved). A declined or
-- completed request does not block a fresh request for the same email.
create unique index if not exists access_requests_one_live_per_email
  on public.access_requests (lower(email))
  where status in ('pending', 'approved');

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
  select coalesce(
    (select role from public.members where auth_id = auth.uid() limit 1),
    (select role from public.members
      where lower(email) = lower(auth.email()) limit 1)
  );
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
      or old.stock_item_id is distinct from new.stock_item_id
      or old.contact_id    is distinct from new.contact_id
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

-- Stock fulfilment: picked_up moves cups out of on_hand ----------------------
-- When an order is marked picked_up, its cups leave the shop (on_hand
-- drops by the quantity) and the reservation releases at the same time,
-- so Available stays correct. Leaving picked_up puts the cups back.
-- Cancelling needs no trigger: the order simply stops reserving.
-- SECURITY DEFINER so a Sales user marking an order picked_up still
-- deducts stock (Sales cannot write stock directly).
create or replace function public.orders_stock_fulfilment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'insert' then
    if new.status = 'picked_up' and new.stock_item_id is not null then
      update public.stock_items
      set on_hand = on_hand - coalesce(new.quantity, 0)
      where id = new.stock_item_id;
    end if;
    return new;
  end if;

  if old.status = 'picked_up'
    and old.stock_item_id is not null
    and (new.status is distinct from 'picked_up'
      or new.stock_item_id is distinct from old.stock_item_id
      or new.quantity is distinct from old.quantity) then
    update public.stock_items
    set on_hand = on_hand + coalesce(old.quantity, 0)
    where id = old.stock_item_id;
  end if;

  if new.status = 'picked_up'
    and new.stock_item_id is not null
    and (old.status is distinct from 'picked_up'
      or new.stock_item_id is distinct from old.stock_item_id
      or new.quantity is distinct from old.quantity) then
    update public.stock_items
    set on_hand = on_hand - coalesce(new.quantity, 0)
    where id = new.stock_item_id;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_orders_stock_fulfilment on public.orders;
create trigger trg_orders_stock_fulfilment
  after insert or update on public.orders
  for each row execute function public.orders_stock_fulfilment();

-- Stock availability view ----------------------------------------------------
-- One row per stock item: on_hand, reserved (units claimed by open orders
-- linked to it) and available (on_hand - reserved). Runs as its owner
-- (security_invoker = false) so it counts ALL open orders, even for a
-- Sales user who only sees their own. Only aggregate counts — no order
-- or customer details — so it leaks nothing.
create or replace view public.stock_availability as
select
  s.id,
  s.item,
  s.colour,
  s.on_hand,
  coalesce(
    sum(o.quantity) filter (
      where o.status in ('quote', 'awaiting_payment', 'paid_ready', 'in_production', 'done')
    ), 0
  )::int as reserved,
  (s.on_hand - coalesce(
    sum(o.quantity) filter (
      where o.status in ('quote', 'awaiting_payment', 'paid_ready', 'in_production', 'done')
    ), 0
  ))::int as available,
  s.updated_at
from public.stock_items s
left join public.orders o on o.stock_item_id = s.id
group by s.id, s.item, s.colour, s.on_hand, s.updated_at;

alter view public.stock_availability set (security_invoker = false);
grant select on public.stock_availability to authenticated;
grant select on public.stock_availability to service_role;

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
alter table public.access_requests enable row level security;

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

-- ACCESS REQUESTS: who may ask, read, approve. (Full flow + security notes:
-- supabase/migrations/20261210_access_requests.sql, docs/request-access-design.md)
-- Anyone (not signed in) may ASK for access, and nothing else. The check
-- forces a clean pending request: status pending, role Sales or Co-owner
-- only (never Owner), and none of the decision/invite fields set.
create policy access_requests_anon_insert on public.access_requests
  for insert to anon
  with check (
    status = 'pending'
    and requested_role in ('sales', 'co_owner')
    and approved_role is null
    and decided_at is null
    and decided_by is null
    and invited_auth_id is null
    and invite_sent_at is null
    and notified_at is null
    and completed_at is null
  );
-- A signed-in person may read the request that matches their own email,
-- so the setup screen can show their name and approved role. Matches on
-- auth.email() (not current_role()), so it works for an invited person
-- who has no member row yet. Only a live request is readable this way.
create policy access_requests_self_read on public.access_requests
  for select to authenticated
  using (
    status in ('pending', 'approved')
    and lower(email) = lower(auth.email())
  );
-- Owner: full access (list, approve, decline). The owner is the only
-- role that may change a request's status.
create policy access_requests_owner_all on public.access_requests
  to authenticated
  using (public.current_role() = 'owner')
  with check (public.current_role() = 'owner');
-- Co-owner: may read the list, but may NOT approve or decline.
create policy access_requests_co_owner_read on public.access_requests
  for select to authenticated
  using (public.current_role() = 'co_owner');

-- Table-level grants. RLS policies alone do NOT grant access: PostgreSQL
-- also needs the role to hold the privilege on the table, or every query
-- fails with 42501 "permission denied" even when the RLS policy would
-- allow it. This was the Dec 10 login black screen: signed-in users could
-- not read orders/stock/members at all, so the app never got past loading.
-- Keep these grants in sync with the policies above.
grant select, insert, update, delete on public.orders to authenticated;
grant select, insert, update, delete on public.payments to authenticated;
grant select, insert, update, delete on public.steps to authenticated;
grant select, insert, update, delete on public.stock_items to authenticated;
grant select, insert, update, delete on public.members to authenticated;
grant select on public.stock_availability to authenticated;
grant select, insert, update, delete on public.orders to service_role;
grant select, insert, update, delete on public.payments to service_role;
grant select, insert, update, delete on public.steps to service_role;
grant select, insert, update, delete on public.stock_items to service_role;
grant select, insert, update, delete on public.members to service_role;
grant select, insert, update, delete on public.access_requests to service_role;
grant select, insert on public.access_requests to anon;
grant select, insert, update, delete on public.access_requests to authenticated;
-- Contacts / leads (Dec 13, 2026).
-- Outreach list worked inside the app. Each rep works their own list:
-- Sales sees contacts assigned to them plus the unassigned pool (which
-- they can claim); owner/co-owner see everything. Seeded with the 80
-- outreach leads, all unassigned — Landon assigns them.

create table if not exists public.contacts (
  id          bigint generated by default as identity primary key,
  business    text not null,
  person      text,
  email       text,
  phone       text,
  status      text not null default 'not_contacted'
              check (status in ('not_contacted','emailed','called','replied','quoted','customer','do_not_call')),
  notes       text not null default '',
  next_step   text,
  last_touch  date,
  assigned_to uuid,
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

alter table public.contacts enable row level security;

drop policy if exists contacts_owner_all on public.contacts;
create policy contacts_owner_all on public.contacts
  to authenticated
  using (public.current_role() = 'owner')
  with check (public.current_role() = 'owner');

drop policy if exists contacts_co_owner_all on public.contacts;
create policy contacts_co_owner_all on public.contacts
  to authenticated
  using (public.current_role() = 'co_owner')
  with check (public.current_role() = 'co_owner');

-- Sales: read own assigned + unassigned pool. Never another rep's.
drop policy if exists contacts_sales_read on public.contacts;
create policy contacts_sales_read on public.contacts
  for select to authenticated
  using (public.current_role() = 'sales'
         and (assigned_to = auth.uid() or assigned_to is null));

-- Sales: add contacts assigned to themselves or unassigned.
drop policy if exists contacts_sales_insert on public.contacts;
create policy contacts_sales_insert on public.contacts
  for insert to authenticated
  with check (public.current_role() = 'sales'
              and (assigned_to = auth.uid() or assigned_to is null));

-- Sales: update own or unassigned (claiming sets assigned_to to self).
-- The USING clause means a contact assigned to another rep cannot be
-- touched at all; WITH CHECK means it cannot be handed to someone else.
drop policy if exists contacts_sales_update on public.contacts;
create policy contacts_sales_update on public.contacts
  for update to authenticated
  using (public.current_role() = 'sales'
         and (assigned_to = auth.uid() or assigned_to is null))
  with check (public.current_role() = 'sales'
              and (assigned_to = auth.uid() or assigned_to is null));

-- GRANTs must match RLS (table-level; policies do the gating).
grant select, insert, update, delete on public.contacts to authenticated;
grant select, insert, update, delete on public.contacts to service_role;
grant usage, select on sequence public.contacts_id_seq to authenticated;
grant usage, select on sequence public.contacts_id_seq to service_role;
-- Order -> contact link (Dec 18, 2026): new-customer orders save a
-- contact and link to it; deleting a contact unlinks, never deletes
-- orders. See migrations/20261220_order_contact_link.sql.
alter table public.orders
  add column if not exists contact_id bigint
  references public.contacts(id) on delete set null;
create index if not exists orders_contact_id_idx on public.orders (contact_id);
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
-- Shared "Contacted" marking + add-contact support (Dec 14, 2026).
-- Landon: "if wade contacts he would hit contacted and everyone will
-- see that he contacted them."
--
-- Design: the contacts table keeps its RLS (Sales reads own assigned +
-- unassigned pool, notes stay private to assignee + owner/co-owner).
-- A security-definer view, contact_board, exposes only the shared
-- fields (business, phone, town, priority, status, who it is assigned
-- to, who contacted it and when) to every team member, so nobody
-- double-calls. Notes and next_step are NOT in the view.
-- Marking/undoing goes through RPCs so the rules hold server-side.

alter table public.contacts add column if not exists contacted_by uuid;
alter table public.contacts add column if not exists contacted_at timestamptz;

alter table public.contacts drop constraint if exists contacts_status_check;
alter table public.contacts add constraint contacts_status_check
  check (status in ('not_contacted','contacted','emailed','called',
                    'replied','quoted','customer','do_not_call'));

create or replace view public.contact_board
with (security_invoker = false) as
select c.id, c.business, c.person, c.email, c.phone, c.status,
       c.town, c.category, c.contact_method, c.priority,
       c.assigned_to, c.contacted_by, c.contacted_at, c.last_touch,
       c.created_by, c.created_at, c.updated_at,
       am.name as assigned_name, am.color as assigned_color,
       cm.name as contacted_name, cm.color as contacted_color,
       bm.name as created_name
from public.contacts c
left join public.members am on am.auth_id = c.assigned_to
left join public.members cm on cm.auth_id = c.contacted_by
left join public.members bm on bm.auth_id = c.created_by
where public.current_role() in ('owner','co_owner','sales');

grant select on public.contact_board to authenticated;
grant select on public.contact_board to service_role;

-- One-tap Contacted. Sales can mark their own or unassigned contacts
-- (marking an unassigned one claims it for them); owner/co-owner can
-- mark any. First touch wins: an existing contacted_by is kept.
create or replace function public.mark_contacted(p_id bigint)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text := public.current_role();
  v_row public.contacts%rowtype;
begin
  if v_role is null then raise exception 'Not on the team.'; end if;
  select * into v_row from public.contacts where id = p_id for update;
  if not found then raise exception 'Contact not found.'; end if;
  if v_role = 'sales' and v_row.assigned_to is not null
     and v_row.assigned_to <> auth.uid() then
    raise exception 'That contact is assigned to someone else.';
  end if;
  if v_row.status = 'do_not_call' then
    raise exception 'That contact is marked do not call.';
  end if;
  update public.contacts set
    contacted_by = coalesce(contacted_by, auth.uid()),
    contacted_at = coalesce(contacted_at, now()),
    status = case when status = 'not_contacted' then 'contacted' else status end,
    last_touch = current_date,
    assigned_to = case when v_role = 'sales' and assigned_to is null
                       then auth.uid() else assigned_to end,
    updated_at = now()
  where id = p_id;
end;
$$;

-- Undo a mistap: the person who marked it, or owner/co-owner.
create or replace function public.undo_contacted(p_id bigint)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text := public.current_role();
  v_row public.contacts%rowtype;
begin
  if v_role is null then raise exception 'Not on the team.'; end if;
  select * into v_row from public.contacts where id = p_id for update;
  if not found then raise exception 'Contact not found.'; end if;
  if v_role = 'sales' and v_row.contacted_by is distinct from auth.uid() then
    raise exception 'Only the person who marked it can undo it.';
  end if;
  update public.contacts set
    contacted_by = null,
    contacted_at = null,
    status = case when status = 'contacted' then 'not_contacted' else status end,
    updated_at = now()
  where id = p_id;
end;
$$;

revoke all on function public.mark_contacted(bigint) from public, anon;
revoke all on function public.undo_contacted(bigint) from public, anon;
grant execute on function public.mark_contacted(bigint) to authenticated, service_role;
grant execute on function public.undo_contacted(bigint) to authenticated, service_role;
-- Contacts list/pipeline speed (Dec 14, 2026). Filtering and sorting
-- happen client-side after one fetch, but assignment/status/priority/
-- town lookups and the board ordering should not seq-scan as the
-- list grows past the seeded 638.
create index if not exists contacts_assigned_to_idx on public.contacts (assigned_to);
create index if not exists contacts_status_idx on public.contacts (status);
create index if not exists contacts_priority_idx on public.contacts (priority);
create index if not exists contacts_town_idx on public.contacts (town);
create index if not exists contacts_business_lower_idx on public.contacts (lower(business));
create index if not exists contacts_contacted_by_idx on public.contacts (contacted_by);
-- Batch of five (Dec 14, 2026, Landon approved all five).
--
-- 1. Reserved contacts: Wade is not a member yet, and a placeholder
--    member row would break the invite flow (approve refuses an email
--    already on the team; complete inserts the member row). Instead a
--    contact can be reserved for an email + display name + colour.
--    When that person finishes setup and their member row is created,
--    a trigger assigns the reserved contacts to them and sets their
--    member colour if none is set. Reserved contacts are out of the
--    Sales unassigned pool so another rep cannot claim or mark them.
-- 2. Follow-up dates: contacts.next_touch_date, private like notes
--    (NOT in contact_board; read through the contacts table RLS).
-- 3. Commission payouts ledger: owner records a payout per order (or
--    a lump sum with no order). Sales read only their own rows.

-- 1+2. Contacts columns ------------------------------------------------
alter table public.contacts add column if not exists reserved_for_email text;
alter table public.contacts add column if not exists reserved_for_name text;
alter table public.contacts add column if not exists reserved_color text
  check (reserved_color is null or reserved_color ~ '^#[0-9a-fA-F]{6}$');
alter table public.contacts add column if not exists next_touch_date date;

create index if not exists contacts_reserved_email_idx
  on public.contacts (lower(reserved_for_email)) where reserved_for_email is not null;
create index if not exists contacts_next_touch_idx
  on public.contacts (next_touch_date) where next_touch_date is not null;

-- Board view gains the reserved fields (shared, like assignment).
-- next_touch_date stays out: follow-up dates are assignee + owner only.
create or replace view public.contact_board
with (security_invoker = false) as
select c.id, c.business, c.person, c.email, c.phone, c.status,
       c.town, c.category, c.contact_method, c.priority,
       c.assigned_to, c.contacted_by, c.contacted_at, c.last_touch,
       c.created_by, c.created_at, c.updated_at,
       am.name as assigned_name, am.color as assigned_color,
       cm.name as contacted_name, cm.color as contacted_color,
       bm.name as created_name,
       c.reserved_for_email, c.reserved_for_name, c.reserved_color
from public.contacts c
left join public.members am on am.auth_id = c.assigned_to
left join public.members cm on cm.auth_id = c.contacted_by
left join public.members bm on bm.auth_id = c.created_by
where public.current_role() in ('owner','co_owner','sales');

grant select on public.contact_board to authenticated;
grant select on public.contact_board to service_role;

-- Reserved contacts leave the Sales pool: read/update only own, or
-- unassigned AND not reserved for someone else.
drop policy if exists contacts_sales_read on public.contacts;
create policy contacts_sales_read on public.contacts
  for select to authenticated
  using (public.current_role() = 'sales'
         and (assigned_to = auth.uid()
              or (assigned_to is null and reserved_for_email is null)));

drop policy if exists contacts_sales_insert on public.contacts;
create policy contacts_sales_insert on public.contacts
  for insert to authenticated
  with check (public.current_role() = 'sales'
              and reserved_for_email is null
              and (assigned_to = auth.uid() or assigned_to is null));

drop policy if exists contacts_sales_update on public.contacts;
create policy contacts_sales_update on public.contacts
  for update to authenticated
  using (public.current_role() = 'sales'
         and (assigned_to = auth.uid()
              or (assigned_to is null and reserved_for_email is null)))
  with check (public.current_role() = 'sales'
              and reserved_for_email is null
              and (assigned_to = auth.uid() or assigned_to is null));

-- Mark contacted: a Sales rep cannot mark a reserved contact.
create or replace function public.mark_contacted(p_id bigint)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text := public.current_role();
  v_row public.contacts%rowtype;
begin
  if v_role is null then raise exception 'Not on the team.'; end if;
  select * into v_row from public.contacts where id = p_id for update;
  if not found then raise exception 'Contact not found.'; end if;
  if v_role = 'sales' and v_row.assigned_to is not null
     and v_row.assigned_to <> auth.uid() then
    raise exception 'That contact is assigned to someone else.';
  end if;
  if v_role = 'sales' and v_row.reserved_for_email is not null then
    raise exception 'That contact is reserved for someone else.';
  end if;
  if v_row.status = 'do_not_call' then
    raise exception 'That contact is marked do not call.';
  end if;
  update public.contacts set
    contacted_by = coalesce(contacted_by, auth.uid()),
    contacted_at = coalesce(contacted_at, now()),
    status = case when status = 'not_contacted' then 'contacted' else status end,
    last_touch = current_date,
    assigned_to = case when v_role = 'sales' and assigned_to is null
                       then auth.uid() else assigned_to end,
    updated_at = now()
  where id = p_id;
end;
$$;

revoke all on function public.mark_contacted(bigint) from public, anon;
grant execute on function public.mark_contacted(bigint) to authenticated, service_role;

-- When a member row appears (invite setup completes) or gains an
-- auth_id, hand them any contacts reserved for their email and set
-- their colour from the reservation if they have none yet.
create or replace function public.claim_reserved_contacts()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_color text;
begin
  if new.auth_id is null or new.email is null then
    return new;
  end if;
  select reserved_color into v_color
  from public.contacts
  where lower(reserved_for_email) = lower(new.email)
    and reserved_color is not null
  limit 1;
  update public.contacts set
    assigned_to = new.auth_id,
    reserved_for_email = null,
    reserved_for_name = null,
    reserved_color = null,
    updated_at = now()
  where lower(reserved_for_email) = lower(new.email)
    and assigned_to is null;
  if v_color is not null and new.color is null then
    update public.members set color = v_color where id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_members_claim_reserved on public.members;
create trigger trg_members_claim_reserved
  after insert or update of auth_id, email on public.members
  for each row execute function public.claim_reserved_contacts();

-- 3. Commission payouts --------------------------------------------------
create table if not exists public.commission_payouts (
  id             bigint generated by default as identity primary key,
  member_auth_id uuid not null,
  order_id       bigint references public.orders(id) on delete set null,
  amount_cad     numeric(10,2) not null check (amount_cad > 0),
  paid_at        date not null default current_date,
  note           text not null default '',
  created_by     uuid default auth.uid(),
  created_at     timestamptz not null default now()
);

create index if not exists commission_payouts_member_idx
  on public.commission_payouts (member_auth_id);
create index if not exists commission_payouts_order_idx
  on public.commission_payouts (order_id) where order_id is not null;

alter table public.commission_payouts enable row level security;

drop policy if exists commission_payouts_owner_all on public.commission_payouts;
create policy commission_payouts_owner_all on public.commission_payouts
  to authenticated
  using (public.current_role() = 'owner')
  with check (public.current_role() = 'owner');

drop policy if exists commission_payouts_co_owner_read on public.commission_payouts;
create policy commission_payouts_co_owner_read on public.commission_payouts
  for select to authenticated
  using (public.current_role() = 'co_owner');

drop policy if exists commission_payouts_sales_read on public.commission_payouts;
create policy commission_payouts_sales_read on public.commission_payouts
  for select to authenticated
  using (public.current_role() = 'sales' and member_auth_id = auth.uid());

grant select, insert, update, delete on public.commission_payouts to authenticated;
grant select, insert, update, delete on public.commission_payouts to service_role;
grant usage, select on sequence public.commission_payouts_id_seq to authenticated;
grant usage, select on sequence public.commission_payouts_id_seq to service_role;
