// Per-member colours. Landon assigns one to each person (Wade = blue)
// so order rows show whose order it is at a glance. Fixed palette —
// bright enough to read on the dark theme, distinct from each other.

export const MEMBER_COLORS = [
  { name: 'Blue', value: '#3b82f6' },
  { name: 'Green', value: '#22c55e' },
  { name: 'Orange', value: '#f97316' },
  { name: 'Pink', value: '#ec4899' },
  { name: 'Purple', value: '#a855f7' },
  { name: 'Teal', value: '#14b8a6' },
  { name: 'Yellow', value: '#eab308' },
  { name: 'Red', value: '#ef4444' }
]

// Colour for a member: their assigned colour, or a stable default
// picked from the palette by member id so everyone still gets a
// distinct-ish colour before Landon assigns one.
export function memberColor(member) {
  if (!member) return '#8a8a94'
  if (member.color) return member.color
  const seed = String(member.id || member.authId || member.email || '')
  let hash = 0
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0
  return MEMBER_COLORS[hash % MEMBER_COLORS.length].value
}

// Map auth user id -> member, for tagging orders by creator.
export function membersByAuthId(members) {
  const map = {}
  for (const m of members || []) if (m.authId) map[m.authId] = m
  return map
}
