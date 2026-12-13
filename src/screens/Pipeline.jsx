import { useMemo, useState } from 'react'
import { money, shortDate, STATUSES, PAYMENT_METHODS, canChangePrices, canDeleteOrders } from '../lib/format'
import { addPayment, addStep, createOrder, deleteOrder, deleteStep, toggleStep, updateOrder } from '../lib/data'
import { Field, MoneyLine, Notice, StatusPill } from '../components/ui'

const ALL = 'all'

// Due-date flag for open orders: overdue, or due within 2 days.
const dueFlag = (o) => {
  if (!o.dueDate || o.status === 'picked_up' || o.status === 'cancelled') return null
  const due = new Date(o.dueDate + 'T23:59:59')
  const days = Math.ceil((due - Date.now()) / 864e5)
  if (days < 0) return { label: 'Overdue', color: 'var(--bad)' }
  if (days <= 2) return { label: days === 0 ? 'Due today' : 'Due soon', color: 'var(--warn)' }
  return null
}

export default function Pipeline({ orders, stock, role, refresh }) {
  const [filter, setFilter] = useState(ALL)
  const [query, setQuery] = useState('')
  const [showForm, setShowForm] = useState(false)
  const [selectedId, setSelectedId] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return orders.filter((o) => {
      if (filter !== ALL && o.status !== filter) return false
      if (!q) return true
      return (
        (o.customerName || '').toLowerCase().includes(q) ||
        (o.itemDescription || '').toLowerCase().includes(q) ||
        (o.notes || '').toLowerCase().includes(q)
      )
    })
  }, [orders, filter, query])

  const selected = orders.find((o) => o.id === selectedId) || null

  const counts = useMemo(() => {
    const c = { [ALL]: orders.length }
    for (const s of STATUSES) c[s.value] = orders.filter((o) => o.status === s.value).length
    return c
  }, [orders])

  if (selected) {
    return (
      <OrderDetail
        order={selected}
        stock={stock}
        role={role}
        onBack={() => setSelectedId(null)}
        refresh={refresh}
      />
    )
  }

  return (
    <div>
      <div className="screen-head">
        <h1>Orders</h1>
        <p>{orders.length} orders · {orders.filter((o) => o.status === 'in_production').length} in production</p>
      </div>

      <div style={{ marginBottom: 12 }}>
        <button className="btn primary block" onClick={() => setShowForm((v) => !v)}>
          {showForm ? 'Close new order form' : '+ Add order'}
        </button>
      </div>

      <div className="field">
        <input
          className="input"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search customer, item or notes"
          aria-label="Search orders"
        />
      </div>

      <div className="chips">
        <button className={`chip${filter === ALL ? ' on' : ''}`} onClick={() => setFilter(ALL)}>
          All ({counts[ALL]})
        </button>
        {STATUSES.map((s) => (
          <button
            key={s.value}
            className={`chip${filter === s.value ? ' on' : ''}`}
            onClick={() => setFilter(s.value)}
          >
            {s.label} ({counts[s.value]})
          </button>
        ))}
      </div>

      {error && <p className="error">{error}</p>}

      {filtered.length === 0 ? (
        <p className="empty">
          {orders.length === 0
            ? 'No orders yet. Add the first one below.'
            : 'Nothing matches that search or filter.'}
        </p>
      ) : (
        filtered.map((o) => (
          <button key={o.id} className="rowcard" onClick={() => setSelectedId(o.id)}>
            <div className="row-top">
              <span className="name">{o.customerName}</span>
              <span className="price">{money(o.totalCad)}</span>
            </div>
            <div className="row-sub">
              {o.itemDescription} · ×{o.quantity}
              {o.dueDate ? ` · due ${shortDate(o.dueDate)}` : ''}
            </div>
            <div className="row-meta">
              <StatusPill status={o.status} />
              <span>Paid <b>{money(o.amountPaidCad)}</b></span>
              {o.balanceCad !== null && o.balanceCad > 0 && (
                <span>Balance <b>{money(o.balanceCad)}</b></span>
              )}
              {dueFlag(o) && <span style={{ color: dueFlag(o).color, fontWeight: 700 }}>{dueFlag(o).label}</span>}
            </div>
          </button>
        ))
      )}

      <div className="mt">
        <button className="btn primary block" onClick={() => setShowForm((v) => !v)}>
          {showForm ? 'Close new order form' : '+ Add order'}
        </button>
      </div>

      {showForm && (
        <AddOrderForm
          busy={busy}
          isSales={role === 'sales'}
          stock={stock}
          onCancel={() => setShowForm(false)}
          onSubmit={async (values) => {
            setBusy(true)
            setError('')
            try {
              await createOrder(values)
              setShowForm(false)
              await refresh()
            } catch (e) {
              setError(e.message || 'Could not save the order. Try again.')
            } finally {
              setBusy(false)
            }
          }}
        />
      )}
    </div>
  )
}

