-- Dec 16, 2026: recording a payment with a blank note failed with
-- "null value in column note of relation payments violates
-- not-null constraint" because the app sent an explicit null,
-- which overrides the column default. The app now sends ''.
-- Belt and braces here: keep the default, backfill any nulls that
-- could exist, and coerce null notes to '' on insert/update so no
-- client can hit this again. Same guard for the other NOT NULL
-- note columns (orders, contacts, commission payouts).
alter table public.payments alter column note set default '';
alter table public.orders alter column notes set default '';
alter table public.contacts alter column notes set default '';
alter table public.commission_payouts alter column note set default '';

create or replace function public.coerce_note_not_null()
returns trigger
language plpgsql
as $$
begin
  if tg_table_name = 'payments' or tg_table_name = 'commission_payouts' then
    new.note := coalesce(new.note, '');
  else
    new.notes := coalesce(new.notes, '');
  end if;
  return new;
end;
$$;

drop trigger if exists payments_note_not_null on public.payments;
create trigger payments_note_not_null
  before insert or update on public.payments
  for each row execute function public.coerce_note_not_null();

drop trigger if exists orders_notes_not_null on public.orders;
create trigger orders_notes_not_null
  before insert or update on public.orders
  for each row execute function public.coerce_note_not_null();

drop trigger if exists contacts_notes_not_null on public.contacts;
create trigger contacts_notes_not_null
  before insert or update on public.contacts
  for each row execute function public.coerce_note_not_null();

drop trigger if exists commission_payouts_note_not_null on public.commission_payouts;
create trigger commission_payouts_note_not_null
  before insert or update on public.commission_payouts
  for each row execute function public.coerce_note_not_null();
