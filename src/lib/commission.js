// Sales commission estimate.
//
// Terms (Dec 13, 2026): 15% on the first order from a new customer a
// rep brings in, 10% on that customer's repeat orders. Commission is
// payable once the customer has paid in full, so:
//   earned  — orders paid in full: rate × order total
//   pending — priced orders not yet paid in full: rate × order total
//   unpriced — orders with no total yet (Landon prices Sales orders);
//              no estimate possible, counted only
// Cancelled orders never count, and a cancelled first order does not
// burn the 15% — the first live order from that customer gets it.
// "First" is per rep + customer name (trimmed, case-insensitive),
// earliest created_at wins. This is an estimate from app data, not a
// payroll record: if Landon and a rep agree different terms for a
// customer, the agreement wins.

import { COMMISSION } from './config.js'

export const FIRST_RATE = COMMISSION.firstOrderRate
export const REPEAT_RATE = COMMISSION.repeatRate

const customerKey = (name) => (name || '').trim().toLowerCase().replace(/\s+/g, ' ')

const round2 = (n) => Math.round(n * 100) / 100

// Commission lines for one rep's orders (already filtered to that rep).
export function commissionForOrders(orders) {
  const live = (orders || [])
    .filter((o) => o.status !== 'cancelled')
    .slice()
    .sort((a, b) => (new Date(a.createdAt || 0) - new Date(b.createdAt || 0)) || (a.id - b.id))

  const seenCustomers = new Set()
  const lines = []
  let earned = 0
  let pending = 0
  let unpriced = 0

  for (const o of live) {
    const key = customerKey(o.customerName)
    const first = !seenCustomers.has(key)
    seenCustomers.add(key)
    const rate = first ? FIRST_RATE : REPEAT_RATE
    const total = o.totalCad === null || o.totalCad === undefined ? null : Number(o.totalCad)
    if (total === null) {
      unpriced += 1
      lines.push({ orderId: o.id, customerName: o.customerName, first, rate, total: null, amount: null, state: 'unpriced' })
      continue
    }
    const amount = round2(total * rate)
    const paidInFull = Number(o.amountPaidCad || 0) >= total
    if (paidInFull) earned += amount
    else pending += amount
    lines.push({
      orderId: o.id,
      customerName: o.customerName,
      first,
      rate,
      total,
      amount,
      state: paidInFull ? 'earned' : 'pending'
    })
  }

  return { earned: round2(earned), pending: round2(pending), unpriced, lines: lines.reverse() }
}

// Owner view: commission grouped by rep. Only Sales-role members earn
// commission. Orders created by anyone else (owner, co-owner, unknown)
// are not commissionable and are left out.
export function commissionByRep(orders, members) {
  const reps = (members || []).filter((m) => m.role === 'sales' && m.authId)
  return reps.map((m) => ({
    member: m,
    ...commissionForOrders((orders || []).filter((o) => o.createdBy === m.authId))
  }))
}
