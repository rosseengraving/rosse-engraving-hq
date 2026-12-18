import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { addContact, assignContacts, deleteContact, markContacted, undoContacted, updateContact } from '../lib/data'
import { memberColor, membersByAuthId } from '../lib/colors'
import { EmptyState, Field, Notice } from '../components/ui'
import { FilterButton, FilterSheet, FilterGroup, FilterOption } from '../components/FilterSheet'
import { edmontonDate, shortDate } from '../lib/format'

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

// Landon's workbook colour coding, kept as-is. Rank = working order:
// green first, red last.
export const PRIORITIES = [
  { value: 'should_contact', label: 'Should contact', short: 'Green', color: '#4ade80', rank: 0 },
  { value: 'could_contact', label: 'Could contact', short: 'Yellow', color: '#eab308', rank: 1 },
  { value: 'already_contacted', label: 'Already contacted', short: 'Blue', color: '#3b82f6', rank: 2 },
  { value: 'do_not_contact', label: 'Do not contact', short: 'Red', color: '#f87171', rank: 3 }
]
const priorityOf = (v) => PRIORITIES.find((p) => p.value === v) || null

// Pipeline stages, Zoho-style. Emailed/called contacts sit in the
// Contacted column with their exact status on the card.
export const STAGES = [
  { value: 'not_contacted', label: 'Not contacted' },
  { value: 'contacted', label: 'Contacted' },
  { value: 'replied', label: 'Replied' },
  { value: 'quoted', label: 'Quoted' },
  { value: 'customer', label: 'Customer' },
  { value: 'do_not_call', label: 'Do not call' }
]
const stageOf = (status) =>
  status === 'emailed' || status === 'called' ? 'contacted' : status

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
  (role !== 'sales' || ((!x.assignedTo || x.assignedTo === uid) && !x.reservedForEmail))

// Follow-up dates are private to the assignee and owner/co-owner
// (nextTouchDate only comes back where RLS allows), so these helpers
// simply see no date on other reps' contacts.
export const todayEdmonton = () => edmontonDate(new Date().toISOString())
export const followUpState = (x, today = todayEdmonton()) =>
  !x.nextTouchDate ? null
    : x.nextTouchDate < today ? 'overdue'
    : x.nextTouchDate === today ? 'today' : 'upcoming'
export function FollowUpChip({ contact }) {
  const state = followUpState(contact)
  if (!state) return null
  const label = state === 'overdue' ? `Follow up overdue · ${shortDate(contact.nextTouchDate + 'T12:00:00')}`
    : state === 'today' ? 'Follow up today'
    : `Follow up ${shortDate(contact.nextTouchDate + 'T12:00:00')}`
  return (
    <span className="creator-chip" style={state === 'overdue' ? { color: 'var(--bad)' } : state === 'today' ? { color: 'var(--warn)' } : undefined}>
      {label}
    </span>
  )
}

// Reserved for someone who has not joined yet (Wade's first 10).
// Converts to a real assignment when they finish setup.
export function ReservedChip({ contact }) {
  if (!contact.reservedForEmail || contact.assignedTo) return null
  return (
    <span className="creator-chip">
      <span className="dot" style={{ background: contact.reservedColor || '#3b82f6' }} />
      Reserved for {contact.reservedForName || contact.reservedForEmail}
    </span>
  )
}
const canUndo = (x, role, uid) =>
  Boolean(x.contactedBy) && (role !== 'sales' || x.contactedBy === uid)
// Moving a card writes the contact row, so it needs edit rights
// (own/unassigned for Sales, everything for owner/co-owner), except
// the first-touch mark which the RPC allows the same way.
const canMove = (x, role, uid) =>
  role !== 'sales' || ((!x.assignedTo || x.assignedTo === uid) && !x.reservedForEmail)
// Sales take an unassigned customer for themselves (Landon, Dec 16).
// Never a do-not-call, never reserved, never another rep's — the
// owner reassigns those. RLS enforces the same on the server.
const canTake = (x, role, uid) =>
  role === 'sales' && !x.assignedTo && !x.reservedForEmail && x.status !== 'do_not_call'

const telHref = (phone) => `tel:${phone.replace(/[^+\d]/g, '')}`
const smsHref = (phone) => `sms:${phone.replace(/[^+\d]/g, '')}`

const FILTER_KEY = 'hq-contacts-filters'
const DEFAULT_FILTERS = { view: 'list', scope: 'all', towns: [], priorities: [], statuses: [], followUp: '' }
function loadFilters() {
  try {
    const saved = JSON.parse(window.localStorage.getItem(FILTER_KEY) || '{}')
    const f = {
      view: saved.view === 'pipeline' ? 'pipeline' : 'list',
      scope: typeof saved.scope === 'string' ? saved.scope : 'all',
      towns: Array.isArray(saved.towns) ? saved.towns.slice(0, 1) : [],
      priorities: Array.isArray(saved.priorities) ? saved.priorities.slice(0, 1) : [],
      statuses: Array.isArray(saved.statuses) ? saved.statuses.slice(0, 1) : [],
      followUp: ['overdue', 'today', 'upcoming', 'due'].includes(saved.followUp) ? saved.followUp : ''
    }
    // Only one filter at a time (Landon, Dec 15, 2026): a remembered
    // stack from before that rule collapses to the first one set.
    if (f.scope !== 'all') { f.towns = []; f.priorities = []; f.statuses = []; f.followUp = '' }
    else if (f.followUp) { f.towns = []; f.priorities = []; f.statuses = [] }
    else if (f.statuses.length) { f.towns = []; f.priorities = [] }
    else if (f.priorities.length) { f.towns = [] }
    return f
  } catch { return { ...DEFAULT_FILTERS } }
}

const PAGE = 40
const GROW = 60

