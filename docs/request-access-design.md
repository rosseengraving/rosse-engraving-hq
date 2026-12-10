# Request-access onboarding — design

Status: **built on `dev`, not deployed, not live.** The app code, the
database migration, and the Edge Function are in this branch. The live
site (main) does not have any of this yet. Nothing here has touched the
live database's real data.

## What Landon asked for

> "They request access, then I verify with my email, then it makes them
> a page where they set it for themselves."

So: a person requests access, Landon verifies/approves it from his
email, and the person gets a page to set up their own username and
password. Landon never sees or sets their password.

## The flow

### 1. Request — anyone, no sign-in

On the sign-in screen there is a **"Don't have an account? Request
access"** button. It opens a form: name, email, and what they need to
do (Sales by default, or Co-owner). Owner is never offered.

Submitting inserts one row into `access_requests` (status `pending`).
That row grants nothing. No account is created, no one can sign in
from it. The app then calls the `access-requests` Edge Function
(action `notify`), which emails Landon about the request. If the email
cannot be sent, the request is still saved and shows in People — the
email is a notification, the People tab is the source of truth.

One live request per email (pending or approved). A declined or
completed request does not block a fresh request. Submitting again for
an email that already has a live request shows "You've already sent a
request."

### 2. Verify — Landon, by email and in the app

