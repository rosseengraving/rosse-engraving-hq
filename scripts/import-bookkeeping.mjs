#!/usr/bin/env node
/**
 * import-bookkeeping.mjs — one-way import of the "Laser Engraving
 * Bookkeeping" Google Sheet into Supabase `bookkeeping_entries`.
 *
 * DRAFT for the Sunday Dec 20, 2026 batch. Nothing has been applied:
 * the table is defined in supabase/migrations/20261220_bookkeeping_owner.sql
 * (not yet applied to Supabase), and this script defaults to a read-only
 * dry run. Apply payload matches that migration exactly: kind, status
 * ('posted'), entry_date, party, description, category, payment_method,
 * amount_cad, receipt_no, notes, source ('sheet'), source_ref,
 * updated_at. order_id/payment_id are left null. Blank text fields are
 * sent as '' (columns are NOT NULL); there are no source_tab/source_row/
 * raw columns — tab+row live only inside source_ref.
 *
 * Source sheet: 1R6_UXnewZ2KzN2lL0JmRP1G6EQJDxWuYq6nUPDx5mwM
 * Tabs: Income / Expenses / Refunds (headers in row 3, data from row 4;
 * a TOTAL formula row sits far below the data — Income row 403,
 * Expenses/Refunds row 404 on Dec 16 — detected, excluded from entries,
 * and used as a cross-check against the computed sum),
 * plus Lists (allowed categories / payment methods) and Monthly Summary
 * (cross-check only). Fetched read-only via hatch_gws_cli — the sheet is
 * never written.
 *
 * Every row gets a deterministic source_ref: sheet:<tab>:row:<n>
 * (e.g. sheet:Income:row:58). Apply upserts on source_ref, so re-running
 * updates in place instead of duplicating. Caveat: inserting/deleting
 * sheet rows above existing data re-keys every ref below it; the script
 * never deletes DB rows, so orphans must be reconciled by hand (the
 * post-apply readback reports them).
 *
 * Usage:
 *   node scripts/import-bookkeeping.mjs                # dry run (default)
 *   node scripts/import-bookkeeping.mjs --json         # dry run, JSON to stdout
 *   node scripts/import-bookkeeping.mjs --out book.json
 *   BOOKKEEPING_IMPORT_APPLY=1 node scripts/import-bookkeeping.mjs --apply
 *
 * Flags:
 *   --apply            write to Supabase. Refused unless BOTH this flag and
 *                      env BOOKKEEPING_IMPORT_APPLY=1 are set.
 *   --allow-changed    apply even if counts/totals differ from the expected
 *                      Dec 16, 2026 snapshot (sheet legitimately grew).
 *                      Without it, a mismatch refuses apply.
 *   --json             print the full report (summary, issues, entries) as
 *                      JSON instead of the human summary.
 *   --out PATH         also write that JSON report to PATH.
 *   --sheet-id ID      override the source spreadsheet id.
 *   --expected-income-count N / --expected-income-total DOLLARS
 *   --expected-expenses-count N / --expected-expenses-total DOLLARS
 *   --expected-refunds-count N / --expected-refunds-total DOLLARS
 *                      override the expected snapshot (e.g. after fixing
 *                      rows in the sheet, re-baseline deliberately).
 *   --help
 *
 * Credentials (apply only; dry run needs none): SUPABASE_URL +
 * SUPABASE_SERVICE_KEY from the environment, else SUPABASE_URL +
 * SUPABASE_SERVICE_ROLE_KEY parsed from
 * ~/.config/rosse-engraving-pwa/supabase.env. Values are never printed,
 * logged, or written to the JSON output. The service key bypasses RLS —
 * keep this script on Knox's machine only.
 *
 * Validation:
 *   Errors (block apply, exit 1): header row changed, unparseable
 *   date/amount, missing date or amount, negative amount, duplicate
 *   source_ref, computed sum != the tab's TOTAL row. ($0 rows are real:
 *   a gift tumbler and $0 Cloudflare invoices — imported as $0.)
 *   Warnings (reported, do not block): blank payment method / description
 *   / category / party, category or payment method not in Lists, blank
 *   row between data rows, exact duplicate row, future-dated row,
 *   Monthly Summary cross-check mismatch.
 *   Totals mismatch vs expected: exit 2; apply refused unless
 *   --allow-changed (validation errors still block).
 *
 * Refunds are imported as their own kind ('refund'), never folded into
 * expenses: net expenses = expenses - refunds, matching the sheet's
 * Monthly Summary. Amounts are stored non-negative; sign comes from kind.
 * All money math is integer cents.
 *
 * Exit codes: 0 ok · 1 error / apply refused · 2 totals mismatch.
 * Zero dependencies, Node 18+ (global fetch, child_process).
 */

