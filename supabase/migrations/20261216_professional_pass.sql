-- Professional pass fixes, Dec 15, 2026 night audit.
--
-- 1. current_role(): prefer the auth_id match. The old OR + LIMIT 1
--    could pick a different member row when auth_id and email match
--    two rows, making the role nondeterministic. Email is now only a
--    fallback when no auth_id row exists (legacy rows).
-- 2. Stock fulfilment: stop clamping at zero. Clamping on pickup
--    then restoring the full quantity on undo created stock out of
--    nothing. on_hand may go negative, which honestly shows a
--    shortage to recount. Null quantity deducts nothing.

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
