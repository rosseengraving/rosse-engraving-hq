// Tests for the access-requests Edge Function pure helpers (lib.ts).
// Run: node --test supabase/functions/access-requests/test.mjs
// These cover the username rules, the internal sign-in address, HTML
// escaping, and the Landon notification email. The Supabase/Resend/Deno
// parts of index.ts are not executed here — they need the deployed
// function and real services (see docs/request-access-design.md).
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildNotifyEmailHtml,
  buildNotifyEmailSubject,
  escapeHtml,
  fakeEmailFor,
  isValidUsername,
  normalizeUsername,
} from './lib.ts'

test('username: valid names pass', () => {
  for (const good of ['charlene', 'wade1', 'mom_2', 'abc', 'a'.repeat(20)]) {
    assert.equal(isValidUsername(good), true, good)
  }
})

test('username: bad names fail', () => {
  for (const bad of ['', 'ab', 'a'.repeat(21), 'has space', 'has-dash', 'has.dot', 'UPPER', 'café', 'a/b']) {
    // 'UPPER' normalizes to 'upper' (valid) — it is not in the bad list
    // by accident; it is listed here to pin the behaviour: uppercase is
    // lowercased, so it passes. Assert that separately below.
    if (bad === 'UPPER') continue
    assert.equal(isValidUsername(bad), false, bad)
  }
  assert.equal(isValidUsername('UPPER'), true, 'uppercase is lowercased, not rejected')
  assert.equal(normalizeUsername('  Charlene_2 '), 'charlene_2')
})

test('fake sign-in email matches the app convention', () => {
  assert.equal(fakeEmailFor('Rengrave'), 'rengrave@rosse-hq.local')
  assert.equal(fakeEmailFor('  Wade_1 '), 'wade_1@rosse-hq.local')
})

test('HTML escaping keeps requester input out of the markup', () => {
  assert.equal(escapeHtml('<script>alert(1)</script>'), '&lt;script&gt;alert(1)&lt;/script&gt;')
  assert.equal(escapeHtml('a & b "c"'), 'a &amp; b &quot;c&quot;')
})

test('Landon notification email contains the request and the review link', () => {
  const html = buildNotifyEmailHtml(
    {
      name: 'Test Person',
      email: 'test@example.com',
      requestedRole: 'sales',
      requestedAt: '2026-12-10T12:00:00Z',
      id: '11111111-2222-3333-4444-555555555555',
    },
    'https://rosseengraving.github.io/rosse-engraving-hq/',
  )
  assert.match(html, /Test Person/)
  assert.match(html, /test@example\.com/)
  assert.match(html, /sales/)
  assert.match(html, /#access-request=11111111-2222-3333-4444-555555555555/)
  assert.match(html, /set up their own username and password/)
  assert.equal(buildNotifyEmailSubject('Test Person'), 'Access request: Test Person wants to join Rosse Engraving HQ')
})

test('notification email escapes a hostile name', () => {
  const html = buildNotifyEmailHtml(
    {
      name: '<img src=x onerror=alert(1)>',
      email: 'a@b.com',
      requestedRole: 'sales',
      requestedAt: '2026-12-10T12:00:00Z',
      id: 'id-1',
    },
    'https://rosseengraving.github.io/rosse-engraving-hq/',
  )
  assert.doesNotMatch(html, /<img src=x/)
  assert.match(html, /&lt;img src=x/)
})
