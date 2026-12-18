-- Order -> contact link (Landon, Dec 18, 2026; Sunday Dec 20 batch).
--
-- New-order form: ticking "New customer" saves the customer's contact
-- info (name/business, person, phone, email, town) as a Contacts row
-- and links the order to it. Converting an existing contact to an
-- order links that contact instead of making a second one. Deleting
-- a contact unlinks its orders (set null) — orders are never deleted
-- with a contact.
--
-- IDEMPOTENT: safe to re-run. Apply BEFORE merging dev to main on
-- Sunday: the new app code sends contact_id on order insert, so the
-- column must exist first. The live app before Sunday never sends it.

alter table public.orders
  add column if not exists contact_id bigint
  references public.contacts(id) on delete set null;

create index if not exists orders_contact_id_idx
  on public.orders (contact_id);

-- Sales guard: also block changes to contact_id. A sales user may pick
-- the link when creating the order (new customer or converted
-- contact), but after that only owner / co-owner may change it —
-- same rule as stock_item_id.
create or replace function public.orders_sales_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.current_role() = 'sales' then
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
