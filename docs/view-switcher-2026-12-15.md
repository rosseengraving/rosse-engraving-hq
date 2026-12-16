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

## Update Dec 16, 2026 — preview fully usable, changes don't save

Landon: the read-only preview looked broken ("they cant make a
order or anything"). Preview is now fully usable with no saving:

- Every control that role has is visible and works: add/edit
  orders, payments, steps, notes, contact marking/moving/taking/
  assigning/adding, stock counts, quote calculator.
- Writes run against an in-memory sandbox in `src/lib/data.js`
  seeded from the real data. Supabase is never touched; banner
  reads "Preview — changes don't save."
- Switching Co-owner ↔ Sales reseeds clean. Exit preview drops
  the copy, clears half-typed drafts, and reloads real data.
- Passkey controls stay hidden in preview (they act on the
  signed-in owner's real account).
- Version 1.3.0.

Same push — contacts assignment (Landon, Dec 16):

- Owner/co-owner assign or reassign a contact from its detail
  ("Assign to") or in bulk (Select on the list, then Assign).
- Sales tap "Take customer" on an unassigned contact (row or
  detail) to make it theirs; "Give back to unassigned" releases
  it. No taking do-not-call, reserved, or another rep's customer
  — owner reassigns. RLS already enforced this; no schema change.
- Sales add contacts (+ Add contact), auto-assigned to
  themselves, with a duplicate warning by business+town, phone
  number, or person+business before saving.
- Assigned rep name and colour show on the row and detail.
- All of it works in preview locally and does not save.

Verification: `stress-preview-usable.cjs` 27/27 (owner PC preview
add order / take / add contact all vanish on exit; co-owner stock
controls present; owner single + bulk assign/unassign; Sales phone
take, no-steal, no DNC take, add contact auto-assigned, duplicate
phone warning). Unit tests batch6 25/25, today, commission pass.
Fixtures cleaned: 2 members (Landon + Wade), 23 orders,
638 contacts, 14 stock items; Wade's 10 assigned contacts intact.
