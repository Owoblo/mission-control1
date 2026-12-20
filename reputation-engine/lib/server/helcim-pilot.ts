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


async function readHelcim(path:string) {
  const response = await fetch('https://api.helcim.com/v2/'+path, {
    headers:{'api-token':requireEnv('HELCIM_API_TOKEN')}, redirect:'error', cache:'no-store'
  })
  if (!response.ok) throw new Error('Helcim lookup failed')
  return response.json()
}

async function invoiceFor(quote:CRMQuote, lead:CRMLead) {
  if (quote.id !== requireEnv('HELCIM_TEST_QUOTE_ID') || quote.leadId !== lead.id ||
      lead.email?.toLowerCase() !== 'business@starmovers.ca' || quote.status !== 'accepted' ||
      !quote.termsAcceptedAt || Number(quote.deposit)!==10 || Number(quote.total)!==10 ||
      !/^\d+$/.test(requireEnv('HELCIM_TEST_INVOICE_ID'))) throw new Error('Test quote mismatch')
  const invoice = await readHelcim('invoices/'+requireEnv('HELCIM_TEST_INVOICE_ID'))
  if (invoice.invoiceNumber !== quote.number || invoice.currency !== 'CAD' || Number(invoice.amount)!==10 ||
      invoice.type !== 'INVOICE' || Number(invoice.convenienceFee)!==0) throw new Error('Invoice mismatch')
  return invoice
}

export async function helcimQuoteUrl(quote:CRMQuote,lead:CRMLead) {
  const invoice = await invoiceFor(quote,lead)
  if (invoice.status !== 'DUE' || !invoice.token || lead.depositDate || quote.paymentRecords?.length ||
      lead.stage !== 'quoted') throw new Error('Checkout unavailable')
  return 'https://saturn-star-movers.myhelcim.com/order/?token='+encodeURIComponent(invoice.token)
}

export async function reconcileHelcimQuote() {
  const quote = await getSalesQuote(requireEnv('HELCIM_TEST_QUOTE_ID'))
  if (!quote?.leadId || quote.status !== 'accepted') return 'pending'
  const snapshot = await getSalesLeadForUpdate(quote.leadId)
  const lead = snapshot?.lead
  if (!lead || !lead.email) throw new Error('Missing lead')
  const invoice = await invoiceFor(quote,lead)
  if (invoice.status !== 'PAID') return 'pending'
  const txs = await readHelcim('card-transactions?invoiceNumber='+encodeURIComponent(quote.number))
  if (!Array.isArray(txs)) throw new Error('Invalid transaction response')
  const approved = txs.filter(t=>t.invoiceNumber===quote.number && t.status==='APPROVED')
  const tx = approved[0]
  if (approved.length!==1 || String(tx.type).toLowerCase()!=='purchase' || tx.currency!=='CAD' ||
      Number(tx.amount)!==10 || !/^[1-9]\d*$/.test(String(tx.transactionId))) throw new Error('Payment requires review')
  const reference = 'helcim:'+tx.transactionId
  const existing = quote.paymentRecords?.find(p=>p.reference===reference && p.kind==='deposit' && p.amount===10)
  if (existing && lead.stage==='booked') return 'already recorded'
  if (lead.stage!=='quoted' || lead.depositDate || lead.paymentStatus==='deposit_received' || lead.paymentStatus==='paid_in_full' ||
     (!existing && (quote.depositPaidAt || quote.depositPaidAmount || quote.paymentRecords?.length))) throw new Error('Conflicting payment')
  const record = existing || buildPaymentRecord({quote,lead,amount:10,kind:'deposit',method:'credit_card',reference,recordedBy:'Helcim'})
  const paid:CRMQuote = {...quote,depositPaidAmount:10,depositPaidMethod:'other',depositPaidNote:reference,
    depositPaidAt:record.paidAt,paymentRecords:[record]}
  if (bookingDecision(lead,paid).reason!=='accepted_and_deposit_satisfied' || !snapshot.updatedAt) throw new Error('Review booking')
  if (!existing) await saveSalesQuote(paid)
  await saveSalesLead({...lead,stage:'booked',bookedAt:record.paidAt,paymentStatus:'paid_in_full',depositAmount:10,
    depositDate:record.paidAt.slice(0,10),depositMethod:'Helcim',followUpDate:undefined,followUpNote:undefined},snapshot.updatedAt)
  const brand=getReceiptBrand(lead,paid)
  const mail=buildBookingConfirmationEmail(lead.name,brand,lead.moveDate,lead.originCity,lead.destCity)
  const receiptUrl=getAppBaseUrl('https://go.quote2move.com')+'/receipt?id='+encodeURIComponent(quote.id)+'&token='+encodeURIComponent(record.publicToken)
  const results=await Promise.allSettled([
    saveFollowUpLog({id:'fu_helcim_'+tx.transactionId,leadId:lead.id,type:'status_change',date:record.paidAt,createdAt:record.paidAt,notes:'CAD $10 Helcim test deposit confirmed.'}),
    sendSalesMessage({channel:'email',to:lead.email,subject:mail.subject,body:mail.text,htmlBody:mail.html,
      leadId:lead.id,quoteId:quote.id,actor:'automation',actorName:brand.name,idempotencyKey:reference+':booking'}),
    sendDepositReceipt({toEmail:lead.email,toName:lead.name,quoteNumber:quote.number,moveDate:quote.moveDate,
      originCity:quote.originCity,destCity:quote.destCity,depositAmount:10,balanceAmount:0,totalAmount:10,
      paymentMethod:'Helcim',receiptNumber:record.receiptNumber,receiptUrl,paidAt:record.paidAt,reference,brand}),
    sendRepAlertEmail('Helcim test deposit received — '+quote.number,'<p>CAD $10 received for the owner test. No crew dispatch required.</p>')
  ])
  const failed=results.flatMap((r,i)=>r.status==='rejected'?[i]:[])
  if (failed.length) {
    console.error('Helcim test requires notification review',failed)
    throw new Error('Check notification delivery before retrying')
  }
  return 'recorded'
}
