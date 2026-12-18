// Group stock variants (colours) under one parent item so the Stock
// screen stays clean: "Pet tag blanks — 42" expands to its colours.
export function groupStock(stock = []) {
  const byItem = new Map()
  for (const s of stock) {
    const name = (s.item || '').trim()
    const key = name.toLowerCase()
    if (!byItem.has(key)) byItem.set(key, { key, name, variants: [] })
    byItem.get(key).variants.push(s)
  }
  return [...byItem.values()].map((g) => {
    const variants = [...g.variants].sort((a, b) =>
      (a.colour || '').localeCompare(b.colour || ''))
    const sum = (f) => variants.reduce((t, s) => t + (Number(s[f]) || 0), 0)
    return {
      ...g,
      variants,
      onHand: sum('onHand'),
      available: sum('available'),
      reserved: sum('reserved'),
      low: variants.filter((s) => s.available >= 1 && s.available <= 5),
      short: variants.filter((s) => s.available < 0)
    }
  })
}

export const variantLabel = (s) => (s.colour || '').trim() || 'Standard'
