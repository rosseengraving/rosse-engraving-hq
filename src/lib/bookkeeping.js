// Owner-only bookkeeping logic. Amounts are CAD and stored positive;
// kind decides the sign. Refunds reduce expenses, matching the sheet's
// Monthly Summary (expenses $9,440.11 - refunds $269.11 = $9,171.00).
export const BOOKKEEPING_KINDS = ['income', 'expense', 'refund']
export const INCOME_CATEGORIES = ['Custom Orders','Retail Sales','Craft Fair / Market Sales','Online / Etsy Sales','Wholesale','Other Income']
export const EXPENSE_CATEGORIES = ['Materials & Blanks','Equipment & Tools','Software & Design Tools','Software & Subscriptions','Marketing & Advertising','Shipping & Packaging','Booth / Market Fees','Website & Listing Fees','Utilities','Rent / Studio Space','Insurance','Maintenance & Repairs','Professional Fees (legal/accounting)','Miscellaneous']
// Sheet labels are canonical. Friendly aliases in brackets.
export const BOOKKEEPING_METHODS = ['Cash','Bank Transfer','Credit Card','Debit Card','Check','PayPal','Other']
export const methodLabel = (m) => ({'Bank Transfer':'Bank Transfer (e-Transfer)','Credit Card':'Credit Card (Card)','Check':'Check (Cheque)'}[m] || m || 'Not set')
export const normalizeMethod = (m) => ({'e-Transfer':'Bank Transfer','eTransfer':'Bank Transfer','Card':'Credit Card','Cheque':'Check'}[m] || m || '')
export const categoriesFor = (kind) => kind === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES
export const signedAmount = (e) => e.amountCad === null || e.amountCad === undefined ? 0 : (e.kind === 'income' ? Number(e.amountCad) : -Number(e.amountCad))
export function summarizeBookkeeping(entries, month = '') {
  const posted = entries.filter(e => e.status === 'posted' && (!month || String(e.date).startsWith(month)))
  const sum = kind => posted.filter(e=>e.kind===kind).reduce((s,e)=>s+Number(e.amountCad||0),0)
  const income=sum('income'), expenses=sum('expense'), refunds=sum('refund')
  return { income, expenses, refunds, netExpenses: expenses-refunds, net: income-expenses+refunds, count: posted.length,
    drafts: entries.filter(e=>e.status==='draft').length,
    byCategory: Object.entries(posted.reduce((a,e)=>{const k=`${e.kind}: ${e.category||'Uncategorized'}`;a[k]=(a[k]||0)+Number(e.amountCad||0);return a},{})).sort((a,b)=>b[1]-a[1]) }
}
export function filterBookkeeping(entries,{month='',kind='',query=''}={}) {
  const q=query.trim().toLowerCase()
  return entries.filter(e=>(!month||String(e.date).startsWith(month))&&(!kind||e.kind===kind)&&(!q||[e.party,e.description,e.category,e.receiptNo,e.notes].join(' ').toLowerCase().includes(q)))
    .sort((a,b)=>String(b.date).localeCompare(String(a.date))||Number(b.id||0)-Number(a.id||0))
}
// Deterministic email candidate parser shared by tests/ingest design.
// Returns null for shipping/promo/no-money mail. Never posts: status draft.
export function parseEmailCandidate({from='',subject='',body='',date=''}) {
  const text=`${subject}\n${body}`, lower=text.toLowerCase(), sender=from.toLowerCase()
  if (/shipped|out for delivery|return request|drop-off|rate your|sign-in attempt/.test(lower)) return null
  const amountMatch=text.match(/(?:CDN\$|CAD\$|CA\$|\$)\s*([\d,]+\.\d{2})/)
  const amountCad=amountMatch?Number(amountMatch[1].replace(/,/g,'')):null
  const receiptNo=(text.match(/\b\d{3}-\d{7}-\d{7}\b/)||text.match(/\bIN-\d+\b/i)||text.match(/invoice\s*#?(\d{4,})/i)||[])[0]?.replace(/^invoice\s*#?/i,'')||''
  if (sender.includes('orders@rosseengraving.ca')) {
    const ref=(subject.match(/RE-\d{4}-\d+/i)||[])[0]?.toUpperCase(); if(!ref)return null
    const party=(body.match(/Name\s*:\s*(.+)/i)||[])[1]?.trim()||''
    const item=(body.match(/(?:Item type|What they want engraved)\s*:\s*(.+)/i)||[])[1]?.trim()||'Website quote request'
    return {kind:'income',status:'draft',date,party,description:item,category:'Custom Orders',method:'',amountCad,receiptNo:ref,source:'website-email'}
  }
  if (sender.includes('payments.interac.ca') && /received|deposited/.test(lower) && amountCad) {
    const party=(subject.match(/from (.+?) and/i)||[])[1]?.trim()||'Interac e-Transfer'
    if (/landon rosse/i.test(party) || /transfer to LANDON ROSSE/i.test(subject)) return null // self-transfer, not income
    return {kind:'income',status:'draft',date,party,description:'Interac e-Transfer received',category:'Custom Orders',method:'Bank Transfer',amountCad,receiptNo,source:'email'}
  }
  if (sender.includes('squareup.com') && /paid|payment/.test(lower) && amountCad) {
    const method=/cheque|check/i.test(text)?'Check':/cash/i.test(text)?'Cash':'Credit Card'
    return {kind:'income',status:'draft',date,party:(subject.match(/by (.+?)!/)||[])[1]||'Square customer',description:'Square invoice payment',category:'Custom Orders',method,amountCad,receiptNo,source:'email'}
  }
  if (/refund (was issued|on order)|processed your refund/.test(lower) && amountCad)
    return {kind:'refund',status:'draft',date,party:sender.includes('amazon')?'Amazon':'Refund',description:subject,category:'Materials & Blanks',method:'Credit Card',amountCad,receiptNo,source:'email'}
  if ((sender.includes('amazon.')||sender.includes('cloudflare')||sender.includes('etsy.com')) && amountCad && /ordered|order confirmation|invoice|payment confirmation|set-up fee|setup fee/.test(lower)) {
    const party=sender.includes('cloudflare')?'Cloudflare':sender.includes('etsy')?'Etsy':'Amazon'
    const category=party==='Amazon'?'Materials & Blanks':party==='Etsy'?'Website & Listing Fees':'Software & Subscriptions'
    return {kind:'expense',status:'draft',date,party,description:subject.replace(/^Ordered:\s*/i,''),category,method:'Credit Card',amountCad,receiptNo,source:'email'}
  }
  return null
}
