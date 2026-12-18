// Smart help chat knowledge base (Sunday batch, Dec 20, 2026).
// Free keyword matching in the app: no API key, no network call.
// Plain short steps, 2-4 per answer, no jargon. Each entry can
// carry a "Go there" target so the chat button opens the right
// screen. Role-filtered: Sales never sees manager-only topics.

const ALL = ['owner', 'co_owner', 'sales']
const MANAGERS = ['owner', 'co_owner']
const OWNER = ['owner']

export const HELP_ENTRIES = [
  { id: 'record-payment', question: 'How do I record a payment?', roles: ALL,
    keywords: ['payment', 'record payment', 'paid', 'money in', 'e-transfer', 'etransfer', 'deposit', 'balance'],
    steps: ['Tap Orders, then tap the order.', 'Scroll to "Record a payment".', 'Type the amount, pick how they paid, and tap "Record payment". The note is optional.'],
    target: 'pipeline', preset: 'owing', goLabel: 'Go to orders owing' },
  { id: 'assign-contacts', question: 'How do I assign contacts to someone?', roles: MANAGERS,
    keywords: ['assign', 'assign contacts', 'give contacts', 'assign 10', 'assign ten', 'who works', 'reassign'],
    steps: ['One at a time: tap Contacts, tap the business, then use "Assign to".', 'Several at once: tap Contacts, tap Select, tick them, then Assign.', 'Or tap More, then People, and use "Assign 10 contacts" on a Sales person for the next 10 green ones.'],
    target: 'contacts', preset: '', goLabel: 'Go to contacts' },
  { id: 'take-customer', question: 'How do I take a customer?', roles: ALL,
    keywords: ['take customer', 'take a customer', 'claim', 'unassigned', 'my customer', 'make it mine'],
    steps: ['Tap Contacts.', 'Find an unassigned business and tap "Take customer".', 'It is yours now and shows under My contacts on Today.'],
    target: 'contacts', preset: 'unassigned', goLabel: 'Go to unassigned' },
  { id: 'add-contact', question: 'How do I add a contact?', roles: ALL,
    keywords: ['add contact', 'new contact', 'add a business', 'new customer', 'add customer'],
    steps: ['Tap Contacts, then "+ Add contact".', 'Fill in the business and phone. The rest is optional.', 'Tap "Save contact". Sales contacts you add are assigned to you.'],
    target: 'contacts', preset: '', goLabel: 'Go to contacts' },
  { id: 'my-contacts', question: 'Where are my contacts?', roles: ALL,
    keywords: ['my contacts', 'assigned to me', 'my customers', 'who do i call', 'call list'],
    steps: ['Tap Today. "My contacts" lists the customers assigned to you.', 'Call and Text are right on each row.', 'Tap a business to open it for notes and status.'],
    target: 'today', preset: '', goLabel: 'Go to Today' },
  { id: 'contacts', question: 'How do contacts work?', roles: ALL,
    keywords: ['contacts', 'contact', 'leads', 'mark contacted', 'follow up', 'colours', 'green', 'yellow'],
    steps: ['Green is should contact, yellow is could contact, blue is already contacted, red is do not contact.', 'After you contact them, tap "Mark contacted" so nobody calls twice.', 'Tap Filter to see one group at a time: town, status, colour, follow-up, or who is working it.'],
    target: 'contacts', preset: '', goLabel: 'Go to contacts' },
  { id: 'add-order', question: 'How do I add an order?', roles: ALL,
    keywords: ['add order', 'new order', 'create order', 'take an order', 'new customer order', 'customer contact info', 'add customer to order'],
    steps: ['Tap Orders, then "+ Add order".', 'Type the customer, what they want, and how many.', 'New customer? Tick "New customer" and add their phone, email, and town. They are saved in Contacts and linked to the order.', 'Tap "Save order". Landon prices Sales orders.'],
    target: 'pipeline', preset: 'add', goLabel: 'Go to add order' },
  { id: 'find-order', question: 'How do I find an order?', roles: ALL,
    keywords: ['find order', 'search order', 'overdue', 'not priced', 'filter orders', 'past orders', 'picked up orders', 'old orders', 'completed orders'],
    steps: ['Orders opens on open orders only. Picked-up and cancelled orders are under Filter, then Past orders.', 'Searching from the open list also finds past orders.', 'Or tap Filter and pick one: Open orders, Past orders, Overdue, Balance owing, or a status.'],
    target: 'pipeline', preset: 'open', goLabel: 'Go to orders' },
  { id: 'change-status', question: 'How do I change an order status?', roles: ALL,
    keywords: ['status', 'in production', 'done', 'picked up', 'cancelled', 'move order'],
    steps: ['Tap Orders, then tap the order.', 'Tap the status button for where the job is now.'],
    target: 'pipeline', preset: 'open', goLabel: 'Go to orders' },
  { id: 'quote', question: 'How do I quote a job?', roles: ALL,
    keywords: ['quote', 'calculator', 'price', 'how much', 'cost', 'discount', 'prices'],
    steps: ['Tap Prices (Sales: Quote a job on Today).', 'Pick the product, type the quantity, tick Detailed or Front & back if they apply.', 'Tap "Copy / share quote" and send the text to the customer.'],
    note: 'Metal cards are $2.00 flat. Custom or photo work goes through Landon first.',
    target: 'prices', preset: '', goLabel: 'Go to prices' },
  { id: 'view-as-sales', question: 'How do I see what Sales sees?', roles: OWNER,
    keywords: ['view as sales', 'see what sales sees', 'preview', 'what does wade see', 'co-owner view'],
    steps: ['Tap More, then "View as Sales" or "View as Co-owner".', 'You land on their Today screen. Everything works, but changes do not save.', 'Tap "Exit preview" in the top banner to go back.'],
    target: 'more', preset: '', goLabel: 'Go to More' },
  { id: 'check-stock', question: 'How do I check stock?', roles: ALL,
    keywords: ['stock', 'how many left', 'blanks', 'available', 'reserved'],
    steps: ['Tap Check stock on Today, or More, then Stock.', 'Colours are grouped under one item. Tap it to see each colour.', 'Available is what you can promise. Open orders reserve blanks.'],
    target: 'stock', preset: '', goLabel: 'Go to stock' },
  { id: 'set-stock-count', question: 'How do I set a stock count?', roles: MANAGERS,
    keywords: ['set count', 'count stock', 'stock count', 'update stock', 'recount'],
    steps: ['Tap More, then Stock.', 'Tap the item to open its colours.', 'Tap "Set count" on the colour, type the real number, and save.'],
    target: 'stock', preset: '', goLabel: 'Go to stock' },
  { id: 'commission', question: 'How does commission work?', roles: ALL,
    keywords: ['commission', 'my cut', 'what do i earn', 'earned', '15%', '10%'],
    steps: ['15% on a new customer first order, 10% on repeats.', 'Tap More, then Review, to see what is owed, paid, and pending.', 'Owed means the customer paid in full. Pending means they have not yet.'],
    target: 'review', preset: '', goLabel: 'Go to Review' },
  { id: 'add-person', question: 'How do I invite a person?', roles: OWNER,
    keywords: ['invite', 'invite a person', 'add person', 'add someone', 'new team member', 'add user'],
    steps: ['Tap More, then People.', 'Tap "+ Invite person", type their email and name, pick the role.', 'Tap "Send invite". They set up their own username and password from the email.'],
    target: 'people', preset: '', goLabel: 'Go to People' },
  { id: 'remove-person', question: 'How do I remove a person?', roles: OWNER,
    keywords: ['remove person', 'remove someone', 'delete user', 'kick off'],
    steps: ['Tap More, then People.', 'Tap "Remove" next to their name, then "Yes, remove".'],
    target: 'people', preset: '', goLabel: 'Go to People' },
  { id: 'forgot-password', question: 'I forgot my password', roles: ALL,
    keywords: ['forgot password', 'forgot my password', 'reset password', 'locked out', 'cant sign in', "can't sign in", 'password wrong'],
    steps: ['Check the username is right. It is not your email unless you were invited by email.', 'Try Face ID or fingerprint if you set it up on this device.', 'Still stuck? Ask Landon. He can send a fresh setup link from People.'],
    target: 'settings', preset: '', goLabel: 'Go to Settings' },
  { id: 'today-screen', question: 'What is the Today screen?', roles: ALL,
    keywords: ['today', 'home', 'dashboard', 'needs attention'],
    steps: ['"Needs attention" is what to do first: overdue, due today, follow-ups, balances owing.', '"My contacts" is your assigned customers with Call and Text.', 'Tap any row and it opens that list already filtered.'],
    note: 'Sales only sees their own orders and follow-ups, and does not get stock alerts.',
    target: 'today', preset: '', goLabel: 'Go to Today' },
  { id: 'money-bookkeeping', question: 'How does Money and bookkeeping work?', roles: OWNER,
    keywords: ['money', 'bookkeeping', 'income', 'expenses', 'refunds', 'receipts', 'approve entry'],
    steps: ['Tap More, then Money. Owner only.', 'Email receipts and quote requests arrive under Needs your approval. Check, then Approve.', 'Use + Add entry for cash or anything email missed.'],
    note: 'Bank Transfer means e-Transfer, Credit Card means Card, Check means Cheque.',
    target: 'money', preset: '', goLabel: 'Go to Money' },
  { id: 'backup-export', question: 'How do I back up or export?', roles: ALL,
    keywords: ['backup', 'export', 'csv', 'download', 'spreadsheet'],
    steps: ['Tap More, then Review.', 'Scroll to "Backup and downloads" and pick what you need.'],
    target: 'review', preset: '', goLabel: 'Go to Review' },
  { id: 'install-app', question: 'How do I install the app?', roles: ALL,
    keywords: ['install', 'home screen', 'add to phone', 'app on my pc', 'desktop'],
    steps: ['Phone: open the app link, then Share, then Add to Home Screen.', 'Computer: open the app link in Chrome or Edge and click the install icon in the address bar.', 'Install once. Updates load on their own.'],
    target: 'install', preset: '', goLabel: 'Go to install help' },
  { id: 'sign-out', question: 'Where is sign out?', roles: ALL,
    keywords: ['sign out', 'log out', 'settings', 'version'],
    steps: ['Tap More, then Settings. Sign out is at the bottom.', 'The app also signs you out after 10 quiet minutes.'],
    target: 'settings', preset: '', goLabel: 'Go to Settings' },
  { id: 'offline', question: "The app won't load", roles: ALL,
    keywords: ['wont load', "won't load", 'offline', 'no connection', 'blank screen', 'not working', 'frozen'],
    steps: ['Check Wi-Fi or mobile data is on.', 'Close the app fully and open it again.', 'Still stuck? Tell Landon what you see on the screen.'],
    target: 'today', preset: '', goLabel: 'Go to Today' },
  { id: 'delete-order', question: 'How do I delete an order?', roles: MANAGERS,
    keywords: ['delete order', 'remove order', 'get rid of an order'],
    steps: ['Tap Orders, then tap the order.', 'Scroll to the bottom and tap "Delete order", then "Yes, delete".'],
    note: 'This cannot be undone. If the job was called off, set it to Cancelled instead.',
    target: 'pipeline', preset: 'open', goLabel: 'Go to orders' }
]

