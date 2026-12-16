import { useState } from 'react'
import InstallButton from '../components/InstallButton'

const SECTIONS = [
  {
    id: 'windows',
    title: 'Windows PC — Chrome or Edge',
    steps: [
      'Open this app in Chrome or Edge on your computer.',
      'Look at the right end of the address bar for a small icon of a computer with a down arrow, and click it. If you don’t see it, click the three dots ⋮ at the top right, then click “Install Rosse Engraving HQ”.',
      'Click “Install” in the box that pops up.',
      'Done — Rosse HQ now has its own icon on your desktop and in your Start menu, and opens like a normal app.'
    ]
  },
  {
    id: 'mac',
    title: 'Mac — Chrome or Edge',
    steps: [
      'Open this app in Chrome or Edge on your Mac.',
      'Click the install icon at the right end of the address bar (a computer with a down arrow). If you don’t see it, click the three dots ⋮ at the top right, then click “Install Rosse Engraving HQ”.',
      'Click “Install” in the box that pops up.',
      'Done — find Rosse HQ in your Applications folder or Launchpad, and open it like any other app.'
    ]
  },
  {
    id: 'iphone',
    title: 'iPhone — Safari',
    steps: [
      'Open this app in Safari (the blue compass app). This does not work from Chrome on an iPhone.',
      'Tap the Share button at the bottom — a square with an arrow pointing up.',
      'Scroll down the list and tap “Add to Home Screen”.',
      'Tap “Add” at the top right. Done — the Rosse HQ icon is now on your home screen.'
    ]
  },
  {
    id: 'android',
    title: 'Android phone or tablet — Chrome',
    steps: [
      'Open this app in Chrome on your phone or tablet.',
      'Tap the three dots ⋮ at the top right.',
      'Tap “Install app”. On some phones it says “Add to Home screen” instead — tap that.',
      'Tap “Install” in the box that pops up. Done — the Rosse HQ icon is now on your home screen.'
    ]
  }
]

// Show the steps for the device the person is actually on first.
function orderedSections() {
  const ua = window.navigator.userAgent || ''
  if (/iphone|ipad|ipod/i.test(ua)) return ['iphone', 'android', 'windows', 'mac']
  if (/android/i.test(ua)) return ['android', 'iphone', 'windows', 'mac']
  if (/macintosh|mac os x/i.test(ua)) return ['mac', 'windows', 'iphone', 'android']
  return ['windows', 'mac', 'iphone', 'android']
}

// Full "Install this app" screen: one-tap install button when the browser
// offers it, plus plain numbered steps for every device when it does not.
export default function Install({ install, onBack }) {
  const [closedPrompt, setClosedPrompt] = useState(false)
  const order = orderedSections()

  return (
    <>
      <div className="detail-head">
        <button className="back" onClick={onBack}>‹ Back</button>
      </div>

      <div className="screen-head">
        <h1>Install this app</h1>
        <p>
          Installing puts Rosse HQ on your home screen or desktop, like a normal
          app. Install once — updates load on their own after that, no reinstalling. You still need a connection to load or change orders, contacts, and stock. It is free,
          takes less than a minute, and does not change anything about your account.
        </p>
      </div>

      {install?.installed ? (
        <div className="notice">
          This app is already installed on this device — you are using the
          installed version right now.
        </div>
      ) : (
        <>
          <div className="card">
            <InstallButton install={install} onShowHelp={() => setClosedPrompt(true)} />
            {install?.canPrompt && (
              <p className="mt" style={{ marginBottom: 0 }}>
                Tap the button and then “Install” in the box that pops up.
              </p>
            )}
            {!install?.canPrompt && !closedPrompt && (
              <p className="mt" style={{ marginBottom: 0 }}>
                Your browser does not offer a one-tap install, so use the steps
                below for your device — they do the same thing.
              </p>
            )}
            {closedPrompt && (
              <p className="notice warn mt" style={{ marginBottom: 0 }}>
                The install box was closed. No problem — the steps below install
                it the same way.
              </p>
            )}
          </div>
        </>
      )}

      {order.map((id) => {
        const section = SECTIONS.find((s) => s.id === id)
        return (
          <div className="card install-device" key={section.id}>
            <h3>{section.title}</h3>
            <ol className="steps">
              {section.steps.map((step, i) => (
                <li key={i}>{step}</li>
              ))}
            </ol>
          </div>
        )
      })}

      <p className="center" style={{ color: 'var(--muted)', fontSize: 14 }}>
        To remove it later, delete the icon like any other app.
      </p>
    </>
  )
}

// (The "install box was closed" note above is shown via the button's
// onShowHelp callback, which fires when the prompt is dismissed.)
