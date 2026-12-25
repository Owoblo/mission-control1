import {getSessionUser} from '@/lib/server/session'
import {crm,external,lookup,uuid} from '@/lib/server/sms-register'
export const dynamic='force-dynamic'
const respond=(body:unknown,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}})
export async function GET(req:Request){
 const user=await getSessionUser()
 if(user?.role!=='owner'||!user.userId)return respond({error:'Owner access required'},403)
 const q=new URL(req.url).searchParams,id=q.get('id')||''
 try{
  if(uuid(id))return respond(await lookup(id))
  const term=(q.get('q')||'').trim()
  if(!/^[\p{L}\d +.'-]{2,70}$/u.test(term))return respond({error:'Enter a name or number'},400)
  const field=/^[+0-9 ]+$/.test(term)?'phone':'name'
  return respond({matches:await crm('market_contacts',{[field]:'ilike.*'+term+'*',select:'id,name,phone',limit:'25',order:'name.asc'})})
 }catch{return respond({error:'Cannot load register'},503)}
}
export async function POST(req:Request){
 const user=await getSessionUser()
 if(user?.role!=='owner'||!user.userId||req.headers.get('origin')!==new URL(req.url).origin||!req.headers.get('content-type')?.startsWith('application/json'))return respond({error:'Owner access required'},403)
 try{
  const raw=await req.text()
  if(raw.length>26000)return respond({error:'Evidence too long'},413)
  const b=JSON.parse(raw)
  if(!uuid(b.id))return respond({error:'Select a contact'},400)
  const state=await lookup(b.id)
  const event=external(b,user.userId,state)
  await crm('partnership_policy_events',{},event)
  return respond({saved:true},201)
 }catch{return respond({error:'Could not save. Refresh and check the contact, fields and dates.'},400)}
}
