import assert from 'node:assert'
import { groupStock, variantLabel } from '../src/lib/stockGroups.js'

const stock = [
  { id: 1, item: 'Pet tag blanks', colour: 'Pink', onHand: 5, available: 5, reserved: 0 },
  { id: 2, item: 'Pet tag blanks', colour: 'Black', onHand: 5, available: 3, reserved: 2 },
  { id: 3, item: 'pet tag blanks', colour: 'Red', onHand: 5, available: -1, reserved: 6 },
  { id: 4, item: '20oz tumbler', colour: 'Black', onHand: 24, available: 24, reserved: 0 },
  { id: 5, item: '20oz tumbler', colour: 'Purple', onHand: 6, available: 6, reserved: 0 },
  { id: 6, item: 'Slate coasters', colour: '', onHand: 54, available: 54, reserved: 0 }
]
const groups = groupStock(stock)
assert.equal(groups.length, 3)
const pet = groups[0]
assert.equal(pet.name, 'Pet tag blanks')
assert.equal(pet.variants.length, 3)
assert.equal(pet.onHand, 15)
assert.equal(pet.available, 7)
assert.equal(pet.reserved, 8)
assert.deepEqual(pet.variants.map((v) => v.colour), ['Black', 'Pink', 'Red'])
assert.equal(pet.low.length, 2)
assert.equal(pet.short.length, 1)
assert.equal(groups[1].onHand, 30)
assert.equal(variantLabel(groups[2].variants[0]), 'Standard')
assert.deepEqual(groupStock([]), [])
console.log('stock-groups: all pass')
