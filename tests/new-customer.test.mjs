import assert from 'node:assert'
import { findDuplicateContact, newCustomerContact, validateNewCustomer } from '../src/lib/newCustomer.js'
import { customerHistory } from '../src/lib/orderList.js'
import { ordersCsv } from '../src/lib/exportData.js'

let n = 0; const ok = (c, m) => { assert(c, m); n++ }

const contacts = [
  { id: 1, business: 'Prairie Dental', person: 'Sam', phone: '403-555-0123', email: 'sam@prairie.example', town: 'Taber' },
  { id: 2, business: 'Jane Smith', person: null, phone: null, email: null, town: 'Bow Island' }
]

// Duplicate: business + town, case/space-insensitive
ok(findDuplicateContact(contacts, { customerName: ' prairie dental ', town: 'TABER' })?.id === 1, 'dup business+town')
ok(findDuplicateContact(contacts, { customerName: 'Prairie Dental', town: 'Brooks' }) === null, 'same business other town ok')
// Duplicate: phone digits, formatting ignored
ok(findDuplicateContact(contacts, { customerName: 'Other', phone: '(403) 555 0123' })?.id === 1, 'dup phone')
ok(findDuplicateContact(contacts, { customerName: 'Other', phone: '555-0123' }) === null, 'short phone no dup')
// Duplicate: email
ok(findDuplicateContact(contacts, { customerName: 'Other', email: 'SAM@prairie.example' })?.id === 1, 'dup email')
// Duplicate: person + business
ok(findDuplicateContact(contacts, { customerName: 'Prairie Dental', person: 'sam', town: 'Brooks' })?.id === 1, 'dup person+business')
// No false positive on empty fields
ok(findDuplicateContact(contacts, { customerName: 'New Co' }) === null, 'new business no dup')
ok(findDuplicateContact([], { customerName: 'Jane Smith', town: 'Bow Island' }) === null, 'empty contacts')

// Contact payload: Sales assigned to creator, managers unassigned
const sales = newCustomerContact(
  { customerName: ' New Co ', person: ' Jo ', phone: '403-555-9999', email: 'jo@new.example', town: 'Bow Island' },
  { isSales: true, currentUserId: 'wade-auth' }
)
ok(sales.business === 'New Co' && sales.person === 'Jo', 'payload trims')
ok(sales.assignedTo === 'wade-auth', 'sales assigned to creator')
ok(sales.status === 'customer' && sales.priority === 'already_contacted', 'customer status blue')
const owner = newCustomerContact({ customerName: 'Jane Smith' }, { isSales: false, currentUserId: 'landon-auth' })
ok(owner.assignedTo === null, 'owner order unassigned')
ok(owner.person === null && owner.phone === null && owner.email === null && owner.town === null, 'blank info nulls')

// Bad email fails before anything saves; blank is fine
assert.throws(() => validateNewCustomer({ email: 'not-an-email' }), /does not look right/); n++
validateNewCustomer({ email: '' }); validateNewCustomer({}); n++

// History: linked contact matches even when the name differs
const orders = [
  { id: 10, customerName: 'Prairie Dental', contactId: 1, createdAt: '2026-12-01' },
  { id: 11, customerName: 'Prairie Dental Clinic', contactId: 1, createdAt: '2026-12-10' },
  { id: 12, customerName: 'Prairie Dental', contactId: null, createdAt: '2026-11-01' },
  { id: 13, customerName: 'Someone Else', contactId: 2, createdAt: '2026-12-05' }
]
const hist = customerHistory(orders, orders[0])
ok(hist.length === 2 && hist[0].id === 11 && hist[1].id === 12, 'history by contact then name')
ok(customerHistory(orders, { id: 99, customerName: '', contactId: 2 }).length === 1, 'history contact only')

// Export carries the link
ok(ordersCsv(orders).includes('Contact ID'), 'csv contact id column')

console.log(`new-customer: ${n} checks passed`)
