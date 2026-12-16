import { useEffect, useMemo, useRef, useState } from 'react'
import { money, shortDate, STATUSES, PAYMENT_METHODS, canChangePrices, canDeleteOrders } from '../lib/format'
import { addPayment, addStep, createOrder, deleteOrder, deleteStep, toggleStep, updateOrder } from '../lib/data'
import { EmptyState, Field, MoneyLine, Notice, StatusPill } from '../components/ui'
import { memberColor, membersByAuthId } from '../lib/colors'
import { BUSINESS } from '../lib/config'
import { QUICK_FILTERS, ORDER_SORTS, quickFilterMatch, sortOrders, customerHistory } from '../lib/orderList'
import { FilterButton, FilterSheet, FilterGroup, FilterOption } from '../components/FilterSheet'

const ALL = 'all'

// Due-date flag for open orders: overdue, or due within 2 days.
const dueFlag = (o) => {
  if (!o.dueDate || o.status === 'picked_up' || o.status === 'cancelled') return null
  // Compare Edmonton date strings so the flag flips at Alberta
  // midnight and agrees with the Overdue filter.
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Edmonton' })
  if (o.dueDate < today) return { label: 'Overdue', color: 'var(--bad)' }
  if (o.dueDate === today) return { label: 'Due today', color: 'var(--warn)' }
  const soon = new Date(today + 'T12:00:00Z')
  soon.setUTCDate(soon.getUTCDate() + 2)
  if (o.dueDate <= soon.toISOString().slice(0, 10)) return { label: 'Due soon', color: 'var(--warn)' }
  return null
}

