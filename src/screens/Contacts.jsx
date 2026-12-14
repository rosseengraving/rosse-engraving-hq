import { useEffect, useMemo, useRef, useState } from 'react'
import { addContact, deleteContact, markContacted, undoContacted, updateContact } from '../lib/data'
import { memberColor, membersByAuthId } from '../lib/colors'
import { Field, Notice } from '../components/ui'
import { shortDate } from '../lib/format'

export const CONTACT_STATUSES = [
  { value: 'not_contacted', label: 'Not contacted' },
  { value: 'contacted', label: 'Contacted' },
  { value: 'emailed', label: 'Emailed' },
  { value: 'called', label: 'Called' },
  { value: 'replied', label: 'Replied' },
  { value: 'quoted', label: 'Quoted' },
  { value: 'customer', label: 'Customer' },
  { value: 'do_not_call', label: 'Do not call' }
]
const statusLabel = (v) => CONTACT_STATUSES.find((s) => s.value === v)?.label || v

// Landon's workbook colour coding, kept as-is.
export const PRIORITIES = [
  { value: 'should_contact', label: 'Should contact', color: '#4ade80' },
  { value: 'could_contact', label: 'Could contact', color: '#eab308' },
  { value: 'already_contacted', label: 'Already contacted', color: '#3b82f6' },
  { value: 'do_not_contact', label: 'Do not contact', color: '#f87171' }
]
const priorityOf = (v) => PRIORITIES.find((p) => p.value === v) || null

// Shared across the whole team: who contacted this business and when.
export function ContactedChip({ contact }) {
  if (!contact.contactedBy) return null
  return (
    <span className="creator-chip">
      <span className="dot" style={{ background: contact.contactedColor || '#8a8a94' }} />
      Contacted by {contact.contactedName || 'a teammate'}
      {contact.contactedAt ? ` · ${shortDate(contact.contactedAt)}` : ''}
    </span>
  )
}

const canMark = (x, role, uid) =>
  x.status !== 'do_not_call' && !x.contactedBy &&
  (role !== 'sales' || !x.assignedTo || x.assignedTo === uid)
const canUndo = (x, role, uid) =>
  Boolean(x.contactedBy) && (role !== 'sales' || x.contactedBy === uid)

