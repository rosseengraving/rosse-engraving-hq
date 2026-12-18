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
//   order { id, createdBy, customerName, contactId, itemDescription, stockItemId, quantity,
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
import { newCustomerContact } from './newCustomer'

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

// ---------- preview sandbox (owner View as Co-owner / Sales) ----------
//
// Landon, Dec 16 2026: the read-only preview looked broken ("they
// cant make a order or anything"). Preview is now fully usable —
// every control that role has works — but nothing saves. While a
// sandbox is active, every list* read and every write below runs
// against an in-memory copy seeded from the real data; Supabase is
// never touched. Exiting preview drops the copy and reloads the
// real data unchanged. Auth and RLS never change; this is not
// impersonation, the previewed person is not signed in or notified.

let previewSandbox = null
let previewSeq = 0

export function setPreviewSandbox(snapshot) {
  previewSandbox = snapshot
    ? {
        orders: structuredClone(snapshot.orders || []),
        contacts: structuredClone(snapshot.contacts || []),
        stock: structuredClone(snapshot.stock || []),
        members: structuredClone(snapshot.members || []),
        payouts: structuredClone(snapshot.payouts || []),
        bookkeeping: [], // owner-only; never seeded into preview
        accessRequests: null, // loaded lazily on first People visit
        actorAuthId: snapshot.actorAuthId || null,
        actorName: snapshot.actorName || null,
        actorColor: snapshot.actorColor || null
      }
    : null
}

export const previewSandboxActive = () => Boolean(previewSandbox)

const previewId = () => `preview-${++previewSeq}`
const clone = (value) => structuredClone(value)

// Keep an order's paid/balance figures honest after local edits.
const recalcOrder = (order) => {
  const paid = (order.payments || []).reduce((sum, p) => sum + Number(p.amountCad || 0), 0)
  order.amountPaidCad = paid
  order.balanceCad = order.totalCad === null || order.totalCad === undefined
    ? null
    : Math.max(0, Number(order.totalCad) - paid)
  order.updatedAt = new Date().toISOString()
  return order
}

const sandboxOrder = (id) => previewSandbox.orders.find((o) => String(o.id) === String(id))
const sandboxContact = (id) => previewSandbox.contacts.find((x) => String(x.id) === String(id))

// ---------- mapping ----------

