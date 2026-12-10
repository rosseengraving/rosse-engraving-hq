import { useMemo, useState } from 'react'
import { currentEdmontonMonth, edmontonMonth, isActiveOrder, money, PAYMENT_METHODS } from '../lib/format'
import { Field } from '../components/ui'

export default function Review({ orders }) {
  const [month, setMonth] = useState(currentEdmontonMonth())

  const summary = useMemo(() => {
    const allPayments = orders.flatMap((o) =>
      o.payments.map((p) => ({ ...p, orderId: o.id, customerName: o.customerName }))
    )
    const monthPayments = allPayments.filter((p) => edmontonMonth(p.paidAt) === month)
    const income = monthPayments.reduce((s, p) => s + Number(p.amountCad || 0), 0)

    const byMethod = {}
    for (const m of PAYMENT_METHODS) byMethod[m] = 0
    for (const p of monthPayments) {
      byMethod[p.method] = (byMethod[p.method] || 0) + Number(p.amountCad || 0)
    }

    const created = orders.filter((o) => edmontonMonth(o.createdAt) === month)
    const createdValue = created.reduce((s, o) => s + (o.totalCad || 0), 0)

    const completed = orders.filter(
      (o) =>
        (o.status === 'done' || o.status === 'picked_up') &&
        edmontonMonth(o.updatedAt) === month
    )
    const completedValue = completed.reduce((s, o) => s + (o.totalCad || 0), 0)

    // "Still outstanding" counts only orders where money is actually owed:
    // a quote is not owed yet, so quotes are left out.
    const owing = orders.filter((o) => isActiveOrder(o) && o.status !== 'quote')
    const outstanding = owing.reduce((s, o) => s + (o.balanceCad || 0), 0)

    return {
      income,
      byMethod,
      paymentCount: monthPayments.length,
      created,
      createdValue,
      completed,
      completedValue,
      activeCount: owing.length,
      outstanding
    }
  }, [orders, month])

  const [year, m] = month.split('-')
  const monthName = new Date(Number(year), Number(m) - 1, 1).toLocaleDateString('en-CA', {
    month: 'long',
    year: 'numeric'
  })

  return (
    <div>
      <div className="screen-head">
        <h1>Review</h1>
        <p>Monthly totals, in Edmonton time. Income counts on the day the payment was received.</p>
      </div>

      <div className="card">
        <Field label="Month">
          <input
            className="input"
            type="month"
            value={month}
            onChange={(e) => e.target.value && setMonth(e.target.value)}
          />
        </Field>
      </div>

      <h2 className="section-title">{monthName}</h2>

      <div className="stats">
        <div className="stat">
          <div className="k">Income received</div>
          <div className="v">{money(summary.income)}</div>
          <div className="s">{summary.paymentCount} payment{summary.paymentCount === 1 ? '' : 's'}</div>
        </div>
        <div className="stat">
          <div className="k">Orders created</div>
          <div className="v">{summary.created.length}</div>
          <div className="s">worth {money(summary.createdValue)}</div>
        </div>
        <div className="stat">
          <div className="k">Completed</div>
          <div className="v">{summary.completed.length}</div>
          <div className="s">worth {money(summary.completedValue)}</div>
        </div>
        <div className="stat">
          <div className="k">Still outstanding</div>
          <div className="v">{money(summary.outstanding)}</div>
          <div className="s">across {summary.activeCount} active order{summary.activeCount === 1 ? '' : 's'}</div>
        </div>
      </div>

      <h3 className="section-title">Income by method</h3>
      <div className="card">
        {PAYMENT_METHODS.map((method) => (
          <div className="kv" key={method}>
            <span className="k">{method}</span>
            <span className="v">{money(summary.byMethod[method] || 0)}</span>
          </div>
        ))}
        <div className="kv">
          <span className="k">Total</span>
          <span className="v">{money(summary.income)}</span>
        </div>
      </div>

      <h3 className="section-title">Orders created in {monthName}</h3>
      <div className="card">
        {summary.created.length === 0 ? (
          <p style={{ margin: 0 }}>No orders were created this month.</p>
        ) : (
          summary.created.map((o) => (
            <div className="kv" key={o.id}>
              <span className="k">{o.customerName} — {o.itemDescription} ×{o.quantity}</span>
              <span className="v">{money(o.totalCad)}</span>
            </div>
          ))
        )}
      </div>

      {summary.completed.length > 0 && (
        <>
          <h3 className="section-title">Completed in {monthName}</h3>
          <div className="card">
            {summary.completed.map((o) => (
              <div className="kv" key={o.id}>
                <span className="k">{o.customerName} — {o.itemDescription} ×{o.quantity}</span>
                <span className="v">{money(o.totalCad)}</span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
