// "Ask Knox" help knowledge base.
//
// Runs entirely in the app: no API key, no network call, no extra cost.
// Just a local list of answers plus simple keyword matching.
//
// Voice: plain, direct, no fluff, step by step. Short sentences.
// A non-technical person must understand instantly. No em dashes, no jargon.
//
// Each entry:
//   id       - stable key
//   question - the way a user would ask it (shown in suggestion chips / fallback)
//   keywords - words and phrases to match on (lowercase, no punctuation)
//   intro    - one plain line that frames the answer
//   steps    - ordered steps, in the order the person does them
//   note     - optional short extra line (a limit, a warning, a who-can-do-it)

export const HELP_ENTRIES = [
  { id:'money-bookkeeping', question:'How does Money and bookkeeping work?', keywords:['money','bookkeeping','income','expenses','refunds','receipts','email drafts','approve entry'], intro:'Owner only. Sales and co-owner do not see Money.', steps:['Tap More, then Money.','Pick a month to see income, expenses after refunds, net, categories, and entries.','Email receipts and quote requests arrive under Needs your approval. Check the exact entry, edit if needed, then Approve. Nothing counts before approval.','Use + Add entry for cash or anything email missed. Download CSV exports the entries shown.'], note:'Bank Transfer means e-Transfer, Credit Card means Card, and Check means Cheque, matching the old sheet.' },
  {
    id: 'today-screen',
    question: 'What is the Today screen?',
    keywords: ['today', 'home', 'dashboard', 'needs attention', 'overdue', 'follow up due', 'my contacts', 'assigned to me', 'my customers'],
    intro: '',
    steps: [
      'Today is the home screen. "Needs attention" lists overdue orders, orders due today, follow-ups due, orders not priced, and balances owing. Owner and co-owner also see stock running low.',
      'Tap any row and it opens that list already filtered to just those items.',
      '"My contacts" lists the customers assigned to you, with Call and Text right on each row. Tap a business to open it. Owner and co-owner with nothing assigned to them see the team split instead.',
      'The boxes under "At a glance" are open orders, in production, due in 3 days, and balance owing. They tap through too.',
      'Quick actions start an order, open the quote calculator, the call list, or stock.'
    ],
    note: 'Sales only sees their own orders and follow-ups here, and does not get stock alerts.'
  },
  {
    id: 'settings-screen',
    question: 'Where are settings and sign out?',
    keywords: ['settings', 'profile', 'account', 'version', 'sign out', 'log out'],
    intro: '',
    steps: [
      'Tap More, then Settings.',
      'It shows your name, email, and role, plus the app version.',
      'Sign out is at the bottom. The app also signs you out on its own after 10 quiet minutes.'
    ],
    note: 'Updates load on their own when you open the app. There is nothing to reinstall.'
  },
  {
    id: 'view-as-sales',
    question: 'How do I see what Co-owner or Sales sees?',
    keywords: [
      'view as sales', 'see what sales sees', 'preview sales', 'sales view',
      'what does wade see', 'check sales screen', 'impersonate'
    ],
    intro: 'Owner only. Preview shows the app exactly as that role sees it.',
    steps: [
      'Tap More at the bottom, then Settings.',
      'Under "View as", tap Co-owner or Sales for the person you want to check.',
      'You land on their Today screen, with their orders, contacts, and menus. A banner at the top says you are previewing, and you can switch between Co-owner and Sales right from the banner.',
      'Everything works in preview — add an order, mark a contact, change stock — exactly as it would for them.',
      'Tap "Exit preview" in the banner to go back to your own view.'
    ],
    note: 'Changes in preview do not save. Anything you add or change while previewing is thrown away when you exit, and the Sales person is not signed in or notified.'
  },
  {
    id: 'quote-calculator',
    question: 'How do I quote a job?',
    keywords: ['quote', 'calculator', 'price', 'how much', 'cost', 'discount'],
    intro: '',
    steps: [
      'Tap Prices (Sales: More, then Prices, or Quote a job on Today). The quote calculator is at the top.',
      'Pick the product, type the quantity, and tick Detailed or Front & back if they apply.',
      'Volume discounts come off on their own where they apply: cups, coasters, coaster sets, and keychains.',
      'Metal cards are $2.00 flat. A bulk discount goes in the Extra discount box, same as on the invoice. Ask Landon before promising one.',
      'Tap "Copy / share quote", then paste or send the text to the customer.'
    ],
    note: 'Custom work, photo work, and bring-your-own items go through Landon first.'
  },
  {
    id: 'find-order',
    question: 'How do I find an order?',
    keywords: ['find order', 'search order', 'sort', 'overdue', 'balance owing', 'not priced', 'filter orders'],
    intro: '',
    steps: [
      'On the Orders tab, type a customer, item, or note in the search box.',
      'Tap Filter, then choose one: Open, Overdue, Balance owing, Not priced, or a status. Only one filter at a time; picking a new one replaces the old. The Filter button shows the one that is on.',
      'Tap "Show ... orders" to apply your pick. Sort by is in the same Filter panel: newest, due soonest, largest balance first, or customer A to Z. To reset, tap Filter, Clear all, then Show. Clear the search box separately. The app remembers your pick.',
      'Open an order and scroll to "This customer" to see their other orders, or start a new order for them.'
    ],
    note: 'A Sales account only sees its own orders here.'
  },
  {
    id: 'backup-export',
    question: 'How do I back up or export the data?',
    keywords: ['backup', 'export', 'csv', 'download', 'spreadsheet'],
    intro: '',
    steps: [
      'Tap More, then Review, and scroll to "Backup and downloads".',
      '"Orders spreadsheet" downloads the orders you can see as a spreadsheet file.',
      '"Full backup file" downloads everything you can see in one file. Keep it somewhere safe, like Drive.',
      'Owner and co-owner also get a Contacts spreadsheet button.'
    ],
    note: 'An export only contains what your account can already see in the app.'
  },
  {
    id: 'contacts',
    question: 'How do contacts work?',
    keywords: [
      'contact', 'contacts', 'lead', 'leads', 'call list', 'mark contacted',
      'contacted', 'add contact', 'new contact', 'who called', 'follow up', 'follow-up', 'call back', 'reserved'
    ],
    intro: '',
    steps: [
      'Tap the Contacts tab. Green is should contact, yellow is could contact, blue is already contacted, red is do not contact.',
      'Call, Text, and Mark contacted are right on each row. Tap a business to open it for notes and status.',
      'Tap Filter, then choose one: town, status, priority colour, follow-up, or who is working it. Only one filter at a time; picking a new one replaces the old. Tap "Show ... contacts" to apply. To reset, tap Filter, Clear all, then Show. Clear the search box separately. The app remembers your pick.',
      'Pipeline view shows the same contacts as stage columns: Not contacted, Contacted, Replied, Quoted, Customer. Tap Move on a card to change its stage.',
      'After you contact them, tap "Mark contacted". Everyone on the team sees your name and the date on that contact, so nobody calls twice.',
      'Tapped it by mistake? Tap "Undo contacted".',
      'To add a business, tap "+ Add contact". Type the town if it is not listed. Sales contacts you add are assigned to you. If the business, phone number, or person is already in contacts, the app warns you before saving a duplicate.',
      'Sales: tap "Take customer" on an unassigned contact to make it yours. You cannot take a do-not-call, a reserved contact, or another rep\'s customer — Landon reassigns those.',
      'Owner and co-owner: open a contact and use "Assign to" to give it to a rep or move it, or tap Select on the list to assign several at once. The rep\'s name and colour show on the contact.',
      'Need to call back later? Open the contact and set a follow-up date under Follow up. Overdue and due-today follow-ups are under Filter, with a count on the Contacts tab.',
      'A contact marked "Reserved for" someone is held for a person who has not joined the app yet. It becomes theirs when they finish setup.'
    ],
    note: 'Notes on contacts assigned to you are private to you, Landon, and a co-owner. Notes on unassigned contacts can be seen by Sales users who can work that contact.'
  },
  {
    id: 'add-order',
    question: 'How do I add an order?',
    keywords: [
      'add order', 'new order', 'create order', 'take an order', 'take a order',
      'add a order', 'add an order', 'enter an order', 'put in an order',
      'add', 'order', 'new job', 'customer order'
    ],
    intro: '',
    steps: [
      'Tap the Orders tab at the bottom.',
      'Tap the "+ Add order" button.',
      'Type the customer name, the item, and how many they want.',
      'If you are the owner or co-owner, type the total price too. If you are Sales, leave the price out. Landon adds it later.',
      'Add a due date and any notes if you need to, then tap "Save order".'
    ],
    note: 'The order shows up on the Orders list right away, with the status Quote.'
  },
  {
    id: 'record-payment',
    question: 'How do I record a payment?',
    keywords: [
      'record payment', 'record a payment', 'log a payment', 'payment', 'paid',
      'took money', 'got paid', 'cash', 'e-transfer', 'etransfer', 'cheque',
      'card payment', 'deposit', 'part payment', 'pay', 'money in', 'mark paid'
    ],
    intro: '',
    steps: [
      'Tap the Orders tab and tap the order to open it.',
      'Scroll down to "Record a payment".',
      'Type the amount in dollars.',
      'Pick how they paid: e-Transfer, Cash, Card, or Cheque.',
      'Add a note if you want to, like an e-Transfer reference, then tap "Record payment".'
    ],
    note: 'The paid total and the balance owing update right away. When nothing is left owing, the order says "Paid in full".'
  },
  {
    id: 'change-status',
    question: 'How do I change an order\'s status?',
    keywords: [
      'change status', 'change the status', 'status', 'mark as paid', 'mark done',
      'move to production', 'in production', 'awaiting payment', 'picked up',
      'cancel order', 'cancel an order', 'cancelled', 'paid ready', 'quote status',
      'update status', 'set status'
    ],
    intro: 'Here is how to change an order\'s status.',
    steps: [
      'Tap the Orders tab and tap the order to open it.',
      'Find the Status buttons.',
      'Tap the new status. It saves right away.'
    ],
    note: 'The statuses are Quote, Awaiting payment, Paid - ready to start, In production, Done, Picked up, and Cancelled. Anyone on the team can change a status.'
  },
  {
    id: 'check-stock',
    question: 'How do I check stock?',
    keywords: [
      'check stock', 'how much stock', 'stock left', 'on hand', 'how many tumblers',
      'how many cups', 'blanks left', 'stock', 'what do we have', 'inventory',
      'how many do we have', 'do we have any'
    ],
    intro: '',
    steps: [
      'Tap Check stock on Today, or More, then Stock.',
      'Each item shows its colour and a big number under "On hand". That number is how many you have right now.'
    ],
    note: 'Everyone on the team can see stock. Only the owner or co-owner can change it.'
  },
  {
    id: 'set-stock-count',
    question: 'How do I set a stock count?',
    keywords: [
      'set stock count', 'set count', 'set the count', 'set the stock count',
      'correct stock', 'count',
      'fix stock', 'stock number wrong', 'count is wrong', 'count wrong',
      'adjust stock', 'change stock count', 'update stock', 'change the count'
    ],
    intro: '',
    steps: [
      'Tap Check stock on Today, or More, then Stock.',
      'Find the item, then tap "Set count..." under it.',
      'Type the true number you have on hand.',
      'Tap "Set".'
    ],
    note: 'Only the owner or co-owner can set counts. Sales sees stock read-only. To go up or down by one, use the + and - buttons instead.'
  },
  {
    id: 'add-stock-item',
    question: 'How do I add a stock item?',
    keywords: [
      'add stock', 'add stock item', 'new stock', 'new blank', 'add a blank',
      'add item to stock', 'add tumbler', 'add a tumbler', 'add coaster',
      'new item', 'stock item'
    ],
    intro: '',
    steps: [
      'Tap Check stock on Today, or More, then Stock.',
      'Tap the "+ Add stock item" button.',
      'Type the item, like "20oz tumbler".',
      'Type the colour, like "Black".',
      'Type how many you have on hand, then tap "Save stock".'
    ],
    note: 'Only the owner or co-owner can add stock. If you are Sales, ask Landon to add it.'
  },
  {
    id: 'review',
    question: 'How do I read the monthly review?',
    keywords: [
      'monthly review', 'review', 'month totals', 'how much did we make',
      'income', 'this month', 'money in', 'sales this month', 'month',
      'how much money', 'made this month', 'how are we doing', 'totals',
      'how much did we earn', 'money', 'monthly'
    ],
    intro: '',
    steps: [
      'Tap More at the bottom, then Review.',
      'Pick the month you want to look at.',
      'Read the top numbers: income for the month, orders made, orders finished, and money still owed.'
    ],
    note: 'Income counts on the day the payment came in, not the day the order was made.'
  },
  {
    id: 'add-person',
    question: 'How do I add a person to the team?',
    keywords: [
      'add person', 'add a person', 'add team', 'new person', 'new team member',
      'add someone', 'invite', 'add a team member', 'add user', 'new user',
      'add mom', 'add sales', 'invite person', 'invite someone', 'send invite'
    ],
    intro: '',
    steps: [
      'Owner only. Tap More at the bottom, then People.',
      'Tap the "+ Invite person" button.',
      'Type their name and their email.',
      'Pick their role: Owner, Co-owner, or Sales.',
      'Tap "Send invite". They get an email from hq@rosseengraving.ca to set up their own username and password. If it does not arrive, tell them to check spam or junk, or use "Get setup link" under "Invites sent" and send them the link yourself.',
      'The app confirms "Invite sent" and lists it under "Invites sent" under More, then People, until they finish setting up.'
    ],
    note: 'You never see or set their password. They pick it themselves. They can also ask for access themselves from the sign-in screen, and you approve them under More, then People. An invite you sent by mistake can be cancelled under "Invites sent".'
  },
  {
    id: 'request-access',
    question: 'How do I ask for access to the app?',
    keywords: [
      'request access', 'ask for access', 'get access', 'join the team',
      'request', 'ask to join', 'new account', 'create account', 'sign up',
      'signup', 'register', 'i need access', 'need access', 'get an account',
      'how do i join', 'join', 'access'
    ],
    intro: '',
    steps: [
      'Open the app and go to the sign-in screen.',
      'Tap "Don\'t have an account? Request access".',
      'Type your name and your email.',
      'Pick what you need to do: Sales or Co-owner.',
      'Tap "Send request". Landon gets an email about it.'
    ],
    note: 'Landon reviews every request. If he approves, you get an email from hq@rosseengraving.ca to set up your own username and password. Check spam or junk if you do not see it. Until then you cannot sign in.'
  },
  {
    id: 'roles',
    question: 'What can each role do?',
    keywords: [
      'roles', 'role', 'owner', 'co-owner', 'coowner', 'co owner', 'sales',
      'what can sales do', 'permissions', 'what can i do', 'who can delete',
      'who can change prices', 'what can the owner do', 'access', 'can sales'
    ],
    intro: 'Three roles:',
    steps: [
      'Owner: everything, including adding and removing people. There is only one owner.',
      'Co-owner: everything the owner can do, except managing people.',
      'Sales: add orders, record payments, add production steps, and change an order\'s status and notes. Sales cannot delete orders, change prices, or tick off production steps.'
    ],
    note: 'If you cannot do something, check your role under More, then People. It shows next to your name.'
  },
  {
    id: 'install-app',
    question: 'How do I install the app?',
    keywords: [
      'install app', 'install the app', 'install', 'get the app', 'download the app',
      'download app', 'install the app on my phone'
    ],
    intro: 'Free, under a minute. Pick your device:',
    steps: [
      'iPhone: open the app in Safari, tap the Share button at the bottom, then tap "Add to Home Screen", then "Add".',
      'Android: open the app in Chrome, tap the three dots at the top right, then tap "Install app".',
      'Computer: open the app in Chrome or Edge, click the small computer icon at the right end of the address bar, then click "Install". If you do not see the icon, click the three dots at the top right, then "Install Rosse Engraving HQ".'
    ],
    note: 'You only install once. Updates load on their own after that — no reinstalling. If an update arrives while you are typing, the app waits until you finish. Installing does not change anything about your account. To remove it later, delete the icon like any other app.'
  },
  {
    id: 'install-iphone',
    question: 'How do I install the app on my iPhone?',
    keywords: [
      'install iphone', 'install on iphone', 'iphone', 'ios', 'apple phone',
      'add to home screen', 'install on my phone', 'safari', 'install app',
      'on my iphone', 'on iphone', 'my iphone'
    ],
    intro: '',
    steps: [
      'Open this app in Safari.',
      'Tap the Share button at the bottom. It is a square with an arrow pointing up.',
      'Scroll down the list and tap "Add to Home Screen".',
      'Tap "Add" at the top right. Done. The Rosse HQ icon is now on your home screen.'
    ],
    note: 'Your account does not change.'
  },
  {
    id: 'install-android',
    question: 'How do I install the app on Android?',
    keywords: [
      'install android', 'install on android', 'android', 'samsung',
      'install on my phone', 'chrome phone', 'install app', 'galaxy',
      'on android', 'my android'
    ],
    intro: '',
    steps: [
      'Open this app in Chrome on your phone or tablet.',
      'Tap the three dots at the top right.',
      'Tap "Install app". On some phones it says "Add to Home screen" instead. Tap that.',
      'Tap "Install" in the box that pops up. Done. The Rosse HQ icon is now on your home screen.'
    ],
    note: 'Your account does not change.'
  },
  {
    id: 'install-pc',
    question: 'How do I install the app on my computer?',
    keywords: [
      'install pc', 'install computer', 'install on computer', 'install windows',
      'install mac', 'desktop', 'laptop', 'install on pc', 'install app',
      'install on windows', 'install on mac', 'on my computer', 'on the computer',
      'computer', 'my computer', 'on a computer'
    ],
    intro: '',
    steps: [
      'Open this app in Chrome or Edge on your computer.',
      'Look at the right end of the address bar for a small icon of a computer with a down arrow, and click it. If you do not see it, click the three dots at the top right, then click "Install Rosse Engraving HQ".',
      'Click "Install" in the box that pops up.',
      'Done. Rosse HQ now has its own icon on your desktop and in your Start menu or Applications folder, and opens like a normal app.'
    ],
    note: 'Your account does not change.'
  },
  {
    id: 'sign-in',
    question: 'How do I sign in?',
    keywords: [
      'sign in', 'log in', 'login', 'signin', 'sign-in', 'sign on',
      'how to sign in', 'get in', 'logon'
    ],
    intro: '',
    steps: [
      'Type your username. If you joined by email invite and have not set a username yet, type the email you were invited with instead.',
      'Type your password.',
      'Tap "Sign in".'
    ],
    note: 'Usernames are lower case. Check Caps Lock.'
  },
  {
    id: 'cant-sign-in',
    question: 'I can\'t sign in',
    keywords: [
      'cant sign in', 'cannot sign in', 'can\'t sign in', 'forgot password',
      'forgot my password', 'password wrong', 'locked out', 'sign in not working',
      'username not working', 'wont sign in', 'won\'t sign in', 'sign in failed',
      'wrong password', 'reset password', 'forgot', 'cant log in', 'cannot log in',
      'login not working', 'password reset', 'sign in'
    ],
    intro: 'Type the password again slowly.',
    steps: [
      'Check the username spelling — it is all lower case.',
      'Check Caps Lock is off, then type the password again slowly.',
      'If it still does not work, ask Landon for a fresh setup link from People, then Invites sent.'
    ],
  },
  {
    id: 'sign-out',
    question: 'How do I sign out?',
    keywords: [
      'sign out', 'log out', 'logout', 'signout', 'sign-out', 'logoff',
      'sign off'
    ],
    intro: '',
    steps: [
      'Tap "Sign out" at the top of the screen, next to your name.',
      'Or tap More, then Settings, and tap "Sign out" at the bottom.'
    ],
    note: 'You will go back to the sign-in screen. Your orders and stock stay saved.'
  },
  {
    id: 'edit-order',
    question: 'How do I edit an order?',
    keywords: [
      'edit order', 'change order', 'fix order', 'change price', 'change quantity',
      'change customer', 'change due date', 'change the price', 'edit',
      'update order', 'change an order', 'correct order', 'change notes',
      'edit details'
    ],
    intro: '',
    steps: [
      'Tap the Orders tab and tap the order to open it.',
      'Scroll down to "Edit order" and tap "Edit details".',
      'Change what you need to change.',
      'Tap "Save changes".'
    ],
    note: 'Sales can only change the notes here. Changing the price, the customer, the item, the quantity, or the due date is owner or co-owner only.'
  },
  {
    id: 'delete-order',
    question: 'How do I delete an order?',
    keywords: [
      'delete order', 'delete an order', 'remove order', 'remove an order',
      'delete', 'get rid of an order'
    ],
    intro: '',
    steps: [
      'Tap the Orders tab and tap the order to open it.',
      'Scroll to the bottom.',
      'Tap "Delete order".',
      'Tap "Yes, delete".'
    ],
    note: 'Deleting removes the order for good, and its payments and steps go with it. It cannot be undone. If the job was just called off, change the status to Cancelled instead of deleting it.'
  },
  {
    id: 'add-step',
    question: 'How do I add a production step?',
    keywords: [
      'add step', 'add a step', 'production step', 'add production step',
      'add a production step', 'checklist', 'add task', 'add a task',
      'new step', 'steps'
    ],
    intro: '',
    steps: [
      'Tap the Orders tab and tap the order to open it.',
      'Scroll down to "Production steps".',
      'Type the step, like "Engrave front".',
      'Tap "Add".'
    ],
    note: 'Anyone on the team can add a step, including Sales.'
  },
  {
    id: 'tick-step',
    question: 'How do I tick off a production step?',
    keywords: [
      'tick off', 'tick off a step', 'check off', 'complete step',
      'mark step done', 'mark a step done', 'tick step', 'finish step',
      'tick a step', 'check a step', 'done step', 'tick the box',
      'check the box', 'mark done'
    ],
    intro: '',
    steps: [
      'Tap the Orders tab and tap the order to open it.',
      'Scroll down to "Production steps".',
      'Tap the empty box next to the step. A tick appears and the step is crossed out.'
    ],
    note: 'Only the owner or co-owner can tick off steps. Sales can add steps but cannot tick them off. To undo one, tap the ticked box again.'
  },
  {
    id: 'statuses-mean',
    question: 'What do the order statuses mean?',
    keywords: [
      'status mean', 'what does quote mean', 'what is awaiting payment',
      'what does paid ready mean', 'statuses', 'what do the statuses mean',
      'status meaning', 'what is in production', 'what is picked up'
    ],
    intro: 'Seven statuses:',
    steps: [
      'Quote: you gave a price but the customer has not said yes yet.',
      'Awaiting payment: the customer said yes, and you are waiting for the money.',
      'Paid - ready to start: the money is in, and the job is ready to engrave.',
      'In production: the job is being engraved right now.',
      'Done: the engraving is finished and the order is ready to pick up.',
      'Picked up: the customer has it.',
      'Cancelled: the job was called off.'
    ],
    note: 'An order usually moves down that list in order, from Quote to Picked up.'
  },
  {
    id: 'remove-person',
    question: 'How do I remove a person from the team?',
    keywords: [
      'remove person', 'remove a person', 'remove team', 'remove someone',
      'delete person', 'remove user', 'remove a team member', 'take someone off',
      'kick off', 'remove member'
    ],
    intro: '',
    steps: [
      'Tap More, then People.',
      'Find the person in the list.',
      'Tap "Remove" next to their name.',
      'Tap "Yes, remove".'
    ],
    note: 'You cannot remove yourself. Once removed, that person cannot sign in any more.'
  },
  {
    id: 'offline',
    question: 'The app won\'t load',
    keywords: [
      'wont load', 'won\'t load', 'not loading', 'offline', 'no connection',
      'no internet', 'blank screen', 'app not working', 'wont open',
      'won\'t open', 'nothing loads', 'stuck', 'loading', 'cant load',
      'cannot load', 'white screen', 'frozen'
    ],
    intro: 'App will not load:',
    steps: [
      'Check your connection. Make sure Wi-Fi or mobile data is on.',
      'Close the app fully and open it again.',
      'If it still will not load, close the browser tab and open the app from its icon or link again.',
      'If it still does not work, tell Landon what you see on the screen.'
    ],
    note: 'Orders and stock need a connection to load.'
  },
  {
    id: 'prices',
    question: 'What are the prices?',
    keywords: ['prices', 'price list', 'how much', 'what do we charge', 'quote', 'cost'],
    intro: 'Owner and co-owner: Prices at the bottom. Sales: Quote a job on Today, or More, then Prices. Current list, CAD.',
    steps: [
      'Quote only the listed prices.',
      'Custom or unusual jobs go through Landon before any number is promised.'
    ]
  },
  {
    id: 'commission',
    question: 'How does commission work?',
    keywords: ['commission', 'my cut', 'what do i earn', 'earned', 'pending commission', '15%', '10%'],
    intro: '15% on a new customer\'s first order, 10% on repeats.',
    steps: [
      'More, then Review, shows what is owed to you, what has been paid to you, and what is pending.',
      'Owed means the customer paid in full and Landon has not paid the commission out yet. Pending means priced but the customer has not paid in full.',
      'Orders Landon has not priced yet show no estimate.'
    ],
    note: 'Estimate from app data. If you and Landon agreed different terms, the agreement wins.'
  },
  {
    id: 'reserved-stock',
    question: 'What does reserved stock mean?',
    keywords: ['reserved', 'available', 'short by', 'stock short', 'negative stock'],
    intro: 'Open orders reserve blanks.',
    steps: [
      'On hand is what is physically here.',
      'Available is on hand minus what open orders have reserved. Promise from Available.',
      'Picked up takes the blanks out of stock. Cancelled releases the reservation.',
      'Available below zero means more is promised than is on hand.'
    ]
  }
]

