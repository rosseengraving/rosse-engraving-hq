// Rosse Engraving HQ — Edge Function: access-requests
//
// One function, three actions (the JSON body carries `action`):
//   notify   — called by the app (anonymous) right after a visitor
//              submits the "Request access" form. Sends Landon an email
//              about the request (via Resend). One email per request:
//              it only sends when notified_at is still null, then stamps it.
//   approve  — called by the app with the OWNER's session. Checks the
//              caller really is the owner, sends a Supabase invite email
//              to the requester (inviteUserByEmail), and marks the
//              request approved. The invite link is single-use and
//              expires per the Email OTP Expiration setting.
//   complete — called by the app with the INVITEE's session, from the
//              Setup screen. Checks the caller has an approved request,
//              moves their sign-in email to <username>@rosse-hq.local
//              (so username sign-in works, exactly like Landon's account),
//              creates their member row (real email, username, auth_id,
//              approved role), and marks the request completed.
//
// Nothing here ever creates a password or sees one: the invitee sets
// their own password in the app with updateUser({ password }) before
// calling `complete`. Landon never sees or sets anyone's password.
//
// Deploy (parent agent, needs the Supabase CLI + a Resend API key):
//   supabase functions deploy access-requests
//   supabase secrets set RESEND_API_KEY=... OWNER_EMAIL=rosseengraving@gmail.com \
//     APP_URL=https://rosseengraving.github.io/rosse-engraving-hq/ \
//     RESEND_FROM="Rosse Engraving HQ <onboarding@resend.dev>"
//   (RESEND_FROM must be a sender verified in Resend for production;
//    onboarding@resend.dev is Resend's test sender and works as-is.)
// Dashboard settings that go with it (see docs/request-access-design.md):
//   - Auth > Providers > Email: turn OFF "Allow new users to sign up",
//     so this flow is the only way a new account is created.
//   - Auth > URL Configuration > Redirect URLs: add the APP_URL.
//   - Auth > Providers > Email > Email OTP Expiration: 86400 (24h) so
//     the invite link does not expire in an hour.
//
// Secrets used here (all from the function's environment, never in the
// repo or the app): SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (built-in),
// RESEND_API_KEY, OWNER_EMAIL, APP_URL, RESEND_FROM.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.120.0'
import {
  buildNotifyEmailHtml,
  buildNotifyEmailSubject,
  fakeEmailFor,
  isValidUsername,
  normalizeUsername,
} from './lib.ts'

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') || ''
const SERVICE_KEY =
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || Deno.env.get('SUPABASE_SECRET_KEY') || ''
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') || ''
const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY') || ''
const OWNER_EMAIL = Deno.env.get('OWNER_EMAIL') || 'rosseengraving@gmail.com'
const APP_URL =
  Deno.env.get('APP_URL') || 'https://rosseengraving.github.io/rosse-engraving-hq/'
const RESEND_FROM =
  Deno.env.get('RESEND_FROM') || 'Rosse Engraving HQ <onboarding@resend.dev>'

// The only origins allowed to call this function from a browser: the
// live app and local dev/preview. Anything else gets no CORS headers.
const ALLOWED_ORIGINS = new Set([
  'https://rosseengraving.github.io',
  'http://localhost:5173',
  'http://localhost:4173',
])

function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('Origin') || ''
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  }
  if (ALLOWED_ORIGINS.has(origin)) headers['Access-Control-Allow-Origin'] = origin
  return headers
}

function jsonResponse(
  req: Request,
  status: number,
  body: Record<string, unknown>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), 'Content-Type': 'application/json' },
  })
}

// The service-role client. Bypasses RLS. Server only — never shipped
// to the browser.
function adminClient() {
  return createClient(SUPABASE_URL, SERVICE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  })
}

// Who is calling, from their session token. Returns the auth user, or
// null when there is no valid session. Uses the anon key + the caller's
// own Authorization header, so this never trusts a user id from the body.
async function callerUser(req: Request) {
  const authHeader = req.headers.get('Authorization') || ''
  if (!authHeader.toLowerCase().startsWith('bearer ')) return null
  const client = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: authHeader } },
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  })
  const { data, error } = await client.auth.getUser()
  if (error || !data?.user) return null
  return data.user
}

// True when this auth user id is the owner, read with the service key
// (so it is not blocked by RLS on members).
async function isOwner(admin: ReturnType<typeof adminClient>, authId: string): Promise<boolean> {
  const { data, error } = await admin
    .from('members')
    .select('role')
    .eq('auth_id', authId)
    .maybeSingle()
  if (error || !data) return false
  return data.role === 'owner'
}

