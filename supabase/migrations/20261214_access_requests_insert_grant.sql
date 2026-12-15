-- Fix: owner could not invite anyone (Dec 14, 2026).
-- invitePerson inserts into access_requests as the signed-in owner, but
-- authenticated had select/update/delete only — no INSERT — so every
-- invite failed with "permission denied for table access_requests"
-- before any email step. RLS still restricts inserts: the only insert
-- policy for authenticated is access_requests_owner_all (owner only).
-- Applied live Dec 14, 2026 via the Management API.
grant insert on public.access_requests to authenticated;
