import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { canManagePeople, ROLES, roleLabel } from '../lib/format'
import { approveAccessRequest, assignContacts, cancelInvite, declineAccessRequest, getSetupLink, invitePerson, listAccessRequests, removeMember, setMemberColor } from '../lib/data'
import { pickAssignTen } from '../lib/today'
import { MEMBER_COLORS, memberColor } from '../lib/colors'
import { Field, Notice } from '../components/ui'
import { shortDate } from '../lib/format'

// "Dec 14, 2026, 9:59 PM" in Landon's timezone, for invite timestamps.
const dateTime = (iso) => {
  if (!iso) return ''
  return new Date(iso).toLocaleString('en-CA', {
    timeZone: 'America/Edmonton',
    month: 'short', day: 'numeric', year: 'numeric',
    hour: 'numeric', minute: '2-digit',
  })
}

export default function People({ members, contacts = [], role, refresh, currentEmail, currentUserId, highlightRequestId, previewing = false }) {
  const owner = canManagePeople(role)
  const [showForm, setShowForm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [confirmId, setConfirmId] = useState(null)
  const [requests, setRequests] = useState([])
  const [requestsError, setRequestsError] = useState('')
  const [notice, setNotice] = useState('')
  const [setupLink, setSetupLink] = useState(null) // { email, link }
  const [assignConfirmId, setAssignConfirmId] = useState(null)
  const [lastAssign, setLastAssign] = useState(null) // { ids, name } for Undo

  // Pending access requests — owner and co-owner only. Sales cannot
  // read this table at all (RLS), so it is only loaded for those roles.
  const loadRequests = async () => {
    if (role !== 'owner' && role !== 'co_owner') {
      setRequests([])
      return
    }
    try {
      setRequests(await listAccessRequests())
      setRequestsError('')
    } catch (e) {
      setRequests([])
      setRequestsError(e.message || 'Could not load access requests.')
    }
  }

  useEffect(() => { loadRequests() }, [role])
  // When Landon opens the app from the email link, the request id in
  // the link is highlighted — reload the list so it is there to see.
  useEffect(() => { if (highlightRequestId) loadRequests() }, [highlightRequestId])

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

      {(role === 'owner' || role === 'co_owner') && (
        <AccessRequests
          requests={requests}
          owner={owner}
          highlightId={highlightRequestId}
          onChanged={async () => { await loadRequests(); await refresh() }}
          onSetupLink={(email, link) => { setNotice(''); setSetupLink({ email, link }) }}
        />
      )}
      {requestsError && <p className="error">{requestsError}</p>}
      {notice && <p style={{ color: 'var(--accent)', fontSize: 14, margin: '8px 0' }}>{notice}</p>}
      {lastAssign && (
        <p style={{ margin: '8px 0' }}>
          <button
            className="btn small ghost"
            disabled={busy}
            onClick={() => run(async () => {
              await assignContacts(lastAssign.ids, null)
              setNotice(`Undone. Those contacts are unassigned again.`)
              setLastAssign(null)
            })}
          >
            Undo assign to {lastAssign.name}
          </button>
        </p>
      )}
      {setupLink && (
        <SetupLinkBox
          email={setupLink.email}
          link={setupLink.link}
          onClose={() => setSetupLink(null)}
        />
      )}

      {role === 'co_owner' && (
        <Notice>
          Only the owner can add or remove people. You are signed in as {roleLabel(role)}.
        </Notice>
      )}
      {error && <p className="error">{error}</p>}

      {members.length === 0 ? (
        <p className="empty">No team members listed yet.</p>
      ) : (
        (role === 'sales' ? members.filter((m) => m.authId && m.authId === currentUserId) : members).map((m) => (
          <div className="card" key={m.id}>
            <div className="row-top">
              <span className="name" style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                <span className="dot" style={{ background: memberColor(m) }} />
                {m.name || m.email}
              </span>
              <span className="pill">{roleLabel(m.role)}</span>
            </div>
            <div className="row-sub">{m.email}</div>
            {m.authId && m.authId === currentUserId && (
              <div className="row-sub" style={{ color: 'var(--accent)' }}>This is you</div>
            )}
            {owner && (
              <div style={{ marginTop: 12 }}>
                <div className="row-sub">Colour on their orders</div>
                <div className="swatches">
                  {MEMBER_COLORS.map((c) => (
                    <button
                      key={c.value}
                      type="button"
                      className={`swatch${memberColor(m) === c.value ? ' on' : ''}`}
                      style={{ background: c.value }}
                      disabled={busy}
                      aria-label={`Set ${m.name || m.email} colour to ${c.name}`}
                      title={c.name}
                      onClick={() => run(() => setMemberColor(m.id, c.value))}
                    />
                  ))}
                </div>
              </div>
            )}
            {(role === 'owner' || role === 'co_owner') && m.role === 'sales' && m.authId && (
              <div style={{ marginTop: 12 }}>
                {assignConfirmId === m.id ? (
                  <div className="btnrow">
                    <button className="btn ghost" onClick={() => setAssignConfirmId(null)}>Cancel</button>
                    <button
                      className="btn primary"
                      disabled={busy}
                      onClick={() => run(async () => {
                        const picks = pickAssignTen(contacts)
                        if (picks.length === 0) {
                          setNotice('No unassigned green contacts left to assign.')
                        } else {
                          await assignContacts(picks.map((x) => x.id), m.authId)
                          setLastAssign({ ids: picks.map((x) => x.id), name: m.name || m.email })
                          setNotice(`Assigned ${picks.length} contact${picks.length === 1 ? '' : 's'} to ${m.name || m.email}. They show under My contacts on their Today page.`)
                        }
                        setAssignConfirmId(null)
                      })}
                    >
                      Yes, assign {Math.min(10, pickAssignTen(contacts).length)}
                    </button>
                  </div>
                ) : (
                  <button className="btn small" disabled={busy} onClick={() => setAssignConfirmId(m.id)}>
                    Assign 10 contacts
                  </button>
                )}
                {assignConfirmId === m.id && (
                  <div className="row-sub" style={{ marginTop: 6 }}>
                    Gives {m.name || m.email} the next {Math.min(10, pickAssignTen(contacts).length)} unassigned
                    green contacts. You can move them later in Contacts.
                  </div>
                )}
              </div>
            )}
            {owner && !(m.authId && m.authId === currentUserId) && (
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
            {showForm ? 'Close invite form' : '+ Invite person'}
          </button>
          {showForm && (
            <AddPersonForm
              busy={busy}
              onCancel={() => setShowForm(false)}
              onSubmit={(values) =>
                run(async () => {
                  setNotice('')
                  setSetupLink(null)
                  const result = await invitePerson(values)
                  setShowForm(false)
                  if (result.setupLink) {
                    setSetupLink({ email: result.email, link: result.setupLink })
                  } else {
                    setNotice(`Invite sent to ${result.email}. They get an email to set up their own username and password. It shows under "Invites sent" above until they finish setup.`)
                  }
                  await loadRequests()
                })
              }
            />
          )}
        </div>
      )}

      {!previewing && <PasskeySecurity />}
    </div>
  )
}

// Shown when the invite email could not be sent (no email sender set up
// yet): the owner copies this setup link and sends it to the person
// himself. The link is single-use and expires in about a day; a fresh
// one can be made any time from "Invites sent".
function SetupLinkBox({ email, link, onClose }) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }
  return (
    <div className="card mt">
      <h3>Invite ready for {email}</h3>
      <p style={{ margin: '8px 0 0', fontSize: 14 }}>
        The invite email could not be sent, so send them
        this setup link yourself — text or email works. They open it, pick
        a username and password, and they are on the team. The link works
        once and expires in about a day. If it expires, tap
        &quot;Get setup link&quot; under Invites sent for a fresh one.
      </p>
      <input
        className="input"
        style={{ marginTop: 12 }}
        type="text"
        readOnly
        value={link}
        onFocus={(e) => e.target.select()}
        aria-label="Setup link"
      />
      <div className="btnrow" style={{ marginTop: 10 }}>
        <button type="button" className="btn ghost small" onClick={onClose}>Done</button>
        <button type="button" className="btn primary small" onClick={copy}>
          {copied ? 'Copied' : 'Copy setup link'}
        </button>
      </div>
    </div>
  )
}

// People who asked to join the team and are waiting on the owner.
// Only the owner can approve or decline. Approving sends the person
// an invite email to set up their own username and password — the
// owner never sees or sets their password. Declining sends no email;
// the person simply never gets a setup link.
function AccessRequests({ requests, owner, highlightId, onChanged, onSetupLink }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [approveId, setApproveId] = useState(null)
  const [approveRole, setApproveRole] = useState('sales')
  const [declineId, setDeclineId] = useState(null)
  const [cancelId, setCancelId] = useState(null)

  const pending = requests.filter((r) => r.status === 'pending')
  const sent = requests.filter((r) => r.status === 'approved')
  const decided = requests.filter((r) => r.status === 'completed' || r.status === 'declined')

  const approve = async (req) => {
    setError('')
    setNotice('')
    setBusy(true)
    try {
      const result = await approveAccessRequest(req.id, approveRole)
      setApproveId(null)
      if (result?.setupLink && onSetupLink) {
        onSetupLink(req.email, result.setupLink)
      } else {
        setNotice(`Invite sent to ${req.email}. They get an email to set up their own username and password.`)
      }
      await onChanged()
    } catch (e) {
      setError(e.message || 'Could not send the invite. Try again.')
    } finally {
      setBusy(false)
    }
  }

  const freshLink = async (req) => {
    setError('')
    setNotice('')
    setBusy(true)
    try {
      const link = await getSetupLink(req.id)
      if (onSetupLink) onSetupLink(req.email, link)
      await onChanged()
    } catch (e) {
      setError(e.message || 'Could not create a setup link. Try again.')
    } finally {
      setBusy(false)
    }
  }

  const cancel = async (req) => {
    setError('')
    setNotice('')
    setBusy(true)
    try {
      await cancelInvite(req.id)
      setCancelId(null)
      setNotice(`Invite to ${req.email} cancelled. Their setup link no longer works.`)
      await onChanged()
    } catch (e) {
      setError(e.message || 'Could not cancel the invite. Try again.')
    } finally {
      setBusy(false)
    }
  }

  const decline = async (req) => {
    setError('')
    setNotice('')
    setBusy(true)
    try {
      await declineAccessRequest(req.id)
      setDeclineId(null)
      await onChanged()
    } catch (e) {
      setError(e.message || 'Could not decline the request. Try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="card mt">
      <h3>Access requests</h3>
      {error && <p className="error">{error}</p>}
      {notice && <p style={{ color: 'var(--accent)', fontSize: 14, margin: '8px 0' }}>{notice}</p>}

      {pending.length === 0 && sent.length === 0 && decided.length === 0 && (
        <p className="empty">No one has asked for access, and no invites have been sent.</p>
      )}

      {pending.length === 0 && (sent.length > 0 || decided.length > 0) && (
        <p className="empty">No requests waiting.</p>
      )}

      {pending.map((req) => {
        const highlighted = highlightId && req.id === highlightId
        return (
          <div
            key={req.id}
            style={{
              borderTop: '1px solid var(--border)',
              paddingTop: 12,
              marginTop: 12,
              ...(highlighted ? { background: 'var(--surface-muted)', borderRadius: 8, padding: 12 } : {}),
            }}
          >
            <div className="row-top">
              <span className="name">{req.name}</span>
              <span className="pill">Pending</span>
            </div>
            <div className="row-sub">{req.email}</div>
            <div className="row-sub">
              Asked for {roleLabel(req.requestedRole)} · {shortDate(req.requestedAt)}
            </div>
            {owner && approveId === req.id ? (
              <div style={{ marginTop: 12 }}>
                <Field label="Role to give them">
                  <select className="input" value={approveRole} onChange={(e) => setApproveRole(e.target.value)}>
                    {ROLES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
                  </select>
                </Field>
                <div className="btnrow">
                  <button className="btn ghost small" disabled={busy} onClick={() => setApproveId(null)}>Cancel</button>
                  <button className="btn primary small" disabled={busy} onClick={() => approve(req)}>
                    {busy ? 'Sending invite…' : 'Approve and send invite'}
                  </button>
                </div>
              </div>
            ) : owner && declineId === req.id ? (
              <div className="btnrow" style={{ marginTop: 12 }}>
                <button className="btn ghost small" disabled={busy} onClick={() => setDeclineId(null)}>Keep</button>
                <button className="btn danger small" disabled={busy} onClick={() => decline(req)}>
                  Yes, decline
                </button>
              </div>
            ) : owner ? (
              <div className="btnrow" style={{ marginTop: 12 }}>
                <button className="btn danger small" disabled={busy} onClick={() => setDeclineId(req.id)}>Decline</button>
                <button
                  className="btn primary small"
                  disabled={busy}
                  onClick={() => { setApproveRole(req.requestedRole); setApproveId(req.id) }}
                >
                  Approve…
                </button>
              </div>
            ) : (
              <p className="row-sub" style={{ marginTop: 8 }}>Only the owner can approve or decline.</p>
            )}
          </div>
        )
      })}

      {sent.length > 0 && (
        <div style={{ borderTop: '1px solid var(--border)', paddingTop: 12, marginTop: 12 }}>
          <h3 style={{ margin: '0 0 8px' }}>Invites sent</h3>
          {sent.map((req) => (
            <div key={req.id} style={{ marginTop: 12 }}>
              <div className="row-top">
                <span className="name">{req.name}</span>
                <span className="pill">Invite sent</span>
              </div>
              <div className="row-sub">{req.email}</div>
              <div className="row-sub">
                {roleLabel(req.approvedRole || req.requestedRole || 'sales')}
                {req.inviteSentAt ? ` · Sent ${dateTime(req.inviteSentAt)}` : ' · Sent'}
                {' · Waiting for them to finish setup'}
              </div>
              {owner && (cancelId === req.id ? (
                <div className="btnrow" style={{ marginTop: 10 }}>
                  <button className="btn ghost small" disabled={busy} onClick={() => setCancelId(null)}>Keep invite</button>
                  <button className="btn danger small" disabled={busy} onClick={() => cancel(req)}>
                    {busy ? 'Cancelling…' : 'Yes, cancel invite'}
                  </button>
                </div>
              ) : (
                <div className="btnrow" style={{ marginTop: 10 }}>
                  <button className="btn ghost small" disabled={busy} onClick={() => freshLink(req)}>
                    {busy ? 'Making link…' : 'Get setup link'}
                  </button>
                  <button className="btn danger small" disabled={busy} onClick={() => setCancelId(req.id)}>
                    Cancel invite
                  </button>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}

      {decided.length > 0 && (
        <div style={{ borderTop: '1px solid var(--border)', paddingTop: 12, marginTop: 12 }}>
          <h3 style={{ margin: '0 0 8px' }}>Past requests</h3>
          {decided.map((req) => (
            <div key={req.id} className="row-sub" style={{ marginTop: 6 }}>
              {req.name} · {req.email} · {req.status === 'completed' ? `Setup complete — on the team${req.completedAt ? ` · ${dateTime(req.completedAt)}` : ''}` : 'Declined or cancelled'} · {shortDate(req.requestedAt)}
            </div>
          ))}
        </div>
      )}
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
      <h2>Invite person</h2>
      <p className="mt" style={{ fontSize: 14 }}>
        They set up their own username and password from a setup link. You
        never see or set their password. If the invite email cannot be
        sent, the app gives you the link to send them yourself.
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
        <button type="submit" className="btn primary" disabled={busy}>{busy ? 'Sending invite…' : 'Send invite'}</button>
      </div>
    </form>
  )
}
