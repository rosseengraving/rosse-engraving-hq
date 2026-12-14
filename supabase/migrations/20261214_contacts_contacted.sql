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
