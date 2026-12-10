#!/usr/bin/env node
/**
 * Offline tests for scripts/stock-sync/sync.mjs.
 * No network, no credentials, no live Supabase, no live Sheet.
 * Run:  node --test scripts/stock-sync/test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync, createVerify } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { reconcile, buildServiceAccountJwt, normalizeName, SupabaseClient, SheetsClient } from './sync.mjs'

const mapping = JSON.parse(readFileSync(new URL('./mapping.json', import.meta.url), 'utf8'))
const fixtures = JSON.parse(readFileSync(new URL('./fixtures/real-data-2026-12-10.json', import.meta.url), 'utf8'))
const TODAY = '2026-12-10'

const clone = (o) => JSON.parse(JSON.stringify(o))

// A world where everything is already in sync: the app has all six
// sheet items (tumblers split by colour, the rest as single rows).
function inSyncWorld() {
  const appRows = [
    ...clone(fixtures.appRows),
    { id: 3, item: 'Business Card Blanks', colour: null, on_hand: 100, updated_at: '2026-12-10T00:00:00+00:00' },
    { id: 4, item: 'Slate Coasters', colour: null, on_hand: 29, updated_at: '2026-12-10T00:00:00+00:00' },
    { id: 5, item: 'Key Chain Blanks', colour: null, on_hand: 19, updated_at: '2026-12-10T00:00:00+00:00' },
    { id: 6, item: 'Pen Blanks', colour: null, on_hand: 8, updated_at: '2026-12-10T00:00:00+00:00' },
    { id: 7, item: 'Coaster holder', colour: null, on_hand: 3, updated_at: '2026-12-10T00:00:00+00:00' },
  ]
  // NOTE: the real sheet as read 2026-12-10 says 30 tumblers while the
  // app says 31 — that live discrepancy is covered by the dedicated
  // 'real-world first look' test below, so the in-sync world uses 31.
  const sheetRows = clone(fixtures.sheetRows)
  sheetRows.find((r) => r.row === 7).stock = 31
  return { appRows, sheetRows, stateRows: clone(fixtures.stateRows) }
}

function run(world) {
  return reconcile({ ...world, today: TODAY, mapping })
}

test('in sync: empty plan, baseline untouched', () => {
  const { plan, newState } = run(inSyncWorld())
  assert.deepEqual(plan.appUpdates, [])
  assert.deepEqual(plan.appInserts, [])
  assert.deepEqual(plan.sheetWrites, [])
  assert.deepEqual(plan.conflicts, [])
  assert.deepEqual(plan.notices, [])
  assert.equal(newState.length, 6)
})

test('app-only change: one tumbler colour drops -> sheet total is the sum', () => {
  const w = inSyncWorld()
  w.appRows.find((r) => r.id === 1).on_hand = 22 // black 24 -> 22
  const { plan } = run(w)
  assert.deepEqual(plan.appUpdates, [])
  assert.deepEqual(plan.conflicts, [])
  // Sheet E7 = 22 + 7 = 29. Decrease, so NO Last Restocked stamp.
  assert.deepEqual(plan.sheetWrites, [{ row: 7, col: 'E', value: 29 }])
})

test('app-only restock: count goes UP -> sheet gets the total AND Last Restocked', () => {
  const w = inSyncWorld()
  w.appRows.find((r) => r.id === 2).on_hand = 12 // purple 7 -> 12
  const { plan } = run(w)
  assert.deepEqual(plan.sheetWrites, [
    { row: 7, col: 'E', value: 36 },
    { row: 7, col: 'K', value: TODAY },
  ])
})

test('sheet-only change: slate coasters 29 -> 25 flows into the app', () => {
  const w = inSyncWorld()
  w.sheetRows.find((r) => r.row === 6).stock = 25
  const { plan } = run(w)
  assert.deepEqual(plan.appUpdates, [{ id: 4, on_hand: 25 }])
  assert.deepEqual(plan.sheetWrites, [])
})

test('both sides changed differently: conflict, nothing written', () => {
  const w = inSyncWorld()
  w.appRows.find((r) => r.id === 5).on_hand = 18
  w.sheetRows.find((r) => r.row === 8).stock = 15
  const { plan, newState } = run(w)
  assert.equal(plan.conflicts.length, 1)
  assert.equal(plan.conflicts[0].key, 'item:key chain blanks')
  assert.deepEqual(plan.appUpdates, [])
  assert.deepEqual(plan.sheetWrites, [])
  // Baseline is NOT moved, so the conflict resurfaces next run.
  assert.equal(newState.find((s) => s.key === 'item:key chain blanks').last_synced_on_hand, 19)
})

test('both sides changed to the SAME value: converges, baseline moves', () => {
  const w = inSyncWorld()
  w.appRows.find((r) => r.id === 5).on_hand = 15
  w.sheetRows.find((r) => r.row === 8).stock = 15
  const { plan, newState } = run(w)
  assert.deepEqual(plan.conflicts, [])
  assert.deepEqual(plan.appUpdates, [])
  assert.deepEqual(plan.sheetWrites, [])
  assert.equal(newState.find((s) => s.key === 'item:key chain blanks').last_synced_on_hand, 15)
})

test('sheet-only tumbler change is AMBIGUOUS: never pushed to the app', () => {
  const w = inSyncWorld()
  w.sheetRows.find((r) => r.row === 7).stock = 28 // sheet 31 -> 28, app still 31
  const { plan } = run(w)
  assert.equal(plan.conflicts.length, 1)
  assert.match(plan.conflicts[0].detail, /colour/)
  assert.deepEqual(plan.appUpdates, [])
  assert.deepEqual(plan.sheetWrites, [])
})

test('real-world first look: sheet says 30 tumblers, app says 31, no baseline yet -> conflict, no writes', () => {
  // This is the actual state as read 2026-12-10: the sheet is stale
  // (last modified 2026-09-22) and the app is newer (2026-12-09).
  const { plan } = reconcile({
    appRows: clone(fixtures.appRows),
    sheetRows: clone(fixtures.sheetRows),
    stateRows: [],
    today: TODAY,
    mapping,
  })
  const tumblerConflict = plan.conflicts.find((c) => c.key === 'agg:20oz tumbler')
  assert.ok(tumblerConflict, 'expected a tumbler conflict with no baseline')
  assert.deepEqual(plan.sheetWrites, [])
  assert.deepEqual(plan.appUpdates, [])
})

test('new item on the sheet appears in the app', () => {
  const w = inSyncWorld()
  w.sheetRows.find((r) => r.row === 11).item = 'Acrylic Sheets 12x12'
  w.sheetRows.find((r) => r.row === 11).stock = 24
  const { plan } = run(w)
  assert.deepEqual(plan.appInserts, [{ item: 'Acrylic Sheets 12x12', colour: null, on_hand: 24 }])
})

test('new item in the app gets the first blank sheet row, formulas untouched', () => {
  const w = inSyncWorld()
  w.appRows.push({ id: 8, item: 'Wine Tumbler', colour: 'Black', on_hand: 5, updated_at: '2026-12-10T00:00:00+00:00' })
  const { plan } = run(w)
  // Only B (name) and E (count). H/I/L formulas in row 11 are never written.
  assert.deepEqual(plan.sheetWrites, [
    { row: 11, col: 'B', value: 'Wine Tumbler' },
    { row: 11, col: 'E', value: 5 },
  ])
  assert.ok(!plan.sheetWrites.some((x) => ['H', 'I', 'L'].includes(x.col)))
})

test('rename on the sheet: exactly one renamed row propagates to the app', () => {
  const w = inSyncWorld()
  w.sheetRows.find((r) => r.row === 6).item = 'Slate Coasters 4in'
  const { plan } = run(w)
  assert.deepEqual(plan.appRenames, [{ id: 4, item: 'Slate Coasters 4in' }])
  assert.deepEqual(plan.appInserts, [])
  assert.deepEqual(plan.notices, [])
})

test('two renamed rows at once: NO rename, flagged for a human', () => {
  const w = inSyncWorld()
  w.sheetRows.find((r) => r.row === 6).item = 'Slate Coasters 4in'
  w.sheetRows.find((r) => r.row === 9).item = 'Pen Blanks Deluxe'
  const { plan } = run(w)
  assert.deepEqual(plan.appRenames, [])
  assert.deepEqual(plan.appInserts, [])
  assert.equal(plan.notices.length, 1)
  assert.match(plan.notices[0].detail, /shifted/)
})

test('delete is never synced: app row deleted -> sheet row kept + flagged', () => {
  const w = inSyncWorld()
  w.appRows = w.appRows.filter((r) => r.id !== 6) // Pen Blanks gone from app
  const { plan } = run(w)
  assert.deepEqual(plan.appUpdates, [])
  assert.deepEqual(plan.sheetWrites, [])
  assert.equal(plan.notices.length, 1)
  assert.match(plan.notices[0].detail, /deleted in the app/)
})

test('sheet row blanked -> app row kept + flagged', () => {
  const w = inSyncWorld()
  const row = w.sheetRows.find((r) => r.row === 9)
  row.item = null
  row.stock = null
  const { plan } = run(w)
  assert.deepEqual(plan.appUpdates, [])
  assert.deepEqual(plan.sheetWrites, [])
  assert.equal(plan.notices.length, 1)
  assert.match(plan.notices[0].detail, /removed from the sheet/)
})

test('sheet full: new app item with no blank row is flagged, not forced in', () => {
  const w = inSyncWorld()
  for (const r of w.sheetRows.filter((x) => x.row >= 11)) {
    r.item = `Filler ${r.row}`
    r.stock = 1
  }
  // Fillers are new sheet items -> they become app inserts; the app's
  // own new item then has nowhere to go.
  w.appRows.push({ id: 8, item: 'Wine Tumbler', colour: 'Black', on_hand: 5, updated_at: '2026-12-10T00:00:00+00:00' })
  const { plan } = run(w)
  assert.ok(plan.notices.some((n) => /nowhere to go/.test(n.detail)))
  assert.ok(!plan.sheetWrites.some((x) => x.value === 'Wine Tumbler'))
})

test('normalizeName: case and spacing do not break matching', () => {
  assert.equal(normalizeName('  Slate   Coasters '), 'slate coasters')
  assert.equal(normalizeName('Cups / Tumblers'), 'cups / tumblers')
})

test('service-account JWT: builds a verifiable RS256 token (offline)', () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const jwt = buildServiceAccountJwt({
    clientEmail: 'sync@test.iam.gserviceaccount.com',
    privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    scope: 'https://www.googleapis.com/auth/spreadsheets',
    nowMs: 1_700_000_000_000,
  })
  const [h, p, sig] = jwt.split('.')
  const header = JSON.parse(Buffer.from(h, 'base64url').toString())
  const payload = JSON.parse(Buffer.from(p, 'base64url').toString())
  assert.equal(header.alg, 'RS256')
  assert.equal(payload.iss, 'sync@test.iam.gserviceaccount.com')
  assert.equal(payload.aud, 'https://oauth2.googleapis.com/token')
  assert.equal(payload.exp - payload.iat, 3600)
  const ok = createVerify('RSA-SHA256').update(`${h}.${p}`).verify(publicKey, Buffer.from(sig, 'base64url'))
  assert.equal(ok, true)
})

test('SupabaseClient: listStock builds the right REST call (stubbed fetch)', async () => {
  const calls = []
  const fakeFetch = async (url, opts) => {
    calls.push({ url, opts })
    return { ok: true, json: async () => [{ id: 1, item: '20oz tumbler', colour: 'Black', on_hand: 24 }] }
  }
  const client = new SupabaseClient('https://xyzcompany.supabase.co/', 'svc-key', fakeFetch)
  const rows = await client.listStock()
  assert.equal(rows.length, 1)
  assert.match(calls[0].url, /\/rest\/v1\/stock_items\?select=/)
  assert.equal(calls[0].opts.headers.Authorization, 'Bearer svc-key')
  assert.equal(calls[0].opts.headers.apikey, 'svc-key')
})

test('SheetsClient: readInventory maps the B4:L17 range to rows (stubbed fetch)', async () => {
  const sa = {
    client_email: 'sync@test.iam.gserviceaccount.com',
    private_key: generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' }),
  }
  const calls = []
  const fakeFetch = async (url, opts) => {
    calls.push(url)
    if (String(url).includes('oauth2.googleapis.com')) {
      return { ok: true, json: async () => ({ access_token: 'fake-token', expires_in: 3600 }) }
    }
    return {
      ok: true,
      json: async () => ({
        values: [
          ['Material / Item', 'Category', 'Unit of Measure', 'Current Stock', 'Reorder Point', 'Reorder Qty', 'Cost per Unit ($)', 'Total Value on Hand ($)', 'Supplier / Order Link', 'Last Restocked', 'Status'],
          ['Slate Coasters', 'Slate Coasters', 'coaster', 29, 10, 50, 1.36, 39.47, 'Bulk Order Here', null, 'OK'],
          [null, null, null, null, null, null, 0, null, null, null, null],
        ],
      }),
    }
  }
  const client = new SheetsClient(sa, fakeFetch)
  const rows = await client.readInventory('sheet-id-here', mapping)
  assert.equal(rows.length, 2)
  assert.equal(rows[0].row, 5)
  assert.equal(rows[0].item, 'Slate Coasters')
  assert.equal(rows[0].stock, 29)
  assert.equal(rows[1].row, 6)
  assert.equal(rows[1].item, null) // blank template row
  assert.match(calls[1], /Materials%20Inventory!B4%3AL17/)
})
