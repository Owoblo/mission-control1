'use client'
import {useRef,useState} from 'react'
type Contact={id:string,name:string,phone:string}
type Entry={event_key:string,status:string,evidence:Record<string,string>,recorded_at:string}
type Detail={contact:Contact,holds:string[],events:Entry[]}
const api='/api/marketing/sms-permissions'
const field='block w-full rounded-lg border border-slate-300 bg-white p-2 text-slate-900'
const button='rounded-lg bg-slate-900 px-4 py-2 text-white disabled:opacity-50'
const categories=['direct_reply','requested_information','transactional','ongoing_relationship','noncommercial_greeting','promotional']
export default function Register(){
 const [matches,setMatches]=useState<Contact[]>([]),[detail,setDetail]=useState<Detail>(),[error,setError]=useState(''),[busy,setBusy]=useState(false)
 const form=useRef<HTMLFormElement>(null)
 async function load(query:string,body?:object){
  setBusy(true);setError('')
  try{
   if(body){
    const saved=await fetch(api,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...body,key:crypto.randomUUID()})})
    if(!saved.ok)throw Error((await saved.json()).error)
    form.current?.reset()
   }
   const r=await fetch(api+query,{cache:'no-store'}),data=await r.json()
   if(!r.ok)throw Error(data.error)
   if(data.matches){setMatches(data.matches);setDetail(undefined);if(!data.matches.length)setError('No contacts found.')}
   else {setDetail(data);setMatches([])}
  }catch(e){setError(e instanceof Error?e.message:'Refresh the register.')}finally{setBusy(false)}
 }
 const c=detail?.contact
 const binding=c&&{id:c.id,route:'+1'+String(c.phone||'').replace(/\D/g,'').slice(-10)}
 return <main className="mx-auto max-w-5xl space-y-5 p-6 text-slate-900">
 <h1 className="text-2xl font-semibold">SMS permission register</h1>
 <p>Owner review · Evidence only. Saving a record never sends messages, enrolls contacts or clears a suppression.</p>
 <form className="flex gap-2" onSubmit={e=>{e.preventDefault();load('?q='+encodeURIComponent(String(new FormData(e.currentTarget).get('q'))))}}>
 <input className={field} name="q" placeholder="Search by name or phone" aria-label="Name or phone" minLength={2} required/><button disabled={busy} className={button}>Search</button></form>
 {error&&<p role="alert" className="text-red-800">{error}</p>}
 {matches.map(x=><button disabled={busy} key={x.id} className="block w-full border-b p-2 text-left" onClick={()=>load('?id='+x.id)}>{x.name} · {x.phone}</button>)}
 {detail&&c&&<section key={c.id} className="space-y-4">
 <h2 className="text-xl font-semibold">{c.name} · {c.phone}</h2>
 {detail.holds.map(x=><p key={x} className="rounded bg-amber-100 p-2">{x}</p>)}
 <details className="rounded-xl border bg-white p-4"><summary className="cursor-pointer font-semibold">Document outside permission</summary>
 <p className="my-3 text-sm">Record the exact subject and how to withdraw. Twilio requires written proof for promotions and new subjects. Telnyx requires explicit SMS opt-in. Record oral permissions with a verifiable call or meeting reference. All submissions await review.</p>
 <form ref={form} className="grid gap-3 sm:grid-cols-2" onSubmit={e=>{e.preventDefault();const data=Object.fromEntries(new FormData(e.currentTarget));for(const k of ['observed_at','expires_at'])if(data[k])data[k]=new Date(String(data[k])).toISOString();load('?id='+c.id,{...binding,...data})}}>
 {Object.entries({category:categories,source:['telephone','in_person','agreement','external_form','inbound_sms'],method:['oral','written']}).map(([k,opts])=><label key={k} className="capitalize">{k}<select className={field} name={k} required defaultValue=""><option value="">Choose…</option>{opts.map(v=><option key={v} value={v}>{v.replaceAll('_',' ')}</option>)}</select></label>)}
 <label>Business SMS line<input className={field} name="sender" type="tel" required/></label>
 <label>Obtained (local time)<input className={field} type="datetime-local" name="observed_at" required/></label>
 <label>Expires (optional, local time)<input className={field} type="datetime-local" name="expires_at"/></label>
 {Object.entries({reference:'Evidence reference or document ID',quote:'Exact recipient words',context:'Conversation and circumstances',scope:'Allowed subjects and frequency',disclosure:'Sender identity, SMS disclosure and opt-out instructions'}).map(([key,label])=><label key={key}>{label}<textarea className={field} name={key} maxLength={4000} required/></label>)}
 <button disabled={busy} className={button}>Save for review</button></form></details>
 <h3 className="font-semibold">Evidence history · {detail.events.length}</h3>
 {detail.events.map(({event_key,status,evidence:e,recorded_at})=><article key={event_key} className="space-y-2 rounded-xl border bg-white p-4">
 <b>{e.category?.replaceAll('_',' ')} · {status}</b><p>{e.provider} {e.sender} · {e.observed_at||recorded_at}</p>
 {e.quote&&<blockquote className="whitespace-pre-wrap border-l-4 pl-3">{e.quote}</blockquote>}
 <p>{e.scope}</p><p>{e.reason}</p>
 <details><summary>Source and context</summary><pre className="whitespace-pre-wrap break-words text-xs">{JSON.stringify(e,null,2)}</pre></details>
 {status!=='withdrawn'&&status!=='withdrawal'&&<button disabled={busy} className="text-red-800 underline" onClick={()=>{const reference=prompt('Withdrawal evidence reference. This withdraws this evidence only. Record any global opt-out in the CRM too.');if(reference?.trim())load('?id='+c.id,{...binding,reference,withdraws:event_key})}}>Record evidence withdrawal</button>}
 </article>)}</section>}
 </main>
}
