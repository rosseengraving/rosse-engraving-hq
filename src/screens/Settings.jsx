import { roleLabel } from '../lib/format'
import { BUSINESS, APP_VERSION } from '../lib/config'

// Profile and settings in one place, grouped the way regular apps
// do it: account, app, help, sign out at the bottom.
export default function Settings({ member, user, role, installed, onOpen, onSignOut, canPreview = false, salesMembers = [], onPreview, previewing = false, previewRole = null, onExitPreview }) {
  const rows = [
    {
      id: 'people', label: role === 'owner' ? 'Team and invites' : role === 'sales' ? 'Your details' : 'Team',
      desc: role === 'owner'
        ? 'Who is on the team, invites, and access requests.'
        : role === 'sales'
          ? 'Your sign-in details and what Sales can do.'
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

      {canPreview && (
        <>
          <h3 className="section-title">View as</h3>
          <div className="more-list">
            <button type="button" className="more-row" disabled={!previewing}
              onClick={() => previewing && onExitPreview && onExitPreview()}>
              <span className="more-row-text">
                <span className="more-row-label">Owner{!previewing ? ' (current)' : ''}</span>
                <span className="more-row-desc">Your full view. Everything, including managing people.</span>
              </span>
              <span className="more-row-arrow" aria-hidden="true">›</span>
            </button>
            <button type="button" className="more-row" disabled={previewRole === 'co_owner'}
              onClick={() => onPreview && onPreview({ role: 'co_owner' })}>
              <span className="more-row-text">
                <span className="more-row-label">Co-owner{previewRole === 'co_owner' ? ' (current)' : ''}</span>
                <span className="more-row-desc">
                  Everything except managing people and marking commission paid.
                  Fully usable preview; changes don't save.
                </span>
              </span>
              <span className="more-row-arrow" aria-hidden="true">›</span>
            </button>
            {salesMembers.map((m) => (
              <button key={m.id} type="button" className="more-row"
                disabled={previewRole === 'sales' && member?.id === m.id}
                onClick={() => onPreview && onPreview({ role: 'sales', memberId: m.id })}>
                <span className="more-row-text">
                  <span className="more-row-label">
                    Sales — {m.name || m.email}
                    {previewRole === 'sales' && member?.id === m.id ? ' (current)' : ''}
                  </span>
                  <span className="more-row-desc">
                    Their orders, contacts, and menus, exactly as they see them.
                    Fully usable preview; changes don't save.
                  </span>
                </span>
                <span className="more-row-arrow" aria-hidden="true">›</span>
              </button>
            ))}
            {salesMembers.length === 0 && (
              <p className="row-sub">No Sales members yet. Invite one under People, then preview their view here.</p>
            )}
          </div>
        </>
      )}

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

      {previewing ? (
        <button type="button" className="btn primary block" onClick={onExitPreview}>
          Exit preview
        </button>
      ) : (
        <button type="button" className="btn danger block" onClick={onSignOut}>
          Sign out
        </button>
      )}
    </div>
  )
}
