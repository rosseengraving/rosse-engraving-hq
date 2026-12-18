import { useState } from 'react'
import { canEditStock } from '../lib/format'
import { addStock, setStockCount } from '../lib/data'
import { groupStock, variantLabel } from '../lib/stockGroups'
import { EmptyState, Field, Notice } from '../components/ui'

// Plain groups so a long stock list stays scannable. Anything new
// Landon adds lands in Other until it earns its own group.
const GROUPS = [
  ['Tumblers', /tumbler(?! gift)/i],
  ['Coasters', /coaster/i],
  ['Keychains', /keychain|key chain/i],
  ['Cards and tags', /card|pet tag/i],
  ['Other', /./]
]
const groupOf = (item) => (GROUPS.find(([, re]) => re.test(item || '')) || ['Other'])[0]

export default function Stock({ stock, role, refresh, readOnly = false }) {
  const editable = canEditStock(role) && !readOnly
  // Low/short stock alerts are owner/co-owner only (Landon, Dec 15).
  // Sales still sees the counts, just no alerts or warning colours.
  const showStockAlerts = role !== 'sales'
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [showForm, setShowForm] = useState(false)
  const [setFor, setSetFor] = useState(null) // stock id with the set-count box open
  const [setValue, setSetValue] = useState('')
  const [open, setOpen] = useState(() => new Set()) // expanded parent items

  const parents = groupStock(stock)
  const shortParents = parents.filter((p) => p.short.length)
  const lowParents = parents.filter((p) => !p.short.length && p.low.length)

  const run = async (fn) => {
    setBusy(true)
    setError('')
    try {
      await fn()
      await refresh()
    } catch (e) {
      setError(e.message || 'Could not update stock. Try again.')
    } finally {
      setBusy(false)
    }
  }

  const toggle = (key) => setOpen((prev) => {
    const next = new Set(prev)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    return next
  })

  const availColour = (v) =>
    showStockAlerts && v < 0 ? '#ff6b6b'
      : showStockAlerts && v <= 5 ? 'var(--warn)' : '#fff'

  // One variant row: colour, counts, and (owner/co-owner) adjust controls.
  const variantRow = (s, parentName, hideHeader = false) => (
    <div key={s.id} style={{ padding: '10px 0', borderTop: '1px solid var(--border)' }}>
      {!hideHeader && (<div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 600, color: 'var(--heading)' }}>{variantLabel(s)}</div>
          <div style={{ fontSize: 13, color: 'var(--muted)' }}>
            {s.onHand} on hand
            {s.reserved > 0 ? ` · ${s.reserved} reserved` : ''}
          </div>
          {showStockAlerts && s.available < 0 && (
            <div style={{ fontSize: 12, color: '#ff6b6b' }}>Short by {Math.abs(s.available)}</div>
          )}
        </div>
        <div style={{ textAlign: 'right', flex: 'none' }}>
          <div style={{ fontSize: 22, fontWeight: 700, color: availColour(s.available), lineHeight: 1.1 }}>{s.available}</div>
          <div style={{ fontSize: 12, color: 'var(--muted)' }}>available</div>
        </div>
      </div>)}
      {editable && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 8, flexWrap: 'wrap' }}>
          <div className="stepper">
            <button
              disabled={busy || s.onHand <= 0}
              onClick={() => run(() => setStockCount(s.id, s.onHand - 1))}
              aria-label={`One fewer ${parentName} ${variantLabel(s)}`}
            >−</button>
            <span className="count">{s.onHand}</span>
            <button
              disabled={busy}
              onClick={() => run(() => setStockCount(s.id, s.onHand + 1))}
              aria-label={`One more ${parentName} ${variantLabel(s)}`}
            >+</button>
          </div>
          {setFor === s.id ? (
            <form
              style={{ display: 'flex', gap: 8, flex: 1, minWidth: 200 }}
              onSubmit={(e) => {
                e.preventDefault()
                const v = Number(setValue)
                if (Number.isNaN(v) || v < 0) return
                setSetFor(null)
                run(() => setStockCount(s.id, v))
              }}
            >
              <input
                className="input"
                type="number"
                min="0"
                step="1"
                required
                value={setValue}
                onChange={(e) => setSetValue(e.target.value)}
                placeholder="Set count to…"
                aria-label="Set count"
              />
              <button className="btn" type="submit" disabled={busy}>Set</button>
              <button className="btn ghost" type="button" onClick={() => setSetFor(null)}>Cancel</button>
            </form>
          ) : (
            <button
              className="btn small ghost"
              onClick={() => { setSetFor(s.id); setSetValue(String(s.onHand)) }}
            >
              Set count…
            </button>
          )}
        </div>
      )}
    </div>
  )

  const parentCard = (p) => {
    const multi = p.variants.length > 1
    const expanded = !multi || open.has(p.key)
    const only = p.variants[0]
    return (
      <div className="card" key={p.key} style={{ paddingTop: 12, paddingBottom: expanded ? 8 : 12 }}>
        <button
          type="button"
          onClick={multi ? () => toggle(p.key) : undefined}
          aria-expanded={multi ? expanded : undefined}
          style={{
            display: 'flex', width: '100%', alignItems: 'center', justifyContent: 'space-between',
            gap: 12, background: 'none', border: 'none', padding: 0, textAlign: 'left',
            color: 'inherit', cursor: multi ? 'pointer' : 'default', minHeight: 44
          }}
        >
          <span style={{ minWidth: 0 }}>
            <span className="name" style={{ display: 'block', color: 'var(--heading)', fontWeight: 600, fontSize: 16, overflowWrap: 'anywhere' }}>
              {p.name}{!multi && only.colour ? ` · ${only.colour}` : ''}
            </span>
            <span style={{ display: 'block', fontSize: 13, color: 'var(--muted)', marginTop: 2 }}>
              {p.onHand} on hand
              {p.reserved > 0 ? ` · ${p.reserved} reserved` : ''}
              {multi ? ` · ${p.variants.length} colours` : ''}
              {showStockAlerts && p.short.length ? ` · short in ${p.short.length}` : ''}
              {showStockAlerts && !p.short.length && p.low.length && multi ? ` · ${p.low.length} colour${p.low.length === 1 ? '' : 's'} low` : ''}
            </span>
          </span>
          <span style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 'none' }}>
            <span style={{ textAlign: 'right' }}>
              <span style={{ display: 'block', fontSize: 24, fontWeight: 700, color: availColour(p.available), lineHeight: 1.1 }}>{p.available}</span>
              <span style={{ display: 'block', fontSize: 12, color: 'var(--muted)' }}>available</span>
            </span>
            {multi && (
              <span aria-hidden="true" style={{ color: 'var(--muted)', fontSize: 18, transform: expanded ? 'rotate(90deg)' : 'none', transition: 'transform 150ms' }}>›</span>
            )}
          </span>
        </button>
        {expanded && p.variants.map((s) => variantRow(s, p.name, !multi))}
      </div>
    )
  }

  return (
    <div>
      <div className="screen-head">
        <h1>Stock</h1>
        <p>What is on hand, right now — and what is actually free. Open orders reserve blanks, so Available is what you can still promise. Tap an item to see its colours.{editable ? ' Tap + or − to adjust after a job or a delivery.' : ''}</p>
      </div>

      {showStockAlerts && shortParents.length > 0 && (
        <Notice warn>
          Short: {shortParents.map((p) => `${p.name} (${p.short.map((s) => `${variantLabel(s)} by ${Math.abs(s.available)}`).join(', ')})`).join('; ')}.
          More is promised than is on hand.
        </Notice>
      )}
      {showStockAlerts && shortParents.length === 0 && lowParents.length > 0 && (
        <Notice warn>
          Running low: {lowParents.map((p) => p.variants.length > 1
            ? `${p.name} — ${p.low.length} colour${p.low.length === 1 ? '' : 's'} at 5 or less`
            : `${p.name}${p.variants[0].colour ? ` (${p.variants[0].colour})` : ''} — ${p.available} available`).join(', ')}.
        </Notice>
      )}
      {!editable && (
        <Notice>
          You are signed in as Sales, so stock is read-only for you. Only the owner or
          co-owner can change counts.
        </Notice>
      )}
      {error && <p className="error">{error}</p>}

      {stock.length === 0 ? (
        <EmptyState
          title="No stock items yet"
          text={editable
            ? 'Blanks you track show up here with on-hand and available counts.'
            : 'No stock items yet. Ask Landon to add stock.'}
          actionLabel={editable ? '+ Add the first stock item' : undefined}
          onAction={editable ? () => setShowForm(true) : undefined}
        />
      ) : (
        GROUPS.map(([group]) => {
          const rows = parents.filter((p) => groupOf(p.name) === group)
          if (!rows.length) return null
          return (
            <div key={group}>
              <div className="filter-label" style={{ marginTop: 16 }}>{group}</div>
              {rows.map(parentCard)}
            </div>
          )
        })
      )}

      {editable && (
        <div className="mt">
          <button className="btn primary block" onClick={() => setShowForm((v) => !v)}>
            {showForm ? 'Close new stock form' : '+ Add stock item'}
          </button>
          {showForm && (
            <AddStockForm
              busy={busy}
              onCancel={() => setShowForm(false)}
              onSubmit={(values) =>
                run(async () => {
                  await addStock(values)
                  setShowForm(false)
                })
              }
            />
          )}
        </div>
      )}
    </div>
  )
}

function AddStockForm({ onSubmit, onCancel, busy }) {
  const [item, setItem] = useState('')
  const [colour, setColour] = useState('')
  const [onHand, setOnHand] = useState(0)

  return (
    <form
      className="card mt"
      onSubmit={(e) => { e.preventDefault(); onSubmit({ item, colour, onHand }) }}
    >
      <h2>New stock item</h2>
      <div className="mt">
        <Field label="Item">
          <input className="input" required value={item} onChange={(e) => setItem(e.target.value)} placeholder="e.g. 20oz tumbler" />
        </Field>
        <Field label="Colour">
          <input className="input" required value={colour} onChange={(e) => setColour(e.target.value)} placeholder="e.g. Black" />
        </Field>
        <Field label="On hand">
          <input className="input" type="number" min="0" step="1" required value={onHand} onChange={(e) => setOnHand(e.target.value)} />
        </Field>
        <div className="btnrow">
          <button type="button" className="btn ghost" onClick={onCancel}>Cancel</button>
          <button type="submit" className="btn primary" disabled={busy}>{busy ? 'Saving…' : 'Save stock'}</button>
        </div>
      </div>
    </form>
  )
}
