// Data access for Rosse Engraving HQ.
//
// Tables (see supabase/ schema — column names here must match it):
//   members      id, email, name, role
//   orders       id, created_by, customer_name, item_description, quantity,
//                total_cad, status, due_date, notes, created_at, updated_at
//   payments     id, order_id, amount_cad, method, note, paid_at
//   steps        id, order_id, label, done, sort_order
//   stock_items  id, item, colour, on_hand, updated_at
//
// Per-user isolation (Dec 10, 2026): every order carries created_by
// (the creator's auth user id). Sales see only their own orders and
// the payments/steps on those orders, plus their own member row.
// Stock is the only shared read. Role limits are enforced server-side
// by RLS + the sales guard trigger (see supabase/schema.sql). The UI
// mirrors them so a role never sees a button that would fail:
//   sales    — add orders/payments/steps ON THEIR OWN ORDERS ONLY;
//              change an order's status and notes only; no deletes,
//              no price changes, no stock writes, and cannot tick off
//              production steps (no UPDATE on steps).
//   co_owner — everything except managing members.
//   owner    — everything.
//
// Row mapping converts snake_case columns to the camelCase shapes the UI uses:
//   order { id, createdBy, customerName, itemDescription, stockItemId, quantity,
//           totalCad, status, dueDate, notes, createdAt, updatedAt, amountPaidCad,
//           balanceCad,
//           payments: [{id, amountCad, method, note, paidAt}],
//           steps: [{id, label, done, sortOrder}] }
//   stock { id, item, colour, onHand, reserved, available, updatedAt }
//   member { id, email, name, role }
//
// Server-side row level security in Supabase is the real enforcement for
// roles. The UI hides controls a role should not see, but it never relies
// on that alone.

import { supabase } from './supabase'

// PostgREST caps a single response (1000 rows by default). Page
// through with range() so counts, balances, and backups never
// silently truncate as the business grows. `build` returns a fresh
// query each call (queries are single-use once ranged).
async function fetchAll(build) {
  const PAGE = 1000
  const rows = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await build().range(from, from + PAGE - 1)
    if (error) throw error
    rows.push(...(data || []))
    if (!data || data.length < PAGE) return rows
  }
}

// ilike treats _ and % as wildcards; emails contain underscores, so
// escape them for an exact case-insensitive match.
const ilikeExact = (value) => String(value).replace(/[\\%_]/g, '\\$&')

// ---------- mapping ----------

const mapOrder = (row, payments = [], steps = []) => {
  const paid = payments.reduce((sum, p) => sum + Number(p.amount_cad || 0), 0)
  const total = row.total_cad === null || row.total_cad === undefined ? null : Number(row.total_cad)
  return {
    id: row.id,
    createdBy: row.created_by || null,
    customerName: row.customer_name,
    itemDescription: row.item_description,
    stockItemId: row.stock_item_id || null,
    quantity: row.quantity,
    totalCad: total,
    status: row.status,
    dueDate: row.due_date,
    notes: row.notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    amountPaidCad: paid,
    balanceCad: total === null ? null : Math.max(0, total - paid),
    payments: payments.map((p) => ({
      id: p.id,
      amountCad: Number(p.amount_cad),
      method: p.method,
      note: p.note,
      paidAt: p.paid_at
    })),
    steps: steps
      .slice()
      .sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0))
      .map((s) => ({ id: s.id, label: s.label, done: s.done, sortOrder: s.sort_order }))
  }
}

const mapStock = (row) => ({
  id: row.id,
  item: row.item,
  colour: row.colour,
  onHand: Number(row.on_hand),
  // From the stock_availability view. When the view is not there yet
  // (fallback read of stock_items), these default to "nothing reserved".
  reserved: row.reserved === undefined || row.reserved === null ? 0 : Number(row.reserved),
  available:
    row.available === undefined || row.available === null
      ? Number(row.on_hand)
      : Number(row.available),
  updatedAt: row.updated_at
})

const mapMember = (row) => ({
  id: row.id,
  email: row.email,
  username: row.username || null,
  authId: row.auth_id || null,
  name: row.name,
  role: row.role,
  color: row.color || null
})

// ---------- members / role ----------

