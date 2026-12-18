import assert from 'node:assert'
import { buildQuote, quoteText } from '../src/lib/quote.js'
import { quickFilterMatch, filterOrders, sortOrders, customerHistory } from '../src/lib/orderList.js'
import { ordersCsv, contactsCsv, backupJson, toCsv } from '../src/lib/exportData.js'

let n = 0; const ok = (c, m) => { assert(c, m); n++ }

// Quote: 200 cards $2 with 5% bulk = $380; Monarch honour $323 = extra 15%
let q = buildQuote({ productId: 'metal_card', quantity: 200, extraDiscountPct: 15 })
ok(q.subtotal === 400 && q.total === 323, 'monarch 323')
// Business tumblers 25 detailed front/back: 45+24*30=765, +125+175=1065, 5% off = 1011.75
q = buildQuote({ productId: 'tumbler_business', quantity: 25, detailed: true, frontBack: true })
ok(q.subtotal === 1065 && q.autoDiscount === 53.25 && q.total === 1011.75, 'business 25')
// 50 business: 45+49*30=1515, 10% = 1363.50 (Unity invoice)
q = buildQuote({ productId: 'tumbler_business', quantity: 50 })
ok(q.total === 1363.5, 'business 50 unity')
// One-off detailed front/back single: 42+5+7=54
q = buildQuote({ productId: 'tumbler_oneoff', quantity: 1, detailed: true, frontBack: true })
ok(q.total === 54, 'oneoff options')
// Coaster set detailed x5: 250 -5% = 237.50
q = buildQuote({ productId: 'coaster_set', quantity: 5, detailed: true })
ok(q.total === 237.5, 'coaster sets')
// Keychain 25: 250-5%=237.5; pet tag no discount; qty floor
ok(buildQuote({ productId: 'keychain', quantity: 25 }).total === 237.5, 'keychain 25')
ok(buildQuote({ productId: 'pet_tag', quantity: 3 }).total === 45, 'pet tags')
ok(buildQuote({ productId: 'metal_card', quantity: 0 }).quantity === 1, 'qty floor')
ok(quoteText(buildQuote({ productId: 'metal_card', quantity: 200 })).includes('Total: $380.00'), 'quote text 380')
ok(buildQuote({ productId: 'tumbler_business', quantity: 10, reorder: true }).subtotal === 300, 'reorder 30/cup')

// Order list
const now = new Date('2026-12-14T12:00:00').getTime()
const orders = [
  { id: 1, customerName: 'Beta', status: 'in_production', dueDate: '2026-12-20', totalCad: 100, balanceCad: 40, createdAt: '2026-12-01' },
  { id: 2, customerName: 'alpha', status: 'quote', dueDate: '2026-12-10', totalCad: null, balanceCad: null, createdAt: '2026-12-05' },
  { id: 3, customerName: 'Beta', status: 'picked_up', dueDate: '2026-12-01', totalCad: 50, balanceCad: 0, createdAt: '2026-11-01' },
  { id: 4, customerName: 'Gamma', status: 'awaiting_payment', dueDate: null, totalCad: 80, balanceCad: 80, createdAt: '2026-12-10' }
]
ok(quickFilterMatch(orders[1], 'overdue', now) === true, 'overdue quote open')
ok(quickFilterMatch(orders[2], 'overdue', now) === false, 'picked up not overdue')
ok(quickFilterMatch(orders[3], 'owing', now) === true, 'owing')
ok(quickFilterMatch(orders[1], 'owing', now) === false, 'quote not owing')
ok(quickFilterMatch(orders[1], 'unpriced', now) === true, 'unpriced')
ok(sortOrders(orders, 'due')[0].id === 2, 'due soonest first')
ok(sortOrders(orders, 'due').at(-1).id === 3, 'closed sinks')
ok(sortOrders(orders, 'owing')[0].id === 4, 'owing sort')
ok(sortOrders(orders, 'customer')[0].id === 2, 'customer sort')
ok(customerHistory(orders, orders[0]).length === 1, 'history')
// Past orders (Dec 17): default open hides picked up, Past shows them,
// search from open still finds them, other filters stay exact.
const withCancelled = [...orders, { id: 5, customerName: 'Delta', status: 'cancelled', dueDate: null, totalCad: 10, balanceCad: 0, createdAt: '2026-12-11' }]
ok(quickFilterMatch(orders[2], 'past') === true, 'picked up is past')
ok(quickFilterMatch(withCancelled[4], 'past') === true, 'cancelled is past')
ok(filterOrders(withCancelled, {}).length === 3, 'default open only')
ok(filterOrders(withCancelled, { quick: 'past' }).length === 2, 'past filter')
ok(filterOrders(withCancelled, { quick: 'all' }).length === 5, 'everything')
ok(filterOrders(withCancelled, { query: 'beta' }).length === 2, 'search open finds past')
ok(filterOrders(withCancelled, { quick: 'past', query: 'beta' }).length === 1, 'search within past')
ok(filterOrders(withCancelled, { filter: 'picked_up', quick: 'all' }).length === 1, 'status picked up')

// Export
const csv = ordersCsv([{ ...orders[0], itemDescription: 'Cup, black "x"', notes: '=SUM(A1)', amountPaidCad: 60 }])
ok(csv.includes('"Cup, black ""x"""'), 'csv quoting')
ok(csv.includes("'=SUM(A1)"), 'formula injection guard')
ok(contactsCsv([{ business: 'A,B', phone: '403' }]).includes('"A,B"'), 'contacts csv')
const backup = JSON.parse(backupJson({ orders, contacts: [{}] }, '2026-12-14T00:00:00Z'))
ok(backup.counts.orders === 4 && backup.counts.contacts === 1, 'backup counts')
ok(toCsv([], [{ label: 'A', value: () => 1 }]) === 'A\r\n', 'empty csv')

console.log(`batch6 unit tests: ${n}/${n} passed`)
