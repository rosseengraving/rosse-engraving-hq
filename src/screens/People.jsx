import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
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
        <p>
          {role === 'sales'
            ? 'Your sign-in details.'
            : 'Everyone who can sign in to this app, and what they can do.'}
        </p>
      </div>

      <div className="card">
        <h3>What Sales can do</h3>
        <p style={{ margin: '8px 0 0' }}>
          Sales can add orders, view their own orders and stock, record payments, add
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

      <PasskeySecurity />
    </div>
  )
}

// Your own Face ID / fingerprint sign-in. Visible to every signed-in user,
// for their own passkeys only — it never shows anyone else's.
function PasskeySecurity() {
  const [passkeys, setPasskeys] = useState(null) // null = not loaded yet
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [renamingId, setRenamingId] = useState(null)
  const [renameValue, setRenameValue] = useState('')
  const [confirmDeleteId, setConfirmDeleteId] = useState(null)
  const [supported] = useState(
    () => typeof window !== 'undefined' && !!window.PublicKeyCredential,
  )

  const friendlyPasskeyError = (err) => {
    const message = err?.message || ''
    if (/browser does not support webauthn/i.test(message))
      return "This browser can't do Face ID / fingerprint sign-in."
    if (/passkey/i.test(message) && /not enabled|disabled|not found|not supported|unsupported/i.test(message))
      return "Face ID / fingerprint sign-in isn't switched on yet."
    return "That didn't work. Try again, or use your username and password."
  }

  const loadPasskeys = async () => {
    try {
      const { data, error: listError } = await supabase.auth.passkey.list()
      if (listError) {
        setError(friendlyPasskeyError(listError))
        setPasskeys([])
      } else {
        setPasskeys(Array.isArray(data) ? data : [])
      }
    } catch (e) {
      setError(friendlyPasskeyError(e))
      setPasskeys([])
    }
  }

  useEffect(() => { loadPasskeys() }, [])

  const register = async () => {
    setError('')
    setNotice('')
    setBusy(true)
    try {
      const { error: regError } = await supabase.auth.registerPasskey()
      if (regError) setError(friendlyPasskeyError(regError))
      else {
        setNotice('Face ID / fingerprint sign-in is set up on this device. You can use it on the sign-in screen next time.')
        await loadPasskeys()
      }
    } catch (e) {
      setError(friendlyPasskeyError(e))
    } finally {
      setBusy(false)
    }
  }

  const saveRename = async (passkeyId) => {
    const name = renameValue.trim()
    if (!name) return
    setError('')
    setNotice('')
    setBusy(true)
    try {
      const { error: updateError } = await supabase.auth.passkey.update({ passkeyId, friendlyName: name })
      if (updateError) setError(friendlyPasskeyError(updateError))
      else {
        setRenamingId(null)
        await loadPasskeys()
      }
    } catch (e) {
      setError(friendlyPasskeyError(e))
    } finally {
      setBusy(false)
    }
  }

  const remove = async (passkeyId) => {
    setError('')
    setNotice('')
    setBusy(true)
    try {
      const { error: deleteError } = await supabase.auth.passkey.delete({ passkeyId })
      if (deleteError) setError(friendlyPasskeyError(deleteError))
      else {
        setConfirmDeleteId(null)
        await loadPasskeys()
      }
    } catch (e) {
      setError(friendlyPasskeyError(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="card mt">
      <h3>Security — Face ID / fingerprint sign-in</h3>
      <p style={{ margin: '8px 0 0' }}>
        Set up Face ID or your fingerprint so you can sign in without typing
        your password. It only works on the device you set it up on — your
        password still works everywhere.
      </p>

      {!supported && (
        <Notice>
          This browser can&apos;t do Face ID / fingerprint sign-in. Use your
          username and password, or open the app in a browser that supports it.
        </Notice>
      )}
      {error && <p className="error">{error}</p>}
      {notice && <p style={{ color: 'var(--accent)', fontSize: 14, margin: '8px 0' }}>{notice}</p>}

      {passkeys === null ? (
        <p className="empty">Loading…</p>
      ) : passkeys.length === 0 ? (
        <p className="empty">No Face ID / fingerprint sign-in set up yet.</p>
      ) : (
        passkeys.map((p) => (
          <div key={p.id} style={{ borderTop: '1px solid var(--border)', paddingTop: 12, marginTop: 12 }}>
            {renamingId === p.id ? (
              <div>
                <input
                  className="input"
                  type="text"
                  value={renameValue}
                  onChange={(e) => setRenameValue(e.target.value)}
                  placeholder="Name this sign-in, e.g. Landon's iPhone"
                />
                <div className="btnrow" style={{ marginTop: 10 }}>
                  <button className="btn ghost small" disabled={busy} onClick={() => setRenamingId(null)}>Cancel</button>
                  <button className="btn primary small" disabled={busy || !renameValue.trim()} onClick={() => saveRename(p.id)}>
                    {busy ? 'Saving…' : 'Save name'}
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="row-top">
                  <span className="name">{p.friendly_name || `Passkey ${p.id.slice(0, 6)}`}</span>
                  <button
                    className="btn ghost small"
                    disabled={busy}
                    onClick={() => { setRenamingId(p.id); setRenameValue(p.friendly_name || '') }}
                  >
                    Rename
                  </button>
                </div>
                {p.created_at && (
                  <div className="row-sub">
                    Added {new Date(p.created_at).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}
                  </div>
                )}
                <div style={{ marginTop: 10 }}>
                  {confirmDeleteId === p.id ? (
                    <div className="btnrow">
                      <button className="btn ghost small" onClick={() => setConfirmDeleteId(null)}>Keep</button>
                      <button className="btn danger small" disabled={busy} onClick={() => remove(p.id)}>
                        Yes, remove
                      </button>
                    </div>
                  ) : (
                    <button className="btn danger small" disabled={busy} onClick={() => setConfirmDeleteId(p.id)}>
                      Remove
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        ))
      )}

      {supported && (
        <div style={{ marginTop: 16 }}>
          <button className="btn primary block" disabled={busy} onClick={register}>
            {busy ? 'Waiting for Face ID / fingerprint…' : 'Set up Face ID / fingerprint sign-in'}
          </button>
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
        They sign in with a username and password Landon gives them. The email
        here is just so you have their contact details on the team list.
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