export default function Pipeline({ orders, stock, members = [], role, refresh, preset = '', clearPreset, readOnly = false }) {
  // Unpriced orders are Landon's problem to price, so Sales does not
  // get a Not priced filter (Landon, Dec 15: his problems, his view).
  const quickFilters = useMemo(
    () => (role === 'sales' ? QUICK_FILTERS.filter((f) => f.id !== 'unpriced') : QUICK_FILTERS),
    [role]
  )
  // Only one filter at a time (Landon, Dec 15, 2026): a remembered
  // quick filter and status from before that rule collapse to the
  // quick filter. Sort is ordering, not a filter, so it stays put.
  const savedQuick = (() => {
    try { return window.localStorage.getItem('hq-orders-quick') || 'all' } catch { return 'all' }
  })()
  const [filter, setFilter] = useState(() => {
    if (savedQuick !== 'all') return ALL
    try { return window.localStorage.getItem('hq-orders-status') || ALL } catch { return ALL }
  })
  const [quick, setQuick] = useState(role === 'sales' && savedQuick === 'unpriced' ? 'all' : savedQuick)
  const [sort, setSort] = useState(() => {
    try { return window.localStorage.getItem('hq-orders-sort') || 'newest' } catch { return 'newest' }
  })
  useEffect(() => { try { window.localStorage.setItem('hq-orders-status', filter) } catch { /* ignore */ } }, [filter])
  useEffect(() => { try { window.localStorage.setItem('hq-orders-quick', quick) } catch { /* ignore */ } }, [quick])
  useEffect(() => { try { window.localStorage.setItem('hq-orders-sort', sort) } catch { /* ignore */ } }, [sort])
  // Tap-through from Today: land already filtered, or with the add
  // form open. One filter at a time, same as the Filter panel.
  useEffect(() => {
    if (!preset) return
    if (preset === 'add') { if (!readOnly) setShowForm(true) }
    else if (preset.startsWith('status:')) {
      setFilter(preset.slice(7))
      setQuick('all')
      setQuery('')
    } else if (quickFilters.some((f) => f.id === preset)) {
      setQuick(preset)
      setFilter(ALL)
      setQuery('')
    }
    if (clearPreset) clearPreset()
  }, [preset, clearPreset, readOnly])
  // Filter sheet draft: choices only land on Apply; closing changes nothing.
  const [draft, setDraft] = useState(null)
  const [query, setQuery] = useState('')
  const [showForm, setShowForm] = useState(() => {
    // Convert-to-order from Contacts lands here with the form open and
    // the customer prefilled in the draft.
    try {
      if (window.localStorage.getItem('hq-open-add')) {
        window.localStorage.removeItem('hq-open-add')
        return true
      }
    } catch { /* ignore */ }
    return false
  })
  const [selectedId, setSelectedId] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    const matched = orders.filter((o) => {
      if (filter !== ALL && o.status !== filter) return false
      if (!quickFilterMatch(o, quick)) return false
      if (!q) return true
      return (
        (o.customerName || '').toLowerCase().includes(q) ||
        (o.itemDescription || '').toLowerCase().includes(q) ||
        (o.notes || '').toLowerCase().includes(q)
      )
    })
    return sortOrders(matched, sort)
  }, [orders, filter, quick, sort, query])

  const quickCounts = useMemo(() => {
    const c = {}
    for (const f of quickFilters) c[f.id] = orders.filter((o) => quickFilterMatch(o, f.id)).length
    return c
  }, [orders, quickFilters])

  const selected = orders.find((o) => o.id === selectedId) || null
  const creatorByAuthId = useMemo(() => membersByAuthId(members), [members])
  // Add order is always one tap away: the floating button.
  // Opening jumps to the top so the form is right there, no scrolling hunt.
  const openForm = () => { setShowForm(true); window.scrollTo({ top: 0, behavior: 'smooth' }) }

  const counts = useMemo(() => {
    const c = { [ALL]: orders.length }
    for (const s of STATUSES) c[s.value] = orders.filter((o) => o.status === s.value).length
    return c
  }, [orders])

  const activeLabel =
    quick !== 'all' ? quickFilters.find((f) => f.id === quick)?.label || ''
    : filter !== ALL ? STATUSES.find((x) => x.value === filter)?.label || ''
    : ''
  const draftCount = useMemo(() => {
    if (!draft) return 0
    const q = query.trim().toLowerCase()
    return orders.filter((o) => {
      if (draft.filter !== ALL && o.status !== draft.filter) return false
      if (!quickFilterMatch(o, draft.quick)) return false
      if (!q) return true
      return (
        (o.customerName || '').toLowerCase().includes(q) ||
        (o.itemDescription || '').toLowerCase().includes(q) ||
        (o.notes || '').toLowerCase().includes(q)
      )
    }).length
  }, [draft, orders, query])

  if (selected) {
    return (
      <OrderDetail
        key={selected.id}
        order={selected}
        stock={stock}
        role={role}
        history={customerHistory(orders, selected)}
        onOpenOrder={(id) => setSelectedId(id)}
        readOnly={readOnly}
        onNewForCustomer={() => {
          try {
            window.localStorage.setItem(ORDER_DRAFT_KEY, JSON.stringify({
              customerName: selected.customerName, itemDescription: '', stockItemId: '',
              quantity: 1, totalCad: '', dueDate: '', notes: ''
            }))
          } catch { /* ignore */ }
          setSelectedId(null)
          openForm()
        }}
        onBack={() => setSelectedId(null)}
        refresh={refresh}
      />
    )
  }

  return (
    <div>
      <div className="screen-head">
        <div className="row-top">
          <h1>Orders</h1>
          <button className="btn ghost small" onClick={() => refresh()} aria-label="Refresh orders">↻ Refresh</button>
        </div>
        <p>{orders.length} orders · {orders.filter((o) => o.status === 'in_production').length} in production</p>
      </div>

      {showForm && !readOnly && (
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
              try { window.localStorage.removeItem(ORDER_DRAFT_KEY) } catch { /* ignore */ }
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

      <div className="filterbar">
        <input
          className="input"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search customer, item or notes"
          aria-label="Search orders"
        />
        <FilterButton
          activeLabel={activeLabel}
          onClick={() => setDraft({ filter, quick, sort })}
        />
      </div>

      {draft && (
        <FilterSheet
          applyLabel={`Show ${draftCount} ${draftCount === 1 ? 'order' : 'orders'}`}
          onClose={() => setDraft(null)}
          onClearAll={() => setDraft({ filter: ALL, quick: 'all', sort: 'newest' })}
          onApply={() => {
            setFilter(draft.filter)
            setQuick(draft.quick)
            setSort(draft.sort)
            setDraft(null)
          }}
        >
          <FilterGroup label="Show">
            {quickFilters.map((f) => (
              <FilterOption
                key={f.id}
                label={f.label}
                count={quickCounts[f.id]}
                active={f.id === 'all' ? draft.quick === 'all' && draft.filter === ALL : draft.quick === f.id}
                onClick={() => setDraft((d) => ({ ...d, quick: f.id, filter: ALL }))}
              />
            ))}
          </FilterGroup>
          <FilterGroup label="Status">
            {STATUSES.map((s) => (
              <FilterOption
                key={s.value}
                label={s.label}
                count={counts[s.value]}
                active={draft.filter === s.value}
                onClick={() => setDraft((d) => ({ ...d, filter: s.value, quick: 'all' }))}
              />
            ))}
          </FilterGroup>
          <FilterGroup label="Sort by">
            {ORDER_SORTS.map((s) => (
              <FilterOption
                key={s.id}
                label={s.label}
                active={draft.sort === s.id}
                onClick={() => setDraft((d) => ({ ...d, sort: s.id }))}
              />
            ))}
          </FilterGroup>
        </FilterSheet>
      )}

      {error && <p className="error">{error}</p>}

      {filtered.length === 0 ? (
        orders.length === 0 ? (
          <EmptyState
            title="No orders yet"
            text="Orders you add show up here with their status, due date, and balance."
            actionLabel={readOnly ? undefined : '+ Add the first order'}
            onAction={readOnly ? undefined : openForm}
          />
        ) : (
          <EmptyState
            title="Nothing matches"
            text="No orders match that search or filter. Clear them to see everything."
            actionLabel="Clear search and filters"
            onAction={() => { setFilter(ALL); setQuick('all'); setQuery('') }}
          />
        )
      ) : (
        filtered.map((o) => {
          const creator = creatorByAuthId[o.createdBy] || null
          const color = memberColor(creator)
          return (
          <button key={o.id} className="rowcard" style={{ borderLeft: `5px solid ${color}` }} onClick={() => setSelectedId(o.id)}>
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
              {creator && (
                <span className="creator-chip">
                  <span className="dot" style={{ background: color }} />
                  {creator.name || creator.email}
                </span>
              )}
            </div>
          </button>
          )
        })
      )}

      {!showForm && !readOnly && (
        <button className="fab" onClick={openForm} aria-label="Add order">+ Add order</button>
      )}
    </div>
  )
}

const ORDER_DRAFT_KEY = 'hq-order-draft'

function loadOrderDraft() {
  try {
    const raw = window.localStorage.getItem(ORDER_DRAFT_KEY)
    return raw ? JSON.parse(raw) : null
  } catch { return null }
}

function AddOrderForm({ onSubmit, onCancel, busy, isSales, stock }) {
  const [draft] = useState(loadOrderDraft)
  const [customerName, setCustomerName] = useState(draft?.customerName ?? '')
  const [itemDescription, setItemDescription] = useState(draft?.itemDescription ?? '')
  const [stockItemId, setStockItemId] = useState(draft?.stockItemId ?? '')
  const [quantity, setQuantity] = useState(draft?.quantity ?? 1)
  const [totalCad, setTotalCad] = useState(draft?.totalCad ?? '')
  const [dueDate, setDueDate] = useState(draft?.dueDate ?? '')
  const [notes, setNotes] = useState(draft?.notes ?? '')
  // Autosave: every field is kept as a local draft as it is typed, so
  // closing the app or the form never loses what was entered. The
  // draft clears after the order is saved, or on Cancel.
  const [draftSaved, setDraftSaved] = useState(!!draft)
  useEffect(() => {
    try {
      window.localStorage.setItem(ORDER_DRAFT_KEY, JSON.stringify({
        customerName, itemDescription, stockItemId, quantity, totalCad, dueDate, notes
      }))
      setDraftSaved(true)
    } catch { /* storage unavailable: form still works */ }
  }, [customerName, itemDescription, stockItemId, quantity, totalCad, dueDate, notes])
  const cancel = () => {
    try { window.localStorage.removeItem(ORDER_DRAFT_KEY) } catch { /* ignore */ }
    onCancel()
  }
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
          <textarea className="input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Anything Landon needs to know" />
        </Field>
        {draftSaved && <p className="hint" style={{ margin: '0 0 8px' }}>Draft saved on this device.</p>}
        <div className="btnrow">
          <button type="button" className="btn ghost" onClick={cancel}>Cancel</button>
          <button type="submit" className="btn primary" disabled={busy}>{busy ? 'Saving…' : 'Save order'}</button>
        </div>
      </div>
    </form>
  )
}