export async function getMemberByEmail(email) {
  const { data, error } = await supabase
    .from('members')
    .select('*')
    .ilike('email', ilikeExact(email))
    .maybeSingle()
  if (error) throw error
  return data ? mapMember(data) : null
}

// Look a member up by their Supabase auth user id. This is the reliable
// lookup: a member's sign-in email can be an internal address
// (<username>@rosse-hq.local) while their member email is their real
// address, so an email lookup misses them. Prefer this over
// getMemberByEmail when the auth user id is known.
export async function getMemberByAuthId(authId) {
  if (!authId) return null
  const { data, error } = await supabase
    .from('members')
    .select('*')
    .eq('auth_id', authId)
    .maybeSingle()
  if (error) throw error
  return data ? mapMember(data) : null
}

export async function listMembers() {
  const data = await fetchAll(() => supabase
    .from('members')
    .select('*')
    .order('name', { ascending: true }))
  return data.map(mapMember)
}

export async function addMember({ email, name, role }) {
  const { data, error } = await supabase
    .from('members')
    .insert({ email: email.trim(), name: name.trim(), role })
    .select()
    .single()
  if (error) throw error
  return mapMember(data)
}

// Owner only (RLS: members_owner_all). Assign a person's colour.
export async function setMemberColor(id, color) {
  const { error } = await supabase.from('members').update({ color }).eq('id', id)
  if (error) throw error
}

export async function removeMember(id) {
  const { error } = await supabase.from('members').delete().eq('id', id)
  if (error) throw error
}

// ---------- access requests ----------
//
// The request-access flow (see docs/request-access-design.md):
//   1. A visitor asks for access (requestAccess, anonymous). The row is
//      just a request — it grants nothing.
//   2. Landon is emailed (notify, via the access-requests Edge Function).
//   3. The owner approves in People (approveAccessRequest, Edge Function
//      sends the Supabase invite email) or declines (declineAccessRequest,
//      plain DB update, no email).
//   4. The invitee clicks the invite link and finishes setup on the
//      Setup screen (completeAccessSetup, Edge Function creates their
//      member row and moves their sign-in email to <username>@rosse-hq.local).
//
// The Edge Function is the only part that uses the service key (to send
// email and to invite). It is never in the app bundle. If it is not
// deployed yet, requestAccess still saves the request (Landon sees it in
// People) and reports that the email could not be sent.

// Username rules, mirroring supabase/functions/access-requests/lib.ts.
// Keep the two in sync: a username maps to <username>@rosse-hq.local.
export const isValidUsername = (username) =>
  /^[a-z0-9_]{3,20}$/.test((username || '').trim().toLowerCase())

const ACCESS_FUNCTION = 'access-requests'

async function invokeAccessFunction(body) {
  const { data, error } = await supabase.functions.invoke(ACCESS_FUNCTION, { body })
  if (error) throw error
  return data || {}
}

const mapAccessRequest = (row) => ({
  id: row.id,
  name: row.name,
  email: row.email,
  requestedRole: row.requested_role,
  approvedRole: row.approved_role || null,
  status: row.status,
  requestedAt: row.requested_at,
  decidedAt: row.decided_at || null,
  inviteSentAt: row.invite_sent_at || null,
  completedAt: row.completed_at || null
})

export async function requestAccess({ name, email, requestedRole }) {
  const cleanName = (name || '').trim()
  const cleanEmail = (email || '').trim().toLowerCase()
  const role = requestedRole === 'co_owner' ? 'co_owner' : 'sales'
  if (!cleanName) throw new Error('Enter your name.')
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cleanEmail)) throw new Error('Enter a valid email address.')
  // Insert only — no .select() back. Anon has no SELECT policy on this
  // table (by design, so nobody can list other people's requests), and
  // PostgREST's INSERT ... RETURNING would need one. The row is saved;
  // notify finds it by email (the unique index allows one live request
  // per email).
  const { error } = await supabase
    .from('access_requests')
    .insert({ name: cleanName, email: cleanEmail, requested_role: role })
  if (error) {
    // One live request per email. A duplicate is not an error to the
    // visitor — they already asked, and Landon will get to it.
    if (error.code === '23505') {
      const err = new Error('ALREADY_REQUESTED')
      err.code = 'ALREADY_REQUESTED'
      throw err
    }
    throw error
  }
  // Tell Landon by email. Best-effort: the request is saved either way
  // and shows in People, so a failed email is a warning, not a failure.
  let emailSent = false
  try {
    const result = await invokeAccessFunction({ action: 'notify', email: cleanEmail })
    emailSent = result?.ok === true
  } catch {
    emailSent = false
  }
  return { request: { name: cleanName, email: cleanEmail, requestedRole: role }, emailSent }
}

