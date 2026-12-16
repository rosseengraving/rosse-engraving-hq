import { useMemo, useState } from 'react'
import { PRICE_LIST, PRICE_RULES } from '../lib/prices'
import { QUOTE_PRODUCTS, buildQuote, quoteOptions, quoteText } from '../lib/quote'
import { money } from '../lib/format'
import { BUSINESS } from '../lib/config'
import { Field, MoneyLine, Notice } from '../components/ui'

export default function Prices({ role }) {
  return (
    <div>
      <div className="screen-head">
        <h1>Prices</h1>
        <p>Current list, CAD. Quote only these numbers.</p>
      </div>

      <QuoteCalculator role={role} />

      {PRICE_LIST.map((section) => (
        <div key={section.group}>
          <h3 className="section-title">{section.group}</h3>
          <div className="card">
            {section.lines.map(([label, price]) => (
              <div className="kv" key={label}>
                <span className="k">{label}</span>
                <span className="v">{price}</span>
              </div>
            ))}
          </div>
        </div>
      ))}

      <h3 className="section-title">Rules</h3>
      <Notice>
        {PRICE_RULES.map((rule) => (
          <div key={rule} style={{ marginBottom: 6 }}>{rule}</div>
        ))}
      </Notice>
    </div>
  )
}

function QuoteCalculator({ role }) {
  const [productId, setProductId] = useState('tumbler_business')
  const [quantity, setQuantity] = useState(25)
  const [detailed, setDetailed] = useState(false)
  const [frontBack, setFrontBack] = useState(false)
  const [extraPct, setExtraPct] = useState('')
  const [reorder, setReorder] = useState(false)
  const [copied, setCopied] = useState(false)

  const opts = quoteOptions(productId)
  const quote = useMemo(
    () => buildQuote({ productId, quantity, detailed, frontBack, reorder, extraDiscountPct: role === 'sales' ? 0 : extraPct }),
    [productId, quantity, detailed, frontBack, extraPct]
  )

  const copyQuote = async () => {
    const text = quoteText(quote, BUSINESS.name)
    try {
      if (navigator.share) await navigator.share({ title: `${BUSINESS.name} quote`, text })
      else {
        await navigator.clipboard.writeText(text)
        setCopied(true)
        setTimeout(() => setCopied(false), 2500)
      }
    } catch { /* user cancelled share */ }
  }

  return (
    <>
      <h3 className="section-title">Quote calculator</h3>
      <div className="card">
        <Field label="Product">
          <select className="input" value={productId} onChange={(e) => setProductId(e.target.value)} aria-label="Quote product">
            {QUOTE_PRODUCTS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </Field>
        <Field label="Quantity">
          <input
            className="input" type="number" min="1" step="1" inputMode="numeric"
            value={quantity} onChange={(e) => setQuantity(e.target.value)} aria-label="Quote quantity"
          />
        </Field>
        {productId === 'tumbler_business' && (
          <label className="check">
            <input type="checkbox" checked={reorder} onChange={(e) => setReorder(e.target.checked)} />
            <span className="label">Reorder — $30 a cup, no first-cup price</span>
          </label>
        )}
        {opts.detailed && (
          <label className="check">
            <input type="checkbox" checked={detailed} onChange={(e) => setDetailed(e.target.checked)} />
            <span className="label">Detailed design{productId === 'tumbler_oneoff' || productId === 'tumbler_business' ? ' (+$5 / cup)' : ''}</span>
          </label>
        )}
        {opts.frontBack && (
          <label className="check">
            <input type="checkbox" checked={frontBack} onChange={(e) => setFrontBack(e.target.checked)} />
            <span className="label">Front &amp; back (+$7 / cup)</span>
          </label>
        )}
        <Field
          label="Extra discount % (optional)"
          hint={role === 'sales'
            ? 'Discounts beyond the automatic ones go through Landon first.'
            : productId === 'metal_card'
              ? 'Cards are $2.00 flat, 5% bulk at 200+ comes off on its own. Anything extra goes here, same as on the invoice.'
              : 'Only if Landon approved it. Volume discounts below are automatic.'}
        >
          <input
            className="input" type="number" min="0" max="100" step="0.25" inputMode="decimal"
            value={role === 'sales' ? '' : extraPct} disabled={role === 'sales'} onChange={(e) => setExtraPct(e.target.value)}
            placeholder="e.g. 5" aria-label="Extra discount percent"
          />
        </Field>

        <div className="mt" aria-live="polite">
          {quote.lines.map((l) => (
            <div className="kv" key={l.label}><span className="k">{l.label}</span><span className="v">{money(l.amount)}</span></div>
          ))}
          {quote.autoDiscount > 0 && (
            <div className="kv"><span className="k">{quote.autoLabel}</span><span className="v">-{money(quote.autoDiscount)}</span></div>
          )}
          {quote.extraDiscount > 0 && (
            <div className="kv"><span className="k">Discount {quote.extraPct}%</span><span className="v">-{money(quote.extraDiscount)}</span></div>
          )}
          <MoneyLine label="Total" value={quote.total} strong />
          <div className="kv">
            <span className="k">Per {quote.product.unit}</span>
            <span className="v">{money(quote.perUnit)}</span>
          </div>
        </div>

        <button className="btn primary block" type="button" onClick={copyQuote}>
          {copied ? 'Quote copied' : 'Copy / share quote'}
        </button>
        <p className="hint" style={{ marginTop: 8 }}>
          Estimate from the price list. Custom jobs, photo work, and bring-your-own items go through Landon first.
        </p>
      </div>
    </>
  )
}
