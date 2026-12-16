// Sunday batch: Apps Script -> this function -> DRAFT bookkeeping entries.
// Auth: x-bookkeeping-secret must equal BOOKKEEPING_INGEST_SECRET.
// Service role stays server-side. Entries are forced status=draft; Landon
// approves exact entries in Money before anything counts.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.120.0'
const json=(s,b)=>new Response(JSON.stringify(b),{status:s,headers:{'Content-Type':'application/json'}})
Deno.serve(async(req)=>{
  if(req.method!=='POST') return json(405,{error:'POST only'})
  const secret=Deno.env.get('BOOKKEEPING_INGEST_SECRET')||''
  if(!secret || req.headers.get('x-bookkeeping-secret')!==secret) return json(401,{error:'Unauthorized'})
  const body=await req.json().catch(()=>null); const rows=Array.isArray(body?.entries)?body.entries:[]
  if(!rows.length||rows.length>50) return json(400,{error:'Send 1-50 entries'})
  const clean=rows.map(r=>({
    kind:['income','expense','refund'].includes(r.kind)?r.kind:null,status:'draft',
    entry_date:String(r.date||''),party:String(r.party||'').slice(0,200),description:String(r.description||'').slice(0,500),
    category:String(r.category||'').slice(0,100),payment_method:String(r.method||''),
    amount_cad:r.amountCad===null||r.amountCad===undefined?null:Number(r.amountCad),
    receipt_no:String(r.receiptNo||'').slice(0,100),notes:String(r.notes||'').slice(0,500),
    source:String(r.source||'email'),source_ref:String(r.sourceRef||'')
  }))
  if(clean.some(r=>!r.kind||!/^\d{4}-\d{2}-\d{2}$/.test(r.entry_date)||!r.source_ref||(r.amount_cad!==null&&!(r.amount_cad>=0))))
    return json(400,{error:'Invalid entry'})
  const admin=createClient(Deno.env.get('SUPABASE_URL')||'',Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')||'')
  const {data,error}=await admin.from('bookkeeping_entries')
    .upsert(clean,{onConflict:'source_ref',ignoreDuplicates:true}).select('id,source_ref')
  if(error) return json(500,{error:error.message})
  return json(200,{ok:true,inserted:data?.length||0,duplicates:clean.length-(data?.length||0)})
})
