import { useMemo, useState } from 'react'
import { currentEdmontonMonth, edmontonMonth, isActiveOrder, money, PAYMENT_METHODS, shortDate } from '../lib/format'
import { commissionByRep, commissionForOrders } from '../lib/commission'
import { memberColor } from '../lib/colors'
import { roleLabel } from '../lib/format'
import { Field } from '../components/ui'
import { addCommissionPayout, deleteCommissionPayout } from '../lib/data'
import { ordersCsv, contactsCsv, backupJson, downloadText } from '../lib/exportData'
import { edmontonDate } from '../lib/format'

const daysSince = (iso) => Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 864e5))

export default function Review({ orders, members = [], role = null, currentUserId = null, payouts = [], refreshPayouts = () => {}, contacts = [], stock = [] }) {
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
    const owing = orders.filter((o) => isActiveOrder(o) && o.status !== 'quote' && (o.balanceCad || 0) > 0)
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

  // Awaiting-payment aging: oldest first, so stale balances surface.
  const aging = useMemo(
    () =>
      orders
        .filter((o) => o.status === 'awaiting_payment' && (o.balanceCad || 0) > 0)
        .map((o) => ({ ...o, ageDays: daysSince(o.createdAt) }))
        .sort((a, b) => b.ageDays - a.ageDays),
    [orders]
  )

  // Sales sees their own commission estimate (RLS already limits their
  // orders to their own). Owner/co-owner sees it per rep.
  const myCommission = useMemo(
    () => (role === 'sales' ? commissionForOrders(orders) : null),
    [orders, role]
  )
  const repCommission = useMemo(
    () => (role === 'owner' || role === 'co_owner' ? commissionByRep(orders, members) : []),
    [orders, members, role]
  )

  // Team view (owner/co-owner only): every member, their orders, what
  // they sold, what has been paid, and commission owed for Sales reps.
  const team = useMemo(() => {
    if (role !== 'owner' && role !== 'co_owner') return []
    const commission = {}
    for (const r of repCommission) commission[r.member.id] = r
    return (members || []).map((m) => {
      const mine = m.authId ? orders.filter((o) => o.createdBy === m.authId && o.status !== 'cancelled') : []
      return {
        member: m,
        orderCount: mine.length,
        salesTotal: mine.reduce((sum, o) => sum + (o.totalCad || 0), 0),
        paidTotal: mine.reduce((sum, o) => sum + Number(o.amountPaidCad || 0), 0),
        commission: commission[m.id] || null
      }
    })
  }, [orders, members, role, repCommission])

  // Commission actually paid out (ledger). A payout tied to an order
  // settles that order's line; lump sums settle the rep's balance.
  const [payoutBusy, setPayoutBusy] = useState(null)
  const [payoutError, setPayoutError] = useState('')
  const paidByOrder = useMemo(() => {
    const map = {}
    for (const p of payouts) if (p.orderId) map[p.orderId] = (map[p.orderId] || 0) + p.amountCad
    return map
  }, [payouts])
  const paidByMember = useMemo(() => {
    const map = {}
    for (const p of payouts) map[p.memberAuthId] = (map[p.memberAuthId] || 0) + p.amountCad
    return map
  }, [payouts])
  const markPaid = async (memberAuthId, line) => {
    setPayoutBusy(line.orderId); setPayoutError('')
    try {
      await addCommissionPayout({ memberAuthId, orderId: line.orderId, amountCad: line.amount })
      await refreshPayouts()
    } catch (e) {
      setPayoutError(e.message || 'Could not record the payout. Try again.')
    } finally { setPayoutBusy(null) }
  }
  const undoPayout = async (payout) => {
    setPayoutBusy(payout.orderId || payout.id); setPayoutError('')
    try {
      await deleteCommissionPayout(payout.id)
      await refreshPayouts()
    } catch (e) {
      setPayoutError(e.message || 'Could not undo the payout. Try again.')
    } finally { setPayoutBusy(null) }
  }
  const payoutForOrder = (orderId) => payouts.find((p) => p.orderId === orderId) || null

  const [year, m] = month.split('-')
  const monthName = new Date(Number(year), Number(m) - 1, 1).toLocaleDateString('en-CA', {
    month: 'long',
    year: 'numeric'
  })

  return (
    <div>
      <div className="screen-head">
        <h1>Review</h1>
        <p>{role === 'sales' ? 'Your monthly totals' : 'Monthly totals'}, in Alberta time. Income counts on the day the payment was received.</p>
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
          <div className="k">Balance owing</div>
          <div className="v">{money(summary.outstanding)}</div>
          <div className="s">across {summary.activeCount} order{summary.activeCount === 1 ? '' : 's'}</div>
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

      {aging.length > 0 && (
        <>
          <h3 className="section-title">Awaiting payment — oldest first</h3>
          <div className="card">
            {aging.map((o) => (
              <div className="kv" key={o.id}>
                <span className="k">
                  {o.customerName} — since {shortDate(o.createdAt)}
                  <span style={{ color: o.ageDays >= 14 ? 'var(--bad)' : o.ageDays >= 7 ? 'var(--warn)' : undefined }}>
                    {' '}({o.ageDays} day{o.ageDays === 1 ? '' : 's'})
                  </span>
                </span>
                <span className="v">{money(o.balanceCad)}</span>
              </div>
            ))}
          </div>
        </>
      )}

      {myCommission && (
        <>
          <h3 className="section-title">Your commission</h3>
          <div className="stats">
            <div className="stat">
              <div className="k">Owed to you</div>
              <div className="v">{money(Math.max(0, myCommission.earned - (paidByMember[currentUserId] || 0)))}</div>
              <div className="s">earned, not paid out yet</div>
            </div>
            <div className="stat">
              <div className="k">Paid to you</div>
              <div className="v">{money(paidByMember[currentUserId] || 0)}</div>
              <div className="s">recorded payouts</div>
            </div>
            <div className="stat">
              <div className="k">Pending</div>
              <div className="v">{money(myCommission.pending)}</div>
              <div className="s">waiting on customer payment</div>
            </div>
          </div>
          <div className="card">
            <p style={{ marginTop: 0 }}>
              15% on a new customer's first order, 10% on repeats. Payable once the
              customer has paid in full.
              {myCommission.unpriced > 0 &&
                ` ${myCommission.unpriced} order${myCommission.unpriced === 1 ? '' : 's'} not priced yet — no estimate until Landon prices ${myCommission.unpriced === 1 ? 'it' : 'them'}.`}
            </p>
            {myCommission.lines.map((l) => (
              <div className="kv" key={l.orderId}>
                <span className="k">
                  {l.customerName} — {l.first ? 'first order' : 'repeat'} ({Math.round(l.rate * 100)}%)
                  {l.state === 'unpriced' ? ' · not priced yet' : l.state === 'pending' ? ' · pending'
                    : paidByOrder[l.orderId] ? ` · paid ${shortDate(payoutForOrder(l.orderId)?.paidAt)}` : ' · earned, unpaid'}
                </span>
                <span className="v">{l.amount === null ? '—' : money(l.amount)}</span>
              </div>
            ))}
            {myCommission.lines.length === 0 && <p style={{ margin: 0 }}>No orders yet.</p>}
          </div>
        </>
      )}

      {payoutError && <p className="error">{payoutError}</p>}
      {team.length > 0 && (
        <>
          <h3 className="section-title">Team — sales and commission owed</h3>
          <div className="card">
            <p style={{ marginTop: 0 }}>
              Commission: 15% first order per new customer, 10% repeats.
              Owed = earned and not paid out. Pending = priced but the customer
              has not paid in full yet.
            </p>
            {team.map(({ member: m, orderCount, salesTotal, paidTotal, commission }) => (
              <div key={m.id} style={{ borderTop: '1px solid var(--border)', padding: '10px 0' }}>
                <div className="row-top">
                  <span className="name" style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                    <span className="dot" style={{ background: memberColor(m) }} />
                    {m.name || m.email}
                  </span>
                  <span className="pill">{roleLabel(m.role)}</span>
                </div>
                <div className="row-sub">
                  {orderCount} order{orderCount === 1 ? '' : 's'} · {money(salesTotal)} in orders · {money(paidTotal)} paid
                </div>
                {commission && (
                  <>
                    <div className="row-sub">
                      Commission owed: <b style={{ color: '#fff' }}>{money(Math.max(0, commission.earned - (paidByMember[m.authId] || 0)))}</b>
                      {' '}· {money(paidByMember[m.authId] || 0)} paid out · {money(commission.pending)} pending
                      {commission.unpriced > 0 && ` · ${commission.unpriced} unpriced`}
                    </div>
                    {commission.lines.filter((l) => l.state === 'earned').map((l) => {
                      const payout = payoutForOrder(l.orderId)
                      return (
                        <div className="kv" key={l.orderId} style={{ alignItems: 'center' }}>
                          <span className="k">
                            {l.customerName} — {l.first ? 'first order' : 'repeat'} ({Math.round(l.rate * 100)}%)
                            {payout ? ` · paid ${shortDate(payout.paidAt)}` : ' · unpaid'}
                          </span>
                          <span className="v" style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}>
                            {money(l.amount)}
                            {role === 'owner' && !payout && (
                              <button className="btn small primary" disabled={payoutBusy === l.orderId}
                                onClick={() => markPaid(m.authId, l)}>
                                {payoutBusy === l.orderId ? 'Saving…' : 'Mark paid'}
                              </button>
                            )}
                            {role === 'owner' && payout && (
                              <button className="btn ghost small" disabled={payoutBusy === l.orderId}
                                onClick={() => undoPayout(payout)}>
                                Undo
                              </button>
                            )}
                          </span>
                        </div>
                      )
                    })}
                  </>
                )}
              </div>
            ))}
          </div>
        </>
      )}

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

      <h3 className="section-title">Backup and downloads</h3>
      <div className="card">
        <p style={{ marginTop: 0 }}>
          {role === 'sales'
            ? 'Download a copy of your own orders and commission payouts. Keep the file somewhere safe, like your Drive.'
            : 'Download a copy of what you can see in the app. Keep the backup file somewhere safe, like your Drive.'}
        </p>
        <div className="btnrow" style={{ flexWrap: 'wrap' }}>
          <button className="btn" onClick={() => downloadText(`rosse-orders-${edmontonDate(new Date().toISOString())}.csv`, ordersCsv(orders), 'text/csv')}>
            Orders spreadsheet ({orders.length})
          </button>
          {(role === 'owner' || role === 'co_owner') && (
            <button className="btn" onClick={() => downloadText(`rosse-contacts-${edmontonDate(new Date().toISOString())}.csv`, contactsCsv(contacts), 'text/csv')}>
              Contacts spreadsheet ({contacts.length})
            </button>
          )}
          <button className="btn primary" onClick={() => downloadText(
            `rosse-hq-backup-${edmontonDate(new Date().toISOString())}.json`,
            backupJson(role === 'sales' ? { orders, payouts } : { orders, contacts, stock, members, payouts }),
            'application/json'
          )}>
            {role === 'sales' ? 'Download my backup file' : 'Full backup file'}
          </button>
        </div>
      </div>
    </div>
  )
}