export default function Contacts({ contacts, members = [], role, currentUserId, refreshContacts, patchContacts, goOrders, preset = '', clearPreset, readOnly = false }) {
  const [filters, setFilters] = useState(loadFilters)
  // Filter sheet draft: choices only land on Apply; closing changes nothing.
  const [draft, setDraft] = useState(null)
  const [query, setQuery] = useState('')
  const deferredQuery = useDeferredValue(query)
  const [selectedId, setSelectedId] = useState(null)
  const [showForm, setShowForm] = useState(false)
  const [busyIds, setBusyIds] = useState(() => new Set())
  const [formBusy, setFormBusy] = useState(false)
  const [error, setError] = useState('')
  const [showCount, setShowCount] = useState(PAGE)
  const [pinnedIds, setPinnedIds] = useState(() => new Set())
  const [selectMode, setSelectMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState(() => new Set())
  const [moveTarget, setMoveTarget] = useState(null)
  const scrollRef = useRef(0)
  const sentinelRef = useRef(null)
  const byAuthId = useMemo(() => membersByAuthId(members), [members])
  const isSales = role === 'sales'
  const me = byAuthId[currentUserId] || null
  const myName = me?.name || me?.email || 'You'
  const myColor = me ? memberColor(me) : '#8a8a94'

  useEffect(() => {
    try { window.localStorage.setItem(FILTER_KEY, JSON.stringify(filters)) } catch { /* ignore */ }
  }, [filters])
  // Tap-through from Today: land on follow-ups due. One filter at a
  // time, so this replaces whatever filter was remembered. The
  // follow-up filter only holds one state, so due = overdue first;
  // if none are overdue, today. (Badge count covers both.)
  useEffect(() => {
    if (!preset) return
    // Today tap-throughs: My contacts / team rows / one contact.
    if (preset === 'mine' || preset === 'unassigned' || preset.startsWith('scope:')) {
      const scope = preset === 'mine' ? 'mine'
        : preset === 'unassigned' ? 'unassigned'
        : preset.slice(6)
      setFilters((f) => ({ ...DEFAULT_FILTERS, view: 'list', scope }))
      setQuery('')
      if (clearPreset) clearPreset()
      return
    }
    if (preset.startsWith('contact:')) {
      setFilters((f) => ({ ...DEFAULT_FILTERS, view: 'list' }))
      setQuery('')
      setSelectedId(preset.slice(8))
      if (clearPreset) clearPreset()
      return
    }
    if (preset !== 'followup' && preset !== 'calllist') return
    if (preset === 'followup') {
      // Overdue and due-today together, matching the Today count.
      setFilters((f) => ({
        ...f, view: 'list', scope: 'all', towns: [], priorities: [], statuses: [],
        followUp: 'due'
      }))
    } else {
      // Call list: best next calls, nothing remembered in the way.
      setFilters((f) => ({ ...DEFAULT_FILTERS, view: 'list' }))
    }
    setQuery('')
    if (clearPreset) clearPreset()
  }, [preset, clearPreset])

  const setFilter = useCallback((patch) => {
    setFilters((f) => ({ ...f, ...patch }))
    setShowCount(PAGE)
  }, [])
  const clearFilters = useCallback(() => {
    setFilters((f) => ({ ...DEFAULT_FILTERS, view: f.view }))
    setShowCount(PAGE)
  }, [])
  // Only one filter at a time: every pick clears the other groups.
  const pickDraft = useCallback((patch) => {
    setDraft((d) => (d ? { ...DEFAULT_FILTERS, view: d.view, ...patch } : d))
  }, [])
  const pickDraftIn = useCallback((key, value) => {
    setDraft((d) => (d ? {
      ...DEFAULT_FILTERS, view: d.view,
      [key]: d[key].includes(value) ? [] : [value]
    } : d))
  }, [])

  // Sorted once per data change: green first, then not-yet-contacted,
  // then name. Filtering keeps this order, so the working list is
  // always the best next calls at the top.
  const sorted = useMemo(() => {
    const rank = (x) => priorityOf(x.priority)?.rank ?? 1
    const fresh = (x) => (x.status === 'not_contacted' && !x.contactedBy ? 0 : 1)
    return [...contacts].sort((a, b) =>
      rank(a) - rank(b) || fresh(a) - fresh(b) ||
      a.business.localeCompare(b.business))
  }, [contacts])

  // One lowercase haystack per contact, built once — typing in search
  // never re-lowercases 638 rows.
  const haystacks = useMemo(() => {
    const map = new Map()
    for (const x of contacts) {
      const digits = (x.phone || '').replace(/\D/g, '')
      map.set(x.id, [x.business, x.person, x.email, x.phone, digits, x.town, x.category, x.notes]
        .filter(Boolean).join(' ').toLowerCase())
    }
    return map
  }, [contacts])

  const matches = useCallback((x, f, q, skip) => {
    if (skip !== 'scope') {
      if (f.scope === 'mine' && x.assignedTo !== currentUserId) return false
      if (f.scope === 'unassigned' && (x.assignedTo || x.reservedForEmail)) return false
      if (f.scope.startsWith('reserved:') &&
          (x.reservedForEmail || '').toLowerCase() !== f.scope.slice(9)) return false
      if (f.scope !== 'all' && f.scope !== 'mine' && f.scope !== 'unassigned' &&
          !f.scope.startsWith('reserved:') && x.assignedTo !== f.scope) return false
    }
    if (skip !== 'towns' && f.towns.length && !f.towns.includes(x.town)) return false
    if (skip !== 'priorities' && f.priorities.length && !f.priorities.includes(x.priority)) return false
    if (skip !== 'statuses' && f.statuses.length && !f.statuses.includes(x.status) &&
        !pinnedIds.has(x.id)) return false
    if (skip !== 'followUp' && f.followUp) {
      const st = followUpState(x)
      if (f.followUp === 'due' ? (st !== 'overdue' && st !== 'today') : st !== f.followUp) return false
    }
    if (q && !(haystacks.get(x.id) || '').includes(q)) return false
    return true
  }, [currentUserId, haystacks, pinnedIds])

  const q = deferredQuery.trim().toLowerCase()
  const filtered = useMemo(
    () => sorted.filter((x) => matches(x, filters, q, null)),
    [sorted, matches, filters, q]
  )
  const draftCount = useMemo(
    () => (draft ? sorted.filter((x) => matches(x, draft, q, null)).length : 0),
    [sorted, matches, draft, q]
  )

  // Counts on every option, cross-filtered: each dimension counts what
  // you would get with the other choices as they stand. While the
  // filter sheet is open that means the draft, so counts move as you
  // choose, before anything is applied.
  const counts = useMemo(() => {
    const cf = draft || filters
    const c = { scope: { all: 0, mine: 0, unassigned: 0 }, towns: {}, priorities: {}, statuses: {}, followUp: { overdue: 0, today: 0, upcoming: 0 } }
    for (const x of sorted) {
      if (matches(x, cf, q, 'scope')) {
        c.scope.all += 1
        if (x.assignedTo === currentUserId) c.scope.mine += 1
        if (!x.assignedTo && !x.reservedForEmail) c.scope.unassigned += 1
        if (x.assignedTo) c.scope[x.assignedTo] = (c.scope[x.assignedTo] || 0) + 1
        if (x.reservedForEmail) {
          const k = 'reserved:' + x.reservedForEmail.toLowerCase()
          c.scope[k] = (c.scope[k] || 0) + 1
        }
      }
      if (x.town && matches(x, cf, q, 'towns')) c.towns[x.town] = (c.towns[x.town] || 0) + 1
      if (x.priority && matches(x, cf, q, 'priorities')) c.priorities[x.priority] = (c.priorities[x.priority] || 0) + 1
      if (matches(x, cf, q, 'statuses')) c.statuses[x.status] = (c.statuses[x.status] || 0) + 1
      const fu = followUpState(x)
      if (fu && matches(x, cf, q, 'followUp')) c.followUp[fu] += 1
    }
    return c
  }, [sorted, matches, filters, draft, q, currentUserId])

  const reservedPeople = useMemo(() => {
    const map = new Map()
    for (const x of contacts) {
      if (x.reservedForEmail && !x.assignedTo) {
        map.set(x.reservedForEmail.toLowerCase(),
          { email: x.reservedForEmail, name: x.reservedForName || x.reservedForEmail, color: x.reservedColor || '#3b82f6' })
      }
    }
    return [...map.values()]
  }, [contacts])
  const towns = useMemo(
    () => [...new Set(contacts.map((x) => x.town).filter(Boolean))].sort(),
    [contacts]
  )
  // The one active filter's name, shown on the Filter button.
  const activeLabel =
    filters.scope === 'mine' ? 'Mine'
    : filters.scope === 'unassigned' ? 'Unassigned'
    : filters.scope.startsWith('reserved:')
      ? `Reserved for ${reservedPeople.find((r) => 'reserved:' + r.email.toLowerCase() === filters.scope)?.name || 'someone'}`
    : filters.scope !== 'all'
      ? (byAuthId[filters.scope]?.name || byAuthId[filters.scope]?.email || 'One person')
    : filters.followUp === 'overdue' ? 'Follow-up overdue'
    : filters.followUp === 'today' ? 'Follow up today'
    : filters.followUp === 'upcoming' ? 'Follow-up upcoming'
    : filters.followUp === 'due' ? 'Follow-ups due'
    : filters.statuses.length ? statusLabel(filters.statuses[0])
    : filters.priorities.length ? (priorityOf(filters.priorities[0])?.short || 'Priority')
    : filters.towns.length ? filters.towns[0]
    : ''
  const totalCounts = useMemo(() => ({
    mine: contacts.filter((x) => x.assignedTo === currentUserId).length,
    unassigned: contacts.filter((x) => !x.assignedTo && !x.reservedForEmail).length,
    toContact: contacts.filter((x) => x.status === 'not_contacted' && !x.contactedBy).length
  }), [contacts, currentUserId])

  const patchOne = useCallback((id, fields) => {
    patchContacts((prev) => prev.map((x) => (x.id === id ? { ...x, ...fields } : x)))
  }, [patchContacts])

  const setBusy = useCallback((id, on) => {
    setBusyIds((prev) => {
      const next = new Set(prev)
      if (on) next.add(id); else next.delete(id)
      return next
    })
  }, [])

  // Optimistic single-row action: patch the row now, save in the
  // background, put the old values back if the save fails. No full
  // refetch, so the list never jumps under your thumb.
  const act = useCallback(async (contact, fields, serverFn) => {
    if (readOnly) return
    const snapshot = {}
    for (const k of Object.keys(fields)) snapshot[k] = contact[k]
    setError('')
    patchOne(contact.id, fields)
    setPinnedIds((prev) => new Set(prev).add(contact.id))
    setBusy(contact.id, true)
    try {
      await serverFn()
    } catch (e) {
      patchOne(contact.id, snapshot)
      setError(e.message || 'Could not save. Try again.')
      refreshContacts()
    } finally {
      setBusy(contact.id, false)
    }
  }, [patchOne, setBusy, refreshContacts, readOnly])

  const claimFields = useCallback((x) =>
    isSales && !x.assignedTo
      ? { assignedTo: currentUserId, assignedName: myName, assignedColor: myColor, canEdit: true }
      : {}, [isSales, currentUserId, myName, myColor])

  const onMark = useCallback((x) => act(x, {
    contactedBy: currentUserId, contactedName: myName, contactedColor: myColor,
    contactedAt: new Date().toISOString(),
    status: x.status === 'not_contacted' ? 'contacted' : x.status,
    lastTouch: new Date().toISOString().slice(0, 10),
    ...claimFields(x)
  }, () => markContacted(x.id)), [act, currentUserId, myName, myColor, claimFields])

  const onUndo = useCallback((x) => act(x, {
    contactedBy: null, contactedName: null, contactedColor: null, contactedAt: null,
    status: x.status === 'contacted' ? 'not_contacted' : x.status
  }, () => undoContacted(x.id)), [act])

  const onTake = useCallback((x) => act(x, {
    assignedTo: currentUserId, assignedName: myName, assignedColor: myColor, canEdit: true
  }, () => updateContact(x.id, { assignedTo: currentUserId })),
  [act, currentUserId, myName, myColor])

  // Pipeline stage move. Keeps contacted_by/at consistent with the
  // Mark contacted rules: moving past Not contacted stamps first
  // touch (and claims an unassigned contact for a rep); moving back
  // clears it. Server order matters around do_not_call, which the
  // mark RPC refuses.
  const onMoveStage = useCallback((x, stage) => {
    if (stageOf(x.status) === stage && x.status === stage) return
    const fields = { status: stage, lastTouch: new Date().toISOString().slice(0, 10) }
    if (stage !== 'not_contacted' && stage !== 'do_not_call' && !x.contactedBy) {
      Object.assign(fields, {
        contactedBy: currentUserId, contactedName: myName, contactedColor: myColor,
        contactedAt: new Date().toISOString(), ...claimFields(x)
      })
    }
    if (stage === 'not_contacted' && x.contactedBy) {
      Object.assign(fields, { contactedBy: null, contactedName: null, contactedColor: null, contactedAt: null })
    }
    return act(x, fields, async () => {
      if (stage === 'not_contacted') {
        if (x.contactedBy) await undoContacted(x.id)
        if (x.status !== 'not_contacted' && x.status !== 'contacted') {
          await updateContact(x.id, { status: 'not_contacted', lastTouch: fields.lastTouch })
        }
      } else if (stage === 'do_not_call') {
        await updateContact(x.id, { status: 'do_not_call', lastTouch: fields.lastTouch })
      } else {
        if (!x.contactedBy) {
          if (x.status === 'do_not_call') {
            await updateContact(x.id, { status: 'not_contacted' })
          }
          await markContacted(x.id)
        }
        if (stage !== 'contacted' || (x.status !== 'not_contacted' && x.status !== 'contacted')) {
          await updateContact(x.id, { status: stage, lastTouch: fields.lastTouch })
        }
      }
    })
  }, [act, currentUserId, myName, myColor, claimFields])

  const openDetail = useCallback((id) => {
    scrollRef.current = window.scrollY
    setSelectedId(id)
  }, [])
  const closeDetail = useCallback(() => {
    setSelectedId(null)
    requestAnimationFrame(() => window.scrollTo(0, scrollRef.current))
  }, [])

  const toggleSelected = useCallback((id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id); else next.add(id)
      return next
    })
  }, [])

  // Grow the rendered window as the sentinel nears the screen, so
  // scrolling feels endless without rendering 638 rows up front.
  useEffect(() => {
    const el = sentinelRef.current
    if (!el || filters.view !== 'list') return
    const io = new IntersectionObserver((entries) => {
      if (entries[0].isIntersecting) setShowCount((n) => n + GROW)
    }, { rootMargin: '600px' })
    io.observe(el)
    return () => io.disconnect()
  }, [filters.view, filtered.length, showCount])

  const selected = contacts.find((x) => String(x.id) === String(selectedId)) || null
  if (selected) {
    return (
      <ContactDetail
        contact={selected}
        members={members}
        byAuthId={byAuthId}
        role={role}
        currentUserId={currentUserId}
        busy={busyIds.has(selected.id)}
        error={error}
        act={act}
        patchOne={patchOne}
        onMark={onMark}
        onUndo={onUndo}
        patchContacts={patchContacts}
        refreshContacts={refreshContacts}
        setError={setError}
        onBack={closeDetail}
        goOrders={goOrders}
        onMoveStage={onMoveStage}
        readOnly={readOnly}
      />
    )
  }

  return (
    <div>
      <div className="screen-head" style={{ marginBottom: 8 }}>
        <div className="row-top">
          <h1>Contacts</h1>
          <div style={{ display: 'flex', gap: 8 }}>
            {!isSales && filters.view === 'list' && (
              <button className="btn ghost small" aria-pressed={selectMode}
                onClick={() => { setSelectMode((v) => !v); setSelectedIds(new Set()) }}>
                {selectMode ? 'Done' : 'Select'}
              </button>
            )}
            <button className="btn ghost small" onClick={() => refreshContacts()} aria-label="Refresh contacts">↻ Refresh</button>
          </div>
        </div>
        <p>
          {contacts.length} contacts · {totalCounts.toContact} to contact · {totalCounts.unassigned} unassigned.
          Contacted marks show for everyone.
        </p>
      </div>

      {showForm && !readOnly && (
        <AddContactForm
          busy={formBusy}
          contacts={contacts}
          towns={towns}
          members={members}
          isSales={isSales}
          onCancel={() => setShowForm(false)}
          onSubmit={async (values) => {
            setFormBusy(true); setError('')
            try {
              const assignedTo = isSales ? currentUserId : (values.assignedTo || null)
              const created = await addContact({ ...values, assignedTo })
              const assignee = assignedTo ? byAuthId[assignedTo] : null
              patchContacts((prev) => [...prev, {
                ...created,
                canEdit: !isSales || !assignedTo || assignedTo === currentUserId,
                assignedName: assignee?.name || assignee?.email || null,
                assignedColor: assignee ? memberColor(assignee) : null,
                createdName: myName
              }])
              setShowForm(false)
              setQuery(values.business)
            } catch (e) {
              setError(e.message || 'Could not save. Try again.')
            } finally { setFormBusy(false) }
          }}
        />
      )}

      <div className="contacts-toolbar">
        <div className="filterbar" style={{ marginBottom: 8 }}>
          <input className="input" type="search" value={query}
            onChange={(e) => { setQuery(e.target.value); setShowCount(PAGE) }}
            placeholder="Search business, town, person, phone" aria-label="Search contacts" />
          <FilterButton
            activeLabel={activeLabel}
            onClick={() => setDraft({ ...filters, towns: [...filters.towns], priorities: [...filters.priorities], statuses: [...filters.statuses] })}
          />
        </div>
        <div className="contacts-viewrow">
          <div className="segmented" role="group" aria-label="View">
            <button className={filters.view === 'list' ? 'on' : ''} aria-pressed={filters.view === 'list'}
              onClick={() => setFilter({ view: 'list' })}>List</button>
            <button className={filters.view === 'pipeline' ? 'on' : ''} aria-pressed={filters.view === 'pipeline'}
              onClick={() => setFilter({ view: 'pipeline' })}>Pipeline</button>
          </div>
        </div>
      </div>

      {draft && (
        <FilterSheet
          applyLabel={`Show ${draftCount} ${draftCount === 1 ? 'contact' : 'contacts'}`}
          onClose={() => setDraft(null)}
          onClearAll={() => setDraft((d) => ({ ...DEFAULT_FILTERS, view: d.view }))}
          onApply={() => { setFilters(draft); setShowCount(PAGE); setDraft(null) }}
        >
          <FilterGroup label="Who is working it">
            <FilterOption label="Everyone" count={counts.scope.all}
              active={draft.scope === 'all' && !draft.followUp && !draft.statuses.length && !draft.priorities.length && !draft.towns.length}
              onClick={() => pickDraft({ scope: 'all' })} />
            <FilterOption label="Mine" count={counts.scope.mine}
              active={draft.scope === 'mine'}
              onClick={() => pickDraft({ scope: draft.scope === 'mine' ? 'all' : 'mine' })} />
            <FilterOption label="Unassigned" count={counts.scope.unassigned}
              active={draft.scope === 'unassigned'}
              onClick={() => pickDraft({ scope: draft.scope === 'unassigned' ? 'all' : 'unassigned' })} />
            {reservedPeople.map((r) => (
              <FilterOption key={r.email} label={`Reserved for ${r.name}`}
                count={counts.scope['reserved:' + r.email.toLowerCase()] || 0}
                dot={r.color}
                active={draft.scope === 'reserved:' + r.email.toLowerCase()}
                onClick={() => pickDraft({ scope: draft.scope === 'reserved:' + r.email.toLowerCase() ? 'all' : 'reserved:' + r.email.toLowerCase() })} />
            ))}
            {!isSales && members.filter((m) => m.authId && m.authId !== currentUserId).map((m) => (
              <FilterOption key={m.id} label={m.name || m.email}
                count={counts.scope[m.authId] || 0}
                dot={memberColor(m)}
                active={draft.scope === m.authId}
                onClick={() => pickDraft({ scope: draft.scope === m.authId ? 'all' : m.authId })} />
            ))}
          </FilterGroup>
          <FilterGroup label="Follow-up">
            {[['due', 'Due now'], ['overdue', 'Overdue'], ['today', 'Due today'], ['upcoming', 'Upcoming']].map(([v, label]) => (
              <FilterOption key={v} label={label} count={v === 'due' ? counts.followUp.overdue + counts.followUp.today : counts.followUp[v]}
                active={draft.followUp === v}
                onClick={() => pickDraft({ followUp: draft.followUp === v ? '' : v })} />
            ))}
          </FilterGroup>
          <FilterGroup label="Status">
            {CONTACT_STATUSES.map((st) => (
              <FilterOption key={st.value} label={st.label}
                count={counts.statuses[st.value] || 0}
                active={draft.statuses.includes(st.value)}
                onClick={() => pickDraftIn('statuses', st.value)} />
            ))}
          </FilterGroup>
          <FilterGroup label="Priority">
            {PRIORITIES.map((pr) => (
              <FilterOption key={pr.value} label={pr.label}
                count={counts.priorities[pr.value] || 0}
                dot={pr.color}
                active={draft.priorities.includes(pr.value)}
                onClick={() => pickDraftIn('priorities', pr.value)} />
            ))}
          </FilterGroup>
          <FilterGroup label="Town">
            {towns.map((t) => (
              <FilterOption key={t} label={t}
                count={counts.towns[t] || 0}
                active={draft.towns.includes(t)}
                onClick={() => pickDraftIn('towns', t)} />
            ))}
          </FilterGroup>
        </FilterSheet>
      )}

      {error && <p className="error">{error}</p>}
      <p className="contacts-count" aria-live="polite">
        Showing {filtered.length} of {contacts.length}
        {filters.view === 'pipeline' ? ' in the pipeline' : ', best calls first'}
      </p>

      {filtered.length === 0 ? (
        contacts.length === 0 ? (
          <EmptyState
            title="No contacts yet"
            text="Businesses to call show up here, best calls first, with tap-to-call and follow-up dates."
          />
        ) : (
          <EmptyState
            title="Nothing matches"
            text="No contacts match that search and filter. Clear them to see the full list."
            actionLabel="Clear search and filters"
            onAction={() => { clearFilters(); setQuery('') }}
          />
        )
      ) : filters.view === 'pipeline' ? (
        <PipelineBoard
          contacts={filtered}
          role={role}
          currentUserId={currentUserId}
          busyIds={busyIds}
          onOpen={openDetail}
          onMoveRequest={setMoveTarget}
          onMoveStage={onMoveStage}
          readOnly={readOnly}
        />
      ) : (
        <>
          {filtered.slice(0, showCount).map((x) => (
            <ContactRow
              key={x.id}
              contact={x}
              role={role}
              currentUserId={currentUserId}
              busy={busyIds.has(x.id)}
              selectMode={selectMode}
              checked={selectedIds.has(x.id)}
              onOpen={openDetail}
              onToggle={toggleSelected}
              onMark={onMark}
              onUndo={onUndo}
              onTake={onTake}
              readOnly={readOnly}
            />
          ))}
          {filtered.length > showCount && (
            <>
              <div ref={sentinelRef} aria-hidden="true" style={{ height: 1 }} />
              <button className="btn block" onClick={() => setShowCount((n) => n + GROW)}>
                Show more ({filtered.length - showCount} left)
              </button>
            </>
          )}
        </>
      )}

      {selectMode && (
        <BulkAssignBar
          count={selectedIds.size}
          totalShown={filtered.length}
          members={members}
          onSelectAll={() => setSelectedIds(new Set(filtered.map((x) => x.id)))}
          onCancel={() => { setSelectMode(false); setSelectedIds(new Set()) }}
          onAssign={async (assignedTo) => {
            const ids = [...selectedIds]
            if (!ids.length) return
            const assignee = assignedTo ? byAuthId[assignedTo] : null
            const before = contacts.filter((x) => selectedIds.has(x.id))
            setError('')
            patchContacts((prev) => prev.map((x) => selectedIds.has(x.id)
              ? { ...x, assignedTo: assignedTo || null,
                  reservedForEmail: null, reservedForName: null, reservedColor: null,
                  assignedName: assignee?.name || assignee?.email || null,
                  assignedColor: assignee ? memberColor(assignee) : null }
              : x))
            setSelectMode(false); setSelectedIds(new Set())
            try {
              await assignContacts(ids, assignedTo || null)
            } catch (e) {
              const restore = new Map(before.map((x) => [x.id, x]))
              patchContacts((prev) => prev.map((x) => restore.get(x.id) || x))
              setError(e.message || 'Could not assign. Try again.')
              refreshContacts()
            }
          }}
        />
      )}

      {moveTarget && (
        <StagePicker
          contact={moveTarget}
          onClose={() => setMoveTarget(null)}
          onPick={(stage) => { onMoveStage(moveTarget, stage); setMoveTarget(null) }}
        />
      )}

      {!showForm && !selectMode && !readOnly && (
        <button className="fab" onClick={() => { setShowForm(true); window.scrollTo({ top: 0 }) }} aria-label="Add contact">
          + Add contact
        </button>
      )}
    </div>
  )
}

