#!/usr/bin/env node
/**
 * stock-sync — two-way sync between the Rosse Engraving HQ PWA
 * (Supabase `stock_items`) and the "Estimate Sheet & Stock" Google Sheet
 * (tab "Materials Inventory").
 *
 * Zero dependencies. Node 20+ (uses global fetch + node:crypto).
 *
 * Credentials come ONLY from environment variables — never hardcoded,
 * never written to a file, never printed in logs:
 *   SUPABASE_URL                  e.g. https://xyzcompany.supabase.co
 *   SUPABASE_SERVICE_KEY          the service_role key (bypasses RLS;
 *                                 the sync has no user session, so the
 *                                 anon key cannot write stock)
 *   GOOGLE_SERVICE_ACCOUNT_JSON   the service-account key JSON as one
 *                                 string (or GOOGLE_SERVICE_ACCOUNT_JSON_B64)
 *   GOOGLE_SHEET_ID               the native Google Sheet id (NOT the
 *                                 .xlsx — see docs/stock-sync-design.md)
 *
 * Flags:
 *   --dry-run        plan + log, write nothing anywhere
 *   --init-baseline  record current values as the baseline, write nothing
 *                    to either side (first-run setup; run AFTER the
 *                    tumbler 30-vs-31 discrepancy is settled by hand)
 *   --check          read-only; exit 1 if any conflict / ambiguous item /
 *                    manual-review notice is pending, else exit 0
 *   --state-file PATH  use a local JSON file for sync state instead of
 *                    the Supabase `stock_sync_state` table (local testing)
 *
 * Exit codes: 0 ok (or dry-run/check clean), 1 error, 2 conflicts or
 * manual-review items pending (only with --check).
 *
 * What the sync NEVER does:
 *   - never deletes a row on either side, never blanks a row
 *   - never writes sheet columns H (Cost per Unit), I (Total Value) or
 *     L (Status) — those are formulas and recalculate themselves
 *   - never touches any tab other than "Materials Inventory"
 *   - never writes a sheet tumbler total into the app (ambiguous split)
 *   - never overwrites a value both sides changed (conflict: log + skip)
 *
 * Layout of the file: pure logic first (reconcile — unit-tested in
 * test.mjs with no network), adapters second (Supabase REST, Google
 * Sheets API via service-account JWT), main() last.
 */

import { readFileSync } from 'node:fs'
import { createSign } from 'node:crypto'
import { fileURLToPath } from 'node:url'

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

