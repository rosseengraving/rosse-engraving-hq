import { useEffect, useRef } from 'react'

// One clear Filter button + sheet, shared by Orders and Contacts.
// Landon, Dec 15, 2026: "make the filter better by having a button
// that says filter. Then choose." Search stays visible on the screen;
// every other choice lives in here. Choices are a draft until Apply,
// so closing the sheet changes nothing.

// Only one filter can be selected at a time (Landon, Dec 15, 2026),
// so the button shows that filter's name, not a count.
export function FilterButton({ activeLabel = '', onClick, label = 'Filter' }) {
  return (
    <button
      type="button"
      className={`btn filter-btn${activeLabel ? ' on' : ''}`}
      onClick={onClick}
      aria-haspopup="dialog"
      aria-label={activeLabel ? `${label}: ${activeLabel}` : label}
    >
      <span className="filter-btn-text">{activeLabel ? `${label} · ${activeLabel}` : label}</span>
    </button>
  )
}

export function FilterSheet({ title = 'Filter', applyLabel = 'Apply', onApply, onClearAll, onClose, children }) {
  const closeRef = useRef(null)

  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  useEffect(() => {
    closeRef.current?.focus()
    const onKey = (e) => { if (e.key === 'Escape') onCloseRef.current() }
    document.addEventListener('keydown', onKey)
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prevOverflow
    }
  }, [])

  return (
    <div className="modal-backdrop filter-backdrop" onClick={onClose}>
      <div
        className="filter-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="filter-sheet-head">
          <h2>{title}</h2>
          <button type="button" ref={closeRef} className="btn ghost small" onClick={onClose} aria-label="Close filter">
            Close
          </button>
        </div>
        <div className="filter-sheet-body">{children}</div>
        <div className="filter-sheet-foot">
          <button type="button" className="btn filter-clear" onClick={onClearAll}>
            Clear all
          </button>
          <button type="button" className="btn primary filter-apply" onClick={onApply}>
            {applyLabel}
          </button>
        </div>
      </div>
    </div>
  )
}

// One labelled group of choices inside the sheet. Options are big
// tap targets; `multi` groups toggle, single groups pick one.
export function FilterGroup({ label, children }) {
  return (
    <div className="filter-group">
      <div className="filter-label">{label}</div>
      <div className="chiprow wrap filter-options">{children}</div>
    </div>
  )
}

export function FilterOption({ label, count, active, onClick, dot }) {
  return (
    <button
      type="button"
      aria-pressed={Boolean(active)}
      className={`chip filter-option${active ? ' on' : ''}`}
      onClick={onClick}
    >
      {dot && <span className="dot" style={{ background: dot, marginRight: 6 }} />}
      {label}
      {count !== undefined && count !== null ? ` (${count})` : ''}
    </button>
  )
}