export async function listAccessRequests() {
  const data = await fetchAll(() => supabase
    .from('access_requests')
    .select('*')
    .order('requested_at', { ascending: false }))
  return data.map(mapAccessRequest)
}

// The signed-in person's own live request (pending or approved), for
// the Setup screen. Returns null when there is none.
export async function getAccessRequestForEmail(email) {
  if (!email) return null
  const { data, error } = await supabase
    .from('access_requests')
    .select('*')
    .ilike('email', ilikeExact(email))
    .in('status', ['pending', 'approved'])
    .order('requested_at', { ascending: false })
    .maybeSingle()
  if (error) throw error
  return data ? mapAccessRequest(data) : null
}

// Owner only. Invite a person directly, without them having to request
// first: creates a pending access request for them, then approves it.
// Approving emails them a setup link when email sending works; until a
// real email sender is set up it returns a setup link for the owner to
// send himself. Either way they set up their own username and password,
// exactly as if they had requested access.
export async function invitePerson({ name, email, role }) {
  const cleanName = (name || '').trim()
  const cleanEmail = (email || '').trim().toLowerCase()
  const finalRole = ['owner', 'co_owner', 'sales'].includes(role) ? role : 'sales'
  if (!cleanName) throw new Error('Enter their name.')
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cleanEmail)) throw new Error('Enter a valid email address.')
  const { data, error } = await supabase
    .from('access_requests')
    .insert({ name: cleanName, email: cleanEmail, requested_role: finalRole })
    .select()
    .single()
  if (error) {
    if (error.code === '23505') throw new Error('That email already has a live invite or access request. It is listed above.')
    throw new Error('Could not create the invite. Check your connection and try again.')
  }
  const request = mapAccessRequest(data)
  const result = await approveAccessRequest(request.id, finalRole)
  return { ...request, emailSent: result?.emailSent === true, setupLink: result?.setupLink || '' }
}

// Owner only. Approves the request and marks it approved. Returns
// { emailSent, setupLink } — setupLink is set when the invite email
// could not be sent and the owner needs to pass the link on himself.
export async function approveAccessRequest(requestId, role) {
  const result = await invokeAccessFunction({ action: 'approve', requestId, role })
  if (result?.error) throw new Error(result.error)
  return result
}

// Owner only. Fresh setup link for an invite already sent, for when the
// first link expired or never arrived. No email is sent.
export async function getSetupLink(requestId) {
  const result = await invokeAccessFunction({ action: 'link', requestId })
  if (result?.error) throw new Error(result.error)
  if (!result?.setupLink) throw new Error('Could not create a setup link. Try again.')
  return result.setupLink
}

// Owner only. Cancel an invite that was already sent: the request is
// marked declined, so the setup link can no longer finish setup (the
// Edge Function only completes approved requests). No email is sent.
export async function cancelInvite(id) {
  const { error } = await supabase
    .from('access_requests')
    .update({ status: 'declined', decided_at: new Date().toISOString() })
    .eq('id', id)
    .eq('status', 'approved')
  if (error) throw error
}

// Owner only. No email is sent — the requester simply never gets a setup link.
export async function declineAccessRequest(id) {
  const { error } = await supabase
    .from('access_requests')
    .update({ status: 'declined', decided_at: new Date().toISOString() })
    .eq('id', id)
    .eq('status', 'pending')
  if (error) throw error
}

