-- ============================================================================
-- Rosse Engraving HQ — migration: request-access onboarding
-- File: supabase/migrations/20261210_access_requests.sql
-- Date: 2026-12-10. Run ONCE in the Supabase dashboard SQL editor.
-- (A fresh database built from supabase/schema.sql already has all of this;
--  this file is ONLY for the live database, which was built from the
--  pre-request-access schema.)
--
-- WHAT IT DOES
-- 1. Adds the `access_requests` table: the queue of people who asked to
--    join the team. A request is created by an anonymous visitor (the
--    "Request access" form on the sign-in screen), reviewed by the owner,
--    and completed when the invited person sets up their own username and
--    password from the invite email.
-- 2. Row Level Security so that:
--      - anyone (not signed in) may INSERT a request, and nothing else;
--        the insert is forced to a clean pending request (status pending,
--        role Sales or Co-owner only, never Owner, no decision fields set).
--      - a signed-in person may read the request that matches their own
--        email, so the setup screen can show their name and approved role.
--        This works even before they have a member row (it matches on
--        auth.email(), not on current_role()).
--      - the owner has full access (approve / decline / list).
--      - a co-owner may read the list but may NOT approve or decline.
--      - sales users get nothing here.
-- 3. One live request per email (pending or approved), so a person cannot
--    spam the queue. A declined or completed request does not block a
--    fresh request.
--
-- HOW IT FITS THE FLOW (see docs/request-access-design.md)
--   Request  -> anon INSERT (status pending). The app then calls the
--               `access-requests` Edge Function (action 'notify'), which
--               emails Landon a link to the request.
--   Approve  -> owner taps Approve in People (or opens the email link,
--               which deep-links to the request). The app calls the Edge
--               Function (action 'approve'), which checks the caller is
--               the owner, sends a Supabase invite email to the
--               requester, and marks the request approved.
--   Decline  -> owner taps Decline in People. Plain DB update, no email.
--   Setup    -> the requester clicks the invite link, lands on the app's
--               Setup screen, picks a username and sets a password.
--               The app calls the Edge Function (action 'complete'),
--               which moves the auth user's sign-in email to
--               <username>@rosse-hq.local (so username sign-in works,
--               exactly like Landon's account), creates the member row
--               (real email, username, auth_id, approved role), and
--               marks the request completed.
--
-- SECURITY NOTES
-- - No request lets anyone sign in before approval: the request row is
--   just a row. Sign-in only becomes possible after the owner approves
--   and the invite email is sent, and the member row (which is what
--   grants any role/data access) is only created by the Edge Function
--   with the service key, after the invitee proves they own the email
--   by clicking the invite link.
-- - The email link in Landon's notification does NOT approve by itself:
--   it deep-links to the request in the app, and Landon must be signed
--   in as owner and tap Approve. A one-click approve link would let
--   anyone who got hold of the email approve access, so it is
--   deliberately not implemented.
-- - The invite link is Supabase's own: single-use, and it expires after
--   the Email OTP Expiration setting (recommend 24 hours — see the
--   design doc). The requester's setup page is only reachable while
--   their request is approved and their invite is valid.
-- - The member row is created with the approved role (Sales by default).
--   The owner can change the role afterwards in People, as before.
-- - Public sign-ups should be DISABLED in the dashboard (Auth >
--   Providers > Email > "Allow new users to sign up" OFF) so the
--   request-access flow is the only way a new account is created.
--   The invite (Admin API) still works when sign-ups are off.
-- ============================================================================

-- Table ----------------------------------------------------------------------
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

-- Row Level Security ---------------------------------------------------------
alter table public.access_requests enable row level security;

-- Anyone (not signed in) may ASK for access, and nothing else. The check
-- forces a clean pending request: status pending, role Sales or Co-owner
-- only (never Owner), and none of the decision/invite fields set. The
-- requester's name and email are the only data they supply.
drop policy if exists access_requests_anon_insert on public.access_requests;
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
-- so the setup screen can show their name and approved role. This
-- matches on auth.email() (not current_role()), so it works for an
-- invited person who has no member row yet. Only a live request
-- (pending or approved) is readable this way.
drop policy if exists access_requests_self_read on public.access_requests;
create policy access_requests_self_read on public.access_requests
  for select to authenticated
  using (
    status in ('pending', 'approved')
    and lower(email) = lower(auth.email())
  );

-- Owner: full access (list, approve, decline). The owner is the only
-- role that may change a request's status.
drop policy if exists access_requests_owner_all on public.access_requests;
create policy access_requests_owner_all on public.access_requests
  to authenticated
  using (public.current_role() = 'owner')
  with check (public.current_role() = 'owner');

-- Co-owner: may read the list, but may NOT approve or decline.
drop policy if exists access_requests_co_owner_read on public.access_requests;
create policy access_requests_co_owner_read on public.access_requests
  for select to authenticated
  using (public.current_role() = 'co_owner');

-- Verification — run these and check the numbers (safe, read-only) ---------
-- Expect: the table exists, RLS is on, and there are 0 requests.
-- select count(*) as access_requests from public.access_requests;
-- select relname, relrowsecurity from pg_class where relname = 'access_requests';
