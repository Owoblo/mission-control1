import { getSessionUser } from '@/lib/server/session'
import { canAccessSalesWorkspace, canEditLead } from '@/lib/server/sales-permissions'
import { getSalesLeadForUpdate, listSalesQuotes, saveSalesLead } from '@/lib/server/sales-repository'
import { latestRoute, protectedReason, routingLabels, type RouteChoice } from '@/lib/sales-work-queue'

function fail(error: string, status: number) { return Response.json({ error }, { status }) }

export async function POST(request: Request, props: { params: Promise<{ id: string }> }) {
  const session = await getSessionUser()
  if (!session || !canAccessSalesWorkspace(session)) return fail('Sign in to sales.', 401)
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/json' ||
      request.headers.get('sec-fetch-site') === 'cross-site') return fail('Invalid request.', 403)
  const body = await request.json().catch(() => null)
  if (typeof body?.choice !== 'string' || !Object.prototype.hasOwnProperty.call(routingLabels, body.choice)) return fail('Invalid classification.', 400)
  const choice = body.choice as RouteChoice
  const by = session.userId || session.name
  if (!by) return fail('Sign in with a named account.', 403)
  const { id } = await props.params
  const snapshot = await getSalesLeadForUpdate(id)
  if (!snapshot?.updatedAt || !canEditLead(session, snapshot.lead)) return fail('This record is unavailable or assigned to another rep.', 403)
  const { lead } = snapshot
  const last = latestRoute(lead)
  if ((last?.at || '') !== body.version) return fail('Routing changed. Refresh and review the record.', 409)
  if (lead.mergedIntoLeadId || lead.leadKind === 'realtor_opportunity' || ['not_a_lead','support_case'].includes(lead.commercialDisposition || '')) return fail('Review this record in its original workflow.', 409)
  if (choice !== 'auto' && choice !== 'sales') {
    const reason = protectedReason(lead)
    if (reason || (await listSalesQuotes()).some(q => q.leadId === id)) return fail((reason || 'Linked quote') + '. Keep this record in sales.', 409)
  }
  const previous = last?.choice || 'auto'
  if (choice === previous) return fail('Already classified.', 409)
  const change = { choice, previous, by, at: new Date().toISOString() }
  const queueHistory = [...(lead.queueHistory || []), change].slice(-50)
  try {
    await saveSalesLead({ ...lead, queueHistory }, snapshot.updatedAt)
    return Response.json({ queueHistory })
  } catch {
    return fail('Could not confirm the save. Refresh before trying again.', 409)
  }
}