// The invitee's final step, from the Setup screen. Creates their member
// row and moves their sign-in email to <username>@rosse-hq.local. The
// caller must already have set their password with updateUser.
export async function completeAccessSetup(username) {
  if (!isValidUsername(username)) {
    throw new Error('Pick a username with 3 to 20 letters, numbers or underscores.')
  }
  const result = await invokeAccessFunction({ action: 'complete', username: username.trim().toLowerCase() })
  if (result?.error) throw new Error(result.error)
  return result
}

// ---------- orders ----------

export async function listOrders() {
  const [orders, payments, steps] = await Promise.all([
    fetchAll(() => supabase.from('orders').select('*')
      .order('created_at', { ascending: false }).order('id', { ascending: false })),
    fetchAll(() => supabase.from('payments').select('*').order('id', { ascending: true })),
    fetchAll(() => supabase.from('steps').select('*').order('id', { ascending: true }))
  ])
  return orders.map((o) =>
    mapOrder(
      o,
      payments.filter((p) => p.order_id === o.id),
      steps.filter((s) => s.order_id === o.id)
    )
  )
}

export async function createOrder({ customerName, itemDescription, stockItemId, quantity, totalCad, dueDate, notes }) {
  if (!String(customerName || '').trim()) throw new Error('Enter the customer name.')
  if (!String(itemDescription || '').trim()) throw new Error('Enter what the order is for.')
  if (!(Number.isInteger(Number(quantity)) && Number(quantity) >= 1)) throw new Error('Quantity must be a whole number, at least 1.')
  if (totalCad !== '' && totalCad !== null && totalCad !== undefined && Number(totalCad) < 0)
    throw new Error('Total cannot be less than $0.')
  // Per-user isolation: attribute the order to the signed-in user.
  // The RLS INSERT policy requires created_by = auth.uid(), and the
  // column DEFAULT auth.uid() fills it in if this is ever omitted,
  // so a user can never create an order in someone else's name.
  let createdBy = null
  try {
    const { data: { user } } = await supabase.auth.getUser()
    createdBy = user?.id || null
  } catch {
    createdBy = null // fall through: the DB default auth.uid() covers it
  }
  const { data, error } = await supabase
    .from('orders')
    .insert({
      ...(createdBy ? { created_by: createdBy } : {}),
      customer_name: customerName.trim(),
      item_description: itemDescription.trim(),
      // Which blank this order is for. Optional — null means the order
      // is not tied to a stock item and reserves nothing. Picking one
      // reserves that many units from Available until the order is
      // picked up or cancelled.
      stock_item_id: stockItemId ? Number(stockItemId) : null,
      quantity: Number(quantity),
      total_cad: totalCad === '' || totalCad === null || totalCad === undefined ? null : Number(totalCad),
      status: 'quote',
      due_date: dueDate || null,
      notes: notes ? notes.trim() : '' // column is NOT NULL
    })
    .select()
    .single()
  if (error) throw error
  return mapOrder(data, [], [])
}

export async function updateOrder(id, fields) {
  const patch = {}
  if (fields.customerName !== undefined) patch.customer_name = fields.customerName.trim()
  if (fields.itemDescription !== undefined) patch.item_description = fields.itemDescription.trim()
  if (fields.stockItemId !== undefined)
    patch.stock_item_id = fields.stockItemId ? Number(fields.stockItemId) : null
  if (fields.quantity !== undefined) patch.quantity = Number(fields.quantity)
  if (fields.totalCad !== undefined)
    patch.total_cad = fields.totalCad === '' || fields.totalCad === null ? null : Number(fields.totalCad)
  if (fields.status !== undefined) patch.status = fields.status
  if (fields.dueDate !== undefined) patch.due_date = fields.dueDate || null
  if (fields.notes !== undefined) patch.notes = fields.notes ? fields.notes.trim() : ''
  const { data, error } = await supabase
    .from('orders')
    .update(patch)
    .eq('id', id)
    .select()
    .single()
  if (error) throw error
  return data
}

export async function deleteOrder(id) {
  const { error } = await supabase.from('orders').delete().eq('id', id)
  if (error) throw error
}

// ---------- payments ----------

