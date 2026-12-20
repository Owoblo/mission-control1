import { createHash } from 'node:crypto'
import { isIP } from 'node:net'
import { requireEnv } from './runtime'
import { resolveStripeAccountKeyForLead } from './stripe-accounts'
import { financialProviderPost, persistFinancialProjection } from './financial-command'
import { buildPaymentRecord } from '../payment-records'
import { getOutstandingBalance } from '../balance-authorization'
import type { CRMQuote, CRMLead } from '../types'

type Quote=CRMQuote & {
  helcimReservation?: {invoice:string;lead:string;cents:number;state:string;consentAt?:string;consentVersion?:string;maxBalance?:number}
  helcimHoldId?:number
}
type Action='authorize'|'charge'|'capture'|'cancel'
type Fact={id:string;status:string;amount:number;amount_received:number;currency:string;livemode:boolean}

export async function helcimBalance(q:Quote,l:CRMLead,action:Action,value:unknown,actor:string) {
  const r=q.helcimReservation
  if (!r || r.state!=='done' || r.lead!==l.id || q.leadId!==l.id || !l.branch ||
      resolveStripeAccountKeyForLead(l)!=='saturn' || !q.depositPaidAt ||
      !['authorize','capture','charge','cancel'].includes(action)) throw new Error('Helcim payment requires review')
  const active=['authorized','capture_due'].includes(q.balanceAuthorizationStatus||'')
  if (active && action==='charge') action='capture'
  if ((action==='capture'||action==='cancel')!==active || (active && !q.helcimHoldId)) throw new Error('Check current authorization')
  const due=Math.round(getOutstandingBalance(q,l)*100)
  const cents=action==='cancel'?0:Math.round(Number(value??due/100)*100)
  if (action!=='cancel' && (!r.consentAt || r.consentVersion!=='helcim-balance-v1' || !r.maxBalance ||
      !Number.isSafeInteger(cents) || !Number.isSafeInteger(due) || cents<=0 || cents>due ||
      cents+Math.round(Number(q.balancePaidAmount||0)*100)>r.maxBalance ||
      (active && cents>Math.round(Number(q.balanceAuthorizationAmount||0)*100)))) throw new Error('Amount exceeds consent or outstanding balance')
  const ipAddress=q.termsAcceptedIp||''
  if (!isIP(ipAddress)) throw new Error('Missing checkout IP')
  const deposit=q.paymentRecords?.find(p=>p.kind==='deposit' && p.reference===q.depositPaidNote)
  const id=deposit?.reference?.match(/^helcim:([1-9]\d*)$/)?.[1]
  if (!id || !deposit || Math.round(deposit.amount*100)!==r.cents) throw new Error('Unverified Helcim deposit')
  const key=requireEnv('HELCIM_API_TOKEN')
  const endpoint={authorize:'preauth',charge:'purchase',capture:'capture',cancel:'reverse'}[action]
  const params=new URLSearchParams({amount:String(cents),deposit:id,hold:String(q.helcimHoldId||0)})
  const fact=await financialProviderPost<Fact>('helcim/'+action,key,params,async operation=>{
    const body:Record<string,unknown>={ipAddress,ecommerce:true}
    if (action==='cancel') body.cardTransactionId=q.helcimHoldId
    else body.amount=cents/100
    if (action==='capture') body.preAuthTransactionId=q.helcimHoldId
    if (!active) {
      // Fetch only for this command. Never persist or return the reusable credential.
      const origin=await fetch('https://api.helcim.com/v2/card-transactions/'+id,{headers:{'api-token':key},redirect:'error',cache:'no-store'})
      if (!origin.ok) throw new Error('Could not verify the original card')
      const card=await origin.json()
      if (String(card.transactionId)!==id || card.status!=='APPROVED' || String(card.type).toLowerCase()!=='purchase' ||
          card.invoiceNumber!==r.invoice || card.currency!=='CAD' || Number(card.amount)!==r.cents/100 ||
          typeof card.cardToken!=='string' || !card.cardToken.trim()) throw new Error('No verified reusable card. Request a new payment.')
      body.cardData={cardToken:card.cardToken}
    }
    const response=await fetch('https://api.helcim.com/v2/payment/'+endpoint,{method:'POST',redirect:'error',cache:'no-store',
      headers:{'Content-Type':'application/json','api-token':key,'idempotency-key':createHash('sha256').update(operation).digest('hex').slice(0,32)},
      body:JSON.stringify(body)})
    if (!response.ok) throw new Error('Verify the payment with Helcim before retrying')
    const tx=await response.json()
    if (tx.status!=='APPROVED' || tx.currency!=='CAD' || !Number.isSafeInteger(Number(tx.transactionId)) || Number(tx.transactionId)<1 ||
        String(tx.type).toLowerCase()!==endpoint || (action!=='cancel' && Number(tx.amount)!==cents/100))
      throw new Error('Unexpected Helcim result. Reconcile before retrying.')
    return {id:String(tx.transactionId),status:action==='authorize'?'requires_capture':action==='cancel'?'canceled':'succeeded',
      amount:cents,amount_received:action==='charge'||action==='capture'?cents:0,livemode:true,currency:'cad'}
  })
  const now=new Date().toISOString()
  const next:Quote={...q}
  let lead=l
  if (action==='authorize') {
    next.helcimHoldId=Number(fact.id)
    next.balanceAuthorizationAmount=cents/100
    next.balanceAuthorizationStatus='authorized'
    next.balanceAuthorizationAuthorizedAt=now
  } else if (action==='cancel') {
    next.balanceAuthorizationStatus='canceled'
    next.balanceAuthorizationCanceledAt=now
  } else {
    if (action==='capture') {
      next.balanceAuthorizationStatus='captured'
      next.balanceAuthorizationCapturedAt=now
    }
    next.balance=(due-cents)/100
    next.balancePaidAt=now
    next.balancePaidAmount=(Math.round(Number(q.balancePaidAmount||0)*100)+cents)/100
    next.balancePaidMethod='other'
    next.paymentRecords=[...(q.paymentRecords||[]),buildPaymentRecord({quote:q,lead:l,amount:cents/100,kind:due===cents?'final':'balance',
      method:'credit_card',paidAt:now,reference:'helcim:'+fact.id,recordedBy:actor})]
    lead={...l,paymentStatus:due===cents?'paid_in_full':'deposit_received'}
  }
  const result=await persistFinancialProjection(next,lead)
  return Response.json({ok:true,...result,amount:cents/100,balance:next.balance})
}
