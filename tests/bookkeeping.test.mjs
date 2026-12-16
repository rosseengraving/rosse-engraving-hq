import assert from 'node:assert'
import { summarizeBookkeeping, filterBookkeeping, parseEmailCandidate, normalizeMethod } from '../src/lib/bookkeeping.js'
import { bookkeepingCsv } from '../src/lib/exportData.js'
let n=0;const ok=(c,m)=>{assert(c,m);n++}
const entries=[
 {id:1,kind:'income',status:'posted',date:'2026-12-14',party:'Steve',description:'Cards',category:'Custom Orders',method:'Bank Transfer',amountCad:323},
 {id:2,kind:'expense',status:'posted',date:'2026-12-15',party:'Amazon',description:'Boards',category:'Materials & Blanks',method:'Credit Card',amountCad:128.65},
 {id:3,kind:'refund',status:'posted',date:'2026-12-14',party:'Amazon',description:'Refund',category:'Materials & Blanks',method:'Credit Card',amountCad:8.66},
 {id:4,kind:'income',status:'draft',date:'2026-12-15',party:'Quote',description:'Tumbler',category:'Custom Orders',method:'',amountCad:null}]
let s=summarizeBookkeeping(entries,'2026-12');ok(s.net===203.01&&s.drafts===1,'net refunds/draft excluded')
ok(filterBookkeeping(entries,{query:'steve'}).length===1,'search')
ok(normalizeMethod('e-Transfer')==='Bank Transfer'&&normalizeMethod('Cheque')==='Check','method aliases')
ok(bookkeepingCsv(entries).includes('Bank Transfer'),'csv')
let c=parseEmailCandidate({from:'Steve <notify@payments.interac.ca>',subject:"Interac e-Transfer: You've received $323.00 from Steve and it has been automatically deposited.",body:'',date:'2026-12-14'})
ok(c.kind==='income'&&c.amountCad===323&&c.method==='Bank Transfer'&&c.status==='draft','interac draft')
c=parseEmailCandidate({from:'Amazon.ca <payments-messages@amazon.ca>',subject:'Refund on order 701-8394756-2515463',body:'processed your refund in the amount of CDN$ 8.66',date:'2026-12-14'})
ok(c.kind==='refund'&&c.receiptNo==='701-8394756-2515463','amazon refund')
c=parseEmailCandidate({from:'orders@rosseengraving.ca',subject:'RE-2026-00020 quote request',body:'Name: Jane\nItem type: Tumbler',date:'2026-12-15'})
ok(c.kind==='income'&&c.amountCad===null&&c.receiptNo==='RE-2026-00020','website quote blank draft')
ok(parseEmailCandidate({from:'shipment-tracking@amazon.ca',subject:'Shipped: Tumbler',body:'$10.00',date:'2026-12-15'})===null,'shipping ignored')
ok(parseEmailCandidate({from:'ATB <catch@payments.interac.ca>',subject:'Interac e-Transfer: $600.00 transfer to LANDON ROSSE was successfully deposited.',body:'received',date:'2026-12-06'})===null,'self transfer ignored')
console.log(`bookkeeping unit tests: ${n}/${n} passed`)