export async function addPayment(orderId, { amountCad, method, note }) {
  if (!(Number(amountCad) > 0)) throw new Error('Payment amount must be more than $0.')
  const { data, error } = await supabase
    .from('payments')
    .insert({
      order_id: orderId,
      amount_cad: Number(amountCad),
      method,
      note: note ? note.trim() : null,
      paid_at: new Date().toISOString()
    })
    .select()
    .single()
  if (error) throw error
  return data
}

// ---------- production steps ----------

export async function addStep(orderId, label, sortOrder) {
  const { data, error } = await supabase
    .from('steps')
    .insert({ order_id: orderId, label: label.trim(), done: false, sort_order: sortOrder })
    .select()
    .single()
  if (error) throw error
  return data
}

export async function toggleStep(id, done) {
  const { error } = await supabase.from('steps').update({ done }).eq('id', id)
  if (error) throw error
}

export async function deleteStep(id) {
  const { error } = await supabase.from('steps').delete().eq('id', id)
  if (error) throw error
}

// ---------- stock ----------

export async function listStock() {
  // Read the availability view: it counts reservations from ALL open
  // orders (the view runs as its owner, so a Sales user still sees the
  // true Available even though they only see their own orders). If the
  // view is not there yet (migration not applied), fall back to the raw
  // stock table with nothing reserved, so the app still loads.
  const { data, error } = await supabase
    .from('stock_availability')
    .select('*')
    .order('item', { ascending: true })
    .order('colour', { ascending: true })
  if (!error) return (data || []).map(mapStock)
  const fallback = await supabase
    .from('stock_items')
    .select('*')
    .order('item', { ascending: true })
    .order('colour', { ascending: true })
  if (fallback.error) throw fallback.error
  return (fallback.data || []).map(mapStock)
}

export async function setStockCount(id, onHand) {
  const { error } = await supabase
    .from('stock_items')
    .update({ on_hand: Number(onHand), updated_at: new Date().toISOString() })
    .eq('id', id)
  if (error) throw error
}

export async function addStock({ item, colour, onHand }) {
  const { data, error } = await supabase
    .from('stock_items')
    .insert({ item: item.trim(), colour: colour.trim(), on_hand: Number(onHand) })
    .select()
    .single()
  if (error) throw error
  return mapStock(data)
}

// ---------- contacts / leads ----------

const mapContact = (row) => ({
  id: row.id,
  business: row.business,
  person: row.person || null,
  email: row.email || null,
  phone: row.phone || null,
  status: row.status,
  notes: row.notes || '',
  nextStep: row.next_step || null,
  lastTouch: row.last_touch || null,
  assignedTo: row.assigned_to || null,
  town: row.town || null,
  category: row.category || null,
  contactMethod: row.contact_method || null,
  priority: row.priority || null,
  contactedBy: row.contacted_by || null,
  contactedAt: row.contacted_at || null,
  contactedName: row.contacted_name || null,
  contactedColor: row.contacted_color || null,
  assignedName: row.assigned_name || null,
  assignedColor: row.assigned_color || null,
  createdBy: row.created_by || null,
  createdName: row.created_name || null,
  reservedForEmail: row.reserved_for_email || null,
  reservedForName: row.reserved_for_name || null,
  reservedColor: row.reserved_color || null,
  nextTouchDate: row.next_touch_date || null,
  createdAt: row.created_at,
  updatedAt: row.updated_at
})

// Everyone on the team sees the shared board (who contacted what, so
// nobody double-calls); full rows with notes come back only where RLS
// allows (own assigned + unassigned pool for Sales, all for owner).
// Board-only contacts carry notes: null — private, not empty.
export async function listContacts() {
  // Trimmed columns only: the board carries every shared field, the
  // full-row read only adds the private notes/next_step where RLS
  // allows. Fetching select=* from both nearly doubled the payload
  // (638 contacts) for no extra information.
  const [boardRows, fullRows] = await Promise.all([
    fetchAll(() => supabase.from('contact_board')
      .select('id,business,person,email,phone,status,town,category,priority,assigned_to,contacted_by,contacted_at,last_touch,created_by,assigned_name,assigned_color,contacted_name,contacted_color,created_name,reserved_for_email,reserved_for_name,reserved_color')
      .order('business', { ascending: true }).order('id', { ascending: true })),
    fetchAll(() => supabase.from('contacts').select('id,notes,next_step,next_touch_date')
      .order('id', { ascending: true }))
  ])
  const fullById = {}
  for (const row of fullRows) fullById[row.id] = row
  return boardRows.map((row) => {
    const mine = fullById[row.id]
    const mapped = mapContact({ ...row, notes: mine ? mine.notes : null, next_step: mine ? mine.next_step : null, next_touch_date: mine ? mine.next_touch_date : null })
    mapped.canEdit = Boolean(mine)
    return mapped
  })
}

