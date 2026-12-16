import { useMemo, useState } from 'react'
import { money, statusLabel } from '../lib/format'
import { Field, Notice } from '../components/ui'

const MINUTES = { simple: 2, detailed: 7 }

export default function Turnaround({ stock, orders, role }) {
  const isSales = role === 'sales'
  // Start blank on purpose: nothing is pre-picked, so no YES/NO verdict
  // shows until the person chooses a blank and a quantity.
  const [stockId, setStockId] = useState('')
  const [quantity, setQuantity] = useState('')
  const [detail, setDetail] = useState('simple')

  const selected = stock.find((s) => String(s.id) === String(stockId)) || null

  const jobsAhead = useMemo(
    () =>
      orders.filter((o) => o.status === 'paid_ready' || o.status === 'in_production'),
    [orders]
  )
  const jobsAheadQty = jobsAhead.reduce((sum, o) => sum + Number(o.quantity || 0), 0)
  const minutesPerUnit = MINUTES[detail]
  const thisJobMinutes = Number(quantity || 0) * minutesPerUnit
  const aheadMinutes = jobsAheadQty * minutesPerUnit
  const totalMinutes = thisJobMinutes + aheadMinutes

  const onHand = selected ? selected.onHand : 0
  // Available is what is actually free: on hand minus what open orders
  // have already reserved. The verdict must use Available, or it would
  // promise blanks that are already spoken for.
  const available = selected ? selected.available : 0
  const reserved = selected ? selected.reserved : 0
  const qty = Number(quantity || 0)
  const covered = selected && qty > 0 && available >= qty
  const shortBy = selected && qty > 0 ? Math.max(0, qty - available) : 0
  const answered = Boolean(selected) && qty > 0

  const hours = Math.floor(totalMinutes / 60)
  const mins = totalMinutes % 60
  const timeText = hours > 0 ? `${hours} hr ${mins} min` : `${mins} min`

  return (
    <div>
      <div className="screen-head">
        <h1>Can we do it?</h1>
        <p>Check stock and the orders ahead before saying yes to a customer. This never promises a date — it only says whether the blanks are here and how much engraving is ahead of it.{isSales ? ' Orders ahead counts only your own orders, not the full shop queue.' : ''}</p>
      </div>

      {stock.length === 0 ? (
        <Notice warn>
          {isSales
            ? 'No stock items yet. Ask Landon to add stock.'
            : 'No stock items yet. Add stock first, then this check will work.'}
        </Notice>
      ) : (
        <>
          <div className="card">
            <Field label="Which blank?">
              <select
                className="input"
                value={selected?.id || ''}
                onChange={(e) => setStockId(e.target.value)}
              >
                <option value="">Choose a blank…</option>
                {stock.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.item} — {s.colour} ({s.available} available)
                  </option>
                ))}
              </select>
            </Field>
            <Field label="How many?">
              <input
                className="input"
                type="number"
                min="1"
                step="1"
                inputMode="numeric"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                placeholder="e.g. 25"
              />
            </Field>
            <Field label="Design">
              <div className="chips" style={{ marginBottom: 0 }}>
                <button
                  type="button"
                  className={`chip${detail === 'simple' ? ' on' : ''}`}
                  onClick={() => setDetail('simple')}
                >
                  Simple · 2 min each
                </button>
                <button
                  type="button"
                  className={`chip${detail === 'detailed' ? ' on' : ''}`}
                  onClick={() => setDetail('detailed')}
                >
                  Detailed · 7 min each
                </button>
              </div>
            </Field>
          </div>

          {answered && (
            <>
              <div className={`verdict ${covered ? 'yes' : 'no'}`}>
                <div className="big">{covered ? 'YES' : 'NO'}</div>
                <p>
                  {covered
                    ? `There are enough ${selected.item} (${selected.colour}) blanks free for ${qty}.`
                    : `Short by ${shortBy} ${selected.item} (${selected.colour}) blank${shortBy === 1 ? '' : 's'} — ${available} available, ${qty} needed.`}
                </p>
              </div>

              <div className="card">
                <div className="kv">
                  <span className="k">Stock cover</span>
                  <span className="v">{available} available / {qty} needed · {onHand} on hand{reserved > 0 ? `, ${reserved} reserved` : ''}</span>
                </div>
                <div className="kv">
                  <span className="k">Jobs ahead of it</span>
                  <span className="v">
                    {jobsAhead.length} order{jobsAhead.length === 1 ? '' : 's'} · {jobsAheadQty} piece{jobsAheadQty === 1 ? '' : 's'}
                  </span>
                </div>
                {jobsAhead.map((o) => (
                  <div className="kv" key={o.id}>
                    <span className="k">{o.customerName} — {o.itemDescription}</span>
                    <span className="v">×{o.quantity} · {statusLabel(o.status)}</span>
                  </div>
                ))}
                <div className="kv">
                  <span className="k">This job</span>
                  <span className="v">{qty} × {minutesPerUnit} min = {thisJobMinutes} min</span>
                </div>
                <div className="kv">
                  <span className="k">Jobs ahead</span>
                  <span className="v">{jobsAheadQty} × {minutesPerUnit} min = {aheadMinutes} min</span>
                </div>
                <div className="kv">
                  <span className="k">Total engrave time</span>
                  <span className="v">{timeText} ({totalMinutes} min)</span>
                </div>
              </div>

              <Notice>
                Engraving time only — it does not count setup, packing, or pickup.
                Do not quote a date from this screen.
              </Notice>
            </>
          )}
        </>
      )}
    </div>
  )
}