const mapOrder = (row, payments = [], steps = []) => {
  const paid = payments.reduce((sum, p) => sum + Number(p.amount_cad || 0), 0)
  const total = row.total_cad === null || row.total_cad === undefined ? null : Number(row.total_cad)
  return {
    id: row.id,
    createdBy: row.created_by || null,
    customerName: row.customer_name,
    contactId: row.contact_id || null,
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
      note: p.note || '',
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
  if (previewSandbox) return clone(previewSandbox.members)
  const data = await fetchAll(() => supabase
    .from('members')
    .select('*')
    .order('name', { ascending: true }))
  return data.map(mapMember)
}

export async function addMember({ email, name, role }) {
  if (previewSandbox) {
    const member = { id: previewId(), email: email.trim(), username: null, authId: null, name: name.trim(), role, color: null }
    previewSandbox.members.push(member)
    return clone(member)
  }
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
  if (previewSandbox) {
    const m = previewSandbox.members.find((x) => String(x.id) === String(id))
    if (m) m.color = color
    return
  }
  const { error } = await supabase.from('members').update({ color }).eq('id', id)
  if (error) throw error
}

export async function removeMember(id) {
  if (previewSandbox) {
    previewSandbox.members = previewSandbox.members.filter((x) => String(x.id) !== String(id))
    return
  }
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
  if (previewSandbox) {
    // First People visit in preview: seed from the real list (a read
    // only), then every change stays in the sandbox copy.
    if (!previewSandbox.accessRequests) {
      const data = await fetchAll(() => supabase
        .from('access_requests')
        .select('*')
        .order('requested_at', { ascending: false }))
      previewSandbox.accessRequests = data.map(mapAccessRequest)
    }
    return clone(previewSandbox.accessRequests)
  }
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
  if (previewSandbox) {
    if (!previewSandbox.accessRequests) previewSandbox.accessRequests = []
    if (previewSandbox.accessRequests.some((r) => r.email === cleanEmail && ['pending', 'approved'].includes(r.status)))
      throw new Error('That email already has a live invite or access request. It is listed above.')
    const request = {
      id: previewId(), name: cleanName, email: cleanEmail, requestedRole: finalRole,
      approvedRole: finalRole, status: 'approved',
      requestedAt: new Date().toISOString(), decidedAt: new Date().toISOString(),
      inviteSentAt: new Date().toISOString(), completedAt: null
    }
    previewSandbox.accessRequests.unshift(request)
    // No email is sent in preview; the banner already says changes
    // do not save.
    return { ...clone(request), emailSent: true, setupLink: '' }
  }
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
  if (previewSandbox) {
    const r = (previewSandbox.accessRequests || []).find((x) => String(x.id) === String(requestId))
    if (r) {
      r.status = 'approved'; r.approvedRole = role
      r.decidedAt = new Date().toISOString(); r.inviteSentAt = new Date().toISOString()
    }
    return { emailSent: true, setupLink: '' }
  }
  const result = await invokeAccessFunction({ action: 'approve', requestId, role })
  if (result?.error) throw new Error(result.error)
  return result
}

// Owner only. Fresh setup link for an invite already sent, for when the
// first link expired or never arrived. No email is sent.
export async function getSetupLink(requestId) {
  if (previewSandbox) return 'Preview — no real setup link is created here.'
  const result = await invokeAccessFunction({ action: 'link', requestId })
  if (result?.error) throw new Error(result.error)
  if (!result?.setupLink) throw new Error('Could not create a setup link. Try again.')
  return result.setupLink
}

// Owner only. Cancel an invite that was already sent: the request is
// marked declined, so the setup link can no longer finish setup (the
// Edge Function only completes approved requests). No email is sent.
export async function cancelInvite(id) {
  if (previewSandbox) {
    const r = (previewSandbox.accessRequests || []).find((x) => String(x.id) === String(id))
    if (r && r.status === 'approved') { r.status = 'declined'; r.decidedAt = new Date().toISOString() }
    return
  }
  const { error } = await supabase
    .from('access_requests')
    .update({ status: 'declined', decided_at: new Date().toISOString() })
    .eq('id', id)
    .eq('status', 'approved')
  if (error) throw error
}

// Owner only. No email is sent — the requester simply never gets a setup link.
export async function declineAccessRequest(id) {
  if (previewSandbox) {
    const r = (previewSandbox.accessRequests || []).find((x) => String(x.id) === String(id))
    if (r && r.status === 'pending') { r.status = 'declined'; r.decidedAt = new Date().toISOString() }
    return
  }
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
  if (previewSandbox) return clone(previewSandbox.orders)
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

export async function createOrder({ customerName, contactId, newCustomer, isSales, currentUserId, itemDescription, stockItemId, quantity, totalCad, dueDate, notes }) {
  if (!String(customerName || '').trim()) throw new Error('Enter the customer name.')
  if (!String(itemDescription || '').trim()) throw new Error('Enter what the order is for.')
  if (!(Number.isInteger(Number(quantity)) && Number(quantity) >= 1)) throw new Error('Quantity must be a whole number, at least 1.')
  if (totalCad !== '' && totalCad !== null && totalCad !== undefined && Number(totalCad) < 0)
    throw new Error('Total cannot be less than $0.')
  // New customer (Dec 18): build the contact payload up front so a bad
  // email fails before anything is saved.
  const contactPayload = newCustomer
    ? newCustomerContact({ customerName, ...newCustomer }, { isSales, currentUserId })
    : null
  if (previewSandbox) {
    // Preview never saves: the contact lands in the sandbox copy only,
    // assigned to the previewed Sales person, and the order links to it.
    let linkedContactId = contactId || null
    if (contactPayload) {
      const contact = await addContact({
        ...contactPayload,
        assignedTo: isSales ? previewSandbox.actorAuthId : contactPayload.assignedTo
      })
      linkedContactId = contact.id
    }
    const order = recalcOrder({
      id: previewId(),
      // Attributed to the previewed person, so a Sales preview shows
      // the new order in their list exactly as the real thing would.
      createdBy: previewSandbox.actorAuthId,
      customerName: customerName.trim(),
      contactId: linkedContactId,
      itemDescription: itemDescription.trim(),
      stockItemId: stockItemId ? Number(stockItemId) : null,
      quantity: Number(quantity),
      totalCad: totalCad === '' || totalCad === null || totalCad === undefined ? null : Number(totalCad),
      status: 'quote',
      dueDate: dueDate || null,
      notes: notes ? notes.trim() : '',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      payments: [],
      steps: []
    })
    previewSandbox.orders.unshift(order)
    return clone(order)
  }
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
  // Save the new customer's contact first, then link the order to it.
  // Sales contacts are assigned to the Sales person who took the order
  // (RLS only allows Sales to insert contacts assigned to themselves
  // or unassigned, so this also keeps the insert legal).
  let linkedContactId = contactId ? Number(contactId) : null
  if (contactPayload) {
    const contact = await addContact({
      ...contactPayload,
      assignedTo: isSales ? createdBy : contactPayload.assignedTo
    })
    linkedContactId = contact.id
  }
  const { data, error } = await supabase
    .from('orders')
    .insert({
      ...(createdBy ? { created_by: createdBy } : {}),
      customer_name: customerName.trim(),
      contact_id: linkedContactId,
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
  if (fields.contactId !== undefined) patch.contact_id = fields.contactId ? Number(fields.contactId) : null
  if (fields.itemDescription !== undefined) patch.item_description = fields.itemDescription.trim()
  if (fields.stockItemId !== undefined)
    patch.stock_item_id = fields.stockItemId ? Number(fields.stockItemId) : null
  if (fields.quantity !== undefined) patch.quantity = Number(fields.quantity)
  if (fields.totalCad !== undefined)
    patch.total_cad = fields.totalCad === '' || fields.totalCad === null ? null : Number(fields.totalCad)
  if (fields.status !== undefined) patch.status = fields.status
  if (fields.dueDate !== undefined) patch.due_date = fields.dueDate || null
  if (fields.notes !== undefined) patch.notes = fields.notes ? fields.notes.trim() : ''
  if (previewSandbox) {
    const order = sandboxOrder(id)
    if (!order) throw new Error('Order not found.')
    if (patch.customer_name !== undefined) order.customerName = patch.customer_name
    if (patch.contact_id !== undefined) order.contactId = patch.contact_id
    if (patch.item_description !== undefined) order.itemDescription = patch.item_description
    if (patch.stock_item_id !== undefined) order.stockItemId = patch.stock_item_id
    if (patch.quantity !== undefined) order.quantity = patch.quantity
    if (patch.total_cad !== undefined) order.totalCad = patch.total_cad
    if (patch.status !== undefined) order.status = patch.status
    if (patch.due_date !== undefined) order.dueDate = patch.due_date
    if (patch.notes !== undefined) order.notes = patch.notes
    return clone(recalcOrder(order))
  }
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
  if (previewSandbox) {
    previewSandbox.orders = previewSandbox.orders.filter((o) => String(o.id) !== String(id))
    return
  }
  const { error } = await supabase.from('orders').delete().eq('id', id)
  if (error) throw error
}

// ---------- payments ----------

export async function addPayment(orderId, { amountCad, method, note }) {
  if (!(Number(amountCad) > 0)) throw new Error('Payment amount must be more than $0.')
  if (previewSandbox) {
    const order = sandboxOrder(orderId)
    if (!order) throw new Error('Order not found.')
    const payment = { id: previewId(), amountCad: Number(amountCad), method, note: note ? note.trim() : '', paidAt: new Date().toISOString() }
    order.payments.push(payment)
    recalcOrder(order)
    return clone(payment)
  }
  const { data, error } = await supabase
    .from('payments')
    .insert({
      order_id: orderId,
      amount_cad: Number(amountCad),
      method,
      note: note ? note.trim() : '', // column is NOT NULL; blank note is ''
      paid_at: new Date().toISOString()
    })
    .select()
    .single()
  if (error) {
    // Plain words, never a raw database error on Landon's screen.
    throw new Error('That payment did not save. Check your connection and try again. If it keeps failing, tell Knox what you entered.')
  }
  return data
}

// ---------- production steps ----------

export async function addStep(orderId, label, sortOrder) {
  if (previewSandbox) {
    const order = sandboxOrder(orderId)
    if (!order) throw new Error('Order not found.')
    const step = { id: previewId(), label: label.trim(), done: false, sortOrder }
    order.steps.push(step)
    order.steps.sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0))
    return clone(step)
  }
  const { data, error } = await supabase
    .from('steps')
    .insert({ order_id: orderId, label: label.trim(), done: false, sort_order: sortOrder })
    .select()
    .single()
  if (error) throw error
  return data
}

export async function toggleStep(id, done) {
  if (previewSandbox) {
    for (const order of previewSandbox.orders) {
      const step = order.steps.find((s) => String(s.id) === String(id))
      if (step) step.done = done
    }
    return
  }
  const { error } = await supabase.from('steps').update({ done }).eq('id', id)
  if (error) throw error
}

export async function deleteStep(id) {
  if (previewSandbox) {
    for (const order of previewSandbox.orders)
      order.steps = order.steps.filter((s) => String(s.id) !== String(id))
    return
  }
  const { error } = await supabase.from('steps').delete().eq('id', id)
  if (error) throw error
}

// ---------- stock ----------

export async function listStock() {
  if (previewSandbox) return clone(previewSandbox.stock)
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
  if (previewSandbox) {
    const row = previewSandbox.stock.find((x) => String(x.id) === String(id))
    if (row) {
      row.onHand = Number(onHand)
      row.available = row.onHand - (row.reserved || 0)
      row.updatedAt = new Date().toISOString()
    }
    return
  }
  const { error } = await supabase
    .from('stock_items')
    .update({ on_hand: Number(onHand), updated_at: new Date().toISOString() })
    .eq('id', id)
  if (error) throw error
}

export async function addStock({ item, colour, onHand }) {
  if (previewSandbox) {
    const row = { id: previewId(), item: item.trim(), colour: colour.trim(), onHand: Number(onHand), reserved: 0, available: Number(onHand), updatedAt: new Date().toISOString() }
    previewSandbox.stock.push(row)
    return clone(row)
  }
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
  if (previewSandbox) return clone(previewSandbox.contacts)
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
  if (previewSandbox) {
    const assignee = previewSandbox.members.find((m) => m.authId && m.authId === assignedTo)
    for (const id of ids) {
      const x = sandboxContact(id)
      if (!x) continue
      x.assignedTo = assignedTo || null
      x.assignedName = assignee ? assignee.name : null
      x.assignedColor = assignee ? assignee.color : null
      x.reservedForEmail = null; x.reservedForName = null; x.reservedColor = null
      x.updatedAt = new Date().toISOString()
    }
    return
  }
  const { error } = await supabase
    .from('contacts')
    .update({ assigned_to: assignedTo || null, reserved_for_email: null, reserved_for_name: null, reserved_color: null, updated_at: new Date().toISOString() })
    .in('id', ids)
  if (error) throw error
}

export async function markContacted(id) {
  if (previewSandbox) {
    const x = sandboxContact(id)
    if (x) {
      x.status = 'contacted'
      x.contactedBy = previewSandbox.actorAuthId
      x.contactedName = previewSandbox.actorName
      x.contactedColor = previewSandbox.actorColor
      x.contactedAt = new Date().toISOString()
      x.lastTouch = new Date().toISOString().slice(0, 10)
      x.updatedAt = new Date().toISOString()
    }
    return
  }
  const { error } = await supabase.rpc('mark_contacted', { p_id: id })
  if (error) throw error
}

export async function undoContacted(id) {
  if (previewSandbox) {
    const x = sandboxContact(id)
    if (x) {
      x.status = 'not_contacted'
      x.contactedBy = null; x.contactedName = null; x.contactedColor = null; x.contactedAt = null
      x.updatedAt = new Date().toISOString()
    }
    return
  }
  const { error } = await supabase.rpc('undo_contacted', { p_id: id })
  if (error) throw error
}

export async function addContact({ business, person, email, phone, town, priority, status, notes, assignedTo }) {
  if (previewSandbox) {
    const assignee = previewSandbox.members.find((m) => m.authId && m.authId === assignedTo)
    const contact = {
      id: previewId(), business: business.trim(),
      person: person ? person.trim() : null,
      email: email ? email.trim() : null,
      phone: phone ? phone.trim() : null,
      status: status || 'not_contacted', notes: notes || '', nextStep: null, lastTouch: null,
      assignedTo: assignedTo || null,
      assignedName: assignee ? assignee.name : null,
      assignedColor: assignee ? assignee.color : null,
      town: town ? town.trim() : null, category: null, contactMethod: null,
      priority: priority || null,
      contactedBy: null, contactedAt: null, contactedName: null, contactedColor: null,
      createdBy: previewSandbox.actorAuthId, createdName: previewSandbox.actorName,
      reservedForEmail: null, reservedForName: null, reservedColor: null,
      nextTouchDate: null, canEdit: true,
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
    }
    previewSandbox.contacts.push(contact)
    previewSandbox.contacts.sort((a, b) => String(a.business).localeCompare(String(b.business)))
    return clone(contact)
  }
  const { data, error } = await supabase
    .from('contacts')
    .insert({
      business: business.trim(),
      person: person ? person.trim() : null,
      email: email ? email.trim() : null,
      phone: phone ? phone.trim() : null,
      town: town ? town.trim() : null,
      priority: priority || null,
      status: status || 'not_contacted',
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
  if (previewSandbox) {
    const x = sandboxContact(id)
    if (!x) throw new Error('Contact not found.')
    if (patch.status !== undefined) x.status = patch.status
    if (patch.notes !== undefined) x.notes = patch.notes
    if (patch.next_step !== undefined) x.nextStep = patch.next_step
    if (patch.last_touch !== undefined) x.lastTouch = patch.last_touch
    if (patch.assigned_to !== undefined) {
      x.assignedTo = patch.assigned_to
      const assignee = previewSandbox.members.find((m) => m.authId && m.authId === patch.assigned_to)
      x.assignedName = assignee ? assignee.name : null
      x.assignedColor = assignee ? assignee.color : null
      x.reservedForEmail = null; x.reservedForName = null; x.reservedColor = null
    }
    if (patch.next_touch_date !== undefined) x.nextTouchDate = patch.next_touch_date
    if (patch.business !== undefined) x.business = patch.business
    if (patch.person !== undefined) x.person = patch.person
    if (patch.email !== undefined) x.email = patch.email
    if (patch.phone !== undefined) x.phone = patch.phone
    x.updatedAt = new Date().toISOString()
    return
  }
  const { error } = await supabase.from('contacts').update(patch).eq('id', id)
  if (error) throw error
}

export async function deleteContact(id) {
  if (previewSandbox) {
    previewSandbox.contacts = previewSandbox.contacts.filter((x) => String(x.id) !== String(id))
    return
  }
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
  if (previewSandbox) return clone(previewSandbox.payouts)
  const data = await fetchAll(() => supabase
    .from('commission_payouts')
    .select('*')
    .order('paid_at', { ascending: false }).order('id', { ascending: false }))
  return data.map(mapPayout)
}

export async function addCommissionPayout({ memberAuthId, orderId, amountCad, note }) {
  if (previewSandbox) {
    const payout = { id: previewId(), memberAuthId, orderId: orderId || null, amountCad: Number(amountCad), paidAt: new Date().toISOString(), note: note || '', createdAt: new Date().toISOString() }
    previewSandbox.payouts.unshift(payout)
    return clone(payout)
  }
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
  if (previewSandbox) {
    previewSandbox.payouts = previewSandbox.payouts.filter((x) => String(x.id) !== String(id))
    return
  }
  const { error } = await supabase.from('commission_payouts').delete().eq('id', id)
  if (error) throw error
}

// ---------- owner-only bookkeeping ----------
const mapBookkeeping=(row)=>({id:row.id,kind:row.kind,status:row.status,date:row.entry_date,party:row.party||'',description:row.description||'',category:row.category||'',method:row.payment_method||'',amountCad:row.amount_cad===null?null:Number(row.amount_cad),receiptNo:row.receipt_no||'',notes:row.notes||'',source:row.source||'manual',sourceRef:row.source_ref||null,orderId:row.order_id||null,paymentId:row.payment_id||null,createdAt:row.created_at,updatedAt:row.updated_at})
export async function listBookkeepingEntries(){
  if(previewSandbox) return []
  const data=await fetchAll(()=>supabase.from('bookkeeping_entries').select('*').order('entry_date',{ascending:false}).order('id',{ascending:false}))
  return data.map(mapBookkeeping)
}
const bookkeepingPatch=(f)=>{const p={};const map={kind:'kind',status:'status',date:'entry_date',party:'party',description:'description',category:'category',method:'payment_method',amountCad:'amount_cad',receiptNo:'receipt_no',notes:'notes',source:'source',sourceRef:'source_ref',orderId:'order_id',paymentId:'payment_id'}
 for(const [k,col] of Object.entries(map)) if(f[k]!==undefined)p[col]=f[k]===''? (['amount_cad','order_id','payment_id','source_ref'].includes(col)?null:'') : f[k]
 p.updated_at=new Date().toISOString();return p}
export async function addBookkeepingEntry(fields){
  if(previewSandbox) throw new Error('Bookkeeping is owner only and is not shown in preview.')
  const {data,error}=await supabase.from('bookkeeping_entries').insert(bookkeepingPatch(fields)).select().single();if(error)throw error;return mapBookkeeping(data)}
export async function updateBookkeepingEntry(id,fields){
  if(previewSandbox) throw new Error('Bookkeeping is owner only and is not shown in preview.')
  const {data,error}=await supabase.from('bookkeeping_entries').update(bookkeepingPatch(fields)).eq('id',id).select().single();if(error)throw error;return mapBookkeeping(data)}
export async function deleteBookkeepingEntry(id){
  if(previewSandbox) throw new Error('Bookkeeping is owner only and is not shown in preview.')
  const {error}=await supabase.from('bookkeeping_entries').delete().eq('id',id);if(error)throw error}
