import { money, statusLabel } from '../lib/format'

export function StatusPill({ status }) {
  return <span className={`pill ${status}`}>{statusLabel(status)}</span>
}

export function MoneyLine({ label, value, strong }) {
  return (
    <div className="kv">
      <span className="k">{label}</span>
      <span className="v" style={strong ? { fontSize: 18 } : undefined}>{money(value)}</span>
    </div>
  )
}

export function Field({ label, hint, children }) {
  return (
    <div className="field">
      <label>{label}</label>
      {children}
      {hint && <div className="hint">{hint}</div>}
    </div>
  )
}

export function Notice({ children, warn }) {
  return <div className={`notice${warn ? ' warn' : ''}`}>{children}</div>
}

// Empty state with one clear next step, instead of a dead-end line
// of grey text. Title says what is empty, text says what to do.
export function EmptyState({ title, text, actionLabel, onAction }) {
  return (
    <div className="empty-state">
      <p className="empty-title">{title}</p>
      {text && <p className="empty-text">{text}</p>}
      {actionLabel && onAction && (
        <button type="button" className="btn small" onClick={onAction}>{actionLabel}</button>
      )}
    </div>
  )
}

// Loading placeholder shaped like the cards that are coming, so the
// screen does not jump when the data lands.
export function SkeletonCards({ count = 3, label = 'Loading' }) {
  return (
    <div aria-label={label} aria-busy="true">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="skeleton-card" aria-hidden="true">
          <div className="skeleton-line wide" />
          <div className="skeleton-line" />
          <div className="skeleton-line narrow" />
        </div>
      ))}
    </div>
  )
}