// --- action: notify -------------------------------------------------------
// Email Landon about a new request. One email per request (guarded by
// notified_at). Called by the app right after the anonymous insert.
async function handleNotify(req: Request, body: Record<string, unknown>) {
  const requestId = typeof body.requestId === 'string' ? body.requestId : ''
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
  if (!requestId && !email) {
    return jsonResponse(req, 400, { error: 'requestId or email is required.' })
  }
  // Email is best-effort: when no Resend key is set (e.g. the owner has
  // not added one yet), the request is still saved and the owner sees it
  // in People. Return success so the app does not show an error.
  if (!RESEND_API_KEY) {
    return jsonResponse(req, 200, { ok: true, emailSkipped: true })
  }
  const admin = adminClient()
  // The app inserts anonymously and does not select the row back (anon
  // has no SELECT policy on this table, by design), so it calls notify
  // with the requester's email. Look the pending request up by email;
  // the unique index guarantees at most one live request per email.
  let request: Record<string, unknown> | null = null
  if (requestId) {
    const byId = await admin
      .from('access_requests')
      .select('id, name, email, requested_role, requested_at, status, notified_at')
      .eq('id', requestId)
      .maybeSingle()
    if (!byId.error && byId.data) request = byId.data as Record<string, unknown>
  } else if (email) {
    const byEmail = await admin
      .from('access_requests')
      .select('id, name, email, requested_role, requested_at, status, notified_at')
      .ilike('email', email)
      .eq('status', 'pending')
      .maybeSingle()
    if (!byEmail.error && byEmail.data) request = byEmail.data as Record<string, unknown>
  }
  if (!request) return jsonResponse(req, 404, { error: 'Request not found.' })
  if (request.status !== 'pending') {
    return jsonResponse(req, 200, { ok: true, alreadySent: true })
  }
  if (request.notified_at) {
    return jsonResponse(req, 200, { ok: true, alreadySent: true })
  }

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: RESEND_FROM,
      to: [OWNER_EMAIL],
      subject: buildNotifyEmailSubject(request.name),
      html: buildNotifyEmailHtml(
        {
          name: request.name,
          email: request.email,
          requestedRole: request.requested_role,
          requestedAt: request.requested_at,
          id: request.id,
        },
        APP_URL,
      ),
    }),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    console.error('Resend failed:', res.status, text)
    return jsonResponse(req, 502, { error: 'Could not send the email. The request is still saved.' })
  }
  // Stamp it so this request is only ever emailed once, even if the
  // app calls notify again.
  await admin
    .from('access_requests')
    .update({ notified_at: new Date().toISOString() })
    .eq('id', request.id as string)
  return jsonResponse(req, 200, { ok: true })
}