export default function Contacts({ contacts, members = [], role, currentUserId, refresh, goOrders }) {
  const [filter, setFilter] = useState('all')
  const [town, setTown] = useState('all')
  const [showCount, setShowCount] = useState(100)
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState(null)
  const [showForm, setShowForm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const byAuthId = useMemo(() => membersByAuthId(members), [members])
  const isSales = role === 'sales'

  const counts = useMemo(() => {
    const c = { all: contacts.length, mine: 0, unassigned: 0 }
    for (const s of CONTACT_STATUSES) c[s.value] = 0
    for (const x of contacts) {
      if (c[x.status] !== undefined) c[x.status] += 1
      if (x.assignedTo === currentUserId) c.mine += 1
      if (!x.assignedTo) c.unassigned += 1
    }
    return c
  }, [contacts, currentUserId])

  const towns = useMemo(
    () => [...new Set(contacts.map((x) => x.town).filter(Boolean))].sort(),
    [contacts]
  )
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return contacts.filter((x) => {
      if (town !== 'all' && x.town !== town) return false
      if (filter === 'mine' && x.assignedTo !== currentUserId) return false
      if (filter === 'unassigned' && x.assignedTo) return false
      if (PRIORITIES.some((p) => p.value === filter) && x.priority !== filter) return false
      if (!['all', 'mine', 'unassigned'].includes(filter) && !PRIORITIES.some((p) => p.value === filter) && x.status !== filter) return false
      if (!q) return true
      return [x.business, x.person, x.email, x.phone, x.notes]
        .some((v) => (v || '').toLowerCase().includes(q))
    })
  }, [contacts, filter, query, currentUserId, town])

  const selected = contacts.find((x) => x.id === selectedId) || null

  const run = async (fn) => {
    setBusy(true); setError('')
    try { await fn(); await refresh() }
    catch (e) { setError(e.message || 'Could not save. Try again.') }
    finally { setBusy(false) }
  }

  if (selected) {
    return (
      <ContactDetail
        contact={selected}
        members={members}
        byAuthId={byAuthId}
        role={role}
        currentUserId={currentUserId}
        busy={busy}
        error={error}
        run={run}
        onBack={() => setSelectedId(null)}
        goOrders={goOrders}
      />
    )
  }

  return (
    <div>
      <div className="screen-head">
        <div className="row-top">
          <h1>Contacts</h1>
          <button className="btn ghost small" onClick={() => refresh()} aria-label="Refresh contacts">↻ Refresh</button>
        </div>
        <p>
          {isSales
            ? `${counts.all} contacts · ${counts.mine} yours · ${counts.unassigned} unassigned. Contacted marks show for everyone.`
            : `${contacts.length} contacts · ${counts.unassigned} unassigned.`}
        </p>
      </div>

      <div style={{ marginBottom: 12 }}>
        <button className="btn primary block" onClick={() => setShowForm((v) => !v)}>
          {showForm ? 'Close new contact form' : '+ Add contact'}
        </button>
      </div>
      {showForm && (
        <AddContactForm
          busy={busy}
          contacts={contacts}
          towns={towns}
          members={members}
          isSales={isSales}
          onCancel={() => setShowForm(false)}
          onSubmit={(values) => run(async () => {
            await addContact({ ...values, assignedTo: isSales ? currentUserId : (values.assignedTo || null) })
            setShowForm(false)
          })}
        />
      )}

      <div className="field">
        <input className="input" type="search" value={query} onChange={(e) => setQuery(e.target.value)}
          placeholder="Search business, person, email or phone" aria-label="Search contacts" />
      </div>

      <div className="chips">
        <button className={`chip${filter === 'all' ? ' on' : ''}`} onClick={() => setFilter('all')}>All ({counts.all})</button>
        <button className={`chip${filter === 'mine' ? ' on' : ''}`} onClick={() => setFilter('mine')}>Mine ({counts.mine})</button>
        <button className={`chip${filter === 'unassigned' ? ' on' : ''}`} onClick={() => setFilter('unassigned')}>Unassigned ({counts.unassigned})</button>
        {CONTACT_STATUSES.map((s) => (
          <button key={s.value} className={`chip${filter === s.value ? ' on' : ''}`} onClick={() => setFilter(s.value)}>
            {s.label} ({counts[s.value]})
          </button>
        ))}
      </div>
      <div className="chips">
        <button className={`chip${town === 'all' ? ' on' : ''}`} onClick={() => setTown('all')}>All towns</button>
        {towns.map((t) => (
          <button key={t} className={`chip${town === t ? ' on' : ''}`} onClick={() => setTown(t)}>{t}</button>
        ))}
        {PRIORITIES.map((p) => (
          <button key={p.value} className={`chip${filter === p.value ? ' on' : ''}`} onClick={() => setFilter(p.value)}>
            <span className="dot" style={{ background: p.color, marginRight: 6 }} />{p.label}
          </button>
        ))}
      </div>

      {error && <p className="error">{error}</p>}

      {filtered.length === 0 ? (
        <p className="empty">Nothing matches that search or filter.</p>
      ) : (
        filtered.slice(0, showCount).map((x) => {
          const color = priorityOf(x.priority)?.color || x.assignedColor || '#55555f'
          const dnc = x.status === 'do_not_call'
          return (
            <div key={x.id} className="rowcard" style={{ borderLeft: `5px solid ${dnc ? 'var(--bad)' : color}` }}>
              <button className="rowcard-main" onClick={() => setSelectedId(x.id)}>
                <div className="row-top">
                  <span className="name">{x.business}</span>
                  <span className="pill" style={dnc ? { background: 'rgba(248,113,113,0.18)', color: 'var(--bad)' } : undefined}>
                    {statusLabel(x.status)}
                  </span>
                </div>
                <div className="row-sub">
                  {[x.town, x.category, x.phone, x.email].filter(Boolean).join(' · ') || 'No phone or email on file'}
                </div>
                <div className="row-meta">
                  {x.assignedTo ? (
                    <span className="creator-chip">
                      <span className="dot" style={{ background: x.assignedColor || '#8a8a94' }} />
                      {x.assignedName || 'Assigned'}
                    </span>
                  ) : <span>Unassigned</span>}
                  <ContactedChip contact={x} />
                  {x.nextStep && <span>Next: {x.nextStep}</span>}
                </div>
              </button>
              {canMark(x, role, currentUserId) && (
                <button className="btn small contact-mark" disabled={busy}
                  onClick={() => run(() => markContacted(x.id))}>
                  Mark contacted
                </button>
              )}
              {canUndo(x, role, currentUserId) && x.status === 'contacted' && (
                <button className="btn ghost small contact-mark" disabled={busy}
                  onClick={() => run(() => undoContacted(x.id))}>
                  Undo contacted
                </button>
              )}
            </div>
          )
        })
      )}
      {filtered.length > showCount && (
        <button className="btn block" onClick={() => setShowCount((n) => n + 100)}>
          Show more ({filtered.length - showCount} left)
        </button>
      )}
      {!showForm && (
        <button className="fab" onClick={() => { setShowForm(true); window.scrollTo({ top: 0 }) }} aria-label="Add contact">
          + Add contact
        </button>
      )}
    </div>
  )
}

