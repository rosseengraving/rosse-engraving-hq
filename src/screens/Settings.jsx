import { roleLabel } from '../lib/format'
import { BUSINESS, APP_VERSION } from '../lib/config'

// Profile and settings in one place, grouped the way regular apps
// do it: account, app, help, sign out at the bottom.
export default function Settings({ member, user, role, installed, onOpen, onSignOut }) {
  const rows = [
    {
      id: 'people', label: role === 'owner' ? 'Team and invites' : 'Team',
      desc: role === 'owner'
        ? 'Who is on the team, invites, and access requests.'
        : 'Who is on the team and what each role can do.'
    },
    {
      id: 'help', label: 'Help',
      desc: 'Answers about orders, prices, contacts, and the app.'
    }
  ]
  if (!installed) {
    rows.push({
      id: 'install', label: 'Install the app',
      desc: 'Put HQ on your home screen so it opens like a regular app.'
    })
  }

  return (
    <div>
      <div className="screen-head">
        <h1>Settings</h1>
        <p>Your account and the app.</p>
      </div>

      <div className="card">
        <div className="row-top">
          <span className="name">{member?.name || user?.email || 'Signed in'}</span>
          <span className="pill">{role ? roleLabel(role) : 'Not on team'}</span>
        </div>
        {member?.email && <p className="row-sub">{member.email}</p>}
        <p className="row-sub" style={{ marginBottom: 0 }}>
          {role === 'sales'
            ? 'You see your own orders and follow-ups. Stock and prices are shared with the team.'
            : 'You see every order, contact, and stock item.'}
        </p>
      </div>

      <div className="more-list">
        {rows.map((item) => (
          <button key={item.id} type="button" className="more-row" onClick={() => onOpen(item.id)}>
            <span className="more-row-text">
              <span className="more-row-label">{item.label}</span>
              <span className="more-row-desc">{item.desc}</span>
            </span>
            <span className="more-row-arrow" aria-hidden="true">›</span>
          </button>
        ))}
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <div className="kv"><span className="k">App</span><span className="v">{BUSINESS.appName}</span></div>
        <div className="kv"><span className="k">Version</span><span className="v">{APP_VERSION}</span></div>
        <div className="kv"><span className="k">Updates</span><span className="v">Load on their own</span></div>
        <p className="row-sub" style={{ margin: '8px 0 0' }}>
          Install once. New versions load by themselves when you open the app,
          so there is nothing to reinstall.
        </p>
      </div>

      <button type="button" className="btn danger block" onClick={onSignOut}>
        Sign out
      </button>
    </div>
  )
}
