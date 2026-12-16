import assert from 'node:assert'
import { todaySummary } from '../src/lib/today.js'

const today = '2026-12-15'
const orders = [
  { customerName: 'Overdue Co', status: 'in_production', dueDate: '2026-12-10', totalCad: 100, balanceCad: 40 },
  { customerName: 'Today Co', status: 'paid_ready', dueDate: '2026-12-15', totalCad: 50, balanceCad: 0 },
  { customerName: 'Soon Co', status: 'quote', dueDate: '2026-12-17', totalCad: null, balanceCad: 0 },
  { customerName: 'Done Co', status: 'picked_up', dueDate: '2026-12-01', totalCad: 30, balanceCad: 30 },
  { customerName: 'Later Co', status: 'awaiting_payment', dueDate: '2026-12-25', totalCad: 200, balanceCad: 200 }
]
const contacts = [
  { business: 'Follow Co', nextTouchDate: '2026-12-14', status: 'contacted' },
  { business: 'Customer Co', nextTouchDate: '2026-12-14', status: 'customer' },
  { business: 'Future Co', nextTouchDate: '2026-12-20', status: 'contacted' }
]
const stock = [
  { item: '20oz tumbler', colour: 'Black', onHand: 24, available: 24 },
  { item: '20oz tumbler', colour: 'Purple', onHand: 6, available: 6 },
  { item: 'Slate coaster', colour: '', onHand: 3, available: 3 },
  { item: 'Hip flasks', colour: '', onHand: 0, available: 0 }
]

const s = todaySummary({ orders, contacts, stock, today })
assert.equal(s.openCount, 4)
assert.equal(s.inProductionCount, 1)
assert.equal(s.dueSoonCount, 1) // next 3 days, not counting due today
assert.equal(s.balanceOwing, 240)
assert.equal(s.followUpCount, 1)
assert.deepEqual(s.attention.map((a) => a.id),
  ['overdue', 'due-today', 'follow-ups', 'unpriced', 'owing', 'low-stock'])
assert.equal(s.attentionCount, 7)
assert.equal(s.attention[0].preset, 'overdue')
assert.equal(s.attention[1].preset, 'due-today')
assert.equal(s.attention[2].target, 'contacts')

const empty = todaySummary({ orders: [], contacts: [], stock: [], today })
assert.equal(empty.openCount, 0)
assert.deepEqual(empty.attention, [])
assert.equal(empty.attentionCount, 0)

console.log('today.test.mjs: all passed')
