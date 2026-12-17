import { money, shortDate } from '../lib/format'
import { assignedContacts, teamContactSummary, todaySummary } from '../lib/today'
import { EmptyState } from '../components/ui'

const STATUS_LABELS = {
  not_contacted: 'Not contacted',
  contacted: 'Contacted',
  emailed: 'Emailed',
  called: 'Called',
  replied: 'Replied',
  quoted: 'Quoted',
  customer: 'Customer',
  do_not_call: 'Do not call'
}

const telHref = (phone) => `tel:${phone.replace(/[^+\d]/g, '')}`
const smsHref = (phone) => `sms:${phone.replace(/[^+\d]/g, '')}`

// Home screen, the way Jobber and Square open: what needs doing
// today first, then the numbers, then quick actions. Everything is
// one tap from the list it came from, already filtered.
export default function Today({ orders, contacts, stock, member, members = [], role, onOpen, readOnly = false }) {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Edmonton' })
  const s = todaySummary({ orders, contacts, stock, today, role })
  const firstName = (member?.name || '').split(' ')[0]
  const dateLine = new Date().toLocaleDateString('en-CA', {
    timeZone: 'America/Edmonton', weekday: 'long', month: 'long', day: 'numeric'
  })

  // My contacts (Landon, Dec 16): Sales sees their assigned
  // customers right on Today, so Wade knows who is his without
  // digging into Contacts. Owner/co-owner with contacts assigned
  // to them see the same list; with none, they see the team split.
  const mine = assignedContacts(contacts, member?.authId, today)
  const team = mine.length === 0 && role !== 'sales'
    ? teamContactSummary(contacts, members)
    : null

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
            ? 'No overdue orders and no follow-ups due. Your contacts are below.'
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

      {mine.length > 0 ? (
        <>
          <h2 className="today-h">My contacts ({mine.length})</h2>
          <div className="my-contacts">
            {mine.slice(0, 10).map((x) => (
              <div key={x.id} className="my-contact-row">
                <button
                  type="button"
                  className="my-contact-main"
                  onClick={() => onOpen('contacts', `contact:${x.id}`)}
                >
                  <span className="my-contact-name">{x.business}</span>
                  <span className="my-contact-detail">
                    {[x.town, x.person].filter(Boolean).join(' · ')}
                    {[x.town, x.person].filter(Boolean).length ? ' · ' : ''}
                    {x.contactedBy
                      ? `Contacted${x.contactedName ? ` by ${x.contactedName}` : ''}${x.contactedAt ? ` · ${shortDate(x.contactedAt)}` : ''}`
                      : STATUS_LABELS[x.status] || x.status}
                  </span>
                </button>
                {x.phone && x.status !== 'do_not_call' && (
                  <span className="my-contact-actions">
                    <a className="btn small" href={telHref(x.phone)}>Call</a>
                    <a className="btn small" href={smsHref(x.phone)}>Text</a>
                  </span>
                )}
              </div>
            ))}
          </div>
          {mine.length > 10 && (
            <button type="button" className="btn block" onClick={() => onOpen('contacts', 'mine')}>
              View all {mine.length} contacts
            </button>
          )}
        </>
      ) : role === 'sales' ? (
        <>
          <h2 className="today-h">My contacts</h2>
          <EmptyState
            title="No contacts assigned yet"
            text="Customers assigned to you will show up here. You can also take an unassigned customer from Contacts."
            actionLabel="Open contacts"
            onAction={() => onOpen('contacts', 'unassigned')}
          />
        </>
      ) : team && (team.rows.length > 0 || team.unassigned > 0) ? (
        <>
          <h2 className="today-h">Team contacts</h2>
          <div className="attention-list">
            {team.rows.map((r) => (
              <button
                key={r.authId}
                type="button"
                className="attention-row tone-plain"
                onClick={() => onOpen('contacts', `scope:${r.authId}`)}
              >
                <span className="attention-count">{r.count}</span>
                <span className="attention-text">
                  <span className="attention-label">{r.name}</span>
                  <span className="attention-detail">
                    {r.toContact} still to contact
                  </span>
                </span>
                <span className="more-row-arrow" aria-hidden="true">›</span>
              </button>
            ))}
            {team.unassigned > 0 && (
              <button
                type="button"
                className="attention-row tone-plain"
                onClick={() => onOpen('contacts', 'unassigned')}
              >
                <span className="attention-count">{team.unassigned}</span>
                <span className="attention-text">
                  <span className="attention-label">Unassigned</span>
                  <span className="attention-detail">Not given to anyone yet</span>
                </span>
                <span className="more-row-arrow" aria-hidden="true">›</span>
              </button>
            )}
          </div>
        </>
      ) : null}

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
