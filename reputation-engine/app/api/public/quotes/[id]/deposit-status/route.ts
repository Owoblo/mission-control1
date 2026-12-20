import { getSalesQuote, getSalesLead } from '@/lib/server/sales-repository'
import { reconcileHelcimQuote, phoneInvoice } from '@/lib/server/helcim-pilot'
import { getSessionUser } from '@/lib/server/session'
import { canHandleLeadPayments } from '@/lib/server/sales-permissions'

export const maxDuration=60
const reply=(data:object,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}})
export async function POST(request:Request,props:{params:Promise<{id:string}>}) {
  if (request.headers.get('content-type')?.split(';')[0]!=='application/json') return reply({},415)
  const {id}=await props.params
  const body=await request.json().catch(()=>null)
  const q=await getSalesQuote(id)
  if (!q?.leadId || (q as {depositGateway?:string}).depositGateway!=='helcim') return reply({},404)
  const reservation=(q as {helcimReservation?:{state:string}}).helcimReservation
  if(body?.staff===true) {
    const session=await getSessionUser()
    const lead=await getSalesLead(q.leadId)
    if(!session || !lead || !canHandleLeadPayments(session,lead) || lead.id!==body.leadId) return reply({},403)
    if(body.prepare===true) {
      try {
        const {invoice,cents}=await phoneInvoice(q,lead)
        return reply({invoice,cents})
      } catch {return reply({},409)}
    }
  } else if(!q.acceptToken || body?.token!==q.acceptToken) return reply({},404)
  if (reservation?.state==='pending') {
    try {await reconcileHelcimQuote(id)} catch {console.warn('Helcim deposit verification deferred')}
  }
  const latest=await getSalesQuote(id)
  return reply({confirmed:!!latest?.depositPaidAt && Number(latest.depositPaidAmount)===Number(q.deposit) &&
    ['recorded','review','done'].includes((latest as {helcimReservation?:{state:string}}).helcimReservation?.state||'')})
}
