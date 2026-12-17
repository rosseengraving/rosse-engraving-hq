import { useEffect, useRef, useState } from 'react'
import { fallbackAnswerForRole, findHelpAnswer, helpEntriesForRole, searchHelp } from '../lib/helpKB'

// Smart help chat (Sunday batch): free keyword matching in the app,
// exact short steps, and a "Go there" button to the right screen.
// No API key, no network call. Role-filtered answers.

export function HelpChat({ role = null, onNavigate }) {
  const [messages, setMessages] = useState([
    { from: 'knox', text: 'Hi, I am Knox. Ask me how to do something, or tap a question below.' }
  ])
  const [draft, setDraft] = useState('')
  const bottomRef = useRef(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [messages])

  const ask = (question) => {
    const text = (question || '').trim()
    if (!text) return
    const result = findHelpAnswer(text, role)
    const answer = result.fallback ? fallbackAnswerForRole(role) : result.entry
    setMessages((prev) => [...prev, { from: 'user', text }, { from: 'knox', answer }])
    setDraft('')
  }

  const suggestions = helpEntriesForRole(role)
    .filter((e) => [
      'record-payment', 'my-contacts', 'assign-contacts',
      'quote', 'commission', 'forgot-password', 'take-customer'
    ].includes(e.id))
    .slice(0, 6)

  return (
    <div className="help-chat">
      <div className="chat" aria-live="polite">
        {messages.map((m, i) => (
          <div key={i} className={`msg ${m.from}`}>
            {m.from === 'user' ? (
              <span>{m.text}</span>
            ) : m.answer ? (
              <Answer answer={m.answer} onAsk={ask} onNavigate={onNavigate} />
            ) : (
              <span>{m.text}</span>
            )}
          </div>
        ))}
        <div ref={bottomRef} />
      </div>

      <div className="chips">
        {suggestions.map((e) => (
          <button key={e.id} type="button" className="chip" onClick={() => ask(e.question)}>
            {e.question}
          </button>
        ))}
      </div>

      <form
        className="chat-form"
        onSubmit={(e) => { e.preventDefault(); ask(draft) }}
      >
        <input
          className="input"
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Ask how to do something"
          aria-label="Ask a help question"
        />
        <button className="btn primary" type="submit" disabled={!draft.trim()}>
          Send
        </button>
      </form>
    </div>
  )
}

function Answer({ answer, onAsk, onNavigate }) {
  return (
    <div>
      {answer.intro && <p style={{ margin: '0 0 4px' }}>{answer.intro}</p>}
      {answer.steps?.length > 0 && (
        <ol className="steps">
          {answer.steps.map((step, i) => <li key={i}>{step}</li>)}
        </ol>
      )}
      {answer.note && <p className="help-note">{answer.note}</p>}
      {answer.target && onNavigate && (
        <button
          type="button"
          className="btn small primary"
          style={{ marginTop: 8 }}
          onClick={() => onNavigate(answer.target, answer.preset || '')}
        >
          {answer.goLabel || 'Go there'}
        </button>
      )}
      {answer.topics && (
        <div className="help-topics">
          {answer.topics.map((q) => (
            <button key={q} type="button" className="chip" onClick={() => onAsk(q)}>
              {q}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// Floating help bubble, bottom right above the bottom nav on every
// screen (Landon, Dec 16). Tap opens the chat panel; Go there
// buttons close it and open the right screen.
export function HelpBubble({ role = null, onNavigate }) {
  const [open, setOpen] = useState(false)
  const go = (target, preset) => {
    setOpen(false)
    if (onNavigate) onNavigate(target, preset)
  }
  return (
    <>
      {open && (
        <div className="help-panel" role="dialog" aria-label="Help chat">
          <div className="help-panel-head">
            <strong>Help</strong>
            <button type="button" className="btn small ghost" onClick={() => setOpen(false)}>
              Close
            </button>
          </div>
          <HelpChat role={role} onNavigate={go} />
        </div>
      )}
      <button
        type="button"
        className="help-bubble"
        aria-label={open ? 'Close help' : 'Open help'}
        onClick={() => setOpen((v) => !v)}
      >
        {open ? '×' : '?'}
      </button>
    </>
  )
}

// Full Help screen: search box over every topic, plus the chat.
export default function Help({ onBack, role = null, onNavigate }) {
  const [query, setQuery] = useState('')
  const [openId, setOpenId] = useState(null)
  const results = searchHelp(query, role)
  return (
    <div>
      {onBack && (
        <div className="detail-head">
          <button className="back" onClick={onBack}>‹ Back</button>
        </div>
      )}
      <div className="screen-head">
        <h1>Help</h1>
        <p>Search a task, or ask in the chat. Short steps, no jargon.</p>
      </div>

      <input
        className="input"
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search help, like assign or payment"
        aria-label="Search help"
        style={{ marginBottom: 12 }}
      />
      {results.length === 0 ? (
        <p className="empty">No match for that. Try a shorter word, or ask in the chat below.</p>
      ) : (
        <div className="attention-list" style={{ marginBottom: 18 }}>
          {results.map((e) => (
            <div key={e.id} className="card" style={{ margin: 0 }}>
              <button
                type="button"
                className="my-contact-main"
                style={{ width: '100%' }}
                onClick={() => setOpenId(openId === e.id ? null : e.id)}
                aria-expanded={openId === e.id}
              >
                <span className="my-contact-name">{e.question}</span>
              </button>
              {openId === e.id && (
                <div style={{ marginTop: 8 }}>
                  <Answer answer={e} onAsk={() => {}} onNavigate={onNavigate} />
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <h2 className="today-h">Ask Knox</h2>
      <HelpChat role={role} onNavigate={onNavigate} />
    </div>
  )
}