import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

const DEFAULT_SHEET_ID = '1R6_UXnewZ2KzN2lL0JmRP1G6EQJDxWuYq6nUPDx5mwM'
const GWS_CLI = process.env.HATCH_GWS_CLI || '/opt/hatch/bin/hatch_gws_cli'
const CONFIG_ENV = join(homedir(), '.config', 'rosse-engraving-pwa', 'supabase.env')

// Verified snapshot, Dec 16, 2026. Monthly Summary agreed: expenses net of
// refunds $9,171.00, net $1,889.74.
const EXPECTED = {
  income: { count: 56, cents: 1106074 }, // $11,060.74
  expense: { count: 87, cents: 944011 }, // $9,440.11
  refund: { count: 9, cents: 26911 }, //    $269.11
}

// Tab layout: headers row 3, data from row 4.
// Columns: A Date, B Receipt/Invoice #, C Customer|Vendor, D Description,
// E Category, F Payment Method, G Amount, H Notes (Income only; Expenses
// col H is an "Oweing on CC" scratch cell and is ignored, Refunds has none).
const TABS = [
  { tab: 'Income', kind: 'income', partyHeader: 'Customer', hasNotes: true, listColumn: 0 },
  { tab: 'Expenses', kind: 'expense', partyHeader: 'Vendor', hasNotes: false, listColumn: 1 },
  { tab: 'Refunds', kind: 'refund', partyHeader: 'Vendor', hasNotes: false, listColumn: 1 },
]
const EXPECTED_HEADERS = ['date', 'receipt', 'party', 'description', 'category', 'payment method', 'amount']
// payment_method check constraint in 20261220_bookkeeping_owner.sql.
// Note: Lists also offers 'Venmo', which the constraint rejects — a Venmo
// row is a dry-run error here, not a mid-apply failure.
const DB_PAYMENT_METHODS = new Set(['', 'Cash', 'Bank Transfer', 'Credit Card', 'Debit Card', 'Check', 'PayPal', 'Other'])

// ---------------------------------------------------------------------------
// Args
// ---------------------------------------------------------------------------

function parseArgs(argv) {
  const out = { apply: false, allowChanged: false, json: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    const take = () => {
      if (argv[i + 1] === undefined) throw new Error(`Missing value for ${a}`)
      return argv[++i]
    }
    if (a === '--apply') out.apply = true
    else if (a === '--allow-changed') out.allowChanged = true
    else if (a === '--json') out.json = true
    else if (a === '--out') out.out = take()
    else if (a === '--sheet-id') out.sheetId = take()
    else if (a === '--help' || a === '-h') out.help = true
    else if (a.startsWith('--expected-')) out[a.slice(2)] = take()
    else throw new Error(`Unknown flag: ${a} (see --help)`)
  }
  return out
}

const HELP = `import-bookkeeping.mjs — dry-run by default; see header comment for full docs.
  node scripts/import-bookkeeping.mjs [--json] [--out PATH]
  BOOKKEEPING_IMPORT_APPLY=1 node scripts/import-bookkeeping.mjs --apply [--allow-changed]`

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

const money = (cents) =>
  `${cents < 0 ? '-' : ''}$${(Math.abs(cents) / 100).toLocaleString('en-CA', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`

// "$1,060.74" / "-$18.50" / "18.5" -> integer cents, or null if unparseable.
export function parseMoneyCents(raw) {
  const s = String(raw ?? '').trim().replace(/[$,\s]/g, '')
  const m = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(s)
  if (!m) return null
  const cents = Number(m[2]) * 100 + Number((m[3] || '').padEnd(2, '0'))
  return m[1] === '-' ? -cents : cents
}

