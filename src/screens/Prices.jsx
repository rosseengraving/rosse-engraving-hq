import { PRICE_LIST, PRICE_RULES } from '../lib/prices'
import { Notice } from '../components/ui'

export default function Prices() {
  return (
    <div>
      <div className="screen-head">
        <h1>Prices</h1>
        <p>Current list, CAD. Quote only these numbers.</p>
      </div>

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
