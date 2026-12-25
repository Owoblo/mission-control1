import {isTelnyxNumber} from '@/lib/telephony-providers'
import {requireSupabaseEnv} from '@/lib/server/runtime'

export const categories=['direct_reply','requested_information','transactional','ongoing_relationship','noncommercial_greeting','promotional']
export const sources=['telephone','in_person','agreement','external_form','inbound_sms']
export const policy=(provider:string)=>provider==='telnyx'?'https://support.telnyx.com/en/articles/1310359-acceptable-use-policy-for-messaging':'https://www.twilio.com/en-us/legal/messaging-policy'
export const phone=(s:string)=>{const n=String(s||'').replace(/\D/g,'').replace(/^1(?=\d{10}$)/,'');return /^\d{10}$/.test(n)?'+1'+n:''}
export const uuid=(s:string)=>/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(s)
export async function crm(table:string,params:Record<string,string>,event?:unknown){
 const {url,headers}=requireSupabaseEnv()
 const res=await fetch(url+'/rest/v1/'+table+'?'+new URLSearchParams(params),{
  headers,cache:'no-store',...(event?{method:'POST',body:JSON.stringify(event)}:{})})
 if(!res.ok) throw Error('Register unavailable')
 return event?null:res.json()
}
export async function lookup(id:string){
 const [contact]=await crm('market_contacts',{id:'eq.'+id,select:'id,name,phone,partner_company_id,do_not_contact,decision,stage,cross_channel_suppressed_at,preferred_channel,sequence_paused'})
 if(!contact)throw Error('Missing contact')
 const [events,account]=await Promise.all([
 crm('partnership_policy_events',{action_key:'eq.sms-permission:'+id,event_type:'like.sms.permission.*',order:'recorded_at.desc',select:'event_key,evidence,recorded_at,event_type'}),
 contact.partner_company_id?crm('partnership_account_policy',{account_id:'eq.'+contact.partner_company_id,select:'suppressed,not_before,unresolved_promise,pending_introduction'}):[]])
 const holds=[]
 if(contact.do_not_contact||contact.decision==='opted_out'||['dnc','blocked','closed_lost'].includes(contact.stage)||contact.cross_channel_suppressed_at||account[0]?.suppressed)holds.push('Suppressed')
 if(contact.preferred_channel&&contact.preferred_channel!=='sms')holds.push('Prefers '+contact.preferred_channel)
 if(contact.sequence_paused)holds.push('Sequence paused')
 if(!phone(contact.phone))holds.push('No validated number')
 const withdrawn=new Set(events.map((e:any)=>e.evidence.withdraws).filter(Boolean))
 return {contact,holds,events:events.map((e:any)=>({...e,status:withdrawn.has(e.event_key)?'withdrawn':
 e.evidence.route!==phone(contact.phone)?'route changed':Date.parse(e.evidence.expires_at)<=Date.now()?'expired':e.evidence.decision}))}
}
export function external(b:Record<string,string>,user:string,state:Awaited<ReturnType<typeof lookup>>){
 const c=state.contact
 const route=phone(c.phone), sender=phone(b.sender)
 if(!route||route!==b.route||!uuid(b.key))throw Error('Invalid binding')
 const common={contact_id:c.id,route,reviewed_by:user,reviewed_at:new Date().toISOString()}
 const base={event_key:'sms-permission:external:'+b.key,account_id:c.partner_company_id,action_key:'sms-permission:'+c.id}
 if(b.withdraws){
  const prior=state.events.find((x:any)=>x.event_key===b.withdraws&&x.evidence.decision!=='withdrawal'&&x.status!=='withdrawn')
  if(!prior||!b.reference?.trim())throw Error('Invalid withdrawal')
  return {...base,event_type:'sms.permission.withdrawal',evidence:{...common,withdraws:b.withdraws,reference:b.reference,decision:'withdrawal',category:prior.evidence.category,sender:prior.evidence.sender}}
 }
 if(!sender||!categories.includes(b.category)||!sources.includes(b.source)||!['oral','written'].includes(b.method)||
 !['reference','quote','context','scope','disclosure'].every(k=>typeof b[k]==='string'&&b[k].trim()&&b[k].length<=4000)||
 !(Date.parse(b.observed_at)<=Date.now())||(b.expires_at&&!(Date.parse(b.expires_at)>Date.parse(b.observed_at))))throw Error('Incomplete evidence')
 const provider=isTelnyxNumber(sender)?'telnyx':'twilio'
 const reason=provider==='twilio'&&b.method==='oral'&&['promotional','noncommercial_greeting','ongoing_relationship'].includes(b.category)?
 'Check original subject and disclosures. Promotions and changes of subject need written evidence.':
 'Verify express scope, sender, withdrawal instructions and source before relying on this evidence.'
 return {...base,event_type:'sms.permission.submitted',occurred_at:b.observed_at,evidence:{...common,sender,provider,policy:policy(provider),category:b.category,source:b.source,method:b.method,quote:b.quote,scope:b.scope,reference:b.reference,context:b.context,disclosure:b.disclosure,observed_at:b.observed_at,expires_at:b.expires_at||null,decision:'pending review',reason}}
}
