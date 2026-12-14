# Contacts optimization + pipeline (Dec 14, 2026)

Landon: "add a contacts page or something and optimize it to make
efficiently smooth" + "Make it so you can apply filters to towns and
un contacted and so on. I want it kind of like a zoho pipeline"

## What was slow / clunky
- Every contact action (mark, undo, status, assign, add) called the
  app-wide refresh: orders + stock + members + board + full contacts
  refetched, ~800 ms click-to-chip measured, list re-rendered whole.
- 100 non-memoized rows in the DOM; each search keystroke re-rendered
  all of them and re-lowercased 638 x 5 fields. Search did not match
  town or category.
- `select=*` from both contact_board and contacts duplicated the
  payload (~680 KB for 638 contacts).
- No Call/Text on the row (open detail first). One mega-filter could
  not combine town + status + priority. A-Z sort, filters forgotten
  on tab switch. No indexes on contacts.

## Changes
- Optimistic in-place row updates (patchContacts); contacts-only
  refresh. Mark click-to-chip 8-14 ms in-page (was ~800 ms).
- Windowed memoized rows: 40 rendered, grows by 60 near the bottom
  (IntersectionObserver + Show more fallback). content-visibility.
- Search: precomputed lowercase haystack per contact incl. town,
  category, phone digits; deferred query so typing never blocks.
- Trimmed select columns (board shared fields + notes/next_step only).
- Combinable filters, all stacking, cross-filtered counts on every
  chip, clear-all, remembered in localStorage: scope (everyone /
  mine / unassigned / a person, owner), status multi, priority
  multi, town multi. Quick chips: To contact, Mine, Unassigned,
  Green. Green-first sort, not-yet-contacted first within colour.
- Call / Text / Mark contacted / Undo on the row and pipeline card.
- Pipeline view (List/Pipeline toggle, remembered): Not contacted ->
  Contacted -> Replied -> Quoted -> Customer, Do not call greyed
  last. Emailed/called sit in Contacted with their status shown.
  Column totals, filters narrow every column, columns windowed
  (30 + grow), horizontal snap scroll on phone. Tap Move opens a
  stage picker (phone primary); HTML5 drag on desktop. Stage moves
  keep contacted_by/at consistent: moving forward stamps first
  touch via mark_contacted (claims unassigned for a rep), moving
  back to Not contacted clears it via undo_contacted.
- Owner bulk assign: Select mode, tap rows or select all shown,
  one bulk update, optimistic with revert on failure.
- Indexes migration 20261214_contacts_indexes.sql applied live and
  verified (assigned_to, status, priority, town, lower(business),
  contacted_by); schema.sql updated. No RLS/GRANT changes.
- Contacts cleared from state on sign-out (was missing).

## Stress test
tests/stress-contacts-opt.cjs (in rosse-engraving-pwa-tests):
24/24, phone 360x800 + PC 1280x800, fresh profiles, throwaway
Sales A/B + Owner and ZZ contacts. Filter stacking + counts +
clear-all, remembered view/filters across reload, pipeline columns/
totals, tap-move forward/back, drag to Replied, town filter on
pipeline, bulk assign, add contact, isolation (other rep sees the
contacted chip, no mark/undo/move, private notes hidden).
Timings (headless): rows in DOM 100 -> 40; mark 798 ms -> 8-14 ms;
search keystroke-to-paint ~20-30 ms both (desktop CPU; the win is
fewer rows re-rendered per keystroke on a phone).
Cleanup verified: 638 contacts, 0 assigned, 0 marked, 1 member
(Landon), 24 orders. No real contact touched.

Deploy still blocked on GitHub credentials; committed locally only.
