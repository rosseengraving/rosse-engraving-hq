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
