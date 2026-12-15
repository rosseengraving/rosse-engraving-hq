// Orders list filtering and sorting. Pure functions, unit tested.

export const QUICK_FILTERS = [
  { id: 'all', label: 'Everything' },
  { id: 'open', label: 'Open' },
  { id: 'overdue', label: 'Overdue' },
  { id: 'owing', label: 'Balance owing' },
  { id: 'unpriced', label: 'Not priced' }
]

export const ORDER_SORTS = [
  { id: 'newest', label: 'Newest first' },
  { id: 'due', label: 'Due soonest' },
  { id: 'owing', label: 'Balance owing' },
  { id: 'customer', label: 'Customer A–Z' }
]

const isOpen = (o) => o.status !== 'picked_up' && o.status !== 'cancelled'
const isOverdue = (o, now = Date.now()) =>
  isOpen(o) && o.dueDate && new Date(o.dueDate + 'T23:59:59').getTime() < now

export function quickFilterMatch(order, quickId, now = Date.now()) {
  switch (quickId) {
    case 'open': return isOpen(order)
    case 'overdue': return isOverdue(order, now)
    case 'owing': return isOpen(order) && order.status !== 'quote' && (order.balanceCad || 0) > 0
    case 'unpriced': return isOpen(order) && order.totalCad === null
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
  if (!name) return []
  return orders
    .filter((o) => o.id !== order.id && (o.customerName || '').trim().toLowerCase() === name)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
}
