-- ============================================================================
-- Rosse Engraving HQ — migration: stock reservation
-- File: supabase/migrations/20261210_stock_reservation.sql
-- Date: 2026-12-10. Run ONCE in the Supabase dashboard SQL editor.
--
-- WHAT IT DOES (Landon, Dec 10, 2026)
-- When someone punches in an order (e.g. Wade, 5 cups), the cups are
-- spoken for. Available stock = on_hand minus what open orders have
-- reserved, so the app never promises cups that are already claimed.
--
-- 1. Adds orders.stock_item_id (nullable FK to stock_items). The order
--    form lets the user pick which stock item the order is for; the
--    free-text item description stays as well.
-- 2. Adds the stock_availability view: per stock item, on_hand,
--    reserved (sum of quantities on OPEN orders linked to it) and
--    available (on_hand - reserved). The view runs as its owner
--    (security_invoker = false), so it counts ALL open orders even for
--    a Sales user who can only see their own orders. It returns only
--    the aggregate counts — never who ordered what — so it leaks nothing.
-- 3. Adds the fulfilment trigger: when an order is marked picked_up,
--    its cups leave the shop (on_hand drops by the quantity) and the
--    reservation releases at the same time, so Available stays correct.
--    When an order leaves picked_up again, the cups go back on hand.
--    Cancelling needs no trigger: a cancelled order simply stops
--    reserving (the view stops counting it) and on_hand is untouched.
--    The trigger is SECURITY DEFINER so a Sales user marking an order
--    picked_up still deducts stock (Sales cannot write stock directly).
-- 4. Updates the sales guard trigger so a Sales user also cannot change
--    stock_item_id on an order update (they may set it when creating
--    the order; after that it is owner / co-owner only, like quantity).
--
-- RESERVING STATUSES — an order reserves stock while its status is:
--   quote, awaiting_payment, paid_ready, in_production, done.
-- It stops reserving once it is picked_up or cancelled.
--
-- EXISTING ORDERS: none are backfilled. The seed orders either do not
-- name a stock item clearly (no colour, mixed items) or the stock count
-- already reflects them, so guessing a link could double-count. New
-- orders going forward get the link; old ones reserve nothing.
--
-- IDEMPOTENT: safe to re-run. The column, triggers and view are all
-- created with IF NOT EXISTS / CREATE OR REPLACE.
--
-- NOTE: the stock_sync_state table (stock sync job) is untouched. The
-- sync reads/writes stock_items.on_hand; the view recomputes Available
-- from it automatically. The stock sync baseline tracks on_hand only.
-- ============================================================================

-- 1. Column (idempotent) ------------------------------------------------------
alter table public.orders
  add column if not exists stock_item_id bigint
  references public.stock_items(id) on delete set null;

-- 2. Sales guard: also block changes to stock_item_id ------------------------
-- A sales user may change ONLY status and notes. That now includes
-- stock_item_id: they may pick it when creating the order, but after
-- that only the owner / co-owner may change which blank an order uses.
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
    then
      raise exception 'Sales users may only change an order''s status and notes (price changes are not allowed).';
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

-- Re-create the trigger so this updated guard is the one that runs
-- (the function alone does nothing without it).
drop trigger if exists trg_orders_sales_guard on public.orders;
create trigger trg_orders_sales_guard
  before update on public.orders
  for each row execute function public.orders_sales_guard();

-- 3. Fulfilment trigger: picked_up moves cups out of on_hand ----------------
-- Runs AFTER the order row is updated, as the function owner, so it can
-- write stock_items even when the person changing the status is Sales
-- (Sales cannot write stock directly — this trigger is the only path).
create or replace function public.orders_stock_fulfilment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'insert' then
    -- An order created already picked up: its cups leave at once.
    if new.status = 'picked_up' and new.stock_item_id is not null then
      update public.stock_items
      set on_hand = greatest(0, on_hand - new.quantity)
      where id = new.stock_item_id;
    end if;
    return new;
  end if;

  -- Update: restore cups when leaving picked_up, deduct when entering it.
  -- Restore first, so an item/quantity change on a picked-up order nets
  -- out correctly (old cups back, new cups out).
  if old.status = 'picked_up'
    and old.stock_item_id is not null
    and (new.status is distinct from 'picked_up'
      or new.stock_item_id is distinct from old.stock_item_id
      or new.quantity is distinct from old.quantity) then
    update public.stock_items
    set on_hand = on_hand + old.quantity
    where id = old.stock_item_id;
  end if;

  if new.status = 'picked_up'
    and new.stock_item_id is not null
    and (old.status is distinct from 'picked_up'
      or new.stock_item_id is distinct from old.stock_item_id
      or new.quantity is distinct from old.quantity) then
    update public.stock_items
    set on_hand = greatest(0, on_hand - new.quantity)
    where id = new.stock_item_id;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_orders_stock_fulfilment on public.orders;
create trigger trg_orders_stock_fulfilment
  after insert or update on public.orders
  for each row execute function public.orders_stock_fulfilment();

-- 4. Availability view -------------------------------------------------------
-- One row per stock item. reserved = units claimed by open orders linked
-- to it. available = on_hand - reserved (can go negative when more is
-- promised than is on hand — that is the point: it shows how short we are).
-- security_invoker = false: the view runs as its owner (postgres), so it
-- counts ALL open orders even for a Sales user who only sees their own.
-- It exposes only aggregate counts, never customer or order details.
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

-- 5. Verification — run these and check the numbers --------------------------
-- Expect: the column exists; the view lists the stock items with
-- reserved 0 and available = on_hand (no existing order is linked).
-- (These SELECTs are safe to run; they change nothing.)
-- select column_name from information_schema.columns
--   where table_schema = 'public' and table_name = 'orders'
--   and column_name = 'stock_item_id';
-- select id, item, colour, on_hand, reserved, available
--   from public.stock_availability order by id;
-- select count(*) as linked_orders from public.orders
--   where stock_item_id is not null;