function AddOrderForm({ onSubmit, onCancel, busy, isSales, stock }) {
  const [customerName, setCustomerName] = useState('')
  const [itemDescription, setItemDescription] = useState('')
  const [stockItemId, setStockItemId] = useState('')
  const [quantity, setQuantity] = useState(1)
  const [totalCad, setTotalCad] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [notes, setNotes] = useState('')
  const picked = (stock || []).find((s) => String(s.id) === String(stockItemId)) || null
  const shortBy = picked ? Number(quantity || 0) - picked.available : 0

  return (
    <form
      className="card mt"
      onSubmit={(e) => {
        e.preventDefault()
        // Sales never sets a price — Landon adds it later (the server
        // enforces this too: a sales order must have no total).
        onSubmit({ customerName, itemDescription, stockItemId, quantity, totalCad: isSales ? '' : totalCad, dueDate, notes })
      }}
    >
      <h2>New order</h2>
      <div className="mt">
        <Field label="Customer name">
          <input className="input" required value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder="e.g. Jane Smith" />
        </Field>
        <Field label="Item">
          <input className="input" required value={itemDescription} onChange={(e) => setItemDescription(e.target.value)} placeholder="e.g. 20oz tumbler, black" />
        </Field>
        <Field
          label="Stock item"
          hint="Pick the blank this order uses. Those blanks are then reserved — Available stock drops by the quantity until the order is picked up or cancelled. Leave it blank if the order is not for a stocked blank."
        >
          <select
            className="input"
            value={stockItemId}
            onChange={(e) => setStockItemId(e.target.value)}
          >
            <option value="">No stock item</option>
            {(stock || []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.item} — {s.colour} ({s.available} available)
              </option>
            ))}
          </select>
        </Field>
        {picked && shortBy > 0 && (
          <p className="error" role="alert">
            Short by {shortBy}: only {picked.available} {picked.item} ({picked.colour}) available.
            You can still save it, but do not promise the date until more blanks land.
          </p>
        )}
        {picked && shortBy <= 0 && (
          <p className="hint" style={{ margin: '0 0 12px' }}>
            {picked.available} available — this order reserves {Number(quantity || 0)}.
          </p>
        )}
        <Field label="Quantity">
          <input className="input" type="number" min="1" step="1" required value={quantity} onChange={(e) => setQuantity(e.target.value)} />
        </Field>
        {!isSales && (
          <Field label="Total (CAD)" hint="Leave blank if not priced yet — it can be added later.">
            <input className="input" type="number" min="0" step="0.01" inputMode="decimal" value={totalCad} onChange={(e) => setTotalCad(e.target.value)} placeholder="e.g. 42.00" />
          </Field>
        )}
        {isSales && (
          <p className="hint" style={{ marginTop: 8 }}>No price here — Landon adds the price.</p>
        )}
        <Field label="Due date">
          <input className="input" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
        </Field>
        <Field label="Notes">
          <textarea className="input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Anything the engraver needs to know" />
        </Field>
        <div className="btnrow">
          <button type="button" className="btn ghost" onClick={onCancel}>Cancel</button>
          <button type="submit" className="btn primary" disabled={busy}>{busy ? 'Saving…' : 'Save order'}</button>
        </div>
      </div>
    </form>
  )
}

