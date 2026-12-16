// Today dashboard summary. Pure functions, unit tested.
// Everything here works off data the signed-in person can already
// see (RLS decides that), so Sales only ever sees their own numbers.

const isOpen = (o) => o.status !== 'picked_up' && o.status !== 'cancelled'

const addDays = (dateStr, days) => {
  const d = new Date(dateStr + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

export function todaySummary({ orders = [], contacts = [], stock = [], today, role = '' }) {
  const open = orders.filter(isOpen)
  const overdue = open.filter((o) => o.dueDate && o.dueDate < today)
  const dueToday = open.filter((o) => o.dueDate === today)
  const dueSoon = open.filter(
    (o) => o.dueDate && o.dueDate > today && o.dueDate <= addDays(today, 3)
  )
  const owing = open.filter((o) => o.status !== 'quote' && (o.balanceCad || 0) > 0)
  const unpriced = open.filter((o) => o.totalCad === null || o.totalCad === undefined)
  const inProduction = open.filter((o) => o.status === 'in_production')
  const followUps = contacts.filter(
    (x) => x.nextTouchDate && x.nextTouchDate <= today &&
      x.status !== 'customer' && x.status !== 'do_not_call'
  )
  // Zero on hand is excluded: several items are seeded 0 until
  // Landon counts them, and a false alarm every morning helps nobody.
  const lowStock = stock.filter((s) => s.onHand > 0 && s.available <= 5)
  const balanceOwing = owing.reduce((sum, o) => sum + (o.balanceCad || 0), 0)

  // Needs attention, worst first. Each row taps through to the list
  // already filtered to just those items.
  const attention = []
  if (overdue.length) attention.push({
    id: 'overdue', tone: 'bad', count: overdue.length,
    label: overdue.length === 1 ? 'order overdue' : 'orders overdue',
    detail: overdue.map((o) => o.customerName).slice(0, 3).join(', '),
    target: 'pipeline', preset: 'overdue'
  })
  if (dueToday.length) attention.push({
    id: 'due-today', tone: 'warn', count: dueToday.length,
    label: dueToday.length === 1 ? 'order due today' : 'orders due today',
    detail: dueToday.map((o) => o.customerName).slice(0, 3).join(', '),
    target: 'pipeline', preset: 'due-today'
  })
  if (followUps.length) attention.push({
    id: 'follow-ups', tone: 'warn', count: followUps.length,
    label: followUps.length === 1 ? 'follow-up due' : 'follow-ups due',
    detail: followUps.map((x) => x.business).slice(0, 3).join(', '),
    target: 'contacts', preset: 'followup'
  })
  if (unpriced.length && role !== 'sales') attention.push({
    id: 'unpriced', tone: 'warn', count: unpriced.length,
    label: unpriced.length === 1 ? 'order not priced yet' : 'orders not priced yet',
    detail: unpriced.map((o) => o.customerName).slice(0, 3).join(', '),
    target: 'pipeline', preset: 'unpriced'
  })
  if (owing.length) attention.push({
    id: 'owing', tone: 'plain', count: owing.length,
    label: owing.length === 1 ? 'order with a balance owing' : 'orders with a balance owing',
    detail: `$${balanceOwing.toFixed(2)} still to come in`,
    target: 'pipeline', preset: 'owing'
  })
  // Stock alerts are owner/co-owner only (Landon, Dec 15): Sales
  // should not get low-stock nags on Today.
  if (lowStock.length && role !== 'sales') attention.push({
    id: 'low-stock', tone: 'plain', count: lowStock.length,
    label: lowStock.length === 1 ? 'stock item running low' : 'stock items running low',
    detail: lowStock.map((s) => `${s.item}${s.colour ? ` (${s.colour})` : ''} — ${s.available} available`).slice(0, 3).join(', '),
    target: 'stock', preset: ''
  })

  return {
    openCount: open.length,
    inProductionCount: inProduction.length,
    dueSoonCount: dueSoon.length,
    balanceOwing,
    followUpCount: followUps.length,
    attention,
    attentionCount: attention.reduce((sum, a) => sum + a.count, 0)
  }
}
