import { createHash } from 'node:crypto'
import { resolveStripeAccountKeyForLead } from './stripe-accounts'
import { requireSupabaseEnv } from './runtime'
import { scheduleMoveReminder } from './sales-automation'
import { buildDepositConfirmationSms } from '../deposit-confirmation'
import { requireEnv, getAppBaseUrl } from './runtime'
import { getSalesLeadForUpdate, getSalesQuote, saveSalesLead, saveSalesQuote, saveFollowUpLog } from './sales-repository'
import { sendSalesMessage } from './sales-messaging'
import { sendDepositReceipt } from './deposit-receipts'
import { sendRepAlertEmail } from './internal-notifications'
import { buildPaymentRecord } from '../payment-records'
import { getReceiptBrand, type ReceiptBrand } from '../receipt-brand'
import { bookingDecision } from '../booking-policy'
import type { CRMQuote, CRMLead } from '../types'

function buildBookingConfirmationEmail(name: string, brand: ReceiptBrand, moveDate?: string, originCity?: string, destCity?: string) {
  const first = (name || 'there').split(' ')[0]
  const dateLine = moveDate ? new Date(moveDate).toLocaleDateString('en-CA', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }) : 'TBD'
  const route = originCity && destCity ? `${originCity} → ${destCity}` : originCity || destCity || 'TBD'
  return {
    subject: `Your Move is Confirmed — ${brand.fullName}`,
    html: `<div style="font-family:system-ui,sans-serif;max-width:540px;margin:0 auto;color:#1a1a1a;"><div style="background:#071421;padding:32px 24px;border-radius:12px 12px 0 0;text-align:center;"><div style="color:#C99700;font-size:24px;font-weight:700;">${brand.fullName}</div></div><div style="background:#fff;border:1px solid #e5e7eb;border-top:none;padding:32px 24px;border-radius:0 0 12px 12px;"><h1 style="font-size:20px;font-weight:700;margin:0 0 8px;">Hi ${first} — your move is confirmed!</h1><p style="color:#555;margin:0 0 24px;line-height:1.6;">We have everything locked in. Move date: <strong>${dateLine}</strong> · Route: <strong>${route}</strong>.</p><p style="color:#555;font-size:14px;line-height:1.6;">Our team will reach out 48 hours before your move with crew details. Questions? <strong>${brand.phone}</strong></p></div></div>`,
    text: `Hi ${first}, your move with ${brand.fullName} is confirmed for ${dateLine} (${route}). We'll reach out 48 hours before. Questions? ${brand.phone}`,
  }
}



type Reservation = { phone?:boolean; cardAvailable?:boolean; consentAt?:string; consentVersion?:string; maxBalance?:number; invoice:string; cents:number; lead:string; state:'pending'|'recorded'|'review'|'done' }
type Quote = CRMQuote & { helcimReservation?:Reservation; depositGateway?:string }

export function usesHelcim(q:Quote) {
  return q.depositGateway==='helcim' || !!q.helcimReservation
}

async function api(path:string, body?:object) {
  const res=await fetch('https://api.helcim.com/v2/'+path,{
    method:body?'POST':'GET',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(9000),
    headers:{'api-token':requireEnv('HELCIM_API_TOKEN'),'Content-Type':'application/json'},
    body:body?JSON.stringify(body):undefined
  })
  if (!res.ok) throw new Error('Helcim lookup failed: '+res.status)
  return res.json()
}

function identity(quote:Quote,lead:CRMLead) {
  const cents=Math.round(quote.deposit*100)
  if (!usesHelcim(quote) || !lead.id || !quote.id || !lead.email || lead.id!==quote.leadId ||
      !lead.branch || resolveStripeAccountKeyForLead(lead)!=='saturn' || quote.status!=='accepted' ||
      !quote.termsAcceptedAt || !Number.isSafeInteger(cents) || cents<=0 || cents/100!==Number(quote.deposit) ||
      !Number.isFinite(quote.total) || quote.total<quote.deposit || quote.depositStripeSessionId ||
      quote.depositStripePaymentIntentId) throw new Error('Ineligible Helcim deposit')
  const invoice='SS'+createHash('sha256').update(JSON.stringify([quote.id,lead.id,cents])).digest('hex').slice(0,18)
  const saved=quote.helcimReservation
  if (saved && (saved.invoice!==invoice || saved.lead!==lead.id || saved.cents!==cents)) throw new Error('Deposit changed')
  return {invoice,cents,lead:lead.id}
}

async function invoiceFor(r:ReturnType<typeof identity>, create=false) {
  const matches=await api('invoices?invoiceNumber='+r.invoice)
  if (!Array.isArray(matches)) throw new Error('Cannot verify invoice')
  const list=matches.filter(i=>i.invoiceNumber===r.invoice)
  if (!list.length && create) list.push(await api('invoices',{invoiceNumber:r.invoice,currency:'CAD',convenienceFeeEnabled:false,
    lineItems:[{description:'Saturn Star moving deposit',quantity:1,price:r.cents/100}]}))
  const i=list[0]
  if (list.length!==1 || i.invoiceNumber!==r.invoice || i.currency!=='CAD' || Number(i.amount)!==r.cents/100 ||
      i.type!=='INVOICE' || Number(i.convenienceFee)!==0) throw new Error('Invoice mismatch')
  return i
}

