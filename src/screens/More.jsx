// Everything that is not a daily destination lives here, so the
// bottom bar stays at five clear buttons: Today, Orders, Contacts,
// Prices, More (Sales: Today, Orders, Contacts, More). Nothing is removed — these screens are one tap in.
export default function More({ role, installed, onOpen, canPreview = false, salesMembers = [], onPreview }) {
  const canManage = role === 'owner' || role === 'co_owner'
  const items = [
    {
      id: 'stock',
      label: 'Stock',
      desc: 'How many blanks are on hand and how many are free.'
    }
  ]
  if (role === 'owner') items.push({id:'money',label:'Money',desc:'Bookkeeping, income, expenses, and email drafts to approve. Owner only.'})
  if (role === 'sales') {
    items.push({
      id: 'prices',
      label: 'Prices',
      desc: 'Price list and the quote calculator.'
    })
  }
  items.push(
    {
      id: 'review',
      label: 'Review',
      desc: canManage
        ? 'Sales, commission owed, team totals, and backup.'
        : 'Your sales, commission owed to you, and backup.'
    },
    {
      id: 'people',
      label: 'People',
      desc: canManage
        ? 'Team list, invites, and access requests.'
        : 'Your sign-in details and what Sales can do.'
    },
    {
      id: 'help',
      label: 'Help',
      desc: 'Answers about orders, prices, contacts, and the app.'
    },
    {
      id: 'settings',
      label: 'Settings',
      desc: 'Your account, app version, and sign out.'
    }
  )
  if (!installed) {
    items.push({
      id: 'install',
      label: 'Install the app',
      desc: 'Put HQ on your home screen so it opens like a regular app.'
    })
  }
  return (
    <div>
      <div className="screen-head">
        <h1>More</h1>
        <p>The rest of the app, in one place.</p>
      </div>
      <div className="more-list">
        {canPreview && (
          <button type="button" className="more-row" onClick={() => onPreview && onPreview({ role: 'co_owner' })}>
            <span className="more-row-text">
              <span className="more-row-label">View as Co-owner</span>
              <span className="more-row-desc">See the app as a co-owner sees it. Changes don't save.</span>
            </span>
            <span className="more-row-arrow" aria-hidden="true">›</span>
          </button>
        )}
        {canPreview && salesMembers.map((m) => (
          <button key={`preview-${m.id}`} type="button" className="more-row" onClick={() => onPreview && onPreview({ role: 'sales', memberId: m.id })}>
            <span className="more-row-text">
              <span className="more-row-label">View as Sales</span>
              <span className="more-row-desc">See the app exactly as {m.name || m.email} sees it. Changes don't save.</span>
            </span>
            <span className="more-row-arrow" aria-hidden="true">›</span>
          </button>
        ))}
        {items.map((item) => (
          <button key={item.id} type="button" className="more-row" onClick={() => onOpen(item.id)}>
            <span className="more-row-text">
              <span className="more-row-label">{item.label}</span>
              <span className="more-row-desc">{item.desc}</span>
            </span>
            <span className="more-row-arrow" aria-hidden="true">›</span>
          </button>
        ))}
      </div>
    </div>
  )
}