export function normalizeName(name) {
  return String(name ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
}

function todayIn(tz) {
  // Plain YYYY-MM-DD date in the given timezone (Landon's day, not UTC).
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
}

function logLine(obj) {
  console.log(JSON.stringify({ ts: new Date().toISOString(), ...obj }))
}

// ---------------------------------------------------------------------------
// Mapping config
// ---------------------------------------------------------------------------

export function loadMapping(path) {
  return JSON.parse(readFileSync(path, 'utf8'))
}

// ---------------------------------------------------------------------------
// PURE RECONCILE — no network, no disk. Tested in test.mjs.
// Inputs:
//   appRows:   [{ id, item, colour, on_hand, updated_at }]  (Supabase)
//   sheetRows: [{ row, item, category, unit, stock, reorderPoint,
//                 reorderQty, supplier, lastRestocked }]     (tab rows 5-17;
//                 `stock` is a number or null when the cell is blank)
//   stateRows: [{ key, last_synced_on_hand, last_synced_at, sheet_row,
//                 app_ids, kind }]  (last successful sync baseline)
//   opts:      { today: 'YYYY-MM-DD', mapping }
// Returns { plan, newState, log } where plan is:
//   { appUpdates:   [{ id, on_hand }],            // write to Supabase
//     appInserts:   [{ item, colour, on_hand }],  // insert into Supabase
//     appRenames:   [{ id, item }],               // rename in Supabase
//     sheetWrites:  [{ row, col, value }],        // values.update cells
//     conflicts:    [{ key, appValue, sheetValue, detail }],
//     notices:      [{ key, detail }] }           // needs a human, no write
// ---------------------------------------------------------------------------

export function reconcile({ appRows, sheetRows, stateRows, today, mapping }) {
  const plan = {
    appUpdates: [],
    appInserts: [],
    appRenames: [],
    sheetWrites: [],
    conflicts: [],
    notices: [],
  }
  const log = []
  const stateByKey = new Map((stateRows || []).map((s) => [s.key, { ...s }]))
  const newState = new Map(stateByKey) // mutated as the plan is built

  const aggregates = mapping.aggregates || []
  const aggByAppItem = new Map(
    aggregates.map((a) => [normalizeName(a.appItem), a])
  )

  // --- group the app rows -------------------------------------------------
  // aggKey -> { sheetName, rows[] } ; singleKey -> row
  const aggGroups = new Map() // aggKey -> { sheetName, rows }
  const singleApp = new Map() // key 'item:<name>' -> row
  for (const r of appRows || []) {
    const agg = aggByAppItem.get(normalizeName(r.item))
    if (agg) {
      const k = `agg:${normalizeName(agg.appItem)}`
      if (!aggGroups.has(k)) aggGroups.set(k, { sheetName: agg.sheetName, rows: [] })
      aggGroups.get(k).rows.push(r)
    } else if (r.item) {
      singleApp.set(`item:${normalizeName(r.item)}`, r)
    }
  }

  // --- index the sheet rows ----------------------------------------------
  // Named rows only. Blank rows (no item in col B) are free slots for
  // new items. Row 19 (example) and row 20 (TOTAL) are outside 5-17
  // and are never read here.
  const sheetByKey = new Map() // key -> sheet row object
  const sheetByRow = new Map() // row number -> sheet row object
  const blankRows = []
  for (const r of sheetRows || []) {
    sheetByRow.set(r.row, r)
    if (!r.item || !String(r.item).trim()) {
      blankRows.push(r.row)
      continue
    }
    const agg = aggregates.find(
      (a) => normalizeName(a.sheetName) === normalizeName(r.item)
    )
    if (agg) sheetByKey.set(`agg:${normalizeName(agg.appItem)}`, r)
    else sheetByKey.set(`item:${normalizeName(r.item)}`, r)
  }

  // --- rename / row-shift detection --------------------------------------
  // A key whose last-known sheet row now holds a DIFFERENT name is a
  // rename candidate. Exactly one candidate => rename. More than one,
  // or a key whose row vanished => rows were inserted/deleted in the
  // middle and row numbers can no longer be trusted: flag it, take no
  // rename action, and do not create app rows for the candidate names
  // this run (they may be the same items shifted down).
  const renameCandidates = []
  for (const [key, st] of stateByKey) {
    if (!st.sheet_row) continue
    const rowNow = sheetByRow.get(st.sheet_row)
    if (!rowNow || !rowNow.item) continue // blanked/deleted: handled below
    const rowKey = aggByAppItem.size && aggregates.some(
      (a) => normalizeName(a.sheetName) === normalizeName(rowNow.item)
    )
      ? `agg:${normalizeName(aggregates.find((a) => normalizeName(a.sheetName) === normalizeName(rowNow.item)).appItem)}`
      : `item:${normalizeName(rowNow.item)}`
    if (rowKey !== key) renameCandidates.push({ key, row: st.sheet_row, newName: rowNow.item, newKey: rowKey })
  }
  const renameCandidateKeys = new Set(renameCandidates.map((c) => c.key))
  let rowsShifted = false
  const renamedKeys = new Map() // old key -> new key
  if (renameCandidates.length === 1) {
    const c = renameCandidates[0]
    const stillThere = sheetByKey.has(c.key)
    if (!stillThere) {
      // Genuine rename: the old name is gone from the sheet entirely.
      renamedKeys.set(c.key, c.newKey)
      const st = newState.get(c.key)
      newState.delete(c.key)
      newState.set(c.newKey, { ...st, key: c.newKey, sheet_row: c.row })
      const appRow = singleApp.get(c.key)
      if (appRow) {
        plan.appRenames.push({ id: appRow.id, item: c.newName.trim() })
        singleApp.delete(c.key)
        singleApp.set(c.newKey, { ...appRow, item: c.newName.trim() })
        log.push({ event: 'rename', key: c.key, to: c.newKey, row: c.row })
      } else {
        // Renamed on the sheet, but the app never had the old name
        // (e.g. it was only in the baseline). Just re-key the state.
        log.push({ event: 'rename-state-only', key: c.key, to: c.newKey, row: c.row })
      }
    } else {
      rowsShifted = true
    }
  } else if (renameCandidates.length > 1) {
    rowsShifted = true
  }
  if (rowsShifted) {
    plan.notices.push({
      key: null,
      detail:
        'Sheet rows appear to have shifted (more than one renamed row, or a renamed row whose old name is still present). No renames applied and no new app rows created for the shifted names this run — check the tab by hand.',
    })
    log.push({ event: 'rows-shifted', candidates: renameCandidates.map((c) => c.key) })
  }
  const shiftedNames = new Set(renameCandidates.map((c) => c.newKey))

  // --- helper: settle one key --------------------------------------------
  function settle({ key, kind, appValue, sheetValue, sheetRow, appRow, appIds }) {
    const st = newState.get(key)
    const baseline = st ? st.last_synced_on_hand : null
    if (baseline === null || baseline === undefined) return 'no-baseline'
    const appChanged = appValue !== null && appValue !== undefined && appValue !== baseline
    const sheetChanged = sheetValue !== null && sheetValue !== undefined && sheetValue !== baseline

    if (!appChanged && !sheetChanged) return 'in-sync'
    if (appChanged && sheetChanged && appValue === sheetValue) {
      // Both sides landed on the same value (e.g. Landon fixed the
      // conflict by hand) — converge, update the baseline.
      newState.set(key, { ...st, last_synced_on_hand: appValue, last_synced_at: new Date().toISOString() })
      log.push({ event: 'converged', key, value: appValue })
      return 'converged'
    }
    if (appChanged && sheetChanged) {
      plan.conflicts.push({
        key,
        appValue,
        sheetValue,
        detail:
          `Both sides changed ${key} since the last sync (app ${baseline} -> ${appValue}, sheet ${baseline} -> ${sheetValue}). Nothing was written to either side — fix it on one side so both agree, and the next run will converge.`,
      })
      log.push({ event: 'conflict', key, appValue, sheetValue, baseline })
      return 'conflict'
    }
    if (appChanged) {
      // App -> sheet. Only the Current Stock cell (E); if the count went
      // UP it is a restock, so stamp Last Restocked (K) with today.
      plan.sheetWrites.push({ row: sheetRow, col: mapping.columns.currentStock, value: appValue })
      if (appValue > baseline) {
        plan.sheetWrites.push({ row: sheetRow, col: mapping.columns.lastRestocked, value: today })
      }
      newState.set(key, { ...st, last_synced_on_hand: appValue, last_synced_at: new Date().toISOString() })
      log.push({ event: 'app-to-sheet', key, value: appValue, row: sheetRow })
      return 'app-to-sheet'
    }
    // Sheet -> app only.
    if (kind === 'aggregate') {
      // A sheet tumbler total cannot be split across colours — never guess.
      plan.conflicts.push({
        key,
        appValue,
        sheetValue,
        detail:
          `Sheet "${sheetRow ? 'Cups / Tumblers' : ''}" total changed ${baseline} -> ${sheetValue}, but the app tracks tumblers by colour so the split is unknown. Nothing was written — change the count in the app (per colour) instead, or set the sheet total back to ${appValue}.`,
      })
      log.push({ event: 'ambiguous-tumbler', key, appValue, sheetValue, baseline })
      return 'ambiguous'
    }
    plan.appUpdates.push({ id: appRow.id, on_hand: sheetValue })
    newState.set(key, { ...st, last_synced_on_hand: sheetValue, last_synced_at: new Date().toISOString() })
    log.push({ event: 'sheet-to-app', key, value: sheetValue, appId: appRow.id })
    return 'sheet-to-app'
  }

  // --- settle every key we have a baseline for ---------------------------
  for (const [key, st] of [...newState]) {
    const sheetRowObj = sheetByKey.get(key)
    const appRow = singleApp.get(key)
    const agg = aggGroups.get(key)

    if (st.kind === 'aggregate' || agg) {
      const appValue = agg ? agg.rows.reduce((s, r) => s + Number(r.on_hand || 0), 0) : null
      const sheetValue = sheetRowObj ? sheetRowObj.stock : null
      if (appValue === null && sheetValue === null) continue
      if (appValue === null) {
        plan.notices.push({ key, detail: 'Tumbler rows are gone from the app but the sheet still has a tumbler total. Nothing deleted — check by hand.' })
        continue
      }
      if (sheetValue === null) {
        plan.notices.push({ key, detail: 'Tumbler line is gone from the sheet but the app still has tumbler stock. Nothing deleted — check by hand.' })
        continue
      }
      settle({ key, kind: 'aggregate', appValue, sheetValue, sheetRow: sheetRowObj.row, appIds: agg.rows.map((r) => r.id) })
      continue
    }

    // Single item.
    if (!appRow && !sheetRowObj) {
      plan.notices.push({ key, detail: `Item "${st.key}" is gone from both the app and the sheet, but a sync baseline still exists for it. Nothing was deleted anywhere — the stale baseline stays until someone clears it by hand.` })
      log.push({ event: 'gone-both-sides', key })
      continue
    }
    if (!appRow) {
      plan.notices.push({ key, detail: `Item "${st.key}" was deleted in the app but is still on the sheet (row ${st.sheet_row}). Nothing was deleted from the sheet — remove it there by hand if the deletion was intentional.` })
      log.push({ event: 'deleted-in-app', key })
      continue
    }
    if (!sheetRowObj) {
      if (renameCandidateKeys.has(key)) {
        // The row was renamed (and the rename was NOT applied because
        // rows shifted) — the rows-shifted notice already covers this.
        log.push({ event: 'removed-from-sheet-rename-candidate', key })
        continue
      }
      plan.notices.push({ key, detail: `Item "${appRow.item}" was removed from the sheet but is still in the app. Nothing was deleted from the app — remove it there by hand if the removal was intentional.` })
      log.push({ event: 'removed-from-sheet', key })
      continue
    }
    settle({
      key,
      kind: 'single',
      appValue: Number(appRow.on_hand),
      sheetValue: sheetRowObj.stock,
      sheetRow: sheetRowObj.row,
      appRow,
      appIds: [appRow.id],
    })
  }

  // --- new items ----------------------------------------------------------
  // Sheet -> app: a named sheet row with no baseline and no app row.
  for (const [key, rowObj] of sheetByKey) {
    if (newState.has(key) || renamedKeys.has(key)) continue
    if (rowsShifted && shiftedNames.has(key)) continue // may be a shifted row
    if (singleApp.has(key) || aggGroups.has(key)) {
      // Exists on both sides but no baseline yet (e.g. added while the
      // sync was off). Adopt current values as the baseline — but only
      // if both sides already agree; if they disagree, that is a
      // conflict, not a baseline.
      const appValue = aggGroups.has(key)
        ? aggGroups.get(key).rows.reduce((s, r) => s + Number(r.on_hand || 0), 0)
        : Number(singleApp.get(key).on_hand)
      if (appValue === rowObj.stock) {
        newState.set(key, {
          key,
          last_synced_on_hand: appValue,
          last_synced_at: new Date().toISOString(),
          sheet_row: rowObj.row,
          app_ids: aggGroups.has(key) ? aggGroups.get(key).rows.map((r) => r.id) : [singleApp.get(key).id],
          kind: aggGroups.has(key) ? 'aggregate' : 'single',
        })
        log.push({ event: 'adopted-baseline', key, value: appValue })
      } else {
        plan.conflicts.push({
          key,
          appValue,
          sheetValue: rowObj.stock,
          detail: `No baseline yet for ${key} and the two sides disagree (app ${appValue}, sheet ${rowObj.stock}). Nothing was written — make them agree once by hand and the next run will adopt the baseline.`,
        })
        log.push({ event: 'conflict-no-baseline', key, appValue, sheetValue: rowObj.stock })
      }
      continue
    }
    // Genuinely new on the sheet: create it in the app.
    plan.appInserts.push({ item: rowObj.item.trim(), colour: mapping.newAppRowColour ?? null, on_hand: Number(rowObj.stock ?? 0) })
    // Baseline is set after a successful insert (main() fills app_ids).
    newState.set(key, {
      key,
      last_synced_on_hand: Number(rowObj.stock ?? 0),
      last_synced_at: new Date().toISOString(),
      sheet_row: rowObj.row,
      app_ids: [],
      kind: 'single',
    })
    log.push({ event: 'sheet-to-app-new', key, value: Number(rowObj.stock ?? 0), row: rowObj.row })
  }

  // App -> sheet: an app row with no baseline and no sheet row.
  for (const [key, appRow] of singleApp) {
    if (newState.has(key) || sheetByKey.has(key) || renamedKeys.has(key)) continue
    if (blankRows.length === 0) {
      plan.notices.push({ key, detail: `New app item "${appRow.item}" has nowhere to go — the sheet's data rows (5-17) are all full. Add a blank row to the Materials Inventory tab by hand and the next run will place it.` })
      log.push({ event: 'sheet-full', key })
      continue
    }
    const row = blankRows.shift()
    plan.sheetWrites.push({ row, col: mapping.columns.item, value: appRow.item })
    plan.sheetWrites.push({ row, col: mapping.columns.currentStock, value: Number(appRow.on_hand) })
    // Columns H (Cost), I (Total Value) and L (Status) already hold
    // formulas in the blank template rows — they are never written.
    newState.set(key, {
      key,
      last_synced_on_hand: Number(appRow.on_hand),
      last_synced_at: new Date().toISOString(),
      sheet_row: row,
      app_ids: [appRow.id],
      kind: 'single',
    })
    log.push({ event: 'app-to-sheet-new', key, value: Number(appRow.on_hand), row })
  }

  return { plan, newState: [...newState.values()], log }
}

// ---------------------------------------------------------------------------
// Supabase adapter (REST, service_role key)
// ---------------------------------------------------------------------------

export class SupabaseClient {
  constructor(url, serviceKey, fetchFn = fetch) {
    this.base = url.replace(/\/$/, '')
    this.key = serviceKey
    this.fetch = fetchFn
  }
  headers(extra = {}) {
    return { apikey: this.key, Authorization: `Bearer ${this.key}`, 'Content-Type': 'application/json', ...extra }
  }
  async listStock() {
    const res = await this.fetch(
      `${this.base}/rest/v1/stock_items?select=id,item,colour,on_hand,updated_at&order=id`,
      { headers: this.headers() }
    )
    if (!res.ok) throw new Error(`Supabase stock read failed: ${res.status} ${await res.text()}`)
    return res.json()
  }
  async updateStock(id, onHand) {
    const res = await this.fetch(
      `${this.base}/rest/v1/stock_items?id=eq.${id}`,
      {
        method: 'PATCH',
        headers: this.headers({ Prefer: 'return=representation' }),
        body: JSON.stringify({ on_hand: onHand, updated_at: new Date().toISOString() }),
      }
    )
    if (!res.ok) throw new Error(`Supabase stock update ${id} failed: ${res.status} ${await res.text()}`)
    return res.json()
  }
  async insertStock({ item, colour, on_hand }) {
    const res = await this.fetch(`${this.base}/rest/v1/stock_items`, {
      method: 'POST',
      headers: this.headers({ Prefer: 'return=representation' }),
      body: JSON.stringify({ item, colour, on_hand }),
    })
    if (!res.ok) throw new Error(`Supabase stock insert failed: ${res.status} ${await res.text()}`)
    const rows = await res.json()
    return rows[0]
  }
  async renameStock(id, item) {
    const res = await this.fetch(
      `${this.base}/rest/v1/stock_items?id=eq.${id}`,
      {
        method: 'PATCH',
        headers: this.headers({ Prefer: 'return=representation' }),
        body: JSON.stringify({ item, updated_at: new Date().toISOString() }),
      }
    )
    if (!res.ok) throw new Error(`Supabase stock rename ${id} failed: ${res.status} ${await res.text()}`)
    return res.json()
  }
  async listState() {
    const res = await this.fetch(
      `${this.base}/rest/v1/stock_sync_state?select=*&order=key`,
      { headers: this.headers() }
    )
    if (res.status === 404 || res.status === 400) {
      throw new Error(
        'Supabase table stock_sync_state is missing or unreadable — apply supabase/migrations/20261210_stock_sync_state.sql in the SQL editor first.'
      )
    }
    if (!res.ok) throw new Error(`Supabase state read failed: ${res.status} ${await res.text()}`)
    return res.json()
  }
  async saveState(rows) {
    if (!rows.length) return
    const res = await this.fetch(
      `${this.base}/rest/v1/stock_sync_state?on_conflict=key`,
      {
        method: 'POST',
        headers: this.headers({ Prefer: 'resolution=merge-duplicates,return=representation' }),
        body: JSON.stringify(rows),
      }
    )
    if (!res.ok) throw new Error(`Supabase state save failed: ${res.status} ${await res.text()}`)
    return res.json()
  }
}

// ---------------------------------------------------------------------------
// Google Sheets adapter (service-account JWT, zero deps)
// ---------------------------------------------------------------------------

export function buildServiceAccountJwt({ clientEmail, privateKey, scope, nowMs = Date.now() }) {
  const header = { alg: 'RS256', typ: 'JWT' }
  const iat = Math.floor(nowMs / 1000)
  const payload = {
    iss: clientEmail,
    scope,
    aud: 'https://oauth2.googleapis.com/token',
    exp: iat + 3600,
    iat,
  }
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
  const unsigned = `${b64(header)}.${b64(payload)}`
  const sig = createSign('RSA-SHA256').update(unsigned).sign(privateKey)
  return `${unsigned}.${sig.toString('base64url')}`
}

export class SheetsClient {
  constructor(serviceAccountJson, fetchFn = fetch) {
    const sa = typeof serviceAccountJson === 'string' ? JSON.parse(serviceAccountJson) : serviceAccountJson
    this.clientEmail = sa.client_email
    this.privateKey = sa.private_key
    this.fetch = fetchFn
    this._token = null
    this._tokenExp = 0
  }
  async accessToken() {
    if (this._token && Date.now() < this._tokenExp - 60_000) return this._token
    const jwt = buildServiceAccountJwt({
      clientEmail: this.clientEmail,
      privateKey: this.privateKey,
      scope: 'https://www.googleapis.com/auth/spreadsheets',
    })
    const res = await this.fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: jwt,
      }),
    })
    if (!res.ok) throw new Error(`Google token exchange failed: ${res.status} ${await res.text()}`)
    const data = await res.json()
    this._token = data.access_token
    this._tokenExp = Date.now() + (data.expires_in || 3600) * 1000
    return this._token
  }
  async readInventory(sheetId, mapping) {
    const token = await this.accessToken()
    const range = `${mapping.sheetTab}!B${mapping.sheetHeaderRow}:L${mapping.sheetLastDataRow}`
    const res = await this.fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/${encodeURIComponent(range)}`,
      { headers: { Authorization: `Bearer ${token}` } }
    )
    if (!res.ok) throw new Error(`Sheets read failed: ${res.status} ${await res.text()}`)
    const data = await res.json()
    const values = data.values || []
    // values[0] is the header row (row 4); the rest are data rows 5-17.
    return values.slice(1).map((cells, i) => {
      const row = mapping.sheetHeaderRow + 1 + i
      const c = (idx) => (cells[idx] === undefined || cells[idx] === '' ? null : cells[idx])
      const num = (v) => (v === null ? null : Number(v))
      return {
        row,
        item: c(0),
        category: c(1),
        unit: c(2),
        stock: num(c(3)),
        reorderPoint: num(c(4)),
        reorderQty: num(c(5)),
        // H (cost), I (total value) and L (status) are formulas — read
        // for the log only, never written.
        costPerUnit: num(c(6)),
        totalValue: num(c(7)),
        supplier: c(8),
        lastRestocked: c(9),
        status: c(10),
      }
    })
  }
  async writeCells(sheetId, mapping, writes) {
    if (!writes.length) return
    const token = await this.accessToken()
    const res = await this.fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values:batchUpdate`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          valueInputOption: 'USER_ENTERED',
          data: writes.map((w) => ({
            range: `${mapping.sheetTab}!${w.col}${w.row}`,
            values: [[w.value]],
          })),
        }),
      }
    )
    if (!res.ok) throw new Error(`Sheets write failed: ${res.status} ${await res.text()}`)
    return res.json()
  }
}