// "2026-12-05" (sheet format) or "12/5/2026" -> "2026-12-05", else null.
export function parseDate(raw) {
  const s = String(raw ?? '').trim()
  let y, mo, d
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s)
  if (m) [, y, mo, d] = m.map(Number)
  else if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s))) [, mo, d, y] = m.map(Number)
  else return null
  const dt = new Date(Date.UTC(y, mo - 1, d))
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

const clean = (v) => {
  const s = String(v ?? '').trim()
  return s === '' ? null : s
}

// ---------------------------------------------------------------------------
// Sheet fetch (read-only, via hatch_gws_cli)
// ---------------------------------------------------------------------------

function fetchRange(sheetId, range) {
  const params = JSON.stringify({ spreadsheetId: sheetId, range })
  let stdout
  try {
    stdout = execFileSync(
      GWS_CLI,
      ['sheets', 'spreadsheets', 'values', 'get', '--params', params],
      { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }
    )
  } catch (e) {
    throw new Error(`hatch_gws_cli failed reading ${range}: ${String(e.stderr || e.message).slice(0, 500)}`)
  }
  const data = JSON.parse(stdout)
  return data.values || []
}

// ---------------------------------------------------------------------------
// Parse + validate
// ---------------------------------------------------------------------------

function checkHeaders(tab, values, issues) {
  const header = (values[2] || []).map((c) => String(c ?? '').trim().toLowerCase())
  const got = [
    header[0] || '',
    (header[1] || '').startsWith('receipt') ? 'receipt' : header[1] || '',
    header[2] ? 'party' : '',
    header[3] || '',
    header[4] || '',
    header[5] || '',
    header[6] || '',
  ]
  if (JSON.stringify(got) !== JSON.stringify(EXPECTED_HEADERS)) {
    issues.errors.push(
      `${tab}: header row 3 changed — expected Date/Receipt #/${'Customer|Vendor'}/Description/Category/Payment Method/Amount, got [${(values[2] || []).join(' | ')}]. Refusing to guess column meanings.`
    )
    return false
  }
  return true
}