const ContactRow = memo(function ContactRow({ contact: x, role, currentUserId, busy, selectMode, checked, onOpen, onToggle, onMark, onUndo, onTake, readOnly = false }) {
  const color = priorityOf(x.priority)?.color || x.assignedColor || '#55555f'
  const dnc = x.status === 'do_not_call'
  return (
    <div className={`rowcard contact-row${checked ? ' checked' : ''}`}
      style={{ borderLeft: `5px solid ${dnc ? 'var(--bad)' : color}` }}>
      <button className="rowcard-main" aria-pressed={selectMode ? checked : undefined}
        onClick={() => (selectMode ? onToggle(x.id) : onOpen(x.id))}>
        <div className="row-top">
          <span className="name">
            {selectMode && <span className={`select-box${checked ? ' on' : ''}`} aria-hidden="true">{checked ? '✓' : ''}</span>}
            {x.business}
          </span>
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
          ) : x.reservedForEmail ? <ReservedChip contact={x} /> : <span>Unassigned</span>}
          <FollowUpChip contact={x} />
          <ContactedChip contact={x} />
          {x.nextStep && <span>Next: {x.nextStep}</span>}
        </div>
      </button>
      {!selectMode && !dnc && (x.phone || x.email || canMark(x, role, currentUserId) || canUndo(x, role, currentUserId) || canTake(x, role, currentUserId)) && (
        <div className="contact-actions">
          {x.phone && <a className="btn small" href={telHref(x.phone)} aria-label={`Call ${x.business}`}>Call</a>}
          {x.phone && <a className="btn small" href={smsHref(x.phone)} aria-label={`Text ${x.business}`}>Text</a>}
          {!x.phone && x.email && <a className="btn small" href={`mailto:${x.email}`}>Email</a>}
          {!readOnly && canTake(x, role, currentUserId) && (
            <button className="btn small primary" disabled={busy} onClick={() => onTake(x)}>
              Take customer
            </button>
          )}
          {!readOnly && canMark(x, role, currentUserId) && (
            <button className="btn small primary" disabled={busy} onClick={() => onMark(x)}>
              Mark contacted
            </button>
          )}
          {!readOnly && canUndo(x, role, currentUserId) && x.status === 'contacted' && (
            <button className="btn ghost small" disabled={busy} onClick={() => onUndo(x)}>
              Undo contacted
            </button>
          )}
        </div>
      )}
    </div>
  )
})

