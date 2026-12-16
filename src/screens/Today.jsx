import { money } from '../lib/format'
import { todaySummary } from '../lib/today'
import { EmptyState } from '../components/ui'

// Home screen, the way Jobber and Square open: what needs doing
// today first, then the numbers, then quick actions. Everything is
// one tap from the list it came from, already filtered.
export default function Today({ orders, contacts, stock, member, role, onOpen, readOnly = false }) {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Edmonton' })
  const s = todaySummary({ orders, contacts, stock, today, role })
  const firstName = (member?.name || '').split(' ')[0]
  const dateLine = new Date().toLocaleDateString('en-CA', {
    timeZone: 'America/Edmonton', weekday: 'long', month: 'long', day: 'numeric'
  })

  const tiles = [
    { label: 'Open orders', value: s.openCount, target: 'pipeline', preset: 'open' },
    { label: 'In production', value: s.inProductionCount, target: 'pipeline', preset: 'status:in_production' },
    { label: 'Due in 3 days', value: s.dueSoonCount, target: 'pipeline', preset: 'due-3' },
    { label: 'Balance owing', value: money(s.balanceOwing), target: 'pipeline', preset: 'owing' }
  ]

  return (
    <div>
      <div className="screen-head">
        <h1>{firstName ? `Today, ${firstName}` : 'Today'}</h1>
        <p>{dateLine}</p>
      </div>

      <h2 className="today-h">Needs attention</h2>
      {s.attention.length === 0 ? (
        <EmptyState
          title="All caught up"
          text={role === 'sales'
            ? 'No overdue orders and no follow-ups due. Check your contacts for the next call.'
            : 'No overdue orders, no follow-ups due, nothing unpriced. A good time to work the contacts list.'}
          actionLabel="Open contacts"
          onAction={() => onOpen('contacts')}
        />
      ) : (
        <div className="attention-list">
          {s.attention.map((a) => (
            <button
              key={a.id}
              type="button"
              className={`attention-row tone-${a.tone}`}
              onClick={() => onOpen(a.target, a.preset)}
            >
              <span className="attention-count">{a.count}</span>
              <span className="attention-text">
                <span className="attention-label">{a.label}</span>
                {a.detail && <span className="attention-detail">{a.detail}</span>}
              </span>
              <span className="more-row-arrow" aria-hidden="true">›</span>
            </button>
          ))}
        </div>
      )}

      <h2 className="today-h">At a glance</h2>
      <div className="tile-grid">
        {tiles.map((t) => (
          <button key={t.label} type="button" className="tile" onClick={() => onOpen(t.target, t.preset)}>
            <span className="tile-value">{t.value}</span>
            <span className="tile-label">{t.label}</span>
          </button>
        ))}
      </div>

      <h2 className="today-h">Quick actions</h2>
      <div className="quick-grid">
        {!readOnly && (
          <button type="button" className="btn primary" onClick={() => onOpen('pipeline', 'add')}>+ Add order</button>
        )}
        <button type="button" className="btn" onClick={() => onOpen('prices')}>Quote a job</button>
        <button type="button" className="btn" onClick={() => onOpen('contacts', 'calllist')}>Call list</button>
        <button type="button" className="btn" onClick={() => onOpen('stock')}>Check stock</button>
      </div>
    </div>
  )
}