function parseTab({ tab, kind, hasNotes }, values, lists, issues) {
  const entries = []
  let sheetTotal = null // { row, cents } from the TOTAL formula row
  if (!checkHeaders(tab, values, issues)) return { entries, sheetTotal }
  const allowedCategories = lists.categoriesByKind[kind]
  const seenRows = new Map() // exact-duplicate detection
  let lastDataRow = 0
  const blankRows = []

  for (let i = 3; i < values.length; i++) {
    const rowNum = i + 1 // 1-based sheet row
    const cells = [...(values[i] || [])]
    while (cells.length < 8) cells.push('')
    const [dateRaw, receiptRaw, partyRaw, descRaw, catRaw, methodRaw, amountRaw, notesRaw] =
      cells.map((c) => String(c ?? ''))
    const relevant = [dateRaw, receiptRaw, partyRaw, descRaw, catRaw, methodRaw, amountRaw]
    if (relevant.every((c) => c.trim() === '')) {
      blankRows.push(rowNum)
      continue
    }
    // TOTAL formula row below the data: label in Description, sum in
    // Amount, everything else blank. Exclude and cross-check, never import.
    if (descRaw.trim().toUpperCase() === 'TOTAL' && !dateRaw.trim() && !partyRaw.trim()) {
      if (sheetTotal) issues.errors.push(`${tab}: second TOTAL row at row ${rowNum}`)
      sheetTotal = { row: rowNum, cents: parseMoneyCents(amountRaw) }
      continue
    }
    if (sheetTotal)
      issues.warnings.push(`sheet:${tab}:row:${rowNum}: data row below the TOTAL row (${sheetTotal.row}) — TOTAL formula may not include it`)
    lastDataRow = rowNum
    const ref = `sheet:${tab}:row:${rowNum}`
    const entry = {
      source_ref: ref,
      kind,
      status: 'posted',
      source: 'sheet',
      entry_date: parseDate(dateRaw),
      receipt_no: clean(receiptRaw),
      party: clean(partyRaw),
      description: clean(descRaw),
      category: clean(catRaw),
      payment_method: clean(methodRaw),
      amount_cents: parseMoneyCents(amountRaw),
      notes: hasNotes ? clean(notesRaw) : null,
      source_tab: tab,
      source_row: rowNum,
      raw: {
        date: dateRaw, receipt_no: receiptRaw, party: partyRaw,
        description: descRaw, category: catRaw, payment_method: methodRaw,
        amount: amountRaw, ...(hasNotes ? { notes: notesRaw } : {}),
      },
    }

    if (!entry.entry_date)
      issues.errors.push(`${ref}: missing/unparseable date ${JSON.stringify(dateRaw)}`)
    if (entry.amount_cents === null)
      issues.errors.push(`${ref}: missing/unparseable amount ${JSON.stringify(amountRaw)}`)
    else if (entry.amount_cents < 0)
      issues.errors.push(`${ref}: negative amount ${money(entry.amount_cents)} (sign must come from kind, fix in sheet)`)
    if (!entry.party) issues.warnings.push(`${ref}: blank ${kind === 'income' ? 'customer' : 'vendor'}`)
    if (!entry.description)
      issues.warnings.push(`${ref}: blank description (${entry.party || '?'}, ${entry.entry_date || '?'}, ${entry.amount_cents !== null ? money(entry.amount_cents) : '?'})`)
    if (!entry.category) issues.warnings.push(`${ref}: blank category`)
    else if (allowedCategories.size && !allowedCategories.has(entry.category))
      issues.warnings.push(`${ref}: category ${JSON.stringify(entry.category)} not in Lists`)
    if (!entry.payment_method)
      issues.warnings.push(`${ref}: blank payment method (${entry.party || '?'}, ${entry.entry_date || '?'}, ${entry.amount_cents !== null ? money(entry.amount_cents) : '?'})`)
    else if (lists.paymentMethods.size && !lists.paymentMethods.has(entry.payment_method))
      issues.warnings.push(`${ref}: payment method ${JSON.stringify(entry.payment_method)} not in Lists`)
    if (entry.payment_method && !DB_PAYMENT_METHODS.has(entry.payment_method))
      issues.errors.push(`${ref}: payment method ${JSON.stringify(entry.payment_method)} rejected by bookkeeping_entries check constraint — fix in sheet or widen the migration before apply`)

    const dupKey = relevant.map((c) => c.trim()).join('\u0000')
    if (seenRows.has(dupKey))
      issues.warnings.push(`${ref}: exact duplicate of sheet:${tab}:row:${seenRows.get(dupKey)}`)
    else seenRows.set(dupKey, rowNum)

    entries.push(entry)
  }

  const innerBlanks = blankRows.filter((r) => r < lastDataRow)
  if (innerBlanks.length)
    issues.warnings.push(`${tab}: blank row(s) between data rows: ${compressRanges(innerBlanks)} (refs below shift if rows are inserted/deleted)`)

  const refs = new Set()
  for (const e of entries) {
    if (refs.has(e.source_ref)) issues.errors.push(`duplicate source_ref ${e.source_ref}`)
    refs.add(e.source_ref)
  }
  if (!sheetTotal) {
    issues.warnings.push(`${tab}: no TOTAL row found — computed sum has no sheet cross-check`)
  } else {
    const computed = entries.reduce((s, e) => s + (e.amount_cents || 0), 0)
    if (sheetTotal.cents === null)
      issues.errors.push(`${tab}: TOTAL row ${sheetTotal.row} amount unparseable`)
    else if (sheetTotal.cents !== computed)
      issues.errors.push(
        `${tab}: computed sum ${money(computed)} != TOTAL row ${sheetTotal.row} ${money(sheetTotal.cents)} ` +
          '(formula range may miss rows, or a row was misread)'
      )
  }
  return { entries, sheetTotal }
}

function compressRanges(nums) {
  const parts = []
  let start = nums[0], prev = nums[0]
  for (const n of nums.slice(1)) {
    if (n === prev + 1) { prev = n; continue }
    parts.push(start === prev ? `${start}` : `${start}-${prev}`)
    start = prev = n
  }
  parts.push(start === prev ? `${start}` : `${start}-${prev}`)
  return parts.join(', ')
}