function PipelineBoard({ contacts, role, currentUserId, busyIds, onOpen, onMoveRequest, onMoveStage, readOnly = false }) {
  const [dragOver, setDragOver] = useState(null)
  const byStage = useMemo(() => {
    const map = {}
    for (const s of STAGES) map[s.value] = []
    for (const x of contacts) (map[stageOf(x.status)] || map.not_contacted).push(x)
    return map
  }, [contacts])
  return (
    <div className="pipeline" role="region" aria-label="Contacts pipeline">
      {STAGES.map((stage) => (
        <PipelineColumn
          key={stage.value}
          stage={stage}
          contacts={byStage[stage.value]}
          allContacts={contacts}
          role={role}
          currentUserId={currentUserId}
          busyIds={busyIds}
          dragOver={dragOver === stage.value}
          setDragOver={setDragOver}
          onOpen={onOpen}
          onMoveRequest={onMoveRequest}
          onMoveStage={onMoveStage}
          readOnly={readOnly}
        />
      ))}
    </div>
  )
}

function PipelineColumn({ stage, contacts, allContacts, role, currentUserId, busyIds, dragOver, setDragOver, onOpen, onMoveRequest, onMoveStage, readOnly = false }) {
  const [showCount, setShowCount] = useState(30)
  const bodyRef = useRef(null)
  const sentinelRef = useRef(null)
  useEffect(() => { setShowCount(30) }, [contacts.length])
  useEffect(() => {
    const el = sentinelRef.current
    if (!el) return
    const io = new IntersectionObserver((entries) => {
      if (entries[0].isIntersecting) setShowCount((n) => n + 40)
    }, { root: bodyRef.current, rootMargin: '400px' })
    io.observe(el)
    return () => io.disconnect()
  }, [contacts.length, showCount])
  const dnc = stage.value === 'do_not_call'
  return (
    <section
      className={`pipeline-col${dnc ? ' dnc' : ''}${dragOver ? ' dragover' : ''}`}
      aria-label={`${stage.label}, ${contacts.length} contacts`}
      onDragOver={(e) => { e.preventDefault(); setDragOver(stage.value) }}
      onDragLeave={() => setDragOver(null)}
      onDrop={(e) => {
        e.preventDefault(); setDragOver(null)
        const id = Number(e.dataTransfer.getData('text/plain'))
        const dragged = allContacts.find((x) => x.id === id)
        if (!readOnly && dragged && canMove(dragged, role, currentUserId)) onMoveStage(dragged, stage.value)
      }}
    >
      <header className="pipeline-head">
        <span>{stage.label}</span>
        <span className="pipeline-total">{contacts.length}</span>
      </header>
      <div className="pipeline-body" ref={bodyRef}>
        {contacts.length === 0 && <p className="pipeline-empty">Nothing here.</p>}
        {contacts.slice(0, showCount).map((x) => (
          <PipelineCard
            key={x.id}
            contact={x}
            role={role}
            currentUserId={currentUserId}
            busy={busyIds.has(x.id)}
            onOpen={onOpen}
            onMoveRequest={onMoveRequest}
            readOnly={readOnly}
          />
        ))}
        {contacts.length > showCount && (
          <>
            <div ref={sentinelRef} aria-hidden="true" style={{ height: 1 }} />
            <button className="btn small block" onClick={() => setShowCount((n) => n + 40)}>
              Show more ({contacts.length - showCount} left)
            </button>
          </>
        )}
      </div>
    </section>
  )
}

