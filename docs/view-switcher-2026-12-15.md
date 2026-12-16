# View switcher + Can we do it removed (Dec 15, 2026)

Landon asked to see what Sales sees, then refined it: switch view
for Co-owner and Sales. He also said get rid of "Can we do it".

## View switcher (owner only)

- Entry points: More → "View as Co-owner" / "View as Sales", and
  More → Settings → "View as" (Owner / Co-owner / Sales — <name>).
- Banner while previewing: "Previewing as Sales — <name>. This is
  their view. Nothing can be changed here." or "Previewing as
  Co-owner. Everything except managing people." Banner buttons
  switch between Co-owner and Sales, or Exit preview (back to
  Settings, Owner view).
- Sales preview is a real Sales member's exact view: 4-button nav
  (Today, Orders, Contacts, More), their own orders only, shared
  contact board with private notes only where Sales may read them
  (own assigned + unassigned pool), their member row and payouts,
  Prices under More, no extra-discount field.
- Co-owner preview: 5-button nav, full shop data, everything a
  co-owner can do minus owner-only controls (managing people,
  approving invites, marking commission paid). Matches
  `canManagePeople` = owner only in `src/lib/format.js`.
- Read-only in both preview modes: no add/edit/delete, payments,
  status changes, notes autosave, contact marking/moving/claiming,
  stock changes, or people changes. Write controls are hidden or
  disabled, and the write handlers themselves refuse in preview.
  Call/Text/Email links and quote copy still work (they write
  nothing). Settings sign-out becomes Exit preview.
- UI-only: auth session and RLS never change; no impersonation.
  Preview state clears on sign-out and on user switch. Sales and
  co-owner accounts never see the switcher.

## Can we do it removed

`src/screens/Turnaround.jsx` deleted; More row, route/tab id, and
the Help entry removed. A remembered old tab id lands on Today.
Verified: no "turnaround" / "can we do it" strings left in `src/`.

Version bumped to 1.2.0.

## Verification

- Stress `stress-preview.cjs` (throwaway owner + sales fixtures,
  ZZ orders/contacts): 29/29 — owner PC all three modes, banner
  switching, read-only controls, private-note scoping, owner phone
  banner fit, real Sales phone unchanged with no switcher.
- Unit tests: batch6 25/25, commission, today — all pass.
- Fixtures cleaned; counts back to 2 members, 23 orders,
  638 contacts, 14 stock items.