// ---------------------------------------------------------------------------
// Local JSON state store (for --state-file / local testing only)
// ---------------------------------------------------------------------------

export class JsonStateStore {
  constructor(path) {
    this.path = path
  }
  async listState() {
    try {
      return JSON.parse(readFileSync(this.path, 'utf8')).rows || []
    } catch {
      return []
    }
  }
  async saveState(rows) {
    const { writeFileSync } = await import('node:fs')
    writeFileSync(this.path, JSON.stringify({ rows }, null, 2) + '\n')
  }
}

// ---------------------------------------------------------------------------
// main
// ---------------------------------------------------------------------------

async function main() {
  const args = process.argv.slice(2)
  const dryRun = args.includes('--dry-run')
  const initBaseline = args.includes('--init-baseline')
  const checkOnly = args.includes('--check')
  const stateFile = (args.find((a) => a.startsWith('--state-file=')) || '').split('=')[1]

  const mappingPath = new URL('./mapping.json', import.meta.url)
  const mapping = loadMapping(fileURLToPath(mappingPath))
  const today = todayIn(mapping.restockDateTimezone || 'America/Edmonton')

  const supabaseUrl = process.env.SUPABASE_URL
  const supabaseKey = process.env.SUPABASE_SERVICE_KEY
  const sheetId = process.env.GOOGLE_SHEET_ID
  const saJson = process.env.GOOGLE_SERVICE_ACCOUNT_JSON ||
    (process.env.GOOGLE_SERVICE_ACCOUNT_JSON_B64
      ? Buffer.from(process.env.GOOGLE_SERVICE_ACCOUNT_JSON_B64, 'base64').toString('utf8')
      : null)
  const missing = [
    !supabaseUrl && 'SUPABASE_URL',
    !supabaseKey && 'SUPABASE_SERVICE_KEY',
    !sheetId && 'GOOGLE_SHEET_ID',
    !saJson && 'GOOGLE_SERVICE_ACCOUNT_JSON',
  ].filter(Boolean)
  if (missing.length) {
    console.error(`Missing environment variable(s): ${missing.join(', ')}. See scripts/stock-sync/README.md — never paste keys in chat.`)
    process.exit(1)
  }

  const supabase = new SupabaseClient(supabaseUrl, supabaseKey)
  const sheets = new SheetsClient(saJson)
  const stateStore = stateFile ? new JsonStateStore(stateFile) : supabase

  const appRows = await supabase.listStock()
  const sheetRows = await sheets.readInventory(sheetId, mapping)
  const stateRows = await stateStore.listState()

  if (initBaseline) {
    // Record "both sides as they are now" as the baseline. Writes
    // NOTHING to either side. Run once, after settling any current
    // disagreement (e.g. tumblers 30 vs 31) by hand.
    const baseline = []
    const sheetByName = new Map(
      sheetRows.filter((r) => r.item).map((r) => [normalizeName(r.item), r])
    )
    for (const agg of mapping.aggregates) {
      const rows = appRows.filter((r) => normalizeName(r.item) === normalizeName(agg.appItem))
      const sheet = sheetByName.get(normalizeName(agg.sheetName))
      baseline.push({
        key: `agg:${normalizeName(agg.appItem)}`,
        last_synced_on_hand: rows.reduce((s, r) => s + Number(r.on_hand || 0), 0),
        last_synced_at: new Date().toISOString(),
        sheet_row: sheet ? sheet.row : null,
        app_ids: rows.map((r) => r.id),
        kind: 'aggregate',
      })
    }
    for (const r of appRows) {
      if (mapping.aggregates.some((a) => normalizeName(a.appItem) === normalizeName(r.item))) continue
      const sheet = sheetByName.get(normalizeName(r.item))
      baseline.push({
        key: `item:${normalizeName(r.item)}`,
        last_synced_on_hand: Number(r.on_hand),
        last_synced_at: new Date().toISOString(),
        sheet_row: sheet ? sheet.row : null,
        app_ids: [r.id],
        kind: 'single',
      })
    }
    // Sheet rows with no app match get a baseline too, so the next real
    // run creates them in the app instead of treating them as conflicts.
    for (const r of sheetRows) {
      if (!r.item) continue
      const key = mapping.aggregates.some((a) => normalizeName(a.sheetName) === normalizeName(r.item))
        ? `agg:${normalizeName(mapping.aggregates.find((a) => normalizeName(a.sheetName) === normalizeName(r.item)).appItem)}`
        : `item:${normalizeName(r.item)}`
      if (!baseline.some((b) => b.key === key)) {
        baseline.push({
          key,
          last_synced_on_hand: Number(r.stock ?? 0),
          last_synced_at: new Date().toISOString(),
          sheet_row: r.row,
          app_ids: [],
          kind: 'single',
        })
      }
    }
    if (!dryRun) await stateStore.saveState(baseline)
    logLine({ event: 'init-baseline', rows: baseline.length, dryRun })
    return
  }

  if (!stateRows.length) {
    console.error('No sync baseline exists yet. Run once with --init-baseline (after settling any current disagreement by hand). Nothing was written.')
    process.exit(1)
  }

  const { plan, newState, log } = reconcile({ appRows, sheetRows, stateRows, today, mapping })
  for (const entry of log) logLine(entry)

  const summary = {
    event: 'plan',
    dryRun: dryRun || checkOnly,
    appUpdates: plan.appUpdates.length,
    appInserts: plan.appInserts.length,
    appRenames: plan.appRenames.length,
    sheetWrites: plan.sheetWrites.length,
    conflicts: plan.conflicts.length,
    notices: plan.notices.length,
  }
  logLine(summary)
  for (const c of plan.conflicts) logLine({ event: 'conflict-detail', ...c })
  for (const n of plan.notices) logLine({ event: 'notice', ...n })

  if (checkOnly) {
    process.exit(plan.conflicts.length || plan.notices.length ? 2 : 0)
  }
  if (dryRun) return

  // Apply: app renames, app updates, app inserts, then sheet writes,
  // then save the new baseline. If any step throws, the run fails loud
  // and the baseline is NOT saved, so the next run retries the same plan.
  for (const r of plan.appRenames) {
    await supabase.renameStock(r.id, r.item)
    logLine({ event: 'applied-app-rename', id: r.id, item: r.item })
  }
  for (const u of plan.appUpdates) {
    await supabase.updateStock(u.id, u.on_hand)
    logLine({ event: 'applied-app-update', id: u.id, on_hand: u.on_hand })
  }
  const insertedIds = new Map() // key -> new app id
  for (const ins of plan.appInserts) {
    const row = await supabase.insertStock(ins)
    insertedIds.set(`item:${normalizeName(ins.item)}`, row.id)
    logLine({ event: 'applied-app-insert', id: row.id, item: ins.item, on_hand: ins.on_hand })
  }
  if (plan.sheetWrites.length) {
    await sheets.writeCells(sheetId, mapping, plan.sheetWrites)
    for (const w of plan.sheetWrites) logLine({ event: 'applied-sheet-write', ...w })
  }
  // Fill in app_ids for rows the sync just created in the app.
  const finalState = newState.map((s) => {
    if (s.app_ids && s.app_ids.length === 0 && insertedIds.has(s.key)) {
      return { ...s, app_ids: [insertedIds.get(s.key)] }
    }
    return s
  })
  await stateStore.saveState(finalState)
  logLine({ event: 'baseline-saved', rows: finalState.length })
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]
if (isMain) {
  main().catch((e) => {
    console.error(`stock-sync failed: ${e.message}`)
    process.exit(1)
  })
}
