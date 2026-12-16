// Everything that is not a daily destination lives here, so the
// bottom bar stays at five clear buttons: Today, Orders, Contacts,
// Prices, More (Sales: Today, Orders, Contacts, More). Nothing is removed — these screens are one tap in.
export default function More({ role, installed, onOpen }) {
  const canManage = role === 'owner' || role === 'co_owner'
  const items = [
    {
      id: 'stock',
      label: 'Stock',
      desc: 'How many blanks are on hand and how many are free.'
    }
  ]
  if (role === 'sales') {
    items.push({
      id: 'prices',
      label: 'Prices',
      desc: 'Price list and the quote calculator.'
    })
  }
  items.push(
    {
      id: 'check',
      label: 'Can we do it?',
      desc: 'Check stock and the engraving queue before saying yes to a customer.'
    },
    {
      id: 'review',
      label: 'Review',
      desc: canManage
        ? 'Sales, commission owed, team totals, and backup/export.'
        : 'Your sales, commission owed to you, and backup/export.'
    },
    {
      id: 'people',
      label: 'People',
      desc: canManage
        ? 'Team list, invites, and access requests.'
        : 'Who is on the team and what each role can do.'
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
