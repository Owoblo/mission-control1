import type { CRMLead, CRMQuote } from '../types'
import { bookingDecision } from '../booking-policy'
import { buildPaymentRecord } from '../payment-records'
import { verifyHelcimDeposit } from './helcim-checkout'

// Call under a durable payment lock with the server's reservation and fresh CRM rows.
// This prepares a transition only. Persist it and its notification jobs atomically.
export function prepareHelcimQuotePayment(
  quote: CRMQuote, lead: CRMLead,
  reservation: Parameters<typeof verifyHelcimDeposit>[0] & { quoteId: string; leadId: string; secretToken: string },
  receipt: Parameters<typeof verifyHelcimDeposit>[2],
) {
  if (!lead.id || !quote.id || quote.leadId !== lead.id || reservation.quoteId !== quote.id ||
      reservation.leadId !== lead.id || Math.round(Number(quote.deposit)*100) !== reservation.amountMinor)
    throw new Error('Quote changed since checkout')
  const payment = verifyHelcimDeposit(reservation, reservation.secretToken, receipt)
  const reference = 'helcim:' + payment.transactionId
  const records = quote.paymentRecords || []
  if (records.some(p => p.reference === reference && p.kind === 'deposit' && p.amount === payment.amountMinor/100)) return null
  if (quote.depositPaidAt || quote.depositPaidAmount || lead.depositDate || records.some(p => p.kind === 'deposit'))
    throw new Error('Existing deposit needs reconciliation')
  const amount = payment.amountMinor/100
  const record = buildPaymentRecord({quote, lead, amount, kind:'deposit', method:'credit_card', reference, recordedBy:'Helcim'})
  const updated: CRMQuote = {...quote, depositPaidAt:record.paidAt, depositPaidAmount:amount,
    depositPaidMethod:'other', depositPaidNote:reference, paymentRecords:[...records,record]}
  if (bookingDecision(lead, updated).reason !== 'accepted_and_deposit_satisfied')
    throw new Error('Quote is not eligible for automatic booking')
  return {quote:updated, notificationKey:reference}
}
