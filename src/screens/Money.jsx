import { useMemo, useState } from 'react'
import { Field, EmptyState } from '../components/ui'
import { money, shortDate, currentEdmontonMonth } from '../lib/format'
import { BOOKKEEPING_METHODS, categoriesFor, filterBookkeeping, methodLabel, summarizeBookkeeping } from '../lib/bookkeeping'
import { addBookkeepingEntry, updateBookkeepingEntry, deleteBookkeepingEntry } from '../lib/data'
import { bookkeepingCsv, downloadText } from '../lib/exportData'

const today = () => new Date().toLocaleDateString('en-CA',{timeZone:'America/Edmonton'})
export default function Money({ entries=[], orders=[], refresh=()=>{}, setupPending=false }) {
  const [month,setMonth]=useState(currentEdmontonMonth()); const [kind,setKind]=useState(''); const [query,setQuery]=useState('')
  const [form,setForm]=useState(null); const [busy,setBusy]=useState(false); const [error,setError]=useState('')
  const summary=useMemo(()=>summarizeBookkeeping(entries,month),[entries,month])
  const allSummary=useMemo(()=>summarizeBookkeeping(entries,''),[entries])
  const drafts=entries.filter(e=>e.status==='draft')
  const shown=filterBookkeeping(entries.filter(e=>e.status==='posted'),{month,kind,query})
  const open=(e=null)=>setForm(e?{...e,amountCad:e.amountCad??''}:{kind:'expense',status:'posted',date:today(),party:'',description:'',category:'Materials & Blanks',method:'Credit Card',amountCad:'',receiptNo:'',notes:'',orderId:''})
  const save=async(ev)=>{ev.preventDefault();setBusy(true);setError('');try{
    const payload={...form,amountCad:form.amountCad==='' ? null:Number(form.amountCad),orderId:form.orderId||null}
    if(form.id) await updateBookkeepingEntry(form.id,payload); else await addBookkeepingEntry(payload)
    setForm(null); await refresh()
  }catch(e){setError(e.message||'Could not save.')}finally{setBusy(false)}}
  const act=async(fn)=>{setBusy(true);setError('');try{await fn();await refresh()}catch(e){setError(e.message||'Could not save.')}finally{setBusy(false)}}
  if(setupPending) return <div><div className="screen-head"><h1>Money</h1><p>Owner only.</p></div><div className="card"><p style={{margin:0}}>Bookkeeping setup is ready for Sunday. Nothing has been imported yet.</p></div></div>
  return <div>
    <div className="screen-head"><h1>Money</h1><p>Owner only. Income, expenses, and refunds in Canadian dollars.</p></div>
    {error&&<div className="notice warn">{error}</div>}
    <div className="card"><Field label="Month"><input className="input" type="month" value={month} onChange={e=>e.target.value&&setMonth(e.target.value)}/></Field></div>
    <div className="stats">
      <div className="stat"><div className="k">Income</div><div className="v">{money(summary.income)}</div></div>
      <div className="stat"><div className="k">Expenses after refunds</div><div className="v">{money(summary.netExpenses)}</div><div className="s">{money(summary.expenses)} less {money(summary.refunds)} refunds</div></div>
      <div className="stat"><div className="k">Net this month</div><div className="v">{money(summary.net)}</div></div>
      <div className="stat"><div className="k">All-time net</div><div className="v">{money(allSummary.net)}</div><div className="s">{allSummary.count} posted entries</div></div>
    </div>
    {drafts.length>0&&<><h2 className="section-title">Needs your approval ({drafts.length})</h2><div className="card">
      <p>Email and quote entries wait here. Nothing counts until you approve it.</p>
      {drafts.map(e=><div className="kv" key={e.id}><span className="k">{shortDate(e.date)} · {e.party||'No name'} — {e.description}<br/><small>{e.kind} · {e.category} · {methodLabel(e.method)} · {e.receiptNo}</small></span>
      <span className="v">{e.amountCad===null?'Amount blank':money(e.amountCad)}<br/>
      <button className="btn small" onClick={()=>open(e)}>Edit</button>{' '}
      <button className="btn small primary" disabled={busy||e.amountCad===null} onClick={()=>act(()=>updateBookkeepingEntry(e.id,{status:'posted'}))}>Approve</button>{' '}
      <button className="btn small ghost" disabled={busy} onClick={()=>act(()=>updateBookkeepingEntry(e.id,{status:'rejected'}))}>Reject</button></span></div>)}
    </div></>}
    <div className="card">
      <Field label="Search"><input className="input" aria-label="Search bookkeeping" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Customer, vendor, receipt, description"/></Field>
      <Field label="Type"><select className="input" value={kind} onChange={e=>setKind(e.target.value)}><option value="">All</option><option value="income">Income</option><option value="expense">Expenses</option><option value="refund">Refunds</option></select></Field>
      <button className="btn primary" onClick={()=>open()}>+ Add entry</button>{' '}
      <button className="btn" onClick={()=>downloadText(`bookkeeping-${month}.csv`,bookkeepingCsv(shown),'text/csv')}>Download CSV</button>
    </div>
    {form&&<form className="card" onSubmit={save}><h2 className="section-title">{form.id?'Edit entry':'Add entry'}</h2>
      <Field label="Type"><select className="input" value={form.kind} onChange={e=>setForm({...form,kind:e.target.value,category:categoriesFor(e.target.value)[0]})}><option value="income">Income</option><option value="expense">Expense</option><option value="refund">Refund</option></select></Field>
      <Field label="Date"><input className="input" type="date" required value={form.date} onChange={e=>setForm({...form,date:e.target.value})}/></Field>
      <Field label={form.kind==='income'?'Customer':'Vendor'}><input className="input" value={form.party} onChange={e=>setForm({...form,party:e.target.value})}/></Field>
      <Field label="Description"><input className="input" value={form.description} onChange={e=>setForm({...form,description:e.target.value})}/></Field>
      <Field label="Category"><select className="input" value={form.category} onChange={e=>setForm({...form,category:e.target.value})}>{categoriesFor(form.kind).map(c=><option key={c}>{c}</option>)}</select></Field>
      <Field label="Payment method"><select className="input" value={form.method||''} onChange={e=>setForm({...form,method:e.target.value})}><option value="">Not set</option>{BOOKKEEPING_METHODS.map(m=><option key={m} value={m}>{methodLabel(m)}</option>)}</select></Field>
      <Field label="Amount CAD"><input className="input" type="number" min="0" step="0.01" value={form.amountCad} onChange={e=>setForm({...form,amountCad:e.target.value})}/></Field>
      <Field label="Receipt / invoice #"><input className="input" value={form.receiptNo||''} onChange={e=>setForm({...form,receiptNo:e.target.value})}/></Field>
      <Field label="Linked order (optional)"><select className="input" value={form.orderId||''} onChange={e=>setForm({...form,orderId:e.target.value})}><option value="">No linked order</option>{orders.map(o=><option key={o.id} value={o.id}>{o.customerName} — {o.itemDescription}</option>)}</select></Field>
      <Field label="Notes"><input className="input" value={form.notes||''} onChange={e=>setForm({...form,notes:e.target.value})}/></Field>
      <button className="btn primary" disabled={busy}>Save entry</button>{' '}<button type="button" className="btn ghost" onClick={()=>setForm(null)}>Cancel</button>
    </form>}
    <h2 className="section-title">Entries</h2>
    {shown.length===0?<EmptyState title="No entries this month" text="Add an entry or pick another month." actionLabel="+ Add entry" onAction={()=>open()}/>:
    <div className="card">{shown.map(e=><div className="kv" key={e.id}><span className="k">{shortDate(e.date)} · {e.party||'No name'} — {e.description}<br/><small>{e.kind} · {e.category} · {methodLabel(e.method)}{e.receiptNo?` · ${e.receiptNo}`:''}</small></span>
      <span className="v">{e.kind==='income'?'+':'−'}{money(e.amountCad)}<br/><button className="btn small" onClick={()=>open(e)}>Edit</button>{' '}
      <button className="btn small ghost" disabled={busy} onClick={()=>window.confirm('Delete this bookkeeping entry?')&&act(()=>deleteBookkeepingEntry(e.id))}>Delete</button></span></div>)}</div>}
    <h2 className="section-title">Categories this month</h2><div className="card">{summary.byCategory.length?summary.byCategory.map(([k,v])=><div className="kv" key={k}><span className="k">{k}</span><span className="v">{money(v)}</span></div>):<p style={{margin:0}}>No posted entries.</p>}</div>
  </div>
}
