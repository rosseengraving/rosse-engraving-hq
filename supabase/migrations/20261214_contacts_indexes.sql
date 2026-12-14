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
