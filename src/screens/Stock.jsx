import { useState } from 'react'
import { canEditStock } from '../lib/format'
import { addStock, setStockCount } from '../lib/data'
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

  return (
    <div>
      <div className="screen-head">
        <h1>Stock</h1>
        <p>What is on hand, right now — and what is actually free. Open orders reserve blanks, so Available is what you can still promise.{editable ? ' Tap + or − to adjust after a job or a delivery.' : ''}</p>
      </div>

      {showStockAlerts && stock.some((s) => s.available < 0) && (
        <Notice warn>
          Short: {stock.filter((s) => s.available < 0).map((s) => `${s.item}${s.colour ? ` (${s.colour})` : ''} by ${Math.abs(s.available)}`).join(', ')}.
          More is promised than is on hand.
        </Notice>
      )}
      {showStockAlerts && !stock.some((s) => s.available < 0) && stock.some((s) => s.available >= 1 && s.available <= 5) && (
        <Notice warn>
          Running low: {stock.filter((s) => s.available >= 1 && s.available <= 5).map((s) => `${s.item}${s.colour ? ` (${s.colour})` : ''} — ${s.available} available`).join(', ')}.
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
          const rows = stock.filter((s) => groupOf(s.item) === group)
          if (!rows.length) return null
          return (
            <div key={group}>
              <div className="filter-label" style={{ marginTop: 16 }}>{group}</div>
              {rows.map((s) => (
          <div className="card" key={s.id}>
            <div className="row-top">
              <span className="name">{s.item}</span>
              <span className="price" style={{ fontSize: 15 }}>{s.colour}</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, marginTop: 12, flexWrap: 'wrap' }}>
              <div>
                <div style={{ fontSize: 13, color: 'var(--muted)' }}>On hand</div>
                <div style={{ fontSize: 26, fontWeight: 700, color: '#fff', lineHeight: 1.1 }}>{s.onHand}</div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: 13, color: 'var(--muted)' }}>Available</div>
                <div style={{ fontSize: 26, fontWeight: 700, color: showStockAlerts && s.available < 0 ? '#ff6b6b' : showStockAlerts && s.available <= 5 ? 'var(--warn)' : '#fff', lineHeight: 1.1 }}>{s.available}</div>
                {s.reserved > 0 && (
                  <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>
                    {s.reserved} reserved by open order{s.reserved === 1 ? '' : 's'}
                  </div>
                )}
                {showStockAlerts && s.available < 0 && (
                  <div style={{ fontSize: 12, color: '#ff6b6b', marginTop: 2 }}>
                    Short by {Math.abs(s.available)} — more promised than on hand
                  </div>
                )}
              </div>
            </div>
            {editable && (
              <div style={{ marginTop: 12 }}>
                <div className="stepper">
                  <button
                    disabled={busy || s.onHand <= 0}
                    onClick={() => run(() => setStockCount(s.id, s.onHand - 1))}
                    aria-label={`One fewer ${s.item} ${s.colour}`}
                  >−</button>
                  <span className="count">{s.onHand}</span>
                  <button
                    disabled={busy}
                    onClick={() => run(() => setStockCount(s.id, s.onHand + 1))}
                    aria-label={`One more ${s.item} ${s.colour}`}
                  >+</button>
                </div>
              </div>
            )}
            {editable && (
              <div style={{ marginTop: 10 }}>
                {setFor === s.id ? (
                  <form
                    style={{ display: 'flex', gap: 8 }}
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
              ))}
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
