# Rosse Engraving HQ — Week-long polish program: findings & fixes

Working notes for the dev-branch polish program (Dec 10, 2026). Do not
publish. The live site is main; everything here is dev/sandbox until the
final version is approved.

## Phase 1 — Test rig (DONE Dec 10, 2026)

- Full Android emulator is NOT feasible on this machine: no /dev/kvm, no
  Android SDK, no adb/emulator. Not pursued.
- Playwright cannot download a browser here: the CDNs it uses are blocked
  (playwright.azureedge.net unreachable, storage.googleapis.com returns 403).
- The machine's built-in Chromium (/opt/meta-chromium/chrome, "Muse Browser")
  will NOT launch standalone: it requires a Hatch WebGL domain policy and
  exits with code 13 under Playwright.
- WORKING RIG: Selenium WebDriver + stock Firefox 162 (downloaded from
  Mozilla) + geckodriver 0.36.0 (from GitHub releases). Lives in
  ~/workspace/rosse-engraving-pwa-tests/ (browsers/firefox/, geckodriver,
  smoke-selenium.cjs). Phone viewport 360x800 with a Pixel mobile user
  agent; PC viewport 1280x800. Screenshots to /tmp/pwa-shots/.
- Limitation: geckodriver does not expose the browser console log
  ("HTTP method not allowed"), so console errors are captured by injecting
  a JS error collector into the page instead. Firefox also has no
  beforeinstallprompt, so the one-tap install prompt can only be verified
  in a real Chrome — manifest, service worker, and icons are verified here.
- Local preview server: `npm run build` then `npx vite preview --port 4173`
  in the repo; app at http://127.0.0.1:4173/rosse-engraving-hq/.

## Phase 2 — Stress-test findings

(Findings go here as testing runs. Format: [severity] screen — what happens.)

### Sign-in screen (verified Dec 10, 2026, phone + PC)
- Renders cleanly on phone (360px) and PC (1280px). Username + password
  flow shows correctly: "Use the username and password Landon gave you."
  No console errors on load. Load ~2.5s including browser start.

### Security pass (DONE Dec 10, 2026 — read-only, no code changed)
All 6 items PASS: anonymous API blocked on every table (401, no GRANT
for anon); wrong username/password fails cleanly with a plain error and
no session; no secret in repo/dist/history (only JWT present is the public
anon key in the built JS); noindex + robots.txt ship in the build AND are
already live on the main site; RLS policies read correctly for every
table; signed-out load contacts zero external hosts (Supabase only, and
only after sign-in).
Gaps found (ordered by severity):
1. HIGH — Real customer/order data in the PUBLIC GitHub repo:
   supabase/seed-data.json + seed.sql contained 22 real customer names,
   order items, totals, and real customer email addresses. FIXED in the
   working tree Dec 10 (commit 013820a): the seed is now anonymised
   (Customer A–U, customer-<letter>@example.com; structure and totals
   unchanged, 24/16/4, $5,307.25 / $4,835.25; verified by blocklist
   grep — no real name or email remains). BUT the real data remains in
   git history (old commits); fully purging it needs a history rewrite
   + force-push, a parent decision.
2. MEDIUM (unproven) — Live RLS-on state and sales/owner enforcement
   not verified by a live signed-in probe (anon 401s come from missing
   GRANTs, which would block anon even if RLS were off). Needs a signed-in
   check. Flagged for the parent.
3. LOW — Service worker caches Supabase API responses (NetworkFirst
   `supabase-api` cache). Business data can linger in Cache Storage after
   sign-out until evicted. Fix planned: clear that cache on sign-out.
4. LOW — App.jsx defaults an unknown signed-in user to role `sales` in
   the UI (server still denies them; cosmetic but misleading). Fix planned:
   show "Not on team" instead of a role label when there is no member row.
5. INFO — Anon 401 bodies name the tables (trivial; names are already
   public in schema.sql).

## Phase 3 — Fixes & polish

### Ask Knox Help feature (DONE Dec 10, 2026, commit 9db8b59)
- Built: src/lib/helpKB.js (25 entries, keyword matcher + fallback),
  src/screens/Help.jsx (chat UI, suggestion chips), App.jsx (Help tab +
  pre-sign-in "Need help? Ask Knox"), index.css (chat styles).
