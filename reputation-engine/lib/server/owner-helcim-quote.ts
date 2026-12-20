import { randomBytes } from 'node:crypto'
import { buildQuoteEmailHtml } from '../quote-email-html'
import { getReceiptBrand } from '../receipt-brand'
import { dateStamp, formatDate, formatMoney, validUntil, normalizeQuote } from '../sales'
import { hasDeliverableQuotePricing, quoteDeliveryBlockReason } from '../quote-pricing-safety'
import { getSalesLead, getSalesQuote, getSalesClient, saveSalesLead, saveSalesQuote, saveSalesClient } from './sales-repository'
import { enqueueQuoteSendJob, listQuoteSendJobsForQuote } from './quote-send-jobs'
import { processQuoteSendJob } from './quote-send-worker'
import { readEnv } from './runtime'

export async function sendOwnerQuoteOnce() {
  const email=readEnv('SATURN_OWNER_TEST_261220')
  if (!email || !readEnv('HELCIM_API_TOKEN')) return
  const id='qt_ssm_hc_261220', leadId='lead_ssm_hc_261220', clientId='cli_ssm_hc_261220'
  if ((await listQuoteSendJobsForQuote(id)).length) return
  const name='John', createdAt=dateStamp(), moveDate='2027-01-20'
  const description='Owner payment test only — no physical move or crew dispatch.'
  const client=await getSalesClient(clientId) || await saveSalesClient({id:clientId,name,email,type:'residential',createdAt})
  if (client.email!==email) throw Error('Recipient mismatch')
  const lead=await getSalesLead(leadId) || await saveSalesLead({id:leadId,name,email,stage:'quoted',branch:'toronto',moveType:'residential',
    originCity:'Toronto',destCity:'Toronto',moveDate,createdAt,notes:description})
  if (lead.email!==email || lead.phone || lead.branch!=='toronto' || lead.stage!=='quoted' || (lead.quoteId && lead.quoteId!==id)) throw Error('Lead mismatch')
  const draft=normalizeQuote({id,number:'SSM-HC-261220',clientId,leadId,status:'draft',createdAt,moveDate,originCity:'Toronto',destCity:'Toronto',
    moveDescription:description,moveType:'residential',acceptToken:randomBytes(32).toString('hex'),validDays:7,paymentTerms:'deposit_required',
    lineItems:[{description,amount:8.85,pricingSource:'manual'}],subtotal:8.85,hst:1.15,total:10,deposit:10,balance:0})
  const record={...draft,depositGateway:'helcim'}
  const quote=await getSalesQuote(id) || await saveSalesQuote(record)
  if (quote.leadId!==leadId || quote.clientId!==clientId || quote.status!=='draft' || !quote.acceptToken ||
      quote.total!==10 || quote.deposit!==10 || (quote as {depositGateway?:string}).depositGateway!=='helcim' ||
      !hasDeliverableQuotePricing(quote) || quoteDeliveryBlockReason(quote)) throw Error('Invalid owner quote')
  const brand=getReceiptBrand(lead,quote)
  const acceptUrl='https://go.quote2move.com/quote-accept?id='+id+'&token='+encodeURIComponent(quote.acceptToken)
  const htmlBody=buildQuoteEmailHtml({brandName:brand.fullName,customerName:name,moveDate:formatDate(moveDate),originCity:'Toronto',destCity:'Toronto',
    total:quote.subtotal,deposit:quote.deposit,acceptUrl,validUntilText:validUntil(quote),moveDescription:description})
  const body=['Hi John,',description,'Move Date: '+formatDate(moveDate),'Total: '+formatMoney(quote.total),'Deposit to book: '+formatMoney(quote.deposit),
    'Review and confirm here:',acceptUrl,'This quote is valid until '+validUntil(quote)+'.',brand.fullName].join('\n\n')
  const job=await enqueueQuoteSendJob({quoteId:id,leadId,channel:'email',recipient:email,subject:'Your moving estimate from '+brand.name,
    body,htmlBody,actor:'automation',actorName:brand.name,notes:description})
  const result=await processQuoteSendJob(job)
  console.info('Owner quote delivery',result?.status)
}
