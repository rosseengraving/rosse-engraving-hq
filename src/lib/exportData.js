// CSV / JSON export for backup. Pure functions, unit tested.
// Exports only what the signed-in user can already see in the app —
// RLS decides that before this code ever runs.

const csvCell = (value) => {
  if (value === null || value === undefined) return ''
  let s = String(value)
  // Stop spreadsheet formula injection from customer-typed text.
  if (/^\s*[=+\-@\t\r]/.test(s)) s = "'" + s
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s
}

export function toCsv(rows, columns) {
  const head = columns.map((c) => csvCell(c.label)).join(',')
  const body = rows.map((r) => columns.map((c) => csvCell(c.value(r))).join(','))
  return [head, ...body].join('\r\n') + '\r\n'
}

export function ordersCsv(orders) {
  return toCsv(orders, [
    { label: 'Order ID', value: (o) => o.id },
    { label: 'Customer', value: (o) => o.customerName },
    { label: 'Contact ID', value: (o) => o.contactId },
    { label: 'Item', value: (o) => o.itemDescription },
    { label: 'Quantity', value: (o) => o.quantity },
    { label: 'Status', value: (o) => o.status },
    { label: 'Total CAD', value: (o) => o.totalCad },
    { label: 'Paid CAD', value: (o) => o.amountPaidCad },
    { label: 'Balance CAD', value: (o) => o.balanceCad },
    { label: 'Due date', value: (o) => o.dueDate },
    { label: 'Created', value: (o) => o.createdAt },
    { label: 'Notes', value: (o) => o.notes }
  ])
}

export function contactsCsv(contacts) {
  return toCsv(contacts, [
    { label: 'Business', value: (c) => c.business },
    { label: 'Person', value: (c) => c.person },
    { label: 'Phone', value: (c) => c.phone },
    { label: 'Email', value: (c) => c.email },
    { label: 'Town', value: (c) => c.town },
    { label: 'Category', value: (c) => c.category },
    { label: 'Priority', value: (c) => c.priority },
    { label: 'Status', value: (c) => c.status },
    { label: 'Contacted by', value: (c) => c.contactedName },
    { label: 'Contacted at', value: (c) => c.contactedAt },
    { label: 'Assigned to', value: (c) => c.assignedName },
    { label: 'Follow up', value: (c) => c.nextTouchDate }
  ])
}

// Full backup of everything visible to this user, as JSON.
export function bookkeepingCsv(entries) {
  return toCsv(entries, [
    {label:'Date',value:e=>e.date},{label:'Type',value:e=>e.kind},{label:'Status',value:e=>e.status},
    {label:'Customer / Vendor',value:e=>e.party},{label:'Description',value:e=>e.description},
    {label:'Category',value:e=>e.category},{label:'Payment Method',value:e=>e.method},
    {label:'Amount CAD',value:e=>e.amountCad},{label:'Receipt / Invoice #',value:e=>e.receiptNo},
    {label:'Notes',value:e=>e.notes},{label:'Source',value:e=>e.source}
  ])
}

export function backupJson({ orders = [], contacts = [], stock = [], members = [], payouts = [], bookkeeping = [] }, exportedAt = new Date().toISOString()) {
  return JSON.stringify({
    app: 'Rosse Engraving HQ',
    exportedAt,
    counts: {
      orders: orders.length, contacts: contacts.length,
      stock: stock.length, members: members.length, payouts: payouts.length, bookkeeping: bookkeeping.length
    },
    orders, contacts, stock, members, payouts, bookkeeping
  }, null, 2)
}

// Trigger a file download in the browser.
export function downloadText(filename, text, type = 'text/plain') {
  const blob = new Blob([text], { type })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}