function OrderDetail({ order, stock, role, onBack, refresh }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(false)
  const [payAmount, setPayAmount] = useState('')
  const [payMethod, setPayMethod] = useState('e-Transfer')
  const [payNote, setPayNote] = useState('')
  const [newStep, setNewStep] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const isSales = role === 'sales'

  const [edit, setEdit] = useState({
    customerName: order.customerName,
    itemDescription: order.itemDescription,
    stockItemId: order.stockItemId ? String(order.stockItemId) : '',
    quantity: order.quantity,
    totalCad: order.totalCad === null ? '' : String(order.totalCad),
    dueDate: order.dueDate || '',
    notes: order.notes || ''
  })
  const linkedStock = (stock || []).find((s) => s.id === order.stockItemId) || null

  const run = async (fn) => {
    setBusy(true)
    setError('')
    try {
      await fn()
      await refresh()
    } catch (e) {
      setError(e.message || 'Something went wrong. Try again.')
    } finally {
      setBusy(false)
    }
  }

  const saveEdit = () =>
    run(async () => {
      // Sales may only change notes (the server trigger rejects anything
      // else), so only send notes for that role.
      if (isSales) {
        await updateOrder(order.id, { notes: edit.notes })
      } else {
        const patch = {
          customerName: edit.customerName,
          itemDescription: edit.itemDescription,
          stockItemId: edit.stockItemId,
          quantity: edit.quantity,
          dueDate: edit.dueDate,
          notes: edit.notes
        }
        if (canChangePrices(role)) patch.totalCad = edit.totalCad
        await updateOrder(order.id, patch)
      }
      setEditing(false)
    })

  const recordPayment = () =>
    run(async () => {
      await addPayment(order.id, { amountCad: payAmount, method: payMethod, note: payNote })
      setPayAmount('')
      setPayNote('')
    })

  return (
    <div>
      <div className="detail-head">
        <button className="back" onClick={onBack}>‹ All orders</button>
        <div className="row-top">
          <h1 style={{ overflowWrap: 'anywhere' }}>{order.customerName}</h1>
          <span className="price" style={{ fontSize: 20 }}>{money(order.totalCad)}</span>
        </div>
        <div className="row-meta">
          <StatusPill status={order.status} />
          <span>{order.itemDescription} · ×{order.quantity}</span>
        </div>
      </div>

      {error && <p className="error">{error}</p>}

      <div className="card">
        <MoneyLine label="Total" value={order.totalCad} strong />
        <MoneyLine label="Paid so far" value={order.amountPaidCad} />
        <MoneyLine label="Balance owing" value={order.balanceCad} strong />
        <div className="kv"><span className="k">Due</span><span className="v">{order.dueDate ? shortDate(order.dueDate) : 'No due date'}</span></div>
        <div className="kv"><span className="k">Created</span><span className="v">{shortDate(order.createdAt)}</span></div>
        {linkedStock && (
          <div className="kv">
            <span className="k">Stock item</span>
            <span className="v">{linkedStock.item} — {linkedStock.colour} · ×{order.quantity} reserved</span>
          </div>
        )}
        {order.notes && <p className="mt" style={{ overflowWrap: 'anywhere' }}>{order.notes}</p>}
      </div>

      <h3 className="section-title">Status</h3>
      <div className="card">
        <div className="chips" style={{ marginBottom: 0 }}>
          {STATUSES.map((s) => (
            <button
              key={s.value}
              className={`chip${order.status === s.value ? ' on' : ''}`}
              disabled={busy}
              onClick={() => run(() => updateOrder(order.id, { status: s.value }))}
            >
              {s.label}
            </button>
          ))}
        </div>
        {linkedStock && order.status !== 'picked_up' && order.status !== 'cancelled' && (
          <p className="hint" style={{ marginTop: 8 }}>
            Marking this Picked up takes {order.quantity} {linkedStock.item} ({linkedStock.colour}) out of stock.
            Cancelling releases the reservation instead.
          </p>
        )}
      </div>

      <h3 className="section-title">Record a payment</h3>
      <div className="card">
        {order.balanceCad !== null && order.balanceCad <= 0 ? (
          <p style={{ margin: 0 }}>Paid in full — nothing owing on this order.</p>
        ) : (
          <form onSubmit={(e) => { e.preventDefault(); recordPayment() }}>
            <Field label="Amount (CAD)">
              <input
                className="input"
                type="number"
                min="0.01"
                step="0.01"
                inputMode="decimal"
                required
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
                placeholder={order.balanceCad !== null ? `Balance is ${money(order.balanceCad)}` : 'e.g. 42.00'}
              />
            </Field>
            <Field label="Method">
              <select className="input" value={payMethod} onChange={(e) => setPayMethod(e.target.value)}>
                {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
            </Field>
            <Field label="Note (optional)">
              <input className="input" value={payNote} onChange={(e) => setPayNote(e.target.value)} placeholder="e.g. e-Transfer ref" />
            </Field>
            <button className="btn primary block" type="submit" disabled={busy || !payAmount}>
              {busy ? 'Saving…' : 'Record payment'}
            </button>
          </form>
        )}
        {order.payments.length > 0 && (
          <div className="mt">
            {order.payments.map((p) => (
              <div className="kv" key={p.id}>
                <span className="k">{shortDate(p.paidAt)} · {p.method}{p.note ? ` · ${p.note}` : ''}</span>
                <span className="v">{money(p.amountCad)}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      <h3 className="section-title">Production steps</h3>
      <div className="card">
        {order.steps.length === 0 && <p style={{ margin: '0 0 8px' }}>No steps yet. Add the steps for this job below.</p>}
        {order.steps.map((s) => (
          <div className="check" key={s.id}>
            <input
              type="checkbox"
              checked={s.done}
              disabled={busy || isSales}
              onChange={() => run(() => toggleStep(s.id, !s.done))}
              aria-label={s.label}
            />
            <span className={`label${s.done ? ' done' : ''}`}>{s.label}</span>
            {!isSales && (
              <button className="x" disabled={busy} onClick={() => run(() => deleteStep(s.id))} aria-label={`Remove ${s.label}`}>×</button>
            )}
          </div>
        ))}
        <form
          className="mt"
          onSubmit={(e) => {
            e.preventDefault()
            if (!newStep.trim()) return
            const label = newStep
            setNewStep('')
            run(() => addStep(order.id, label, order.steps.length))
          }}
        >
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              className="input"
              value={newStep}
              onChange={(e) => setNewStep(e.target.value)}
              placeholder="Add a step, e.g. Engrave front"
              aria-label="New production step"
            />
            <button className="btn" type="submit" disabled={busy || !newStep.trim()}>Add</button>
          </div>
        </form>
      </div>

      <h3 className="section-title">Edit order</h3>
      <div className="card">
        {editing ? (
          <form onSubmit={(e) => { e.preventDefault(); saveEdit() }}>
            {isSales && (
              <Notice>Sales can only change the notes here. Status is changed with the buttons above; prices and other details are owner / co-owner only.</Notice>
            )}
            <Field label="Customer name">
              <input className="input" required disabled={isSales} value={edit.customerName} onChange={(e) => setEdit({ ...edit, customerName: e.target.value })} />
            </Field>
            <Field label="Item">
              <input className="input" required disabled={isSales} value={edit.itemDescription} onChange={(e) => setEdit({ ...edit, itemDescription: e.target.value })} />
            </Field>
            <Field label="Stock item" hint="Which blank this order uses. Changing it moves the reservation to the other blank.">
              <select
                className="input"
                disabled={isSales}
                value={edit.stockItemId}
                onChange={(e) => setEdit({ ...edit, stockItemId: e.target.value })}
              >
                <option value="">No stock item</option>
                {(stock || []).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.item} — {s.colour} ({s.available} available)
                  </option>
                ))}
              </select>
            </Field>
            {picked && shortBy > 0 && (
          <p className="error" role="alert">
            Short by {shortBy}: only {picked.available} {picked.item} ({picked.colour}) available.
            You can still save it, but do not promise the date until more blanks land.
          </p>
        )}
        {picked && shortBy <= 0 && (
          <p className="hint" style={{ margin: '0 0 12px' }}>
            {picked.available} available — this order reserves {Number(quantity || 0)}.
          </p>
        )}
        <Field label="Quantity">
              <input className="input" type="number" min="1" step="1" required disabled={isSales} value={edit.quantity} onChange={(e) => setEdit({ ...edit, quantity: e.target.value })} />
            </Field>
            <Field label="Total (CAD)" hint={canChangePrices(role) ? undefined : 'Only the owner or co-owner can change prices.'}>
              <input
                className="input"
                type="number"
                min="0"
                step="0.01"
                inputMode="decimal"
                disabled={!canChangePrices(role)}
                value={edit.totalCad}
                onChange={(e) => setEdit({ ...edit, totalCad: e.target.value })}
              />
            </Field>
            <Field label="Due date">
              <input className="input" type="date" disabled={isSales} value={edit.dueDate} onChange={(e) => setEdit({ ...edit, dueDate: e.target.value })} />
            </Field>
            <Field label="Notes">
              <textarea className="input" value={edit.notes} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} />
            </Field>
            <div className="btnrow">
              <button type="button" className="btn ghost" onClick={() => setEditing(false)}>Cancel</button>
              <button type="submit" className="btn primary" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button>
            </div>
          </form>
        ) : (
          <button className="btn block" onClick={() => setEditing(true)}>Edit details</button>
        )}
      </div>

      {canDeleteOrders(role) && (
        <div className="card">
          {confirmDelete ? (
            <>
              <p>Delete this order for good? Payments and steps go with it. This cannot be undone.</p>
              <div className="btnrow">
                <button className="btn ghost" onClick={() => setConfirmDelete(false)}>Keep it</button>
                <button
                  className="btn danger"
                  disabled={busy}
                  onClick={() => run(async () => { await deleteOrder(order.id); onBack() })}
                >
                  Yes, delete
                </button>
              </div>
            </>
          ) : (
            <button className="btn danger block" onClick={() => setConfirmDelete(true)}>Delete order</button>
          )}
        </div>
      )}
      {!canDeleteOrders(role) && (
        <Notice>Sales accounts can add orders, record payments and add steps, and change an order&apos;s status and notes — but cannot delete orders, change prices, or tick off steps.</Notice>
      )}
    </div>
  )
}