function parseLists(values) {
  // Lists layout (no header row): A income categories, B expense/refund
  // categories, C payment methods.
  const col = (i) => new Set(values.map((r) => clean(r[i])).filter(Boolean))
  return {
    categoriesByKind: { income: col(0), expense: col(1), refund: col(1) },
    paymentMethods: col(2),
  }
}

// Monthly Summary cross-check: Year Total row + per-month rows.
// Columns: A Month, B Total Income, C Total Expenses (net of refunds),
// D Net Profit/Loss. Returns null if the tab shape is not recognised.
function parseMonthly(values) {
  const months = []
  let yearTotal = null
  for (const row of values) {
    const label = clean(row[0])
    if (!label) continue
    const rec = {
      label,
      income_cents: parseMoneyCents(row[1]),
      expenses_net_cents: parseMoneyCents(row[2]),
      net_cents: parseMoneyCents(row[3]),
    }
    if (label === 'Year Total') yearTotal = rec
    else if (/^[A-Z][a-z]{2} \d{4}$/.test(label)) months.push(rec)
  }
  return yearTotal ? { months, yearTotal } : null
}

function summarize(entries) {
  const byKind = {}
  for (const kind of ['income', 'expense', 'refund']) {
    const rows = entries.filter((e) => e.kind === kind)
    const categories = {}
    for (const e of rows) {
      const c = e.category || '(blank)'
      categories[c] = categories[c] || { count: 0, cents: 0 }
      categories[c].count++
      categories[c].cents += e.amount_cents || 0
    }
    byKind[kind] = {
      count: rows.length,
      cents: rows.reduce((s, e) => s + (e.amount_cents || 0), 0),
      categories,
    }
  }
  byKind.expenses_net_cents = byKind.expense.cents - byKind.refund.cents
  byKind.net_cents = byKind.income.cents - byKind.expenses_net_cents
  return byKind
}

function monthlyFromEntries(entries) {
  const out = new Map()
  for (const e of entries) {
    if (!e.entry_date || e.amount_cents === null) continue
    const key = e.entry_date.slice(0, 7) // YYYY-MM
    const rec = out.get(key) || { income_cents: 0, expenses_net_cents: 0 }
    if (e.kind === 'income') rec.income_cents += e.amount_cents
    else if (e.kind === 'expense') rec.expenses_net_cents += e.amount_cents
    else rec.expenses_net_cents -= e.amount_cents
    out.set(key, rec)
  }
  return out
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
function monthlyLabelToKey(label) {
  const [mon, year] = label.split(' ')
  return `${year}-${String(MONTHS.indexOf(mon) + 1).padStart(2, '0')}`
}

// ---------------------------------------------------------------------------
// Supabase apply (only reached behind --apply + BOOKKEEPING_IMPORT_APPLY=1)
// ---------------------------------------------------------------------------

function loadSupabaseCreds() {
  let url = process.env.SUPABASE_URL
  let key = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY
  if ((!url || !key) && existsSync(CONFIG_ENV)) {
    const env = {}
    for (const line of readFileSync(CONFIG_ENV, 'utf8').split('\n')) {
      const m = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(line.trim())
      if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '')
    }
    url = url || env.SUPABASE_URL
    key = key || env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SERVICE_KEY
  }
  if (!url || !key)
    throw new Error(
      'Apply needs Supabase service credentials: SUPABASE_URL + SUPABASE_SERVICE_KEY in env, ' +
        `or SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY in ${CONFIG_ENV}. (Names only — values never printed.)`
    )
  return { base: url.replace(/\/$/, ''), key }
}

