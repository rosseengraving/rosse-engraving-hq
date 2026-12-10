// "Install on this device" button.
//
// - If the browser has an install prompt ready (desktop/mobile Chrome, Edge,
//   Android Chrome): shows a clear install button that triggers the prompt.
// - If the user closed the install box, or the browser has no prompt (iOS
//   Safari, already installed in some browsers): shows "How to install"
//   instead, which opens the step-by-step help — never a dead button.
// - If the app is already installed on this device: shows nothing.
//
// Props:
//   install    — the object returned by useInstallPrompt() (one shared
//                instance, owned by App, so the saved prompt is not lost)
//   small      — use the compact button size (e.g. in the top bar)
//   onShowHelp — called when the manual steps should be shown
export default function InstallButton({ install, small = false, onShowHelp }) {
  if (!install || install.installed) return null

  const handleClick = async () => {
    if (install.canPrompt) {
      const outcome = await install.promptInstall()
      // Closed the box, or the prompt was not usable: show the manual steps.
      if (outcome !== 'accepted') onShowHelp?.()
    } else {
      onShowHelp?.()
    }
  }

  return (
    <button
      type="button"
      className={`btn ${install.canPrompt ? 'primary' : 'ghost'}${small ? ' small' : ''}`}
      onClick={handleClick}
    >
      {install.canPrompt ? 'Install on this device' : 'How to install'}
    </button>
  )
}