- Verified on phone (360px) + PC (1280px) with screenshots; 30 test
  questions all matched or fell back correctly. No layout issues.
- Fixes made during build: contractions breaking matching ("can't"),
  generic vs device-specific install entries, "set stock count" tie.
- STALE TEXT — FIXED Dec 10 (committed with the passkey work): the Add
  Person form used to say a new person could use an "email me a
  sign-in link" option — stale under username + password sign-in. It
  now says they sign in with a username and password Landon gives
  them, and the email is just contact details. People.jsx.

### Fixes queued for the fixes phase (from the security pass + Help build)
- Clear the service-worker `supabase-api` cache on sign-out (business
  data can linger in Cache Storage after sign-out on a shared device).
  FIXED Dec 10: signOut() now deletes the `supabase-api` cache
  (best-effort, sign-out proceeds even if it fails).
- App.jsx: do not default an unknown signed-in user to role `sales` in
  the UI — show "Not on team" instead (server already denies them).
  FIXED Dec 10: role is now `member?.role || null`; the header shows
  "Not on team" when there is no member row. A null role gets no
  permissions (every canX check is false for null).
- People.jsx: remove the stale "email me a sign-in link" wording in the
  Add Person form (no magic link under username + password sign-in).
  FIXED Dec 10 (committed with the passkey work): the form now says
  they sign in with a username and password Landon gives them, and the
  email is just contact details.
- People.jsx wording for the Sales view (isolation builder flag):
  header said "Everyone who can sign in to this app" while a Sales
  user sees only themselves; "What Sales can do" said "view orders"
  (now only their own). FIXED Dec 10: header now says "Your sign-in
  details." for Sales, and the card says "view their own orders and
  stock".
- NEW GAP (found while fixing the stale text): the Add Person flow only
  inserts { email, name, role } — no username and no linked auth
  account. A person added this way cannot sign in at all until their
  username + password is provisioned separately (currently only in the
  Supabase dashboard). The parent must decide: either Landon
  provisions accounts himself, or the app needs a proper "add person
  with username" flow. Do NOT build account provisioning unilaterally
  — creating auth users is security-sensitive.
- NEW NOTE (passkey builder): in supabase-js 2.120.0 the experimental
  passkey opt-in flag is deprecated and ignored — passkeys are on by
  default in the library. The pin to 2.120.0 matters more than the flag.

### HQ tracker tidy (DONE Dec 10, 2026)
- Order 14 (Fish & Game / Calvin Ell): was `done`, $363.37 balance. Now
  `picked_up`, paid in full $726.75 ($363.38 e-Transfer + $363.37 Cheque
  Dec 9). Matches the Supabase seed.
- Order 26 (Customer T dog tag): was `quote`, $16, $0 paid. Now
  `picked_up`, total $15, $15 Cash paid Dec 9. Matches the Supabase seed.
- Both verified by re-reading the HQ order list after the updates.
- Left alone on purpose (quirks carried over as-is in the seed): order 18
  total $26 vs $30 paid; order 5 payment method e-Transfer vs notes saying
  cheque; stale notes on orders 17, 22, 8 (e.g. order 22 still says the
  LOYORTY material is "NOT ordered yet" though it was ordered Dec 7 as
  BC-7957). Flag for Landon; do not silently rewrite history.

## Phase 4 — Re-test (after fixes) — DONE Dec 10, 2026

Rebuilt + re-tested the final dev build on phone (360x800) and PC
(1280x800) with the Selenium + Firefox rig:
- Sign-in screen: loads ~2.5s both viewports, renders cleanly —
  passkey button on top, username + password fallback below, no
  layout breaks, no overflow. Screenshots: /tmp/pwa-shots/
  phone-signin.png, pc-signin.png.
- Ask Knox Help: works on phone + PC — "How do I add an order?"
  and "Can we do this job?" answered correctly, fallback shows.
  Screenshots: phone-help.png, phone-help-answered.png,
  pc-help-answered.png, pc-help-fallback.png.
- Privacy re-check: signed-out load contacts zero external hosts
  (only the app origin), no data-leak words in the signed-out body,
  wrong username/password fails cleanly with the generic error and
  stays on the sign-in screen, no localStorage keys.