async function supabase(base, key, path, { method = 'GET', body, prefer } = {}) {
  const res = await fetch(`${base}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      ...(prefer ? { Prefer: prefer } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  let data = null
  try { data = text ? JSON.parse(text) : null } catch { data = text }
  if (!res.ok) {
    const detail = data && typeof data === 'object' ? data.message || JSON.stringify(data) : data
    if (res.status === 404 || (data && data.code === 'PGRST205'))
      throw new Error(
        `bookkeeping_entries not found (${res.status}): ${detail}. ` +
          'Apply supabase/migrations/20261220_bookkeeping_owner.sql first (Sunday) — nothing was imported.'
      )
    throw new Error(`Supabase ${method} ${path} failed (${res.status}): ${detail}`)
  }
  return data
}

async function applyEntries(entries, summary) {
  const { base, key } = loadSupabaseCreds()
  const now = new Date().toISOString()
  // Columns exactly as in 20261220_bookkeeping_owner.sql. Text columns are
  // NOT NULL default '' — blanks go as '', never null. order_id/payment_id
  // omitted (null): sheet rows are not linked to app orders/payments, so
  // the same money is never double-counted via a link.
  const payload = entries.map((e) => ({
    kind: e.kind,
    status: 'posted',
    entry_date: e.entry_date,
    party: e.party ?? '',
    description: e.description ?? '',
    category: e.category ?? '',
    payment_method: e.payment_method ?? '',
    amount_cad: (e.amount_cents / 100).toFixed(2),
    receipt_no: e.receipt_no ?? '',
    notes: e.notes ?? '',
    source: 'sheet',
    source_ref: e.source_ref,
    updated_at: now,
  }))
  for (let i = 0; i < payload.length; i += 100) {
    await supabase(base, key, 'bookkeeping_entries?on_conflict=source_ref', {
      method: 'POST',
      body: payload.slice(i, i + 100),
      prefer: 'resolution=merge-duplicates,return=minimal',
    })
  }
  // Readback reconciliation: every sheet-sourced row in the DB vs the sheet.
  const dbRows = await supabase(
    base, key,
    'bookkeeping_entries?select=source_ref,kind,status,source,amount_cad&source=eq.sheet&source_ref=like.sheet:*&limit=10000'
  )
  const notPosted = dbRows.filter((r) => r.status !== 'posted')
  if (notPosted.length)
    console.log(`Readback: ${notPosted.length} sheet row(s) not status='posted': ${notPosted.map((r) => r.source_ref).join(', ')}`)
  const sheetRefs = new Set(entries.map((e) => e.source_ref))
  const orphans = dbRows.filter((r) => !sheetRefs.has(r.source_ref))
  const dbSummary = summarize(
    dbRows
      .filter((r) => sheetRefs.has(r.source_ref))
      .map((r) => ({ kind: r.kind, category: null, amount_cents: Math.round(Number(r.amount_cad) * 100) }))
  )
  const ok =
    notPosted.length === 0 &&
    dbSummary.income.count === summary.income.count &&
    dbSummary.expense.count === summary.expense.count &&
    dbSummary.refund.count === summary.refund.count &&
    dbSummary.net_cents === summary.net_cents
  console.log(`Applied: upserted ${payload.length} rows on source_ref.`)
  console.log(
    `Readback: income ${dbSummary.income.count}/${money(dbSummary.income.cents)}, ` +
      `expenses ${dbSummary.expense.count}/${money(dbSummary.expense.cents)}, ` +
      `refunds ${dbSummary.refund.count}/${money(dbSummary.refund.cents)}, net ${money(dbSummary.net_cents)} — ` +
      (ok ? 'matches sheet.' : 'MISMATCH vs sheet!')
  )
  if (orphans.length)
    console.log(
      `Orphan sheet-sourced rows in DB not in current sheet (${orphans.length}, NOT deleted): ` +
        orphans.map((r) => r.source_ref).join(', ')
    )
  if (!ok) process.exitCode = 1
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  const args = parseArgs(process.argv.slice(2))
  if (args.help) return console.log(HELP)
  const sheetId = args.sheetId || DEFAULT_SHEET_ID

  const expected = structuredClone(EXPECTED)
  for (const [kind, plural] of [['income', 'income'], ['expense', 'expenses'], ['refund', 'refunds']]) {
    const c = args[`expected-${plural}-count`]
    const t = args[`expected-${plural}-total`]
    if (c !== undefined) expected[kind].count = Number(c)
    if (t !== undefined) {
      const cents = parseMoneyCents(t)
      if (cents === null) throw new Error(`--expected-${plural}-total is not a dollar amount: ${t}`)
      expected[kind].cents = cents
    }
  }

  const issues = { errors: [], warnings: [] }
  const lists = parseLists(fetchRange(sheetId, 'Lists!A1:C100'))
  const entries = []
  const sheetTotals = {}
  for (const cfg of TABS) {
    const parsed = parseTab(cfg, fetchRange(sheetId, `${cfg.tab}!A1:H1000`), lists, issues)
    entries.push(...parsed.entries)
    sheetTotals[cfg.kind] = parsed.sheetTotal
  }
  const summary = summarize(entries)

  // Future-dated rows (America/Edmonton today) — warning only.
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Edmonton', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date())
  for (const e of entries)
    if (e.entry_date && e.entry_date > today)
      issues.warnings.push(`${e.source_ref}: future-dated ${e.entry_date} (today ${today})`)

  // Monthly Summary cross-check.
  let monthly = null
  try {
    monthly = parseMonthly(fetchRange(sheetId, 'Monthly Summary!A1:E30'))
  } catch (e) {
    issues.warnings.push(`Monthly Summary cross-check skipped: ${e.message}`)
  }
  const monthlyChecks = []
  if (monthly) {
    const yt = monthly.yearTotal
    const pairs = [
      ['income', summary.income.cents, yt.income_cents],
      ['expenses net of refunds', summary.expenses_net_cents, yt.expenses_net_cents],
      ['net', summary.net_cents, yt.net_cents],
    ]
    for (const [label, ours, theirs] of pairs) {
      const match = ours === theirs
      monthlyChecks.push({ scope: 'Year Total', label, computed_cents: ours, sheet_cents: theirs, match })
      if (!match)
        issues.warnings.push(`Monthly Summary Year Total ${label}: computed ${money(ours)} vs sheet ${theirs === null ? '?' : money(theirs)}`)
    }
    const ours = monthlyFromEntries(entries)
    for (const m of monthly.months) {
      const key = monthlyLabelToKey(m.label)
      const rec = ours.get(key) || { income_cents: 0, expenses_net_cents: 0 }
      const match =
        rec.income_cents === m.income_cents && rec.expenses_net_cents === m.expenses_net_cents
      monthlyChecks.push({
        scope: m.label, computed_income_cents: rec.income_cents, sheet_income_cents: m.income_cents,
        computed_expenses_net_cents: rec.expenses_net_cents, sheet_expenses_net_cents: m.expenses_net_cents, match,
      })
      if (!match)
        issues.warnings.push(
          `Monthly Summary ${m.label}: computed income ${money(rec.income_cents)} / expenses-net ${money(rec.expenses_net_cents)} ` +
            `vs sheet ${money(m.income_cents ?? 0)} / ${money(m.expenses_net_cents ?? 0)}`
        )
    }
  }

  // Expected-snapshot comparison.
  const mismatches = []
  for (const kind of ['income', 'expense', 'refund']) {
    const exp = expected[kind]
    const got = summary[kind]
    if (got.count !== exp.count || got.cents !== exp.cents)
      mismatches.push(
        `${kind}: got ${got.count} rows / ${money(got.cents)}, expected ${exp.count} / ${money(exp.cents)} ` +
          '(Dec 16, 2026 snapshot; re-baseline with --expected-* or pass --allow-changed to apply anyway)'
      )
  }

  const report = {
    mode: args.apply ? 'apply' : 'dry-run',
    sheet_id: sheetId,
    generated_at: new Date().toISOString(),
    summary: {
      income: { count: summary.income.count, total_cad: (summary.income.cents / 100).toFixed(2), categories: summary.income.categories },
      expenses: { count: summary.expense.count, total_cad: (summary.expense.cents / 100).toFixed(2), categories: summary.expense.categories },
      refunds: { count: summary.refund.count, total_cad: (summary.refund.cents / 100).toFixed(2), categories: summary.refund.categories },
      expenses_net_of_refunds_cad: (summary.expenses_net_cents / 100).toFixed(2),
      net_cad: (summary.net_cents / 100).toFixed(2),
    },
    expected_snapshot: {
      income: { count: expected.income.count, total_cad: (expected.income.cents / 100).toFixed(2) },
      expenses: { count: expected.expense.count, total_cad: (expected.expense.cents / 100).toFixed(2) },
      refunds: { count: expected.refund.count, total_cad: (expected.refund.cents / 100).toFixed(2) },
    },
    mismatches,
    sheet_total_rows: Object.fromEntries(
      Object.entries(sheetTotals).map(([k, v]) => [
        k, v ? { row: v.row, total_cad: v.cents === null ? null : (v.cents / 100).toFixed(2) } : null,
      ])
    ),
    monthly_summary_checks: monthlyChecks,
    issues,
    entries: entries.map(({ amount_cents, ...e }) => ({
      ...e, amount_cad: amount_cents === null ? null : (amount_cents / 100).toFixed(2),
    })),
  }

  if (args.out) writeFileSync(args.out, JSON.stringify(report, null, 2) + '\n')

  if (args.json) {
    console.log(JSON.stringify(report, null, 2))
  } else {
    console.log(`Bookkeeping import — ${args.apply ? 'APPLY' : 'DRY RUN (nothing written)'} — sheet ${sheetId}`)
    for (const [label, kind] of [['Income', 'income'], ['Expenses', 'expense'], ['Refunds', 'refund']]) {
      const s = summary[kind]
      console.log(`  ${label.padEnd(9)} ${String(s.count).padStart(3)} rows  ${money(s.cents).padStart(11)}`)
      for (const [cat, c] of Object.entries(s.categories).sort((a, b) => b[1].cents - a[1].cents))
        console.log(`      ${cat.padEnd(36)} ${String(c.count).padStart(3)}  ${money(c.cents).padStart(11)}`)
    }
    console.log(`  Expenses net of refunds ${money(summary.expenses_net_cents)} · Net ${money(summary.net_cents)}`)
    console.log(
      '  Tab TOTAL rows: ' +
        TABS.map((c) => {
          const t = sheetTotals[c.kind]
          return t ? `${c.tab} row ${t.row} ${t.cents === null ? '?' : money(t.cents)}` : `${c.tab} none`
        }).join(' · ') +
        (issues.errors.some((e) => e.includes('TOTAL row')) ? ' — MISMATCH (see errors)' : ' — match computed sums')
    )
    if (monthly)
      console.log(`  Monthly Summary cross-check: ${monthlyChecks.every((c) => c.match) ? 'all months + Year Total match' : 'MISMATCH (see warnings)'}`)
    if (mismatches.length) {
      console.log('  Totals vs expected snapshot: MISMATCH')
      for (const m of mismatches) console.log(`    - ${m}`)
    } else console.log('  Totals vs expected snapshot (Dec 16, 2026): match')
    if (issues.errors.length) {
      console.log(`  Errors (${issues.errors.length}) — block apply:`)
      for (const e of issues.errors) console.log(`    - ${e}`)
    }
    if (issues.warnings.length) {
      console.log(`  Warnings (${issues.warnings.length}):`)
      for (const w of issues.warnings) console.log(`    - ${w}`)
    }
    if (args.out) console.log(`  JSON report written to ${args.out}`)
  }

  if (issues.errors.length) {
    console.error('Refusing: validation errors above must be fixed in the sheet first.')
    process.exitCode = 1
    return
  }
  if (mismatches.length && !args.allowChanged) {
    if (args.apply) console.error('Refusing to apply: totals differ from expected snapshot (pass --allow-changed if the sheet legitimately changed).')
    process.exitCode = 2
    return
  }
  if (!args.apply) return
  if (process.env.BOOKKEEPING_IMPORT_APPLY !== '1') {
    console.error('Refusing to apply: set BOOKKEEPING_IMPORT_APPLY=1 as well as --apply (both required, on purpose).')
    process.exitCode = 1
    return
  }
  await applyEntries(entries, summary)
}

const isMain = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href
if (isMain) {
  main().catch((e) => {
    console.error(`Error: ${e.message}`)
    process.exitCode = 1
  })
}
