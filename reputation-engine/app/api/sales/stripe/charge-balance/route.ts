import { usesHelcim } from '@/lib/server/helcim-pilot'
import { helcimBalance } from '@/lib/server/helcim-balance'
import { withFinancialCommand, persistFinancialProjection } from '@/lib/server/financial-command'
/**
 * POST /api/sales/stripe/charge-balance
 * Charges the saved card for the remaining balance after job completion.
 * Uses raw fetch (no SDK) — same pattern as the checkout route.
 */
import { NextResponse } from 'next/server'
import { getQuotePaidSoFar } from '@/lib/server/job-billing'
import { recordLeadPaymentAudit, recordQuoteUpdatedAudit } from '@/lib/server/sales-audit'
import { canHandleLeadPayments } from '@/lib/server/sales-permissions'
import { fetchStripeCardSummary, formatStripeCardPaymentLabel, stripePost } from '@/lib/server/stripe-payments'
import { buildPaymentRecord } from '@/lib/payment-records'
import { getSalesLead, getSalesQuote, saveSalesLead, saveSalesQuote } from '@/lib/server/sales-repository'
import { getSessionUser } from '@/lib/server/session'
import { sendRepAlertEmail } from '@/lib/server/internal-notifications'
import { appendStripeAccountMetadata, assertQuoteStripeAccount, requireStripeAccountForLead, stripeErrorStatus } from '@/lib/server/stripe-accounts'