// Owner/co-owner bulk assign: one update for the whole selection.
export async function assignContacts(ids, assignedTo) {
  if (!ids.length) return
  const { error } = await supabase
    .from('contacts')
    .update({ assigned_to: assignedTo || null, reserved_for_email: null, reserved_for_name: null, reserved_color: null, updated_at: new Date().toISOString() })
    .in('id', ids)
  if (error) throw error
}

export async function markContacted(id) {
  const { error } = await supabase.rpc('mark_contacted', { p_id: id })
  if (error) throw error
}

export async function undoContacted(id) {
  const { error } = await supabase.rpc('undo_contacted', { p_id: id })
  if (error) throw error
}

export async function addContact({ business, person, email, phone, town, priority, notes, assignedTo }) {
  const { data, error } = await supabase
    .from('contacts')
    .insert({
      business: business.trim(),
      person: person ? person.trim() : null,
      email: email ? email.trim() : null,
      phone: phone ? phone.trim() : null,
      town: town ? town.trim() : null,
      priority: priority || null,
      notes: notes || '',
      assigned_to: assignedTo || null
    })
    .select()
    .single()
  if (error) throw error
  return mapContact(data)
}

export async function updateContact(id, fields) {
  const patch = { updated_at: new Date().toISOString() }
  if (fields.status !== undefined) patch.status = fields.status
  if (fields.notes !== undefined) patch.notes = fields.notes || ''
  if (fields.nextStep !== undefined) patch.next_step = fields.nextStep || null
  if (fields.lastTouch !== undefined) patch.last_touch = fields.lastTouch || null
  if (fields.assignedTo !== undefined) {
    patch.assigned_to = fields.assignedTo || null
    patch.reserved_for_email = null
    patch.reserved_for_name = null
    patch.reserved_color = null
  }
  if (fields.nextTouchDate !== undefined) patch.next_touch_date = fields.nextTouchDate || null
  if (fields.business !== undefined) patch.business = fields.business.trim()
  if (fields.person !== undefined) patch.person = fields.person ? fields.person.trim() : null
  if (fields.email !== undefined) patch.email = fields.email ? fields.email.trim() : null
  if (fields.phone !== undefined) patch.phone = fields.phone ? fields.phone.trim() : null
  const { error } = await supabase.from('contacts').update(patch).eq('id', id)
  if (error) throw error
}

export async function deleteContact(id) {
  const { error } = await supabase.from('contacts').delete().eq('id', id)
  if (error) throw error
}

// ---------- commission payouts ----------
// Owner records money actually paid to a rep, per order or as a lump
// sum (order_id null). Sales read only their own rows (RLS).

const mapPayout = (row) => ({
  id: row.id,
  memberAuthId: row.member_auth_id,
  orderId: row.order_id || null,
  amountCad: Number(row.amount_cad),
  paidAt: row.paid_at,
  note: row.note || '',
  createdAt: row.created_at
})

export async function listCommissionPayouts() {
  const data = await fetchAll(() => supabase
    .from('commission_payouts')
    .select('*')
    .order('paid_at', { ascending: false }).order('id', { ascending: false }))
  return data.map(mapPayout)
}

export async function addCommissionPayout({ memberAuthId, orderId, amountCad, note }) {
  const { data, error } = await supabase
    .from('commission_payouts')
    .insert({
      member_auth_id: memberAuthId,
      order_id: orderId || null,
      amount_cad: amountCad,
      note: note || ''
    })
    .select()
    .single()
  if (error) throw error
  return mapPayout(data)
}

export async function deleteCommissionPayout(id) {
  const { error } = await supabase.from('commission_payouts').delete().eq('id', id)
  if (error) throw error
}
