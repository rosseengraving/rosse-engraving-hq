// Pure helpers for the access-requests Edge Function.
// No Deno or Supabase imports here, so this file can be unit-tested with
// plain Node (see test.mjs) as well as imported by index.ts.
// A username is the sign-in name. It maps to the internal sign-in address
// <username>@rosse-hq.local, exactly like Landon's own account, so it
// must be safe to put in an email local-part: lowercase letters, digits
// and underscore only, 3-20 characters.

export function normalizeUsername(username: string): string {
  return (username || '').trim().toLowerCase()
}

export function isValidUsername(username: string): boolean {
  return /^[a-z0-9_]{3,20}$/.test(normalizeUsername(username))
}

export function fakeEmailFor(username: string): string {
  return `${normalizeUsername(username)}@rosse-hq.local`
}

export function escapeHtml(s: string): string {
  return (s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function buildNotifyEmailSubject(name: string): string {
  return `Access request: ${name} wants to join Rosse Engraving HQ`
}

// The email Landon gets when someone requests access. Plain and direct.
// The link deep-links to the request in the app — it does NOT approve by
// itself; Landon must be signed in as owner and tap Approve.
export function buildNotifyEmailHtml(
  req: { name: string; email: string; requestedRole: string; requestedAt: string; id: string },
  appUrl: string,
): string {
  const name = escapeHtml(req.name)
  const email = escapeHtml(req.email)
  const role = escapeHtml(req.requestedRole)
  const when = escapeHtml(new Date(req.requestedAt).toLocaleString('en-CA', { timeZone: 'America/Edmonton' }))
  const link = `${appUrl}#access-request=${encodeURIComponent(req.id)}`
  return [
    `<p>Hi Landon,</p>`,
    `<p><strong>${name}</strong> (${email}) asked to join Rosse Engraving HQ.</p>`,
    `<p>Role they asked for: <strong>${role}</strong><br>Requested: ${when} (Edmonton time)</p>`,
    `<p><a href="${escapeHtml(link)}">Review this request in the app</a> — sign in as owner, then tap Approve or Decline on the People tab.</p>`,
    `<p>If you approve, they get an email to set up their own username and password. You never see or set their password.</p>`,
    `<p>— Rosse Engraving HQ</p>`,
  ].join('\n')
}
