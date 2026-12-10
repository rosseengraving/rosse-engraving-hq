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
//   order { id, createdBy, customerName, itemDescription, quantity, totalCad, status,
//           dueDate, notes, createdAt, updatedAt, amountPaidCad, balanceCad,
//           payments: [{id, amountCad, method, note, paidAt}],
//           steps: [{id, label, done, sortOrder}] }
//   stock { id, item, colour, onHand, updatedAt }
//   member { id, email, name, role }
//
// Server-side row level security in Supabase is the real enforcement for
// roles. The UI hides controls a role should not see, but it never relies
// on that alone.

import { supabase } from './supabase'

// ---------- mapping ----------

const mapOrder = (row, payments = [], steps = []) => {
  const paid = payments.reduce((sum, p) => sum + Number(p.amount_cad || 0), 0)
  const total = row.total_cad === null || row.total_cad === undefined ? null : Number(row.total_cad)
  return {
    id: row.id,
    createdBy: row.created_by || null,
    customerName: row.customer_name,
    itemDescription: row.item_description,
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
  updatedAt: row.updated_at
})

const mapMember = (row) => ({
  id: row.id,
  email: row.email,
  name: row.name,
  role: row.role
})

// ---------- members / role ----------

export async function getMemberByEmail(email) {
  const { data, error } = await supabase
    .from('members')
    .select('*')
    .ilike('email', email)
    .maybeSingle()
  if (error) throw error
  return data ? mapMember(data) : null
}

export async function listMembers() {
  const { data, error } = await supabase
    .from('members')
    .select('*')
    .order('name', { ascending: true })
  if (error) throw error
  return (data || []).map(mapMember)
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

export async function removeMember(id) {
  const { error } = await supabase.from('members').delete().eq('id', id)
  if (error) throw error
}

// ---------- orders ----------

export async function listOrders() {
  const { data: orders, error } = await supabase
    .from('orders')
    .select('*')
    .order('created_at', { ascending: false })
  if (error) throw error
  const { data: payments, error: pErr } = await supabase.from('payments').select('*')
  if (pErr) throw pErr
  const { data: steps, error: sErr } = await supabase.from('steps').select('*')
  if (sErr) throw sErr
  return (orders || []).map((o) =>
    mapOrder(
      o,
      (payments || []).filter((p) => p.order_id === o.id),
      (steps || []).filter((s) => s.order_id === o.id)
    )
  )
}

export async function createOrder({ customerName, itemDescription, quantity, totalCad, dueDate, notes }) {
  if (!(Number(quantity) >= 1)) throw new Error('Quantity must be at least 1.')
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
      quantity: Number(quantity),
      total_cad: totalCad === '' || totalCad === null ? null : Number(totalCad),
      status: 'quote',
      due_date: dueDate || null,
      notes: notes ? notes.trim() : null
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
  if (fields.quantity !== undefined) patch.quantity = Number(fields.quantity)
  if (fields.totalCad !== undefined)
    patch.total_cad = fields.totalCad === '' || fields.totalCad === null ? null : Number(fields.totalCad)
  if (fields.status !== undefined) patch.status = fields.status
  if (fields.dueDate !== undefined) patch.due_date = fields.dueDate || null
  if (fields.notes !== undefined) patch.notes = fields.notes ? fields.notes.trim() : null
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
  const { data, error } = await supabase
    .from('stock_items')
    .select('*')
    .order('item', { ascending: true })
    .order('colour', { ascending: true })
  if (error) throw error
  return (data || []).map(mapStock)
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
