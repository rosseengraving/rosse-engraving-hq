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