async function handlePayment(request: Request) {
  const session = await getSessionUser()

  try {
    const { leadId, quoteId, amountOverride } = (await request.json()) as {
      leadId: string
      quoteId: string
      amountOverride?: number
    }

    if (!leadId || !quoteId) {
      return NextResponse.json({ error: 'leadId and quoteId are required' }, { status: 400 })
    }

    const [lead, quote] = await Promise.all([getSalesLead(leadId), getSalesQuote(quoteId)])

    if (!quote) return NextResponse.json({ error: 'Quote not found' }, { status: 404 })
    if (!lead) return NextResponse.json({ error: 'Lead not found' }, { status: 404 })
    if (quote.leadId !== leadId) {
      return NextResponse.json({ error: 'Quote does not belong to this lead.' }, { status: 400 })
    }
    if (!canHandleLeadPayments(session, lead)) {
      return NextResponse.json({ error: 'You do not have permission to charge cards for this lead.' }, { status: 403 })
    }
    if (usesHelcim(quote)) {
      return await helcimBalance(quote,lead,'charge',amountOverride,session?.name||'Staff')
    }
    const stripeAccount = requireStripeAccountForLead(lead)
    assertQuoteStripeAccount(quote, stripeAccount.key)
    if (!quote.stripeAccountKey && stripeAccount.key === 'dexa' && (quote.depositStripePaymentMethodId || quote.depositStripeCustomerId)) {
      return NextResponse.json({ error: 'Legacy card belongs to the Saturn account. Collect a new card in Dexa Stripe.' }, { status: 409 })
    }
    const stripeKey = stripeAccount.secretKey

    const quoteRecord = quote as typeof quote & {
      depositStripePaymentMethodId?: string
      depositStripeCustomerId?: string
    }

    const paymentMethodId = quoteRecord.depositStripePaymentMethodId
    const customerId = quoteRecord.depositStripeCustomerId

    if (!paymentMethodId) {
      return NextResponse.json(
        { error: 'No saved card on file. Customer must have paid the deposit by card.' },
        { status: 400 }
      )
    }

    const beforePayment = getQuotePaidSoFar(quote, lead)
    const chargeAmount = amountOverride ?? Math.max(0, Math.round((quote.total - beforePayment.totalPaid) * 100) / 100)
    if (!chargeAmount || chargeAmount <= 0) {
      return NextResponse.json({ error: 'Balance amount is zero — nothing to charge.' }, { status: 400 })
    }

    let pi: {
      id?: string
      status?: string
      error?: { message?: string }
    }
    const authorizationId = quote.balanceAuthorizationPaymentIntentId
    const authorizationLive = (quote.balanceAuthorizationStatus === 'authorized' || quote.balanceAuthorizationStatus === 'capture_due') && Number(quote.balanceAuthorizationAmount || 0) >= chargeAmount
    if (authorizationId && authorizationLive) {
      pi = await stripePost(`payment_intents/${authorizationId}/capture`, stripeKey, new URLSearchParams({ amount_to_capture: String(Math.round(chargeAmount * 100)) }))
    } else {
      const piParams = new URLSearchParams()
      piParams.set('amount', String(Math.round(chargeAmount * 100)))
      piParams.set('currency', 'cad'); piParams.set('payment_method', paymentMethodId)
      if (customerId) piParams.set('customer', customerId)
      piParams.set('confirm', 'true'); piParams.set('off_session', 'true')
      piParams.set('description', `Balance – ${quote.number} – ${lead.name}`)
      if (lead.email) piParams.set('receipt_email', lead.email)
      piParams.set('metadata[quoteId]', quote.id); piParams.set('metadata[leadId]', lead.id); piParams.set('metadata[type]', 'balance')
      appendStripeAccountMetadata(piParams, stripeAccount)
      pi = await stripePost('payment_intents', stripeKey, piParams)
    }

    if (pi.status !== 'succeeded' || !pi.id) {
      return NextResponse.json({ error: pi.error?.message || 'Charge failed' }, { status: 402 })
    }

    const paid = getQuotePaidSoFar(quote, lead)
    const nextBalance = Math.max(0, Math.round((quote.total - (paid.totalPaid + chargeAmount)) * 100) / 100)
    const paidAt = new Date().toISOString()
    const { cardBrand, cardLast4, cardFunding } = await fetchStripeCardSummary(stripeKey, paymentMethodId)
    const paymentRecord = buildPaymentRecord({ quote, lead, amount: chargeAmount, kind: nextBalance <= 0 ? 'final' : 'balance', method: cardFunding === 'debit' ? 'debit' : 'credit_card', methodLabel: formatStripeCardPaymentLabel(cardBrand, cardFunding), cardBrand, cardFunding, paidAt, reference: pi.id, cardLast4, recordedBy: session?.name, recordedByUserId: session?.userId })
    const nextQuote: import('@/lib/types').CRMQuote = {
      ...quote,
      balance: nextBalance,
      balancePaidAt: paidAt,
      balancePaidAmount: Math.round((paid.balancePaid + chargeAmount) * 100) / 100,
      balancePaidMethod: 'stripe',
      balanceAuthorizationStatus: authorizationLive ? 'captured' : quote.balanceAuthorizationStatus,
      balanceAuthorizationCapturedAt: authorizationLive ? paidAt : quote.balanceAuthorizationCapturedAt,
      stripeAccountKey: stripeAccount.key,
      paymentRecords: [...(quote.paymentRecords || []), paymentRecord],
    }

    const nextLead: import('@/lib/types').CRMLead = {
      ...lead,
      paymentStatus: nextBalance <= 0 ? 'paid_in_full' : 'deposit_received',
    }
    const { quote: updatedQuote, lead: updatedLead } = await persistFinancialProjection(nextQuote, nextLead)

    await recordQuoteUpdatedAudit(quote, updatedQuote, session?.name)
    await recordLeadPaymentAudit({
      leadId,
      quoteId,
      actorName: session?.name,
      action: 'balance_charged',
      amount: chargeAmount,
      cardBrand,
      cardLast4,
      note: nextBalance > 0 ? `Remaining balance is now ${nextBalance.toFixed(2)}.` : 'Move is now paid in full.',
    })

    const cardLabel = cardBrand && cardLast4 ? `${cardBrand} ••••${cardLast4}` : 'card on file'
    await sendRepAlertEmail(
      `💳 Balance charged — ${lead.name} — $${chargeAmount.toFixed(2)} CAD`,
      `<div style="font-family:sans-serif;max-width:520px;margin:0 auto;padding:24px">
        <div style="background:#071421;color:#fff;padding:12px 20px;border-radius:8px 8px 0 0;font-weight:700;font-size:15px">
          Balance charged — ${lead.name}
        </div>
        <div style="border:1px solid #e2e8f0;border-top:none;border-radius:0 0 8px 8px;padding:20px;font-size:14px;color:#071421">
          <p style="margin:0 0 12px"><strong>Amount charged:</strong> $${chargeAmount.toFixed(2)} CAD</p>
          <p style="margin:0 0 12px"><strong>Card:</strong> ${cardLabel}</p>
          <p style="margin:0 0 12px"><strong>Quote:</strong> ${quote.number}</p>
          <p style="margin:0 0 12px"><strong>Remaining balance:</strong> $${nextBalance.toFixed(2)} CAD${nextBalance <= 0 ? ' — <strong>Paid in full ✓</strong>' : ''}</p>
          <p style="margin:0 0 12px"><strong>Charged by:</strong> ${session?.name || 'CRM'}</p>
          <p style="margin:0"><a href="https://go.quote2move.com/sales/leads/${leadId}" style="color:#071421;font-weight:600">View lead →</a></p>
        </div>
      </div>`
    )

    return NextResponse.json({
      ok: true,
      paymentIntentId: pi.id,
      status: pi.status,
      amount: chargeAmount,
      balance: nextBalance,
      cardLast4,
      cardBrand,
      lead: updatedLead,
      quote: updatedQuote,
    })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Charge failed' }, { status: stripeErrorStatus(err) })
  }
}

export async function POST(request: Request) {
  return withFinancialCommand(request, 'charge-balance', handlePayment)
}