- Build artifacts verified: noindex in dist/index.html, robots.txt
  disallows all, manifest valid (standalone, Rosse theme), sw.js +
  registerSW.js present. Only JWT in the built JS is the public anon
  key (role "anon"); no service_role key.
- ONE NEW POLISH FIX found during the re-test: an h2 section heading
  had no bottom margin, so "OR SIGN IN WITH YOUR USERNAME AND
  PASSWORD" touched the card below it on PC. Fixed: h2 now has
  margin-bottom 10px (index.css). Rebuilt + re-screenshotted — the
  gap is now clean on PC.
- NOT testable in this environment (needs a real sign-in / real
  device): the signed-in screens (Pipeline, Stock, Turnaround,
  Review, People as owner/sales), the cache-clear-on-sign-out
  behaviour, the "Not on team" label, passkey enrollment/sign-in on
  iPhone Face ID / Android fingerprint, RLS after a passkey sign-in,
  and the Sales-account isolation test. All flagged as parent steps.

## Open items needing Landon's decision / permission

- Mom (Charlene) and Wade: Landon said WAIT on adding them as Sales.
  Do not add until he says so.
- Owner-view signed-in testing needs Landon's own session (username
  Rengrave) — no password is known to the agent and none may be created
  or reset. Sales-view and unauthenticated flows are testable; owner-only
  controls are verified by code + policy reading only.
- PASSKEYS (top priority, in progress): Supabase native passkeys
  (WebAuthn/FIDO2) as primary sign-in, username + password as fallback.
  Research verified from Supabase docs: supabase-js 2.120.0 in lockfile
  (needs 2.105.0+, no upgrade); opt-in flag
  `auth: { experimental: { passkey: true } }`; registerPasskey(),
  signInWithPasskey(), passkey.list() / .update() / .delete(). RP ID
  rosseengraving.github.io — domain is SETTLED; moving it would force
  re-enrollment of every passkey. Dashboard enablement (Authentication →
  Passkeys, RP Display Name "Rosse Engraving HQ", RP ID
  rosseengraving.github.io, Origins https://rosseengraving.github.io;
  plus CAPTCHA and password-length settings) is a PARENT/BROWSER step —
  the coordinator subagent cannot use the browser. Real-device enrollment
  and sign-in (iPhone Face ID, Android fingerprint) must be tested on a
  real phone before passkeys go near main; the headless rig has no
  authenticator and cannot do that part.
- Research-first directive (Landon, Dec 10): research everything
  properly before implementing; do not guess, do not wing it, do not ship
  anything unverified. Work continuously in the background.

## New workstreams (Dec 10, 2026 — in progress, dev only)
- PER-USER DATA ISOLATION: DONE and committed Dec 10 (commit
  013820a). Sales only sees their own orders/payments/steps and their
  own member row; owner/co-owner see everything. Adds created_by
  (uuid, DEFAULT auth.uid()) to orders, EXISTS-based RLS on
  payments/steps through the parent order, members RLS on
  auth_id = auth.uid(), sales guard trigger also blocks changing
  created_by, app sets created_by on create. Backfill SQL is in
  supabase/migrations/20261210_per_user_isolation.sql (parent runs it
  in the Supabase SQL editor; the coordinator cannot run it) — sets
  the 24 existing orders to Landon's auth id
  679c30a7-dd85-48b3-a58d-f2ad45f50c33. CORRECTION (Landon, Dec 10):
  the ONLY thing shared with everyone is stock. Members is ALSO
  per-user — a Sales user sees only their own member row (name,
  username, role); owner/co-owner see all members. current_role()
  confirmed SECURITY DEFINER, so the role lookup still works. The
  People screen for Sales therefore shows just themselves. Stock
  stays shared read for all, write owner/co-owner only. Seed
  anonymised (see the HIGH security gap above — now FIXED in the
  working tree; real data still in git history, purge is a parent
  decision). Live Sales-account test still needs a test account
  (parent step — no password may be created by the agent).
  WORDING FLAG for the fixes phase (isolation builder, not fixed):
  People.jsx header says "Everyone who can sign in to this app"
  while a Sales user now sees only themselves, and the "What Sales
  can do" card says "Sales can add orders, view orders and stock" —
  "view orders" is now wrong for Sales (only their own orders).
  Both need rewording for the Sales view.