const PipelineCard = memo(function PipelineCard({ contact: x, role, currentUserId, busy, onOpen, onMoveRequest, readOnly = false }) {
  const movable = !readOnly && canMove(x, role, currentUserId) && !busy
  return (
    <article
      className="pipeline-card"
      draggable={movable}
      onDragStart={(e) => {
        e.dataTransfer.setData('text/plain', String(x.id))
        e.dataTransfer.effectAllowed = 'move'
      }}
    >
      <button className="rowcard-main" onClick={() => onOpen(x.id)}>
        <div className="name">
          <span className="dot" style={{ background: priorityOf(x.priority)?.color || '#55555f', marginRight: 7 }} />
          {x.business}
        </div>
        <div className="row-sub">
          {[x.town, x.phone].filter(Boolean).join(' · ') || 'No phone on file'}
        </div>
        <div className="row-meta">
          {x.assignedTo ? (
            <span className="creator-chip">
              <span className="dot" style={{ background: x.assignedColor || '#8a8a94' }} />
              {x.assignedName || 'Assigned'}
            </span>
          ) : x.reservedForEmail ? <ReservedChip contact={x} /> : <span>Unassigned</span>}
          <FollowUpChip contact={x} />
          {(x.status === 'emailed' || x.status === 'called') && <span>{statusLabel(x.status)}</span>}
        </div>
      </button>
      <div className="contact-actions">
        {x.phone && x.status !== 'do_not_call' && (
          <a className="btn small" href={telHref(x.phone)} aria-label={`Call ${x.business}`}>Call</a>
        )}
        {x.phone && x.status !== 'do_not_call' && (
          <a className="btn small" href={smsHref(x.phone)} aria-label={`Text ${x.business}`}>Text</a>
        )}
        {movable && (
          <button className="btn small" onClick={() => onMoveRequest(x)} aria-label={`Move ${x.business} to another stage`}>
            Move
          </button>
        )}
      </div>
    </article>
  )
})

