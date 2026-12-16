// Quote calculator math. Pure functions, no UI, so they can be unit
// tested. Prices are the settled list in prices.js (CAD):
// tumbler $42 one-off / business $45 first then $30, detailed +$5,
// front & back +$7, 25+ cups 5% off, 50+ business cups 10% off;
// coaster $12/$17, set of 4 $40/$50, 20+ coasters or 5+ sets 5% off;
// keychain $10 flat, 25+ 5% off; pet tag $15 flat;
// metal cards $2.00 flat, 5% bulk discount at 200+;
// wood slice $10/$15.

export const QUOTE_PRODUCTS = [
  { id: 'tumbler_oneoff', label: 'Tumbler 20oz — one-off', unit: 'cup' },
  { id: 'tumbler_business', label: 'Tumbler 20oz — business logo', unit: 'cup' },
  { id: 'coaster', label: 'Slate coaster — single', unit: 'coaster' },
  { id: 'coaster_set', label: 'Slate coasters — set of 4', unit: 'set' },
  { id: 'keychain', label: 'Keychain', unit: 'keychain' },
  { id: 'pet_tag', label: 'Pet tag', unit: 'tag' },
  { id: 'metal_card', label: 'Metal business cards', unit: 'card' },
  { id: 'wood_slice', label: 'Wood slice ornament', unit: 'ornament' }
]

const round2 = (n) => Math.round(n * 100) / 100

// Which option toggles apply to a product.
export const quoteOptions = (productId) => ({
  detailed: ['tumbler_oneoff', 'tumbler_business', 'coaster', 'coaster_set', 'wood_slice'].includes(productId),
  frontBack: ['tumbler_oneoff', 'tumbler_business'].includes(productId)
})

export function buildQuote({ productId, quantity, detailed = false, frontBack = false, reorder = false, extraDiscountPct = 0 }) {
  const product = QUOTE_PRODUCTS.find((p) => p.id === productId) || QUOTE_PRODUCTS[0]
  const qty = Math.max(1, Math.floor(Number(quantity) || 1))
  const lines = []
  let autoPct = 0
  let autoLabel = ''

  const add = (label, amount) => lines.push({ label, amount: round2(amount) })

  if (productId === 'tumbler_oneoff') {
    add(`Tumbler 20oz × ${qty} at $42`, 42 * qty)
    if (detailed) add(`Detailed design × ${qty} at +$5`, 5 * qty)
    if (frontBack) add(`Front & back × ${qty} at +$7`, 7 * qty)
    if (qty >= 25) { autoPct = 5; autoLabel = '25+ cups, 5% off' }
  } else if (productId === 'tumbler_business') {
    if (reorder) {
      add(`Business logo cups (reorder) × ${qty} at $30`, 30 * qty)
    } else {
      add('Business logo cups — first cup at $45', 45)
      if (qty > 1) add(`Every cup after × ${qty - 1} at $30`, 30 * (qty - 1))
    }
    if (detailed) add(`Detailed design × ${qty} at +$5`, 5 * qty)
    if (frontBack) add(`Front & back × ${qty} at +$7`, 7 * qty)
    if (qty >= 50) { autoPct = 10; autoLabel = '50+ business cups, 10% off' }
    else if (qty >= 25) { autoPct = 5; autoLabel = '25+ cups, 5% off' }
  } else if (productId === 'coaster') {
    const unit = detailed ? 17 : 12
    add(`Slate coaster (${detailed ? 'detailed' : 'simple'}) × ${qty} at $${unit}`, unit * qty)
    if (qty >= 20) { autoPct = 5; autoLabel = '20+ coasters, 5% off' }
  } else if (productId === 'coaster_set') {
    const unit = detailed ? 50 : 40
    add(`Set of 4 coasters (${detailed ? 'detailed' : 'simple'}) × ${qty} at $${unit}`, unit * qty)
    if (qty >= 5) { autoPct = 5; autoLabel = '5+ sets, 5% off' }
  } else if (productId === 'keychain') {
    add(`Keychain × ${qty} at $10 flat`, 10 * qty)
    if (qty >= 25) { autoPct = 5; autoLabel = '25+ keychains, 5% off' }
  } else if (productId === 'pet_tag') {
    add(`Pet tag × ${qty} at $15 flat`, 15 * qty)
  } else if (productId === 'metal_card') {
    add(`Metal business cards × ${qty} at $2.00`, 2 * qty)
    if (qty >= 200) { autoPct = 5; autoLabel = '200+ cards, 5% bulk discount' }
  } else if (productId === 'wood_slice') {
    const unit = detailed ? 15 : 10
    add(`Wood slice ornament (${detailed ? 'detailed' : 'simple'}) × ${qty} at $${unit}`, unit * qty)
  }

  const subtotal = round2(lines.reduce((s, l) => s + l.amount, 0))
  const autoDiscount = round2(subtotal * autoPct / 100)
  const extraPct = Math.min(100, Math.max(0, Number(extraDiscountPct) || 0))
  const extraDiscount = round2((subtotal - autoDiscount) * extraPct / 100)
  const total = round2(subtotal - autoDiscount - extraDiscount)

  return {
    product, quantity: qty, lines, subtotal,
    autoPct, autoLabel, autoDiscount,
    extraPct, extraDiscount,
    total, perUnit: round2(total / qty)
  }
}

export function quoteText(quote, businessName = 'Rosse Engraving') {
  const money = (n) => `$${Number(n).toFixed(2)}`
  const out = [`${businessName} quote:`]
  for (const l of quote.lines) out.push(`- ${l.label} = ${money(l.amount)}`)
  if (quote.autoDiscount > 0) out.push(`- ${quote.autoLabel} = -${money(quote.autoDiscount)}`)
  if (quote.extraDiscount > 0) out.push(`- Discount ${quote.extraPct}% = -${money(quote.extraDiscount)}`)
  out.push(`Total: ${money(quote.total)} CAD (${money(quote.perUnit)} per ${quote.product.unit})`)
  const bulk = quote.autoPct >= 10 || quote.quantity >= 50
  out.push(bulk
    ? '50% deposit before materials are ordered, balance on pickup. Proof photo approved before anything is cut.'
    : 'Payment in full before engraving starts. Proof photo approved before anything is cut.')
  return out.join('\n')
}
