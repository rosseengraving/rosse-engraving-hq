import { useCallback, useEffect, useState } from 'react'

// Is the app already running installed (standalone window / home-screen app)?
function isStandalone() {
  if (typeof window === 'undefined') return false
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true // iOS Safari
  )
}

function isIOSDevice() {
  if (typeof window === 'undefined') return false
  return /iphone|ipad|ipod/i.test(window.navigator.userAgent)
}

// Captures the browser's install prompt (beforeinstallprompt) so the app can
// offer a plain "Install on this device" button instead of relying on the
// browser's own install icon, which most people never notice.
//
// Note: iOS Safari never fires beforeinstallprompt — iPhone users always
// install by hand (Share > Add to Home Screen), so canPrompt stays false
// there and the app shows the manual steps instead.
export function useInstallPrompt() {
  const [deferredPrompt, setDeferredPrompt] = useState(null)
  const [installed, setInstalled] = useState(() => isStandalone())
  const [dismissed, setDismissed] = useState(false)

  useEffect(() => {
    const onBeforeInstall = (e) => {
      // Stop the browser's automatic mini-prompt; we show our own button.
      e.preventDefault()
      setDeferredPrompt(e)
    }
    const onInstalled = () => {
      setInstalled(true)
      setDeferredPrompt(null)
    }
    window.addEventListener('beforeinstallprompt', onBeforeInstall)
    window.addEventListener('appinstalled', onInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall)
      window.removeEventListener('appinstalled', onInstalled)
    }
  }, [])

  // Shows the browser's install box. Returns 'accepted', 'dismissed' or
  // 'unavailable' (no prompt saved — e.g. already installed, or iOS Safari).
  const promptInstall = useCallback(async () => {
    if (!deferredPrompt) return 'unavailable'
    const event = deferredPrompt
    setDeferredPrompt(null) // a saved prompt can only be used once
    try {
      await event.prompt()
      const choice = await event.userChoice
      if (choice && choice.outcome === 'accepted') {
        setInstalled(true)
        return 'accepted'
      }
      setDismissed(true)
      return 'dismissed'
    } catch {
      setDismissed(true)
      return 'dismissed'
    }
  }, [deferredPrompt])

  return {
    canPrompt: !!deferredPrompt,
    installed,
    dismissed,
    isIOS: isIOSDevice(),
    promptInstall
  }
}