function AddContactForm({ onSubmit, onCancel, busy, contacts = [], towns = [], members = [], isSales }) {
  const DRAFT_KEY = 'hq-contact-draft'
  const [values, setValues] = useState(() => {
    try { return { business: '', person: '', phone: '', email: '', town: '', priority: 'should_contact', notes: '', assignedTo: '', ...JSON.parse(window.localStorage.getItem(DRAFT_KEY) || '{}') } }
    catch { return { business: '', person: '', phone: '', email: '', town: '', priority: 'should_contact', notes: '', assignedTo: '' } }
  })
  const [dupWarned, setDupWarned] = useState(false)
  useEffect(() => {
    try { window.localStorage.setItem(DRAFT_KEY, JSON.stringify(values)) } catch { /* ignore */ }
  }, [values])
  const set = (k) => (e) => { setValues((v) => ({ ...v, [k]: e.target.value })); setDupWarned(false) }
  const duplicate = contacts.find((x) =>
    x.business.trim().toLowerCase() === values.business.trim().toLowerCase() &&
    (x.town || '').trim().toLowerCase() === values.town.trim().toLowerCase() &&
    values.business.trim() !== '')
  const submit = (e) => {
    e.preventDefault()
    if (duplicate && !dupWarned) { setDupWarned(true); return }
    try { window.localStorage.removeItem(DRAFT_KEY) } catch { /* ignore */ }
    onSubmit(values)
  }
  return (
    <form className="card" onSubmit={submit}>
      <h2>New contact</h2>
      <div className="mt">
        <Field label="Business"><input className="input" required value={values.business} onChange={set('business')} /></Field>
        <Field label="Contact person"><input className="input" value={values.person} onChange={set('person')} /></Field>
        <Field label="Phone"><input className="input" type="tel" value={values.phone} onChange={set('phone')} /></Field>
        <Field label="Email"><input className="input" type="email" value={values.email} onChange={set('email')} /></Field>
        <Field label="Town" hint="Type a new town if it is not listed, for example Calgary.">
          <input className="input" list="contact-towns" value={values.town} onChange={set('town')} />
          <datalist id="contact-towns">{towns.map((t) => <option key={t} value={t} />)}</datalist>
        </Field>
        <Field label="Priority">
          <select className="input" value={values.priority} onChange={set('priority')}>
            {PRIORITIES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </select>
        </Field>
        {!isSales && (
          <Field label="Assign to">
            <select className="input" value={values.assignedTo} onChange={set('assignedTo')}>
              <option value="">Unassigned</option>
              {members.filter((m) => m.authId).map((m) => (
                <option key={m.id} value={m.authId}>{m.name || m.email}</option>
              ))}
            </select>
          </Field>
        )}
        <Field label="Notes"><textarea className="input" value={values.notes} onChange={set('notes')} /></Field>
        {duplicate && dupWarned && (
          <Notice warn>
            {duplicate.business}{duplicate.town ? ` in ${duplicate.town}` : ''} is already in contacts
            {duplicate.contactedName ? ` and was contacted by ${duplicate.contactedName}` : ''}.
            Tap Save anyway if this is a different business.
          </Notice>
        )}
        <div className="btnrow">
          <button type="button" className="btn ghost" onClick={() => {
            try { window.localStorage.removeItem(DRAFT_KEY) } catch { /* ignore */ }
            onCancel()
          }}>Cancel</button>
          <button type="submit" className="btn primary" disabled={busy}>
            {busy ? 'Saving…' : duplicate && dupWarned ? 'Save anyway' : 'Save contact'}
          </button>
        </div>
      </div>
    </form>
  )
}

function ContactDetail({ contact, members, byAuthId, role, currentUserId, busy, error, run, onBack, goOrders }) {
  const [notes, setNotes] = useState(contact.notes || '')
  const [notesSaved, setNotesSaved] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const notesTimer = useRef(null)
  const isSales = role === 'sales'
  const assignee = contact.assignedTo ? byAuthId[contact.assignedTo] : null
  const dnc = contact.status === 'do_not_call'

  const onNotesChange = (value) => {
    setNotes(value); setNotesSaved(false)
    clearTimeout(notesTimer.current)
    notesTimer.current = setTimeout(async () => {
      try {
        await updateContact(contact.id, { notes: value })
        setNotesSaved(true)
      } catch { /* error surfaces on next action */ }
    }, 700)
  }

  const convert = () => {
    try {
      window.localStorage.setItem('hq-order-draft', JSON.stringify({
        customerName: contact.business, itemDescription: '', stockItemId: '',
        quantity: 1, totalCad: '', dueDate: '',
        notes: contact.person ? `Contact: ${contact.person}` : ''
      }))
      window.localStorage.setItem('hq-open-add', '1')
    } catch { /* ignore */ }
    goOrders()
  }

  return (
    <div>
      <div className="detail-head">
        <button className="back" onClick={onBack}>‹ All contacts</button>
        <div className="row-top">
          <h1 style={{ overflowWrap: 'anywhere' }}>{contact.business}</h1>
          <span className="pill" style={dnc ? { background: 'rgba(248,113,113,0.18)', color: 'var(--bad)' } : undefined}>
            {statusLabel(contact.status)}
          </span>
        </div>
        {contact.person && <div className="row-sub">{contact.person}</div>}
        <div className="row-sub">
          {[contact.town, contact.category].filter(Boolean).join(' · ')}
          {priorityOf(contact.priority) && (
            <span style={{ color: priorityOf(contact.priority).color, fontWeight: 700 }}>
              {' '}· {priorityOf(contact.priority).label}
              {contact.priority === 'already_contacted' ? ' — follow up only' : ''}
            </span>
          )}
        </div>
      </div>

      {dnc && <Notice warn>Do not call. {contact.nextStep || ''}</Notice>}
      {error && <p className="error">{error}</p>}

      <div className="card">
        {contact.phone && (
          <div className="kv"><span className="k">Phone</span>
            <span className="v"><a href={`tel:${contact.phone.replace(/[^+\d]/g, '')}`}>{contact.phone}</a></span></div>
        )}
        {contact.email && (
          <div className="kv"><span className="k">Email</span>
            <span className="v"><a href={`mailto:${contact.email}`}>{contact.email}</a></span></div>
        )}
        <div className="kv"><span className="k">Working it</span>
          <span className="v">
            {contact.assignedTo ? (
              <span className="creator-chip">
                <span className="dot" style={{ background: contact.assignedColor || (assignee ? memberColor(assignee) : '#8a8a94') }} />
                {contact.assignedName || assignee?.name || assignee?.email || 'Assigned'}
              </span>
            ) : 'Unassigned'}
          </span></div>
        {contact.lastTouch && (
          <div className="kv"><span className="k">Last touch</span><span className="v">{shortDate(contact.lastTouch)}</span></div>
        )}
        {contact.nextStep && (
          <div className="kv"><span className="k">Next step</span><span className="v">{contact.nextStep}</span></div>
        )}
        {contact.contactedBy && (
          <div className="kv"><span className="k">Contacted</span>
            <span className="v"><ContactedChip contact={contact} /></span></div>
        )}
        {contact.createdName && (
          <div className="kv"><span className="k">Added by</span><span className="v">{contact.createdName}</span></div>
        )}
        <div className="btnrow" style={{ marginTop: 12 }}>
          {canMark(contact, role, currentUserId) && (
            <button className="btn primary" disabled={busy}
              onClick={() => run(() => markContacted(contact.id))}>Mark contacted</button>
          )}
          {canUndo(contact, role, currentUserId) && contact.status === 'contacted' && (
            <button className="btn ghost" disabled={busy}
              onClick={() => run(() => undoContacted(contact.id))}>Undo contacted</button>
          )}
          {contact.phone && <a className="btn" href={`tel:${contact.phone.replace(/[^+\d]/g, '')}`}>Call</a>}
          {contact.phone && <a className="btn" href={`sms:${contact.phone.replace(/[^+\d]/g, '')}`}>Text</a>}
          {contact.email && <a className="btn" href={`mailto:${contact.email}`}>Email</a>}
          <button className="btn primary" onClick={convert}>Convert to order</button>
        </div>
      </div>

      {!contact.canEdit && (
        <Notice>This contact is assigned to {contact.assignedName || 'another rep'}. Their notes stay private. The contacted mark above is shared so nobody calls twice.</Notice>
      )}
      {contact.canEdit && (<>
      <h3 className="section-title">Status</h3>
      <div className="card">
        <div className="chips" style={{ marginBottom: 0 }}>
          {CONTACT_STATUSES.map((s) => (
            <button key={s.value} className={`chip${contact.status === s.value ? ' on' : ''}`} disabled={busy}
              onClick={() => run(() => updateContact(contact.id, {
                status: s.value,
                lastTouch: new Date().toISOString().slice(0, 10)
              }))}>
              {s.label}
            </button>
          ))}
        </div>
      </div>

      <h3 className="section-title">Assignment</h3>
      <div className="card">
        {isSales ? (
          contact.assignedTo === currentUserId ? (
            <p style={{ margin: 0 }}>This one is yours.</p>
          ) : (
            <button className="btn primary block" disabled={busy}
              onClick={() => run(() => updateContact(contact.id, { assignedTo: currentUserId }))}>
              Claim this contact
            </button>
          )
        ) : (
          <Field label="Assign to">
            <select className="input" value={contact.assignedTo || ''} disabled={busy}
              onChange={(e) => run(() => updateContact(contact.id, { assignedTo: e.target.value || null }))}>
              <option value="">Unassigned</option>
              {members.filter((m) => m.authId).map((m) => (
                <option key={m.id} value={m.authId}>{m.name || m.email}</option>
              ))}
            </select>
          </Field>
        )}
      </div>

      <h3 className="section-title">Notes</h3>
      <div className="card">
        <Field label="Notes" hint={notesSaved ? 'Saved.' : 'Saves as you type.'}>
          <textarea className="input" value={notes} onChange={(e) => onNotesChange(e.target.value)}
            aria-label="Contact notes" placeholder="What was said, what they want, when to follow up" />
        </Field>
      </div>

      </>)}
      {!isSales && (
        <div className="card">
          {confirmDelete ? (
            <>
              <p>Delete this contact for good? This cannot be undone.</p>
              <div className="btnrow">
                <button className="btn ghost" onClick={() => setConfirmDelete(false)}>Keep it</button>
                <button className="btn danger" disabled={busy}
                  onClick={() => run(async () => { await deleteContact(contact.id); onBack() })}>
                  Yes, delete
                </button>
              </div>
            </>
          ) : (
            <button className="btn danger block" onClick={() => setConfirmDelete(true)}>Delete contact</button>
          )}
        </div>
      )}
    </div>
  )
}
