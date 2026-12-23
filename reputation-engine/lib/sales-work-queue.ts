import type { CRMLead } from './types'

export const routingLabels = {
  auto: 'Original routing', sales: 'Moving inquiry', qualify: 'Needs qualification',
  operations: 'Customer service', contractors: 'Contractor / crew', partners: 'Partner',
  vendor: 'Vendor', hiring: 'Job inquiry', pitch: 'Cold caller', spam: 'Spam', wrong: 'Wrong number',
} as const
export type RouteChoice = keyof typeof routingLabels
export type RouteChange = { choice: RouteChoice; previous: RouteChoice; by: string; at: string }
export type SalesWorkQueue = 'sales' | 'realtor' | 'review' | 'qualify' | 'operations' | 'contractors' | 'partners'
type Input = Partial<CRMLead> & { parentQuoteId?: string; callbackCommitment?: { status: string }; partnerHandoff?: unknown; followUpPlan?: { reason: string } }

export function latestRoute(lead: Input) {
  const history = lead.queueHistory
  return history?.[history.length - 1]
}

export function protectedReason(l: Input) {
  if (l.quoteId || l.parentQuoteId || l.bookedAt || l.depositDate || l.depositAmount ||
      l.paymentStatus === 'deposit_received' || l.paymentStatus === 'paid_in_full' ||
      (l.stage && !['new','contacted'].includes(l.stage)) ||
      l.commercialDisposition === 'customer' || l.commercialDisposition === 'qualified_lead') return 'Quote, customer or protected stage'
  if (l.callbackCommitment?.status === 'open' || l.promises?.some(p => p.status === 'open') ||
      l.followUpPlan?.reason === 'callback_scheduled' || l.partnerHandoff) return 'Open commitment or partner handoff'
  if (l.moveDate || l.inventory?.length || l.totalItems || (l.originCity && l.destCity)) return 'Moving details on file'
  return null
}

export function getSalesWorkQueue(lead: Input): SalesWorkQueue {
  if (lead.commercialDisposition === 'not_a_lead' || lead.commercialDisposition === 'support_case') return 'review'
  if (lead.leadKind === 'realtor_opportunity') return 'realtor'
  const choice = latestRoute(lead)?.choice || 'auto'
  if (choice === 'sales' || protectedReason(lead)) return 'sales'
  if (choice === 'qualify' || choice === 'operations' || choice === 'contractors' || choice === 'partners') return choice
  if (choice !== 'auto') return 'review'
  // Route explicit partner records, never a referral source by itself.
  if (lead.commercialDisposition === 'partner_opportunity' ||
      (lead.leadKind === 'partner_opportunity' && lead.source === 'relationship_contact')) return 'partners'
  if (['new','contacted'].includes(lead.stage || '') &&
      ['twilio_call','missed_call','inbound_call'].includes(lead.source || '') &&
      !lead.email && !lead.originCity && !lead.destCity && !lead.followUpDate && !lead.followUpNote) return 'qualify'
  return 'sales'
}

export function salesAutomationExclusion(lead: Input): string | null {
  if (lead.commercialDisposition === 'not_a_lead') return 'Reviewed non-sales contact; no sales automation.'
  if (lead.commercialDisposition === 'support_case') return 'Service case requires human handling, not sales automation.'
  const choice = latestRoute(lead)?.choice
  if ((!choice || choice === 'auto') && getSalesWorkQueue(lead) === 'partners') return 'Partnership review required before sales outreach.'
  if (choice && choice !== 'auto' && choice !== 'sales') return 'Staff routing requires manual review before sales outreach.'
  return null
}

export function torontoDate(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

/** Display-only backlog. Missing dates and active commitments stay in the main queue. */
export function olderFollowUp(lead: Input, today: string, activity: (string | undefined)[] = []) {
  if (!lead.followUpDate || !lead.createdAt || lead.callbackCommitment?.status === 'open' ||
      lead.promises?.some(p => p.status === 'open') || lead.followUpPlan?.reason === 'callback_scheduled' ||
      lead.partnerHandoff || (lead.moveDate && lead.moveDate >= today)) return false
  const cutoff = Date.parse(today) - 30 * 86400000
  return [lead.createdAt, lead.followUpDate, lead.lastInboundAt, lead.lastOutboundAt, lead.lastHumanOutboundAt,
    lead.lastMissedCallAt, lead.lastVoicemailAt, latestRoute(lead)?.at, ...activity,
    ...(lead.callLogs || []).map(c => c.date)].every(d => !d || Date.parse(d) < cutoff)
}