function depositAlert(lead:CRMLead,quote:Quote,amount:number) {
  const clean=(s:string)=>s.replace(/[\r\n]/g,' ').trim()
  const html=(s:string)=>clean(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
  const name=clean(lead.name||'Customer').split(/\s+/)[0]||'Customer'
  const url=getAppBaseUrl('https://go.quote2move.com')+'/sales/leads/'+encodeURIComponent(lead.id)
  const paid='$'+amount.toFixed(2)
  const rows=[['Quote',quote.number],['Deposit paid',paid],['Balance due','$'+((Math.round(quote.total*100)-Math.round(amount*100))/100).toFixed(2)],['Phone',lead.phone||'']]
  return sendRepAlertEmail('💳 '+name+' paid deposit — '+clean(quote.number),
    '<div style="font-family:sans-serif;color:#071421;max-width:520px"><p><strong>'+html(name)+'</strong> just paid their deposit of <strong>'+paid+'</strong> via Helcim.</p>'+
    '<table style="font-size:14px;border-collapse:collapse;width:100%">'+rows.filter(row=>row[1]).map(([label,value])=>
      '<tr><td style="padding:4px 0;color:#666">'+label+'</td><td style="padding:4px 0;'+(label==='Deposit paid'?'font-weight:600;color:#0f6a53':'')+'">'+html(value)+'</td></tr>').join('')+
    '</table><p style="margin-top:16px"><a href="'+html(url)+'" style="background:#071421;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-size:13px;font-weight:600">Open in CRM →</a></p></div>')
}

async function prepareInvoice(quote:Quote,lead:CRMLead,version?:string,limit?:number,phone=false) {
  if(quote.helcimReservation?.phone && !phone) throw new Error('Phone payment pending')
  const r=identity(quote,lead)
  if (quote.depositPaidAt || lead.depositDate || quote.paymentRecords?.length ||
      ['booked','completed','lost','customer_success'].includes(lead.stage)) throw new Error('Checkout unavailable')
  // Only the winning quote revision may POST. After ambiguous failure look up the original invoice.
  const create=!quote.helcimReservation
  if (create || quote.helcimReservation?.state==='pending') {
    const consent=version==='helcim-balance-v1' && limit && limit>0 && limit===Math.round((quote.total-quote.deposit)*100)
      ? {consentAt:new Date().toISOString(),consentVersion:version,maxBalance:limit} : {}
    const reserved:Quote={...quote,helcimReservation:{...r,...consent,phone,state:'pending'}}
    const saved:Quote=await saveSalesQuote(reserved)
    if (saved.helcimReservation?.invoice!==r.invoice) throw new Error('Reservation unavailable')
  }
  const invoice=await invoiceFor(r,create)
  if (invoice.status!=='DUE') throw new Error('Checkout unavailable')
  return r
}

export async function phoneInvoice(quote:Quote,lead:CRMLead) {
  if (quote.helcimReservation && !quote.helcimReservation.phone) throw new Error('Already started')
  return prepareInvoice(quote,lead,undefined,undefined,true)
}

export async function helcimCheckoutToken(quote:Quote,lead:CRMLead,version?:string,limit?:number) {
  const r=await prepareInvoice(quote,lead,version,limit)
  const session=await api('helcim-pay/initialize',{
    paymentType:'purchase', paymentMethod:'cc', currency:'CAD', amount:r.cents/100,
    invoiceNumber:r.invoice, allowPartial:0, hasConvenienceFee:0,
  })
  if (typeof session.checkoutToken!=='string' || !session.checkoutToken.trim()) throw new Error('Missing checkout token')
  return session.checkoutToken
}

export async function reconcileHelcimQuote(id:string) {
  const quote:Quote|null=await getSalesQuote(id)
  if (!quote?.leadId || quote.helcimReservation?.state!=='pending') return 'inactive'
  const snapshot=await getSalesLeadForUpdate(quote.leadId)
  if (!snapshot || !snapshot.lead.email) throw new Error('Missing lead')
  const lead=snapshot.lead
  if (!lead.email) throw new Error('Missing recipient')
  const r=identity(quote,lead)
  const amount=r.cents/100
  const invoice=await invoiceFor(r)
  if (invoice.status!=='PAID') return 'pending'
  const txs=await api('card-transactions?invoiceNumber='+r.invoice)
  if (!Array.isArray(txs)) throw new Error('Invalid transaction response')
  const approved=txs.filter(t=>t.invoiceNumber===r.invoice && t.status==='APPROVED')
  const tx=approved[0]
  if (approved.length!==1 || String(tx.type).toLowerCase()!=='purchase' || tx.currency!=='CAD' ||
      Number(tx.amount)!==amount || !/^[1-9]\d*$/.test(String(tx.transactionId))) throw new Error('Payment requires review')
  const reference='helcim:'+tx.transactionId
  if (['lost','completed','booked','customer_success'].includes(lead.stage) || lead.depositDate ||
      lead.paymentStatus==='deposit_received' || lead.paymentStatus==='paid_in_full' || quote.depositPaidAt ||
      quote.depositPaidAmount || quote.paymentRecords?.length) throw new Error('Conflicting deposit')
  const record=buildPaymentRecord({quote,lead,amount,kind:'deposit',method:'credit_card',reference,recordedBy:'Helcim'})
  const paid:Quote={...quote,depositPaidAmount:amount,depositPaidMethod:'other',depositPaidNote:reference,
    depositPaidAt:record.paidAt,paymentRecords:[record],helcimReservation:{...quote.helcimReservation,...r,state:'recorded'}}
  if (bookingDecision(lead,paid).reason!=='accepted_and_deposit_satisfied' || !snapshot.updatedAt) throw new Error('Review booking')
  const saved:Quote=await saveSalesQuote(paid)
  await saveSalesLead({...lead,stage:'booked',bookedAt:record.paidAt,paymentStatus:amount===quote.total?'paid_in_full':'deposit_received',
    depositAmount:amount,depositDate:record.paidAt.slice(0,10),depositMethod:'Helcim',followUpDate:undefined,followUpNote:undefined},snapshot.updatedAt)
  const brand=getReceiptBrand(lead,paid)
  const mail=buildBookingConfirmationEmail(lead.name,brand,lead.moveDate,lead.originCity,lead.destCity)
  const receiptUrl=getAppBaseUrl('https://go.quote2move.com')+'/receipt?id='+encodeURIComponent(quote.id)+'&token='+encodeURIComponent(record.publicToken)
  const results=await Promise.allSettled([
    saveFollowUpLog({id:'fu_helcim_'+tx.transactionId,leadId:lead.id,type:'status_change',date:record.paidAt,createdAt:record.paidAt,notes:'Helcim deposit confirmed CAD '+amount.toFixed(2)}),
    sendSalesMessage({channel:'email',to:lead.email,subject:mail.subject,body:mail.text,htmlBody:mail.html,
      leadId:lead.id,quoteId:quote.id,actor:'automation',actorName:brand.name,idempotencyKey:reference+':booking'}),
    sendDepositReceipt({toEmail:lead.email,toName:lead.name,quoteNumber:quote.number,moveDate:quote.moveDate,
      originCity:quote.originCity,destCity:quote.destCity,depositAmount:amount,balanceAmount:Math.round((quote.total-amount)*100)/100,totalAmount:quote.total,
      paymentMethod:'Helcim',receiptNumber:record.receiptNumber,receiptUrl,paidAt:record.paidAt,reference,brand}),

    depositAlert(lead,quote,amount),
    scheduleMoveReminder(lead.id),
    lead.phone ? sendSalesMessage({channel:'sms',to:lead.phone,leadId:lead.id,quoteId:quote.id,actor:'automation',actorName:brand.name,
      idempotencyKey:reference+':sms',body:buildDepositConfirmationSms({customerName:lead.name,brandName:brand.name,amount,receiptUrl})}) : Promise.resolve()
  ])
  const failed=results.flatMap((result,i)=>result.status==='rejected'?[i]:[])
  let cardAvailable=false
  if (quote.helcimReservation.consentAt && amount<quote.total) {
    try {
      const card=await api('card-transactions/'+tx.transactionId)
      cardAvailable=String(card.transactionId)===String(tx.transactionId) && card.invoiceNumber===r.invoice &&
        card.currency==='CAD' && card.status==='APPROVED' && Number(card.amount)===amount &&
        typeof card.cardToken==='string' && !!card.cardToken.trim()
    } catch { console.warn('Saved card lookup unavailable for verified deposit') }
  }
  const final:Quote={...saved,helcimReservation:{...quote.helcimReservation,...r,cardAvailable,state:failed.length?'review':'done'}}
  await saveSalesQuote(final)
  if (failed.length) throw new Error('Notification review required: '+failed.join(','))
  return 'recorded'
}

export async function reconcilePending() {
  const {url,headers}=requireSupabaseEnv()
  const res=await fetch(url+'/rest/v1/crm_quotes?deleted=eq.false&data->helcimReservation->>state=eq.pending&select=id&order=id.asc',{headers,cache:'no-store'})
  if (!res.ok) throw new Error('Cannot read pending deposits')
  const rows=await res.json() as {id:string}[]
  const start=rows.length?(Math.floor(Date.now()/120000)*8)%rows.length:0
  const batch=rows.slice(start).concat(rows.slice(0,start)).slice(0,8)
  const results=await Promise.allSettled(batch.map(row=>reconcileHelcimQuote(row.id)))
  const errors=results.filter(r=>r.status==='rejected').length
  return {checked:batch.length,errors}
}