// Owner/co-owner-only topics. Landon's problems stay in Landon's
// view (Dec 15): Sales help never offers invites, people management,
// stock counts, deleting, or the view switcher.
const MANAGER_ONLY_HELP = new Set([
  'view-as-sales', 'add-person', 'remove-person', 'money-bookkeeping',
  'set-stock-count', 'add-stock-item', 'delete-order'
])
export const helpEntriesForRole = (role) => HELP_ENTRIES.filter((e) =>
  (role === 'owner' || !MANAGER_ONLY_HELP.has(e.id)) &&
  (role === 'owner' || e.id !== 'money-bookkeeping') &&
  (role !== 'sales' || !MANAGER_ONLY_HELP.has(e.id)))

// The questions shown as quick-tap chips on the Help screen.
export const HELP_SUGGESTIONS = [
  'How do I add an order?',
  'What are the prices?',
  'How does commission work?',
  'How do I check stock?',
  'How do I add a contact?',
  "I can't sign in"
]

// Words that carry no meaning on their own, ignored when scoring
// the entry's question text.
const STOPWORDS = new Set([
  'how', 'do', 'i', 'a', 'an', 'the', 'to', 'my', 'can', 'we', 'this', 'it',
  'on', 'in', 'of', 'for', 'is', 'me', 'what', 'does', 'are', 'you', 'your',
  'if', 'when', 'with', 'from', 'and', 'or', 'be', 'at', 'by'
])

