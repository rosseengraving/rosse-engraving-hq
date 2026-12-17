import assert from 'node:assert'
import { assignedContacts, pickAssignTen, teamContactSummary, todaySummary } from '../src/lib/today.js'
import { findHelpAnswer, helpEntriesForRole, searchHelp } from '../src/lib/helpKB.js'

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

// Sales gets no stock alerts (and no unpriced nag); owner/co-owner do.
const sales = todaySummary({ orders, contacts, stock, today, role: 'sales' })
assert.ok(!sales.attention.some((a) => a.id === 'low-stock'))
assert.ok(!sales.attention.some((a) => a.id === 'unpriced'))
for (const role of ['owner', 'co_owner']) {
  const s2 = todaySummary({ orders, contacts, stock, today, role })
  assert.ok(s2.attention.some((a) => a.id === 'low-stock'), `${role} keeps low-stock alert`)
}

const empty = todaySummary({ orders: [], contacts: [], stock: [], today })
assert.equal(empty.openCount, 0)
assert.deepEqual(empty.attention, [])
assert.equal(empty.attentionCount, 0)

// Help: manager-only topics never offered to Sales.
assert.ok(!helpEntriesForRole('sales').some((e) => e.id === 'add-person'))
assert.ok(helpEntriesForRole('owner').some((e) => e.id === 'add-person'))
assert.notEqual(findHelpAnswer('how do I invite a person', 'sales').entry?.id, 'add-person')
assert.equal(findHelpAnswer('how do I invite a person', 'owner').entry?.id, 'add-person')


// My contacts: only the viewer's assigned contacts, follow-ups
// due first, then not-yet-contacted, then priority, then name.
const board = [
  { business: 'Zulu Co', assignedTo: 'wade', status: 'contacted', contactedBy: 'wade', priority: 'should_contact' },
  { business: 'Alpha Co', assignedTo: 'wade', status: 'not_contacted', priority: 'could_contact' },
  { business: 'Follow Co', assignedTo: 'wade', status: 'contacted', contactedBy: 'wade', nextTouchDate: '2026-12-15', priority: 'could_contact' },
  { business: 'Green Co', assignedTo: 'wade', status: 'not_contacted', priority: 'should_contact' },
  { business: 'Other Rep Co', assignedTo: 'someone-else', status: 'not_contacted', priority: 'should_contact' },
  { business: 'Pool Co', assignedTo: null, status: 'not_contacted', priority: 'should_contact' }
]
assert.deepEqual(
  assignedContacts(board, 'wade', today).map((x) => x.business),
  ['Follow Co', 'Green Co', 'Alpha Co', 'Zulu Co'])
assert.deepEqual(assignedContacts(board, null, today), [])
assert.deepEqual(assignedContacts(board, 'nobody', today), [])

// Team summary for an owner with nothing assigned to themselves.
const team = teamContactSummary(board, [
  { authId: 'wade', name: 'Wade Mastel' },
  { authId: 'landon', name: 'Landon' },
  { authId: null, name: 'Not joined' }
])
assert.deepEqual(team.rows, [
  { authId: 'wade', name: 'Wade Mastel', color: null, count: 4, toContact: 2 }
])
assert.equal(team.unassigned, 1)


// Assign 10 picker: only unassigned green not-contacted.
const pool = [
  ...Array.from({ length: 12 }, (_, i) => ({
    business: `Green ${String(i).padStart(2, '0')}`, priority: 'should_contact',
    status: 'not_contacted', assignedTo: null
  })),
  { business: 'Yellow', priority: 'could_contact', status: 'not_contacted', assignedTo: null },
  { business: 'Taken', priority: 'should_contact', status: 'not_contacted', assignedTo: 'wade' },
  { business: 'Reserved', priority: 'should_contact', status: 'not_contacted', assignedTo: null, reservedForEmail: 'a@b.c' },
  { business: 'Called', priority: 'should_contact', status: 'called', assignedTo: null, contactedBy: 'wade' },
  { business: 'DNC', priority: 'should_contact', status: 'do_not_call', assignedTo: null }
]
assert.equal(pickAssignTen(pool).length, 10)
assert.ok(pickAssignTen(pool).every((x) => x.business.startsWith('Green')))
assert.equal(pickAssignTen(pool.slice(0, 3)).length, 3)


// Smart help search (Sunday batch).
assert.equal(searchHelp('assign', 'owner')[0]?.id, 'assign-contacts')
assert.equal(searchHelp('payment', 'sales')[0]?.id, 'record-payment')
assert.ok(searchHelp('contacts', 'sales').some((e) => e.id === 'my-contacts'))
assert.equal(findHelpAnswer('how do I record a payment with no note', 'sales').entry?.id, 'record-payment')
assert.ok(!helpEntriesForRole('sales').some((e) => e.id === 'assign-contacts'))
assert.ok(!helpEntriesForRole('sales').some((e) => e.id === 'money-bookkeeping'))
assert.ok(helpEntriesForRole('owner').every((e) => e.steps.length <= 4))

console.log('today.test.mjs: all passed')