// --- action: approve ------------------------------------------------------
// Owner approves a pending request. Sends the Supabase invite email to
// the requester and marks the request approved. Idempotent: approving
// an already-approved request returns the existing invite, it does not
// send a second invite.
async function handleApprove(req: Request, body: Record<string, unknown>) {
  const user = await callerUser(req)
  if (!user) return jsonResponse(req, 401, { error: 'Sign in first.' })
  const admin = adminClient()
  if (!(await isOwner(admin, user.id))) {
    return jsonResponse(req, 403, { error: 'Only the owner can approve access.' })
  }
  const requestId = typeof body.requestId === 'string' ? body.requestId : ''
  const role = typeof body.role === 'string' ? body.role : ''
  if (!requestId) return jsonResponse(req, 400, { error: 'requestId is required.' })
  if (!['owner', 'co_owner', 'sales'].includes(role)) {
    return jsonResponse(req, 400, { error: 'Pick a role: Owner, Co-owner or Sales.' })
  }

  const { data: request, error: reqError } = await admin
    .from('access_requests')
    .select('id, name, email, status, invited_auth_id')
    .eq('id', requestId)
    .maybeSingle()
  if (reqError || !request) return jsonResponse(req, 404, { error: 'Request not found.' })
  if (request.status === 'approved' && request.invited_auth_id) {
    // Already approved: hand back a fresh setup link instead of sending
    // another invite email (see the fallback note below).
    const { data: link } = await admin.auth.admin.generateLink({
      type: 'magiclink',
      email: request.email,
      options: { redirectTo: APP_URL },
    })
    return jsonResponse(req, 200, {
      ok: true,
      alreadyApproved: true,
      invitedAuthId: request.invited_auth_id,
      emailSent: false,
      setupLink: link?.properties?.action_link || '',
    })
  }
  if (request.status !== 'pending') {
    return jsonResponse(req, 400, { error: `This request is already ${request.status}.` })
  }

  // Do not invite someone who is already on the team.
  const { data: existingMember } = await admin
    .from('members')
    .select('id')
    .ilike('email', request.email)
    .maybeSingle()
  if (existingMember) {
    return jsonResponse(req, 400, { error: 'That email is already on the team.' })
  }

  // Supabase sends the invite email. The link lands on the app, where
  // the invitee sets a password and picks a username. The invite is
  // single-use and expires per the Email OTP Expiration setting.
  // NOTE: user_metadata from the invite is NOT trusted for membership —
  // the member row is written by `complete` after the invitee proves
  // they own the email by clicking the link.
  const { data: invite, error: inviteError } = await admin.auth.admin.inviteUserByEmail(
    request.email,
    {
      redirectTo: APP_URL,
      data: { access_request_id: request.id, name: request.name },
    },
  )
  // No custom email sender is set up yet, and Supabase's built-in mailer
  // will not email people outside the project team — so the invite email
  // fails for exactly the people being invited. When that happens, make
  // the same single-use setup link without sending email and hand it back
  // to the owner, who sends it to the person himself (text or email).
  // Once a real sender (Resend SMTP) is configured, the email path above
  // starts working and this fallback stops triggering.
  let invitedAuthId = invite?.user?.id || ''
  let setupLink = ''
  let emailSent = !!invitedAuthId
  if (!invitedAuthId) {
    console.error('inviteUserByEmail failed:', inviteError?.message)
    const { data: link, error: linkError } = await admin.auth.admin.generateLink({
      type: 'invite',
      email: request.email,
      options: {
        redirectTo: APP_URL,
        data: { access_request_id: request.id, name: request.name },
      },
    })
    if (linkError || !link?.user?.id || !link?.properties?.action_link) {
      console.error('generateLink (invite) failed:', linkError?.message)
      return jsonResponse(req, 502, { error: 'Could not create the invite. Try again.' })
    }
    invitedAuthId = link.user.id
    setupLink = link.properties.action_link
    emailSent = false
  }

  const { error: updateError } = await admin
    .from('access_requests')
    .update({
      status: 'approved',
      approved_role: role,
      decided_at: new Date().toISOString(),
      decided_by: user.id,
      invited_auth_id: invitedAuthId,
      invite_sent_at: new Date().toISOString(),
    })
    .eq('id', requestId)
    .eq('status', 'pending')
  if (updateError) {
    // The invite went out but the status did not stick (e.g. Landon
    // tapped Approve twice at once). Surface it — the request can be
    // re-approved safely, and approve is idempotent above.
    console.error('approve status update failed:', updateError.message)
    return jsonResponse(req, 502, { error: 'The invite was created but the request was not marked approved. Try again.' })
  }
  return jsonResponse(req, 200, { ok: true, invitedAuthId, emailSent, setupLink })
}

// --- action: link ---------------------------------------------------------
// Owner only. Fresh setup link for an invite that was already approved
// (the first link expired, or the email never arrived). The invitee's
// account already exists, so this is a magic link to the same setup
// screen. Generating a new link does not send any email.
async function handleLink(req: Request, body: Record<string, unknown>) {
  const user = await callerUser(req)
  if (!user) return jsonResponse(req, 401, { error: 'Sign in first.' })
  const admin = adminClient()
  if (!(await isOwner(admin, user.id))) {
    return jsonResponse(req, 403, { error: 'Only the owner can get a setup link.' })
  }
  const requestId = typeof body.requestId === 'string' ? body.requestId : ''
  if (!requestId) return jsonResponse(req, 400, { error: 'requestId is required.' })
  const { data: request, error: reqError } = await admin
    .from('access_requests')
    .select('id, name, email, status')
    .eq('id', requestId)
    .maybeSingle()
  if (reqError || !request) return jsonResponse(req, 404, { error: 'Request not found.' })
  if (request.status !== 'approved') {
    return jsonResponse(req, 400, { error: 'That invite is not waiting on setup.' })
  }
  const { data: link, error: linkError } = await admin.auth.admin.generateLink({
    type: 'magiclink',
    email: request.email,
    options: { redirectTo: APP_URL },
  })
  if (linkError || !link?.properties?.action_link) {
    console.error('generateLink (magiclink) failed:', linkError?.message)
    return jsonResponse(req, 502, { error: 'Could not create a setup link. Try again.' })
  }
  await admin
    .from('access_requests')
    .update({ invite_sent_at: new Date().toISOString() })
    .eq('id', requestId)
    .eq('status', 'approved')
  return jsonResponse(req, 200, { ok: true, setupLink: link.properties.action_link })
}