- STOCK SHEET SYNC (bidirectional): DONE — design + job committed Dec
  10 (commit 1fefd10). "Estimate Sheet & Stock" .xlsx in Drive (file ID
  1iF-u7YBu_hblzNhXkXcbBwGNXb7TlB-6), "Materials Inventory" tab (6 rows:
  Business Card Blanks 100, Slate Coasters 29, Cups / Tumblers 30, Key
  Chain Blanks 19 REORDER, Pen Blanks 8, Coaster holder 3 REORDER).
  KEY FINDING: the sheet is an .xlsx, not a native Google Sheet — the
  Sheets API refuses it outright. Step zero is a one-time conversion
  to a native Sheet (original untouched, then archived). Then a
  scheduled GitHub Actions job every 15 min runs a zero-dependency
  Node script (scripts/stock-sync/sync.mjs) comparing the Sheet
  (B4:L17) + Supabase stock_items against a stock_sync_state baseline
  table, applying one-sided changes only. Tumblers: sheet total = sum
  of app colours; sheet→app tumbler changes are flagged, never
  guessed/split. Conflicts: nothing written to either side until a
  human makes one side match. Deletes never synced. Credentials from
  env vars / Actions secrets only. 19/19 offline tests pass. Live
  end-to-end testing still needs (parent steps): the converted Sheet,
  a Google service account (Editor on the Sheet), the Supabase
  service key in Actions secrets, the baseline migration applied,
  and the sheet (30) vs app (31) tumbler mismatch settled by hand
  (app is newer — set the sheet to 31) before --init-baseline. Do not
  change the sheet's format or tabs.

## Phase 1 — Test rig (DONE Dec 10, 2026)

## New workstream — Request-access onboarding (Dec 10, 2026, dev only, UNCOMMITTED)

Landon: a person requests access, he verifies with his email, then the
person gets a page to set their own username and password. Built on dev,
NOT pushed to main, NOT live. Full design + setup checklist in
docs/request-access-design.md.

Flow: (1) "Request access" on the sign-in screen (name, email, role
Sales default / Co-owner) inserts a pending row in `access_requests`.
(2) The `access-requests` Edge Function emails Landon a link that
deep-links to the request in People (`#access-request=<id>`); the link
does NOT approve by itself — Landon must be signed in as owner and tap
Approve. (3) Approve sends a Supabase invite email; the invitee clicks
it, lands on the Setup screen, picks a username and sets a password.
The Edge Function moves their sign-in email to <username>@rosse-hq.local
(so username sign-in works, like Landon's account), creates their
member row (real email, username, auth_id, approved role), and marks
the request completed. Landon never sees or sets a password. The owner
can also invite directly from People ("+ Invite person"). Public
sign-ups must be turned OFF in the dashboard so this is the only way in.

Files: supabase/migrations/20261210_access_requests.sql (table + RLS),
supabase/functions/access-requests/ (index.ts, lib.ts, test.mjs),
src/screens/Setup.jsx (new), Auth.jsx (request form; sign-in accepts
username OR email), People.jsx (pending requests + invite), App.jsx
(member lookup by auth id first — fixes Landon's lookup; Setup mode;
deep link), data.js (request-access functions), helpKB.js, README.md.

Tested: build passes; Edge Function lib 6/6 Node tests pass; headless
rig 8/8 phone + 8/8 PC for the request form (renders, validates,
fails gracefully with no table yet, no crash); smoke test still passes.
SQL reviewed, not run against the live DB. Edge Function syntax-checked.

NOT yet verified (needs real email/phone + deployment): end-to-end
request → email → approve → invite → setup; invite expiry; passkey
after setup; Landon's Owner lookup in the app. Setup steps (migration,
deploy function, Resend key, dashboard settings) are in
docs/request-access-design.md § "Setup the parent agent still has to do".

CONCURRENT WORK WARNING: the stock reservation feature is being built
on the same dev branch at the same time. src/lib/data.js and
supabase/schema.sql contain BOTH this work and the stock reservation
work (stock_item_id, stock_availability, fulfilment trigger), and
Pipeline/Stock/Turnaround + supabase/migrations/20261210_stock_reservation.sql
are the stock reservation subagent's. This workstream was deliberately
LEFT UNCOMMITTED so as not to commit the other subagent's unfinished
work or a mixed state. The parent should commit once both are done.