// Lowercase, strip punctuation, collapse spaces. Apostrophes are removed
// (not turned into spaces) so "can't" becomes "cant" and still matches.
export function normalize(text) {
  return (text || '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

// Score one entry against a normalized question.
//   phrase keyword (two or more words) found in the text: 4 points
//   single-word keyword found as a whole word: 2 points
//   content word from the entry's own question found in the text: 1 point
function scoreEntry(entry, text, words) {
  let score = 0
  for (const raw of entry.keywords) {
    const kw = normalize(raw)
    if (!kw) continue
    if (kw.includes(' ')) {
      if (text.includes(kw)) score += 4
    } else if (words.has(kw)) {
      score += 2
    }
  }
  for (const w of normalize(entry.question).split(' ')) {
    if (w && !STOPWORDS.has(w) && words.has(w)) score += 1
  }
  return score
}

// Find the best answer for a user's question.
// Returns { entry, score } for a good match, or a fallback answer
// (entry: null) that lists every topic we can help with.
export function findHelpAnswer(rawText, role = null) {
  const text = normalize(rawText)
  if (!text) return { entry: null, score: 0, fallback: true }
  const words = new Set(text.split(' '))
  let best = null
  let bestScore = 0
  for (const entry of helpEntriesForRole(role)) {
    const score = scoreEntry(entry, text, words)
    if (score > bestScore) {
      best = entry
      bestScore = score
    }
  }
  // A single whole-word keyword hit (2 points) plus a question-word hit
  // (1 point) is enough. A lone word with no other support is not.
  if (best && bestScore >= 3) return { entry: best, score: bestScore, fallback: false }
  return { entry: null, score: bestScore, fallback: true }
}

// The fallback answer: plain about not having it, plus every topic.
export const FALLBACK_ANSWER = {
  id: 'fallback',
  intro: "Don't have that one. Topics I cover:",
  steps: [],
  note: 'Tap a topic to see the steps, or ask Landon.',
  topics: HELP_ENTRIES.map((e) => e.question)
}
export const fallbackAnswerForRole = (role) => ({
  ...FALLBACK_ANSWER,
  topics: helpEntriesForRole(role).map((e) => e.question)
})
