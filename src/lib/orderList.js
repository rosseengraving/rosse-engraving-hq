// Orders list filtering and sorting. Pure functions, unit tested.

// Default view is Open orders (Landon, Dec 17, 2026): picked-up
// orders cluttered the list. Past orders is its own filter.
export const QUICK_FILTERS = [
  { id: 'open', label: 'Open orders' },
  { id: 'past', label: 'Past orders' },
  { id: 'overdue', label: 'Overdue' },
  { id: 'owing', label: 'Balance owing' },
  { id: 'unpriced', label: 'Not priced' },
  { id: 'due-today', label: 'Due today' },
  { id: 'due-3', label: 'Due in 3 days' },
  { id: 'all', label: 'Everything' }
]

export const ORDER_SORTS = [
  { id: 'newest', label: 'Newest first' },
  { id: 'due', label: 'Due soonest' },
  { id: 'owing', label: 'Largest balance first' },
  { id: 'customer', label: 'Customer A–Z' }
]

export const isPastOrder = (o) => o.status === 'picked_up' || o.status === 'cancelled'
const isOpen = (o) => !isPastOrder(o)
const isOverdue = (o, now = Date.now()) =>
  isOpen(o) && o.dueDate && new Date(o.dueDate + 'T23:59:59').getTime() < now

const edmontonToday = () =>
  new Date().toLocaleDateString('en-CA', { timeZone: 'America/Edmonton' })
const addDays = (dateStr, days) => {
  const d = new Date(dateStr + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

export function quickFilterMatch(order, quickId, now = Date.now(), today = edmontonToday()) {
  switch (quickId) {
    case 'open': return isOpen(order)
    case 'past': return isPastOrder(order)
    case 'overdue': return isOverdue(order, now)
    case 'owing': return isOpen(order) && order.status !== 'quote' && (order.balanceCad || 0) > 0
    case 'unpriced': return isOpen(order) && order.totalCad === null
    case 'due-today': return isOpen(order) && order.dueDate === today
    case 'due-3': return isOpen(order) && order.dueDate > today && order.dueDate <= addDays(today, 3)
    default: return true
  }
}

export function sortOrders(orders, sortId) {
  const list = [...orders]
  switch (sortId) {
    case 'due':
      // Open orders with a due date first, soonest first. No due date
      // and closed orders sink to the bottom, newest first there.
      return list.sort((a, b) => {
        const rank = (o) => (isOpen(o) && o.dueDate ? 0 : isOpen(o) ? 1 : 2)
        const ra = rank(a); const rb = rank(b)
        if (ra !== rb) return ra - rb
        if (ra === 0 && a.dueDate !== b.dueDate) return a.dueDate < b.dueDate ? -1 : 1
        return new Date(b.createdAt) - new Date(a.createdAt)
      })
    case 'owing':
      return list.sort((a, b) =>
        ((b.balanceCad || 0) - (a.balanceCad || 0)) ||
        (new Date(b.createdAt) - new Date(a.createdAt)))
    case 'customer':
      return list.sort((a, b) =>
        (a.customerName || '').localeCompare(b.customerName || '') ||
        (new Date(b.createdAt) - new Date(a.createdAt)))
    default:
      return list.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
  }
}

// Other orders for the same customer (case-insensitive), newest first.
export function customerHistory(orders, order) {
  const name = (order.customerName || '').trim().toLowerCase()
  if (!name && !order.contactId) return []
  return orders
    .filter((o) => o.id !== order.id && (
      // Linked contact wins: same contact, even if the name was typed
      // a little differently on an older order.
      (order.contactId && o.contactId && String(o.contactId) === String(order.contactId)) ||
      (name && (o.customerName || '').trim().toLowerCase() === name)
    ))
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
}

// One filter at a time plus search. Searching from the default Open
// view also finds past orders, so an old job is never lost; any
// other filter keeps its exact meaning while searching.
export function filterOrders(orders, { filter = 'all', quick = 'open', query = '' } = {}) {
  const q = query.trim().toLowerCase()
  return orders.filter((o) => {
    if (filter !== 'all' && o.status !== filter) return false
    const searchAll = q && filter === 'all' && quick === 'open'
    if (!searchAll && !quickFilterMatch(o, quick)) return false
    if (!q) return true
    return (
      (o.customerName || '').toLowerCase().includes(q) ||
      (o.itemDescription || '').toLowerCase().includes(q) ||
      (o.notes || '').toLowerCase().includes(q)
    )
  })
}
