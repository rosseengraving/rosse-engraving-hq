// Commission estimate tests. Run: node tests/commission.test.mjs
import assert from 'node:assert'
import { commissionForOrders, commissionByRep } from '../src/lib/commission.js'

const o = (id, customerName, totalCad, amountPaidCad, status, createdAt, createdBy = 'rep1') =>
  ({ id, customerName, totalCad, amountPaidCad, status, createdAt, createdBy })

// First order paid in full = 15% earned; repeat part-paid = 10% pending.
let r = commissionForOrders([
  o(1, 'Acme', 726.75, 726.75, 'picked_up', '2026-12-01'),
  o(2, 'Acme', 300, 100, 'awaiting_payment', '2026-12-05')
])
assert.equal(r.earned, 109.01)
assert.equal(r.pending, 30)
assert.equal(r.unpriced, 0)

// Cancelled first order does not burn the 15%.
r = commissionForOrders([
  o(1, 'Acme', 500, 0, 'cancelled', '2026-12-01'),
  o(2, 'acme ', 500, 500, 'done', '2026-12-02')
])
assert.equal(r.earned, 75)

// Unpriced order counts, no amount.
r = commissionForOrders([o(1, 'New Co', null, 0, 'quote', '2026-12-01')])
assert.equal(r.unpriced, 1)
assert.equal(r.earned + r.pending, 0)

// Different customers each get a first order at 15%.
r = commissionForOrders([
  o(1, 'A', 100, 100, 'done', '2026-12-01'),
  o(2, 'B', 100, 100, 'done', '2026-12-02')
])
assert.equal(r.earned, 30)

// Owner view: only sales reps, only their own orders.
const reps = commissionByRep(
  [o(1, 'A', 100, 100, 'done', '2026-12-01', 'rep1'), o(2, 'B', 999, 999, 'done', '2026-12-01', 'owner1')],
  [
    { name: 'Wade', role: 'sales', authId: 'rep1' },
    { name: 'Landon', role: 'owner', authId: 'owner1' }
  ]
)
assert.equal(reps.length, 1)
assert.equal(reps[0].earned, 15)

console.log('commission tests passed')
