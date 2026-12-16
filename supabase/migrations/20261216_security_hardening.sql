-- Security hardening 2026-12-16: least-privilege grants.
-- RLS already denied these, but anon/authenticated held TRUNCATE/
-- REFERENCES/TRIGGER from Supabase defaults. Revoke everything not needed.
revoke truncate, references, trigger on all tables in schema public from anon, authenticated;
revoke select on public.access_requests from anon;
-- anon may only INSERT a pending access request (policy enforces shape).
-- Views stay authenticated-only; contact_board/stock_availability are
-- intentionally shared read models for signed-in members.