Landon gets an email (subject "Access request: \<name\> wants to join
Rosse Engraving HQ") with the person's name, email, requested role,
and the date, plus a link: **"Review this request in the app"**.

The link deep-links to the request in the app
(`#access-request=<id>`). It does **not** approve by itself. Landon
must be signed in as owner and tap **Approve**. This is deliberate: a
one-click approve link would let anyone who got hold of the email
approve access, so it is not implemented. The email takes him straight
to the Approve button; the tap is the approval.

He can also approve from the **People tab** without the email: pending
requests are listed there under "Access requests", with Approve and
Decline. A co-owner can see the list but cannot approve or decline.
Sales cannot see requests at all.

On Approve, Landon picks the final role (defaulting to the one the
person asked for). Approving sends a Supabase invite email to the
requester and marks the request approved. Declining sends no email —
the person simply never gets a setup link.

### 3. Setup — the invitee, by email link

The invite email is Supabase's own invite. The link is single-use and
expires after the **Email OTP Expiration** setting (recommend 24 hours
— see Setup below). Clicking it confirms the email and signs the
person in, landing them on the app's **Setup screen**.

The Setup screen asks for exactly two things: a **username** (3–20
letters, numbers or underscores) and a **password** (at least 8
characters, typed twice). Then:

1. The app sets their password with `updateUser({ password })`.
2. The app calls the Edge Function (action `complete`) with the
   username. The function:
   - checks the caller has an approved request for this invite,
   - moves their sign-in email to `<username>@rosse-hq.local` (so
     username sign-in works, exactly like Landon's own account) and
     marks it confirmed, so no confirmation email is sent to an
     address that does not exist,
   - creates their member row (real email, username, auth_id, the
     approved role),
   - marks the request completed.
3. The app refreshes the session and they are in, as a team member.

The member row keeps their **real** email (for contact, shown on
People). Their sign-in email is the internal `<username>@rosse-hq.local`
address, same as Landon's. So they sign in with the username and
password they just picked. If they forget the password later, Landon
resets it for them — there is no "forgot password" email, because the
sign-in address is not a real mailbox. That matches how Landon's own
account already works.

After setup, the app offers Face ID / fingerprint sign-in (passkey)
on that device, same as after a password sign-in. They can also set
one up later from People.

### If setup is interrupted

If the password is set but the member row is not created (e.g. the
network dropped), the person is signed in with no member row and no
role — they see "Not on team" and no data. They can open the Setup
screen again (the app sends them there whenever they are signed in
with no member row and an approved request) and finish it. The
`complete` step is idempotent: if the member row already exists it
returns it instead of duplicating it.

### Direct invite (owner only, no request needed)

The owner can also invite someone directly from People ("+ Invite
person"): name, email, role. It creates a pending request for them
and approves it in one step, sending the same invite email. This is
for people Landon already knows — they never have to fill in the
request form.

## Security model

- **No sign-in before approval.** A request row is just a row. The
  only way an auth account is created is the Supabase invite, which
  only the owner can trigger (the Edge Function checks the caller is
  the owner by reading `members` with the service key).
- **Only the owner approves.** The Edge Function's `approve` checks
  `members.role = 'owner'` for the caller's auth id. Co-owner and
  Sales get a 403. The RLS on `access_requests` also only lets the
  owner change a request's status.
- **The setup link is not guessable.** It is Supabase's invite token
  (single-use, expiring), sent to the requester's own email. The app
  never generates its own setup tokens, and no token is stored in the
  database.
- **No password is ever created or seen by an agent or by Landon.**
  The invitee sets their own password with `updateUser`. The Edge
  Function never receives a password.
- **No credential in the app or repo.** The service key and the Resend
  key live only in the Edge Function's environment (Supabase secrets).
  The app only ever holds the public anon key.
- **User metadata from the invite is not trusted.** The invite carries
  the request id and name in `user_metadata`, but the member row is
  written by the Edge Function from the `access_requests` row it reads
  with the service key — never from metadata the invitee could rewrite.
- **Public sign-ups are disabled** (dashboard setting below), so this
  flow is the only way a new account is created. Calling `signUp`
  from the client returns an error once that is off.
- **Per-user isolation is unchanged.** The new member row gets
  `username` and `auth_id` set at setup, so a Sales user only sees
  their own orders and their own member row, exactly as before. A
  member row is never left without `auth_id`.
- **Stock is still the only shared read.** The flow touches no stock
  data.
- **Spam surface is small.** The public form can only insert a clean
  pending request (RLS forces status pending, role Sales/Co-owner,
  and no decision fields set). One live request per email. The
  notification email is sent at most once per request (`notified_at`).
  A flood of requests only fills the pending list — it grants nothing
  and Landon declines them in one tap each.

## What was built (dev only)

| File | What it is |
|---|---|
| `supabase/migrations/20261210_access_requests.sql` | `access_requests` table + RLS. Run once in the SQL editor (live DB). |
| `supabase/schema.sql` (updated) | Same table + policies, so a fresh setup matches. |
| `supabase/functions/access-requests/index.ts` | Edge Function: `notify` / `approve` / `complete`. |
| `supabase/functions/access-requests/lib.ts` | Pure helpers (username rules, fake email, email HTML). |
| `supabase/functions/access-requests/test.mjs` | 6 Node tests for lib.ts. Run: `node --test supabase/functions/access-requests/test.mjs`. |
| `src/screens/Setup.jsx` (new) | The set-up-your-account screen. |
| `src/screens/Auth.jsx` | "Request access" form; sign-in accepts a username OR an email. |
| `src/screens/People.jsx` | Pending requests list (approve/decline); "+ Invite person" replaces the old "+ Add person" form, which created a member row with no sign-in. |
| `src/App.jsx` | Member lookup by auth id first (fixes Landon's lookup — see below); Setup shown when a signed-in person has no member row but an approved request; `#access-request=<id>` deep link lands the owner on People with that request highlighted. |
| `src/lib/data.js` | `getMemberByAuthId`, `requestAccess`, `listAccessRequests`, `getAccessRequestForEmail`, `approveAccessRequest`, `declineAccessRequest`, `invitePerson`, `completeAccessSetup`, `isValidUsername`. |
| `src/lib/helpKB.js` | "How do I ask for access" entry; "add a person" now describes inviting; sign-in / can't-sign-in entries updated. |
| `README.md` | Sign-in and People sections updated to the new flow. |

### Member lookup fix (in App.jsx, supporting this flow)

A member's sign-in email can be an internal address
(`<username>@rosse-hq.local`) while their member email is their real
address. The app used to look the member up by sign-in email only, so
it missed Landon (his auth email is `rengrave@rosse-hq.local`, his
member email is `rosseengraving@gmail.com`) and would have shown him
"Not on team" with no permissions — which would have broken approvals.
`loadSession` now looks up by auth user id first (`getMemberByAuthId`)
and falls back to email. The server-side role check
(`current_role()`) already matched by auth id, so RLS was never
affected; this fixes the client-side role display and controls.

## Setup the parent agent still has to do (nothing here is live yet)

Do these in order. Nothing below changes the app code.

1. **Run the migration** in the Supabase SQL editor:
   `supabase/migrations/20261210_access_requests.sql`. Verify with the
   two read-only queries at the bottom of the file (table exists, RLS
   on, 0 requests).
2. **Deploy the Edge Function** (Supabase CLI, from the repo):
   `supabase functions deploy access-requests`
3. **Set the function secrets** (CLI or Dashboard → Edge Functions →
   Secrets):
   - `RESEND_API_KEY` — from a Resend account (free tier is plenty:
     100 emails/day). Create it at resend.com.
   - `OWNER_EMAIL` — `rosseengraving@gmail.com`
   - `APP_URL` — `https://rosseengraving.github.io/rosse-engraving-hq/`
   - `RESEND_FROM` — a sender verified in Resend for production, e.g.
     `Rosse Engraving HQ <hq@rosseengraving.ca>` (requires verifying
     the domain in Resend). Until then the default
     `Rosse Engraving HQ <onboarding@resend.dev>` works as-is (Resend's
     test sender).
   The service key (`SUPABASE_SERVICE_ROLE_KEY`) and the project URL
   are built into Edge Functions — do not set them by hand.
4. **Dashboard → Authentication → Providers → Email:**
   - Turn OFF **"Allow new users to sign up"**, so this flow is the
     only way a new account is created. (The invite still works.)
   - Set **Email OTP Expiration** to `86400` (24 hours) so the invite
     link does not expire in an hour.
5. **Dashboard → Authentication → URL Configuration → Redirect URLs:**
   Add `https://rosseengraving.github.io/rosse-engraving-hq/` (and
   `http://localhost:5173/` for local dev). The invite link must land
   on an allowlisted URL or Supabase refuses it.
6. **(Optional) Dashboard → Authentication → Email Templates → Invite
   user:** the default template works. If Landon wants it in his
   voice, keep the `{{ .ConfirmationURL }}` button and the
   `{{ .Email }}` line; do not remove the confirmation link.

## What was tested

- **Build:** `npm run build` passes on dev (dist builds, PWA precache ok).
- **Edge Function pure logic:** 6/6 Node tests pass
  (`node --test supabase/functions/access-requests/test.mjs`):
  username valid/invalid, fake sign-in email matches the app
  convention (`rengrave@rosse-hq.local`), HTML escaping of requester
  input, the Landon notification email contains the request and the
  `#access-request=<id>` review link, and a hostile name is escaped.
- **Sign-in screen + request form (headless rig):** see the test
  section below / `docs/polish-program-findings.md` for the rig
  results. The request form renders on phone + PC; submitting with
  empty/invalid fields is blocked by the form; the sign-in field
  accepts a username or an email.
- **SQL:** the migration was reviewed, not run against the live
  database. It is idempotent (`if not exists` / `drop policy if
  exists`), so re-running it is safe.

## What still needs a real email / phone to verify

These cannot be verified in the headless rig (no real inbox, no real
phone, and the Edge Function is not deployed yet):

1. **End-to-end request → email → approve → invite → setup.** Needs
   the migration applied, the function deployed, the Resend key set,
   and the dashboard settings above. Then: submit a request as a
   test person, confirm Landon gets the email, approve from the email
   link, confirm the invite email arrives, click it, set a username
   and password, and confirm the new member signs in with the
   username and only sees their own (empty) orders + stock.
2. **Invite link expiry.** Confirm the link works within 24 hours
   and fails after expiry, and that a re-approve sends a fresh invite.
3. **Passkey setup after the invite flow.** Confirm the Face ID /
   fingerprint offer on the Setup success screen works on a real
   iPhone / Android phone, and that the new user can then sign in
   with it.
4. **The member lookup fix for Landon.** Confirm Landon signs in and
   sees Owner (not "Not on team") and can approve a request from
   People. This is the fix that makes approvals work for him.
5. **Resend sender.** Confirm the notification email lands in
   Landon's inbox (not spam) with the chosen `RESEND_FROM`. If it
   goes to spam, verify the domain in Resend first.

## Deliberate non-goals

- No one-click approve link from the email (see Security model).
- No decline email (the requester simply never gets a setup link).
- No CAPTCHA on the public request form. The form can only create a
  pending row; a flood grants nothing. Add one only if the pending
  list ever gets spammed.
- No role change for a requester before approval: the owner picks the
  final role at Approve time. After setup, the owner can change the
  role in People as before.
