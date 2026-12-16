// Paste into Landon's existing Apps Script project Sunday, set Script
// Properties BOOKKEEPING_INGEST_URL + BOOKKEEPING_INGEST_SECRET, add a
// 15-minute trigger for scanBookkeepingEmail. It only creates drafts.
function scanBookkeepingEmail() {
  var props = PropertiesService.getScriptProperties();
  var url = props.getProperty('BOOKKEEPING_INGEST_URL');
  var secret = props.getProperty('BOOKKEEPING_INGEST_SECRET');
  if (!url || !secret) throw new Error('Set BOOKKEEPING_INGEST_URL and BOOKKEEPING_INGEST_SECRET first.');
  var query = 'newer_than:14d (from:orders@rosseengraving.ca OR from:payments.interac.ca OR from:squareup.com OR from:amazon.ca OR from:amazon.com OR from:cloudflare.com OR from:etsy.com)';
  var entries = [];
  GmailApp.search(query, 0, 50).forEach(function(thread) {
    thread.getMessages().forEach(function(msg) {
      var key = 'bookkeeping_' + msg.getId();
      if (props.getProperty(key)) return;
      var e = parseBookkeepingEmail_(msg);
      if (!e) { props.setProperty(key, 'SKIPPED'); return; }
      e.sourceRef = 'gmail:' + msg.getId();
      e._key = key;
      entries.push(e);
    });
  });
  if (!entries.length) return;
  var payload = entries.map(function(e) { var x = Object.assign({}, e); delete x._key; return x; });
  var res = UrlFetchApp.fetch(url, {method:'post', contentType:'application/json',
    headers:{'x-bookkeeping-secret':secret}, payload:JSON.stringify({entries:payload}), muteHttpExceptions:true});
  if (res.getResponseCode() !== 200) throw new Error('Bookkeeping ingest failed: ' + res.getContentText());
  entries.forEach(function(e) { props.setProperty(e._key, 'DRAFTED'); });
}
function parseBookkeepingEmail_(msg) {
  var from = msg.getFrom().toLowerCase(), subject = msg.getSubject() || '';
  var body = (msg.getPlainBody() || '').replace(/\s+/g,' ');
  var text = subject + ' ' + body, lower = text.toLowerCase();
  if (/shipped|out for delivery|return request|drop-off|rate your|sign-in attempt/.test(lower)) return null;
  var date = Utilities.formatDate(msg.getDate(), 'America/Edmonton', 'yyyy-MM-dd');
  var amt = text.match(/(?:CDN\$|CAD\$|CA\$|\$)\s*([\d,]+\.\d{2})/);
  var amountCad = amt ? Number(amt[1].replace(/,/g,'')) : null;
  var receiptNo = (text.match(/\b\d{3}-\d{7}-\d{7}\b/) || text.match(/\bIN-\d+\b/i) || [''])[0];
  if (from.indexOf('orders@rosseengraving.ca') !== -1) {
    var ref = (subject.match(/RE-\d{4}-\d+/i) || [''])[0].toUpperCase(); if (!ref) return null;
    return {kind:'income',date:date,party:(body.match(/Name\s*:\s*([^|]+)/i)||[])[1]||'',description:'Website quote request',category:'Custom Orders',method:'',amountCad:amountCad,receiptNo:ref,source:'website-email'};
  }
  if (from.indexOf('payments.interac.ca') !== -1 && amountCad && /received|deposited/.test(lower)) {
    var party = (subject.match(/from (.+?) and/i)||[])[1] || 'Interac e-Transfer';
    if (/landon rosse/i.test(party) || /transfer to LANDON ROSSE/i.test(subject)) return null;
    return {kind:'income',date:date,party:party,description:'Interac e-Transfer received',category:'Custom Orders',method:'Bank Transfer',amountCad:amountCad,receiptNo:'',source:'email'};
  }
  if (from.indexOf('squareup.com') !== -1 && amountCad && /paid|payment/.test(lower))
    return {kind:'income',date:date,party:'Square customer',description:'Square invoice payment',category:'Custom Orders',method:/cheque|check/i.test(text)?'Check':(/cash/i.test(text)?'Cash':'Credit Card'),amountCad:amountCad,receiptNo:(text.match(/invoice\s*#?(\d{4,})/i)||[])[1]||'',source:'email'};
  if (/refund (was issued|on order)|processed your refund/.test(lower) && amountCad)
    return {kind:'refund',date:date,party:'Amazon',description:subject,category:'Materials & Blanks',method:'Credit Card',amountCad:amountCad,receiptNo:receiptNo,source:'email'};
  if (amountCad && /ordered|order confirmation|invoice|payment confirmation|set-up fee|setup fee/.test(lower)) {
    var vendor = from.indexOf('cloudflare')!==-1?'Cloudflare':from.indexOf('etsy')!==-1?'Etsy':'Amazon';
    return {kind:'expense',date:date,party:vendor,description:subject.replace(/^Ordered:\s*/i,''),category:vendor==='Amazon'?'Materials & Blanks':vendor==='Etsy'?'Website & Listing Fees':'Software & Subscriptions',method:'Credit Card',amountCad:amountCad,receiptNo:receiptNo,source:'email'};
  }
  return null;
}