function StagePicker({ contact, onClose, onPick }) {
  const current = stageOf(contact.status)
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={`Move ${contact.business}`}>
      <div className="card stage-sheet">
        <h2>Move {contact.business}</h2>
        <p style={{ color: 'var(--muted)', marginTop: 0 }}>Now: {statusLabel(contact.status)}</p>
        <div className="stage-options">
          {STAGES.map((s) => (
            <button key={s.value} className={`btn${s.value === current ? ' primary' : ''}`}
              disabled={s.value === current} onClick={() => onPick(s.value)}>
              {s.label}{s.value === current ? ' (current)' : ''}
            </button>
          ))}
          <button className="btn ghost" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  )
}

function BulkAssignBar({ count, totalShown, members, onSelectAll, onCancel, onAssign }) {
  const [assignee, setAssignee] = useState('__pick')
  return (
    <div className="bulk-bar" role="region" aria-label="Bulk assign">
      <span className="bulk-count">{count} selected</span>
      <button className="btn ghost small" onClick={onSelectAll}>Select all {totalShown} shown</button>
      <select className="input bulk-select" value={assignee} aria-label="Assign selected contacts to"
        onChange={(e) => setAssignee(e.target.value)}>
        <option value="__pick" disabled>Assign to…</option>
        <option value="">Unassigned</option>
        {members.filter((m) => m.authId).map((m) => (
          <option key={m.id} value={m.authId}>{m.name || m.email}</option>
        ))}
      </select>
      <button className="btn primary small" disabled={!count || assignee === '__pick'} onClick={() => onAssign(assignee || null)}>
        Assign
      </button>
      <button className="btn ghost small" onClick={onCancel}>Cancel</button>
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
  const digits = (v) => String(v || '').replace(/\D/g, '')
  const duplicate = contacts.find((x) => {
    const sameBusiness = values.business.trim() !== '' &&
      x.business.trim().toLowerCase() === values.business.trim().toLowerCase() &&
      (x.town || '').trim().toLowerCase() === values.town.trim().toLowerCase()
    const samePhone = digits(values.phone).length >= 7 &&
      digits(x.phone) === digits(values.phone)
    const samePerson = values.person.trim() !== '' && x.person &&
      x.person.trim().toLowerCase() === values.person.trim().toLowerCase() &&
      x.business.trim().toLowerCase() === values.business.trim().toLowerCase()
    return sameBusiness || samePhone || samePerson
  })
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
            {duplicate.assignedName ? `, assigned to ${duplicate.assignedName}` : ''}
            {duplicate.contactedName ? `, contacted by ${duplicate.contactedName}` : ''}.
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

function ContactDetail({ contact, members, byAuthId, role, currentUserId, busy, error, act, patchOne, onMark, onUndo, patchContacts, refreshContacts, setError, onBack, goOrders, onMoveStage, readOnly = false }) {
  const [notes, setNotes] = useState(contact.notes || '')
  const [notesSaved, setNotesSaved] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const notesTimer = useRef(null)
  const isSales = role === 'sales'
  const assignee = contact.assignedTo ? byAuthId[contact.assignedTo] : null
  const dnc = contact.status === 'do_not_call'

  const onNotesChange = (value) => {
    if (readOnly) return
    setNotes(value); setNotesSaved(false)
    clearTimeout(notesTimer.current)
    notesTimer.current = setTimeout(async () => {
      try {
        await updateContact(contact.id, { notes: value })
        patchOne(contact.id, { notes: value })
        setNotesSaved(true)
      } catch { /* error surfaces on next action */ }
    }, 700)
  }

  const convert = () => {
    try {
      window.localStorage.setItem('hq-order-draft', JSON.stringify({
        customerName: contact.business, contactId: contact.id,
        itemDescription: '', stockItemId: '',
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
            <span className="v"><a href={telHref(contact.phone)}>{contact.phone}</a></span></div>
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
            ) : contact.reservedForEmail ? <ReservedChip contact={contact} /> : 'Unassigned'}
          </span></div>
        {contact.nextTouchDate && (
          <div className="kv"><span className="k">Follow up</span>
            <span className="v"><FollowUpChip contact={contact} /></span></div>
        )}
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
          {!readOnly && canMark(contact, role, currentUserId) && (
            <button className="btn primary" disabled={busy} onClick={() => onMark(contact)}>Mark contacted</button>
          )}
          {!readOnly && canUndo(contact, role, currentUserId) && contact.status === 'contacted' && (
            <button className="btn ghost" disabled={busy} onClick={() => onUndo(contact)}>Undo contacted</button>
          )}
          {contact.phone && !dnc && <a className="btn" href={telHref(contact.phone)}>Call</a>}
          {contact.phone && !dnc && <a className="btn" href={smsHref(contact.phone)}>Text</a>}
          {contact.email && !dnc && canMove(contact, role, currentUserId) && <a className="btn" href={`mailto:${contact.email}`}>Email</a>}
          {!readOnly && !dnc && canMove(contact, role, currentUserId) && (
            <button className="btn primary" onClick={convert}>Convert to order</button>
          )}
        </div>
      </div>

      {!contact.canEdit && (
        <Notice>{contact.reservedForEmail && !contact.assignedTo
          ? `Reserved for ${contact.reservedForName || contact.reservedForEmail}. It becomes theirs when they join the app.`
          : `This contact is assigned to ${contact.assignedName || 'another rep'}. Their notes stay private. The contacted mark above is shared so nobody calls twice.`}</Notice>
      )}
      {contact.canEdit && (<>
      <h3 className="section-title">Status</h3>
      <div className="card">
        <div className="chips" style={{ marginBottom: 0 }}>
          {CONTACT_STATUSES.map((s) => (
            <button key={s.value} className={`chip${contact.status === s.value ? ' on' : ''}`} disabled={busy || readOnly}
              onClick={() => {
                // Route through stage-move logic so the contacted
                // stamp and claiming stay consistent. Emailed/called
                // are flavours of Contacted: stamp first, then set.
                if (s.value === 'emailed' || s.value === 'called') {
                  if (!contact.contactedBy) onMoveStage(contact, 'contacted')
                  act(contact,
                    { status: s.value, lastTouch: new Date().toISOString().slice(0, 10) },
                    () => updateContact(contact.id, {
                      status: s.value,
                      lastTouch: new Date().toISOString().slice(0, 10)
                    }))
                } else {
                  onMoveStage(contact, s.value)
                }
              }}>
              {s.label}
            </button>
          ))}
        </div>
      </div>

      <h3 className="section-title">Assignment</h3>
      <div className="card">
        {isSales ? (
          contact.assignedTo === currentUserId ? (
            <>
              <p style={{ margin: '0 0 10px' }}>This one is yours.</p>
              <button className="btn ghost block" disabled={busy || readOnly}
                onClick={() => act(contact,
                  { assignedTo: null, assignedName: null, assignedColor: null },
                  () => updateContact(contact.id, { assignedTo: null }))}>
                Give back to unassigned
              </button>
            </>
          ) : dnc ? (
            <p style={{ margin: 0 }}>Do not call — this one cannot be taken.</p>
          ) : (
            <button className="btn primary block" disabled={busy || readOnly}
              onClick={() => act(contact,
                { assignedTo: currentUserId, canEdit: true,
                  assignedName: byAuthId[currentUserId]?.name || null,
                  assignedColor: byAuthId[currentUserId] ? memberColor(byAuthId[currentUserId]) : null },
                () => updateContact(contact.id, { assignedTo: currentUserId }))}>
              Take customer
            </button>
          )
        ) : (
          <Field label="Assign to">
            <select className="input" value={contact.assignedTo || ''} disabled={busy}
              onChange={(e) => {
                const assignedTo = e.target.value || null
                const next = assignedTo ? byAuthId[assignedTo] : null
                act(contact,
                  { assignedTo, assignedName: next?.name || next?.email || null,
                    assignedColor: next ? memberColor(next) : null,
                    reservedForEmail: null, reservedForName: null, reservedColor: null },
                  () => updateContact(contact.id, { assignedTo }))
              }}>
              <option value="">Unassigned</option>
              {members.filter((m) => m.authId).map((m) => (
                <option key={m.id} value={m.authId}>{m.name || m.email}</option>
              ))}
            </select>
          </Field>
        )}
      </div>

      <h3 className="section-title">Follow up</h3>
      <div className="card">
        <p style={{ marginTop: 0 }}>
          {contact.nextTouchDate
            ? <>Call back: <FollowUpChip contact={contact} /></>
            : 'No call-back date set.'}
        </p>
        <div className="btnrow" style={{ flexWrap: 'wrap' }}>
          {[['Tomorrow', 1], ['In 3 days', 3], ['Next week', 7]].map(([label, days]) => (
            <button key={label} className="btn small" disabled={busy || readOnly}
              onClick={() => {
                const d = new Date(todayEdmonton() + 'T12:00:00')
                d.setDate(d.getDate() + days)
                const value = d.toISOString().slice(0, 10)
                act(contact, { nextTouchDate: value },
                  () => updateContact(contact.id, { nextTouchDate: value }))
              }}>
              {label}
            </button>
          ))}
          <input className="input" type="date" aria-label="Pick a follow-up date"
            value={contact.nextTouchDate || ''} disabled={busy || readOnly}
            style={{ maxWidth: 190 }}
            onChange={(e) => {
              const value = e.target.value || null
              act(contact, { nextTouchDate: value },
                () => updateContact(contact.id, { nextTouchDate: value }))
            }} />
          {contact.nextTouchDate && (
            <button className="btn ghost small" disabled={busy || readOnly}
              onClick={() => act(contact, { nextTouchDate: null },
                () => updateContact(contact.id, { nextTouchDate: null }))}>
              Clear
            </button>
          )}
        </div>
      </div>

      <h3 className="section-title">Notes</h3>
      <div className="card">
        <Field label="Notes" hint={readOnly ? 'Preview — read-only.' : notesSaved ? 'Saved.' : 'Saves as you type.'}>
          <textarea className="input" readOnly={readOnly} value={notes} onChange={(e) => onNotesChange(e.target.value)}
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
                  onClick={async () => {
                    setError('')
                    patchContacts((prev) => prev.filter((x) => x.id !== contact.id))
                    onBack()
                    try { await deleteContact(contact.id) }
                    catch (e) {
                      setError(e.message || 'Could not delete. Try again.')
                      refreshContacts()
                    }
                  }}>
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
