import { useState } from 'react'
import { canManagePeople, ROLES, roleLabel } from '../lib/format'
import { addMember, removeMember } from '../lib/data'
import { Field, Notice } from '../components/ui'

export default function People({ members, role, refresh, currentEmail }) {
  const owner = canManagePeople(role)
  const [showForm, setShowForm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [confirmId, setConfirmId] = useState(null)

  const run = async (fn) => {
    setBusy(true)
    setError('')
    try {
      await fn()
      await refresh()
    } catch (e) {
      setError(e.message || 'Could not save. Try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <div className="screen-head">
        <h1>People</h1>
        <p>Everyone who can sign in to this app, and what they can do.</p>
      </div>

      <div className="card">
        <h3>What Sales can do</h3>
        <p style={{ margin: '8px 0 0' }}>
          Sales can add orders, view orders and stock, record payments, add
          production steps, and change an order&apos;s status and notes.
          Sales <b style={{ color: '#fff' }}>cannot</b> delete orders, change prices,
          or tick off production steps.
        </p>
        <p style={{ margin: '8px 0 0' }}>
          Co-owners can do everything the owner can except manage people.
          The owner manages this list.
        </p>
      </div>

      {!owner && (
        <Notice>
          Only the owner can add or remove people. You are signed in as {roleLabel(role)}.
        </Notice>
      )}
      {error && <p className="error">{error}</p>}

      {members.length === 0 ? (
        <p className="empty">No team members listed yet.</p>
      ) : (
        members.map((m) => (
          <div className="card" key={m.id}>
            <div className="row-top">
              <span className="name">{m.name || m.email}</span>
              <span className="pill">{roleLabel(m.role)}</span>
            </div>
            <div className="row-sub">{m.email}</div>
            {m.email.toLowerCase() === (currentEmail || '').toLowerCase() && (
              <div className="row-sub" style={{ color: 'var(--accent)' }}>This is you</div>
            )}
            {owner && m.email.toLowerCase() !== (currentEmail || '').toLowerCase() && (
              <div style={{ marginTop: 12 }}>
                {confirmId === m.id ? (
                  <div className="btnrow">
                    <button className="btn ghost" onClick={() => setConfirmId(null)}>Keep</button>
                    <button
                      className="btn danger"
                      disabled={busy}
                      onClick={() => run(async () => { await removeMember(m.id); setConfirmId(null) })}
                    >
                      Yes, remove
                    </button>
                  </div>
                ) : (
                  <button className="btn danger small" onClick={() => setConfirmId(m.id)}>
                    Remove
                  </button>
                )}
              </div>
            )}
          </div>
        ))
      )}

      {owner && (
        <div className="mt">
          <button className="btn primary block" onClick={() => setShowForm((v) => !v)}>
            {showForm ? 'Close add-person form' : '+ Add person'}
          </button>
          {showForm && (
            <AddPersonForm
              busy={busy}
              onCancel={() => setShowForm(false)}
              onSubmit={(values) =>
                run(async () => {
                  await addMember(values)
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

function AddPersonForm({ onSubmit, onCancel, busy }) {
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [role, setRole] = useState('sales')

  return (
    <form
      className="card mt"
      onSubmit={(e) => { e.preventDefault(); onSubmit({ email, name, role }) }}
    >
      <h2>Add person</h2>
      <p className="mt" style={{ fontSize: 14 }}>
        They sign in with this email. If they have no password yet, they can use
        the “email me a sign-in link” option on the sign-in screen.
      </p>
      <Field label="Email">
        <input className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
      </Field>
      <Field label="Name">
        <input className="input" required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Charlene Rosse" />
      </Field>
      <Field label="Role">
        <select className="input" value={role} onChange={(e) => setRole(e.target.value)}>
          {ROLES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
        </select>
        {role === 'sales' && (
          <div className="hint">Sales: can add orders, record payments and add steps; cannot delete orders, change prices, or tick off steps.</div>
        )}
        {role === 'co_owner' && (
          <div className="hint">Co-owner: everything the owner can do, except managing people.</div>
        )}
        {role === 'owner' && (
          <div className="hint">Owner: full access, including managing people. There should only be one owner.</div>
        )}
      </Field>
      <div className="btnrow">
        <button type="button" className="btn ghost" onClick={onCancel}>Cancel</button>
        <button type="submit" className="btn primary" disabled={busy}>{busy ? 'Saving…' : 'Add person'}</button>
      </div>
    </form>
  )
}
