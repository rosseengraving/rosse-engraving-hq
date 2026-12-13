// Current Rosse Engraving price list (CAD). Source of truth is the
// pricing workbook; update here when Landon changes a price.
// Settled Dec 2026: coaster set $40/$50, keychain flat $10, pet tag $15.

export const PRICE_LIST = [
  {
    group: 'Tumblers — 20oz',
    lines: [
      ['One-off, simple design', '$42'],
      ['One-off, detailed design', '$47'],
      ['Business logo cups — first cup', '$45'],
      ['Business logo cups — every cup after', '$30'],
      ['Detailed design', '+$5 / cup'],
      ['Front & back', '+$7 / cup'],
      ['25+ cups', '5% off'],
      ['50+ business cups', '10% off']
    ]
  },
  {
    group: 'Slate coasters',
    lines: [
      ['Single, simple', '$12'],
      ['Single, detailed', '$17'],
      ['Set of 4, simple', '$40'],
      ['Set of 4, detailed', '$50']
    ]
  },
  {
    group: 'Keychains & tags',
    lines: [
      ['Keychain — any design, front & back included', '$10 flat'],
      ['Keychains 25+', '5% off'],
      ['Pet tag — any design, front & back included', '$15 flat']
    ]
  },
  {
    group: 'Metal business cards',
    lines: [
      ['Simple / detailed, per card', '$1.75 / $2.00'],
      ['100+ cards', '$1.50 / $1.70'],
      ['200+ cards', 'extra 5% off']
    ]
  },
  {
    group: 'Other',
    lines: [
      ['Wood slice ornament', '$10 / $15'],
      ['Bring your own item', 'Quote — tumbler-size from $25'],
      ['Photo engraving', 'Quote per image']
    ]
  }
]

export const PRICE_RULES = [
  'Quote only these prices. Custom or unusual jobs go through Landon first.',
  'Proof photo approved before anything is cut.',
  'Payment in full before engraving starts. Bulk: 50% deposit before materials are ordered.',
  'No ceramic mugs. Max engraving area 115 × 400 mm.',
  'Do not promise a delivery date until Landon confirms it.'
]