function OrderDetail({ order, stock, role, history = [], onOpenOrder, onNewForCustomer, onBack, refresh, readOnly = false }) {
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

  // Notes autosave: typing saves on its own after a short pause — no
  // save button, nothing lost if the app closes mid-thought. Notes are
  // the one field every role may change, so this is safe for Sales too.
  const [notes, setNotes] = useState(order.notes || '')
  const [notesSaved, setNotesSaved] = useState(false)
  const notesTimer = useRef(null)
  const onNotesChange = (value) => {
    if (readOnly) return
    setNotes(value)
    setNotesSaved(false)
    clearTimeout(notesTimer.current)
    notesTimer.current = setTimeout(async () => {
      try {
        await updateOrder(order.id, { notes: value })
        setNotesSaved(true)
        await refresh()
      } catch (e) {
        setError(e.message || 'Could not save notes. Try again.')
      }
    }, 700)
  }

  const run = async (fn) => {
    if (readOnly) return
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

  const [undoStatus, setUndoStatus] = useState(null)
  const changeStatus = (value) => {
    const prev = order.status
    run(async () => {
      await updateOrder(order.id, { status: value })
      setUndoStatus(prev)
      setTimeout(() => setUndoStatus(null), 6000)
    })
  }
  const duplicate = () =>
    run(async () => {
      await createOrder({
        customerName: order.customerName,
        itemDescription: order.itemDescription,
        stockItemId: order.stockItemId ? String(order.stockItemId) : '',
        quantity: order.quantity,
        totalCad: isSales ? '' : order.totalCad === null ? '' : String(order.totalCad),
        dueDate: '',
        notes: order.notes || ''
      })
      onBack()
    })
  const shareSummary = async () => {
    const text = `${BUSINESS.name} order — ${order.customerName}: ${order.itemDescription} ×${order.quantity}` +
      (order.totalCad !== null ? `, total ${money(order.totalCad)}, paid ${money(order.amountPaidCad)}, balance ${money(order.balanceCad)}` : ', not priced yet') +
      (order.dueDate ? `, due ${shortDate(order.dueDate)}` : '')
    try {
      if (navigator.share) await navigator.share({ title: `${BUSINESS.name} order`, text })
      else { await navigator.clipboard.writeText(text); setError(''); alert('Order summary copied.') }
    } catch { /* user cancelled share */ }
  }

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
        <div className="mt">
          <Field label="Notes" hint={readOnly ? 'Preview — read-only.' : notesSaved ? 'Saved.' : 'Saves as you type.'}>
            <textarea
              className="input"
              readOnly={readOnly}
              value={notes}
              onChange={(e) => onNotesChange(e.target.value)}
              placeholder="Anything Landon needs to know"
              aria-label="Order notes"
            />
          </Field>
        </div>
      </div>

      <h3 className="section-title">Status</h3>
      <div className="card">
        <div className="chips" style={{ marginBottom: 0 }}>
          {STATUSES.map((s) => (
            <button
              key={s.value}
              className={`chip${order.status === s.value ? ' on' : ''}`}
              disabled={busy || readOnly}
              onClick={() => changeStatus(s.value)}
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

      {undoStatus && (
        <div className="toast" role="status">
          <span>Status changed.</span>
          <button className="btn ghost small" onClick={() => { const prev = undoStatus; setUndoStatus(null); run(() => updateOrder(order.id, { status: prev })) }}>Undo</button>
        </div>
      )}

      <div className="btnrow" style={{ marginBottom: 12 }}>
        {!readOnly && <button className="btn" disabled={busy} onClick={duplicate}>Duplicate order</button>}
        <button className="btn" disabled={busy} onClick={shareSummary}>Share summary</button>
      </div>

      <h3 className="section-title">This customer</h3>
      <div className="card">
        {history.length === 0 ? (
          <p style={{ margin: '0 0 8px' }}>No other orders for {order.customerName} yet.</p>
        ) : (
          history.map((h) => (
            <button key={h.id} className="rowcard" style={{ marginBottom: 8 }} onClick={() => onOpenOrder && onOpenOrder(h.id)}>
              <div className="row-top">
                <span className="name">{h.itemDescription} · ×{h.quantity}</span>
                <span className="price">{money(h.totalCad)}</span>
              </div>
              <div className="row-meta">
                <StatusPill status={h.status} />
                <span>{shortDate(h.createdAt)}</span>
                {h.balanceCad !== null && h.balanceCad > 0 && <span>Balance <b>{money(h.balanceCad)}</b></span>}
              </div>
            </button>
          ))
        )}
        {!readOnly && (
          <button className="btn block" disabled={busy} onClick={() => onNewForCustomer && onNewForCustomer()}>
            + New order for {order.customerName}
          </button>
        )}
      </div>

      <h3 className="section-title">{readOnly ? 'Payments' : 'Record a payment'}</h3>
      <div className="card">
        {order.balanceCad !== null && order.balanceCad <= 0 ? (
          <p style={{ margin: 0 }}>Paid in full — nothing owing on this order.</p>
        ) : readOnly ? (
          <p style={{ margin: 0 }}>Preview — payments cannot be recorded here.</p>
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
              disabled={busy || isSales || readOnly}
              onChange={() => run(() => toggleStep(s.id, !s.done))}
              aria-label={s.label}
            />
            <span className={`label${s.done ? ' done' : ''}`}>{s.label}</span>
            {!isSales && !readOnly && (
              <button className="x" disabled={busy} onClick={() => run(() => deleteStep(s.id))} aria-label={`Remove ${s.label}`}>×</button>
            )}
          </div>
        ))}
        {!readOnly && (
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
        )}
      </div>

      {!readOnly && (<>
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
          <button className="btn block" onClick={() => { setEdit((e) => ({ ...e, notes })); setEditing(true) }}>Edit details</button>
        )}
      </div>

      </>)}
      {canDeleteOrders(role) && !readOnly && (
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
