// Money and date helpers. All money is CAD.

export const money = (n) =>
  n === null || n === undefined || Number.isNaN(Number(n))
    ? '—'
    : `$${Number(n).toFixed(2)}`

const edmontonDay = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Edmonton',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
})

// YYYY-MM-DD for a timestamp, in America/Edmonton time.
export const edmontonDate = (iso) => {
  if (!iso) return ''
  const parts = edmontonDay.formatToParts(new Date(iso))
  const get = (t) => parts.find((p) => p.type === t).value
  return `${get('year')}-${get('month')}-${get('day')}`
}

// YYYY-MM for a timestamp, in America/Edmonton time.
export const edmontonMonth = (iso) => edmontonDate(iso).slice(0, 7)

// YYYY-MM for right now, in America/Edmonton time.
export const currentEdmontonMonth = () => edmontonMonth(new Date().toISOString())

// Short readable date, e.g. "Dec 9, 2026".
export const shortDate = (iso) => {
  if (!iso) return '—'
  // Date-only values (due dates) are calendar dates, not instants:
  // pin to midday UTC so Edmonton rendering shows the same day.
  const value = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso + 'T12:00:00Z' : iso
  return new Date(value).toLocaleDateString('en-CA', {
    timeZone: 'America/Edmonton',
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  })
}

export const STATUSES = [
  { value: 'quote', label: 'Quote' },
  { value: 'awaiting_payment', label: 'Awaiting payment' },
  { value: 'paid_ready', label: 'Paid — ready to start' },
  { value: 'in_production', label: 'In production' },
  { value: 'done', label: 'Done' },
  { value: 'picked_up', label: 'Picked up' },
  { value: 'cancelled', label: 'Cancelled' }
]

export const statusLabel = (value) =>
  STATUSES.find((s) => s.value === value)?.label || value

export const PAYMENT_METHODS = ['e-Transfer', 'Cash', 'Card', 'Cheque']

export const ROLES = [
  { value: 'owner', label: 'Owner' },
  { value: 'co_owner', label: 'Co-owner' },
  { value: 'sales', label: 'Sales' }
]

export const roleLabel = (value) =>
  ROLES.find((r) => r.value === value)?.label || value

// Roles that may change stock counts and prices.
export const canEditStock = (role) => role === 'owner' || role === 'co_owner'
export const canChangePrices = (role) => role === 'owner' || role === 'co_owner'
export const canDeleteOrders = (role) => role === 'owner' || role === 'co_owner'
export const canManagePeople = (role) => role === 'owner'

// Active orders still have money or work outstanding.
export const isActiveOrder = (o) => o.status !== 'cancelled' && o.status !== 'picked_up'