export const helpEntriesForRole = (role) =>
  HELP_ENTRIES.filter((e) => !role || e.roles.includes(role))

export const HELP_SUGGESTIONS = [
  'How do I record a payment?',
  'Where are my contacts?',
  'How do I assign contacts to someone?',
  'How do I quote a job?',
  'How does commission work?',
  'I forgot my password'
]

export function normalize(text) {
  return (text || '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

const STOPWORDS = new Set([
  'how', 'do', 'i', 'a', 'an', 'the', 'to', 'my', 'can', 'we', 'this', 'it',
  'on', 'in', 'of', 'for', 'is', 'me', 'what', 'does', 'are', 'you', 'your',
  'if', 'when', 'with', 'from', 'and', 'or', 'be', 'at', 'by', 'where'
])

function scoreEntry(entry, text, words) {
  let score = 0
  for (const raw of entry.keywords) {
    const kw = normalize(raw)
    if (!kw) continue
    if (kw.includes(' ')) {
      if (text.includes(kw)) score += 4
    } else if (words.includes(kw)) {
      score += 2
    }
  }
  for (const w of normalize(entry.question).split(' ')) {
    if (w && !STOPWORDS.has(w) && words.includes(w)) score += 1
  }
  return score
}

// Ranked matches for a typed question, role-filtered.
export function searchHelp(rawText, role = null) {
  const text = normalize(rawText)
  if (!text) return helpEntriesForRole(role)
  const words = text.split(' ')
  return helpEntriesForRole(role)
    .map((entry) => ({ entry, score: scoreEntry(entry, text, words) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((x) => x.entry)
}

export function findHelpAnswer(rawText, role = null) {
  const matches = searchHelp(rawText, role)
  if (matches.length === 0) return { fallback: true, entry: null }
  return { fallback: false, entry: matches[0] }
}

export const FALLBACK_ANSWER = {
  id: 'fallback',
  question: '',
  intro: "I don't know that one. Ask Knox, or try one of these:",
  steps: [],
  topics: HELP_SUGGESTIONS
}

export const fallbackAnswerForRole = (role) => ({
  ...FALLBACK_ANSWER,
  topics: HELP_SUGGESTIONS.filter((q) =>
    helpEntriesForRole(role).some((e) => e.question === q))
})
