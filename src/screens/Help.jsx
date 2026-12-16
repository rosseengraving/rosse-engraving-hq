import { useEffect, useRef, useState } from 'react'
import { HELP_SUGGESTIONS, fallbackAnswerForRole, findHelpAnswer } from '../lib/helpKB'

// Chat-style "Ask Knox" help screen.
// Runs entirely in the app: the local knowledge base answers, no network call.
// Accepts an optional onBack prop; when provided, a Back button shows at the top.
export default function Help({ onBack, role = null }) {
  const [messages, setMessages] = useState([
    {
      from: 'knox',
      text: "Hi, I'm Knox. Ask me how to do something in Rosse HQ, or tap a question below."
    }
  ])
  const [draft, setDraft] = useState('')
  const bottomRef = useRef(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [messages])

  const ask = (question) => {
    const text = question.trim()
    if (!text) return
    const result = findHelpAnswer(text, role)
    const answer = result.fallback ? fallbackAnswerForRole(role) : result.entry
    setMessages((prev) => [
      ...prev,
      { from: 'user', text },
      { from: 'knox', answer }
    ])
    setDraft('')
  }

  return (
    <div>
      {onBack && (
        <div className="detail-head">
          <button className="back" onClick={onBack}>‹ Back</button>
        </div>
      )}

      <div className="screen-head">
        <h1>Help</h1>
        <p>
          Ask how to do something in Rosse HQ. The answers are built into the
          app, so they work even with a bad connection.
        </p>
      </div>

      <div className="chat" aria-live="polite">
        {messages.map((m, i) => (
          <div key={i} className={`msg ${m.from}`}>
            {m.from === 'user' ? (
              <span>{m.text}</span>
            ) : m.answer ? (
              <Answer answer={m.answer} onAsk={ask} />
            ) : (
              <span>{m.text}</span>
            )}
          </div>
        ))}
        <div ref={bottomRef} />
      </div>

      <div className="chips">
        {HELP_SUGGESTIONS.map((q) => (
          <button key={q} className="chip" onClick={() => ask(q)}>
            {q}
          </button>
        ))}
      </div>

      <form
        className="chat-form"
        onSubmit={(e) => {
          e.preventDefault()
          ask(draft)
        }}
      >
        <input
          className="input"
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Ask how to do something…"
          aria-label="Ask a help question"
        />
        <button className="btn primary" type="submit" disabled={!draft.trim()}>
          Send
        </button>
      </form>
    </div>
  )
}

function Answer({ answer, onAsk }) {
  return (
    <div>
      {answer.intro && <p style={{ marginBottom: answer.steps.length ? 4 : 0 }}>{answer.intro}</p>}
      {answer.steps.length > 0 && (
        <ol className="steps">
          {answer.steps.map((step, i) => (
            <li key={i}>{step}</li>
          ))}
        </ol>
      )}
      {answer.note && <p className="help-note">{answer.note}</p>}
      {answer.topics && (
        <div className="help-topics">
          {answer.topics.map((q) => (
            <button key={q} className="chip" onClick={() => onAsk(q)}>
              {q}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
