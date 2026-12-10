-- ============================================================================
-- Rosse Engraving HQ — migration: per-user data isolation
-- File: supabase/migrations/20261210_per_user_isolation.sql
-- Date: 2026-12-10. Run ONCE in the Supabase dashboard SQL editor.
--
-- WHAT IT DOES
-- 1. Adds orders.created_by (uuid, DEFAULT auth.uid()) — the auth user
--    id of whoever created the order.
-- 2. Backfills the 24 existing orders to Landon (owner), auth id
--    679c30a7-dd85-48b3-a58d-f2ad45f50c33, so he keeps seeing them all.
--    After this, a Sales user sees NONE of the old orders — that is
--    correct per the isolation rule (they only ever see orders they
--    created themselves).
-- 3. Replaces the Sales RLS policies so Sales see only their own
--    orders / payments / steps / member row. Owner and co-owner
--    policies are untouched (they still see everything).
-- 4. Updates the sales guard trigger so a Sales user also cannot
--    change created_by on an order update.
--
-- DO NOT run this against a fresh database that was set up from the
-- current supabase/schema.sql — that file already contains all of
-- this. This migration is ONLY for the live database, which was built
-- from the pre-isolation schema.
--
-- The stock_items policies are unchanged: stock stays shared read for
-- every signed-in user, write owner/co-owner only.
--
-- NOTE on members: a Sales user only sees their own member row, matched
-- on auth_id = auth.uid(). Every member row MUST therefore have auth_id
-- set to that person's Supabase auth user id — a row with auth_id NULL
-- is invisible to its Sales user on the People screen (their role still
-- resolves, because current_role() is SECURITY DEFINER and reads members
-- bypassing RLS, but they would see an empty People list). Landon's
-- owner row already has auth_id set.
-- ============================================================================

-- 1. Column (idempotent: safe to re-run) --------------------------------------
alter table public.orders
  add column if not exists created_by uuid default auth.uid();

-- 2. Backfill: all existing orders belong to Landon, the owner -------------
--    Run this BEFORE relying on the new policies, or Sales users will
--    see an empty order list (correct) but Landon must still see all 24.
update public.orders
set created_by = '679c30a7-dd85-48b3-a58d-f2ad45f50c33'
where created_by is null;

-- 3. Sales guard trigger: also block changes to created_by ------------------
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

-- 4. Replace the Sales RLS policies (owner / co-owner policies untouched) ---
drop policy if exists members_sales_read  on public.members;
drop policy if exists orders_sales_read   on public.orders;
drop policy if exists orders_sales_insert on public.orders;
drop policy if exists orders_sales_update on public.orders;
drop policy if exists payments_sales_read   on public.payments;
drop policy if exists payments_sales_insert on public.payments;
drop policy if exists steps_sales_read      on public.steps;
drop policy if exists steps_sales_insert    on public.steps;

-- Members: a Sales user sees ONLY their own row.
create policy members_sales_read  on public.members     for select to authenticated using (public.current_role() = 'sales' and auth_id = auth.uid());

-- Orders: Sales see / create / update only their own orders. A new order
-- must be a quote with no price and attributed to themselves.
create policy orders_sales_read   on public.orders      for select to authenticated using (public.current_role() = 'sales' and created_by = auth.uid());
create policy orders_sales_insert on public.orders      for insert to authenticated with check (public.current_role() = 'sales' and status = 'quote' and total_cad is null and created_by = auth.uid());
create policy orders_sales_update on public.orders      for update to authenticated using (public.current_role() = 'sales' and created_by = auth.uid()) with check (public.current_role() = 'sales' and created_by = auth.uid());

-- Payments / steps: Sales only via the parent order — visible only when
-- the order it belongs to was created by them.
create policy payments_sales_read   on public.payments  for select to authenticated using (public.current_role() = 'sales' and exists (select 1 from public.orders o where o.id = payments.order_id and o.created_by = auth.uid()));
create policy payments_sales_insert on public.payments  for insert to authenticated with check (public.current_role() = 'sales' and exists (select 1 from public.orders o where o.id = payments.order_id and o.created_by = auth.uid()));
create policy steps_sales_read      on public.steps     for select to authenticated using (public.current_role() = 'sales' and exists (select 1 from public.orders o where o.id = steps.order_id and o.created_by = auth.uid()));
create policy steps_sales_insert    on public.steps     for insert to authenticated with check (public.current_role() = 'sales' and done is not true and exists (select 1 from public.orders o where o.id = steps.order_id and o.created_by = auth.uid()));

-- 5. Verification — run these and check the numbers --------------------------
-- Expect: 0 orders without an owner, 24 orders owned by Landon.
-- (These SELECTs are safe to run; they change nothing.)
select count(*) as orders_without_owner from public.orders where created_by is null;
select count(*) as landon_orders from public.orders where created_by = '679c30a7-dd85-48b3-a58d-f2ad45f50c33';