// --- action: complete -----------------------------------------------------
// The invitee finishes setup. Moves their sign-in email to
// <username>@rosse-hq.local (so username sign-in works, exactly like
// Landon's account), creates their member row, and marks the request
// completed. Idempotent: if the member row already exists for this
// auth user, it returns it instead of duplicating it.
async function handleComplete(req: Request, body: Record<string, unknown>) {
  const user = await callerUser(req)
  if (!user) return jsonResponse(req, 401, { error: 'Sign in first.' })
  const username = normalizeUsername(typeof body.username === 'string' ? body.username : '')
  if (!isValidUsername(username)) {
    return jsonResponse(req, 400, {
      error: 'Pick a username with 3 to 20 letters, numbers or underscores.',
    })
  }
  const admin = adminClient()

  // The approved request for this invite. Look it up by the invited
  // auth id first (still works after the sign-in email is changed),
  // falling back to the email the invite was sent to.
  let request: Record<string, unknown> | null = null
  const byAuthId = await admin
    .from('access_requests')
    .select('id, name, email, status, approved_role, invited_auth_id')
    .eq('invited_auth_id', user.id)
    .eq('status', 'approved')
    .maybeSingle()
  if (!byAuthId.error && byAuthId.data) {
    request = byAuthId.data as Record<string, unknown>
  } else if (user.email) {
    const byEmail = await admin
      .from('access_requests')
      .select('id, name, email, status, approved_role, invited_auth_id')
      .ilike('email', user.email)
      .eq('status', 'approved')
      .maybeSingle()
    if (!byEmail.error && byEmail.data) request = byEmail.data as Record<string, unknown>
  }
  if (!request) {
    return jsonResponse(req, 403, { error: 'No approved access request was found for this account.' })
  }

  // Already finished? Return the existing member instead of duplicating.
  const { data: existingMember } = await admin
    .from('members')
    .select('id, email, username, name, role, auth_id')
    .eq('auth_id', user.id)
    .maybeSingle()
  if (existingMember) {
    return jsonResponse(req, 200, { ok: true, alreadyCompleted: true, member: existingMember })
  }

  // Username must be free.
  const { data: taken } = await admin
    .from('members')
    .select('id')
    .eq('username', username)
    .maybeSingle()
  if (taken) {
    return jsonResponse(req, 400, { error: 'That username is already taken. Pick another.' })
  }

  const fakeEmail = fakeEmailFor(username)
  // Move the sign-in email to the internal address and mark it
  // confirmed, so no confirmation email is sent to an address that
  // does not exist. The member row below keeps the REAL email, so
  // the team still has their contact details.
  const { error: emailError } = await admin.auth.admin.updateUserById(user.id, {
    email: fakeEmail,
    email_confirm: true,
  })
  if (emailError) {
    console.error('updateUserById (email) failed:', emailError.message)
    return jsonResponse(req, 502, { error: 'Could not set up the username. Try again.' })
  }

  const { data: member, error: memberError } = await admin
    .from('members')
    .insert({
      email: user.email,
      username,
      auth_id: user.id,
      name: request.name,
      role: request.approved_role || 'sales',
    })
    .select('id, email, username, name, role, auth_id')
    .single()
  if (memberError || !member) {
    console.error('member insert failed:', memberError?.message)
    return jsonResponse(req, 502, { error: 'Could not finish setting up your account. Try again.' })
  }

  await admin
    .from('access_requests')
    .update({ status: 'completed', completed_at: new Date().toISOString() })
    .eq('id', request.id)
    .eq('status', 'approved')

  return jsonResponse(req, 200, { ok: true, member })
}

// --- router ---------------------------------------------------------------
Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders(req) })
  }
  if (req.method !== 'POST') {
    return jsonResponse(req, 405, { error: 'Use POST.' })
  }
  let body: Record<string, unknown>
  try {
    body = (await req.json()) as Record<string, unknown>
  } catch {
    return jsonResponse(req, 400, { error: 'Send a JSON body with an action.' })
  }
  const action = typeof body.action === 'string' ? body.action : ''
  if (action === 'notify') return await handleNotify(req, body)
  if (action === 'approve') return await handleApprove(req, body)
  if (action === 'link') return await handleLink(req, body)
  if (action === 'complete') return await handleComplete(req, body)
  return jsonResponse(req, 400, { error: 'Unknown action. Use notify, approve, link or complete.' })
})
