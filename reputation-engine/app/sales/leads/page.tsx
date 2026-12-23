'use client'

import { LeadEvidence } from '@/app/components/sales/lead-evidence'
import Link from 'next/link'
import { Suspense, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { useCurrentUser } from '@/lib/hooks/use-current-user'
import { compareLeadsByGuidance, formatRelativeTime, getLeadGuidance } from '@/lib/lead-guidance'
import { deleteSalesLead, fetchDeletedSalesLeads, fetchSalesOverview, restoreDeletedSalesLead, updateSalesLead } from '@/lib/sales-api'
import { formatDate, getLeadAssignedRepName, isBookedLikeStage, isClosedLeadStage } from '@/lib/sales'
import type { CRMLead, CRMQuote, FollowUpLog } from '@/lib/types'
import { LostLeadDialog } from '@/app/components/sales/lost-lead-dialog'
import { ConfirmDialog } from '@/app/components/confirm-dialog'
import { olderFollowUp, getSalesWorkQueue, torontoDate, latestRoute, protectedReason, routingLabels, type RouteChoice } from '@/lib/sales-work-queue'

type LeadViewMode = 'older' | 'qualify' | 'operations' | 'contractors' | 'partners' | 'focus' | 'lost' | 'nurture' | 'booked' | 'all' | 'realtor' | 'review' | 'deleted'
type DeletedLeadRow = CRMLead & { _deletedAt?: string }
type DecoratedLeadRow = {
  lead: CRMLead
  quote: CRMQuote | null
  guidance: ReturnType<typeof getLeadGuidance>
  isBooked: boolean
  isClosed: boolean
  older: boolean
  isActionable: boolean
}

const LEAD_VIEW_MODES: Array<{ id: LeadViewMode; label: string; description: string }> = [
  { id: 'focus', label: 'Needs Follow-Up', description: 'Sales actions due now. Check Needs qualification for new calls.' },
  { id: 'lost', label: 'Lost', description: 'Confirmed losses, kept out of active follow-up.' },
  { id: 'nurture', label: 'Nurture', description: 'Waiting on timing or a reply. Review the history and record the next follow-up.' },
  { id: 'older', label: 'Older follow-ups', description: 'Over 30 days overdue with no recent activity recorded. Check history before contacting.' },
  { id: 'qualify', label: 'Needs qualification', description: 'Check missed calls and unclear inquiries promptly. Confirm intent before moving them to sales.' },
  { id: 'partners', label: 'Partnerships', description: 'Referrals stay visible in sales until reviewed. Select Partner for relationship-only conversations.' },
  { id: 'operations', label: 'Operations', description: 'Customer service requests for human follow-up.' },
  { id: 'contractors', label: 'Contractors', description: 'Crew and subcontractor conversations.' },
  { id: 'booked', label: 'Booked', description: 'Booked and completed jobs that still matter operationally.' },
  { id: 'all', label: 'All active', description: 'Search across all open queues, including unqualified calls.' },
  { id: 'realtor', label: '🏠 Realtor Opps', description: 'Destination-side leads — pitch the listing agent for the current occupant\'s move.' },
  { id: 'review', label: 'Non-sales', description: 'Reviewed non-sales contacts and service cases. Keep their history; handle in the appropriate workflow.' },
  { id: 'deleted', label: 'Deleted', description: 'Recently removed leads that can still be restored.' },
]

function matchesLeadQuery(lead: CRMLead, query: string) {
  if (!query) return true
  const haystack = [
    lead.name,
    lead.phone,
    lead.email,
    lead.originAddress,
    lead.originCity,
    lead.destAddress,
    lead.destCity,
    lead.moveType,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
  return haystack.includes(query)
}

function heatBadgeClasses(tone: ReturnType<typeof getLeadGuidance>['heat']['tone']) {
  if (tone === 'risk') return 'border-rose-200 bg-rose-50 text-rose-700'
  if (tone === 'hot') return 'border-orange-200 bg-orange-50 text-orange-700'
  if (tone === 'warm') return 'border-amber-200 bg-amber-50 text-amber-700'
  if (tone === 'dormant') return 'border-fuchsia-200 bg-fuchsia-50 text-fuchsia-700'
  return 'border-slate-200 bg-slate-50 text-slate-600'
}

function stageClasses(stage: CRMLead['stage']) {
  if (stage === 'tentative') return 'border-orange-300 bg-orange-50 text-orange-700'
  if (stage === 'customer_success') return 'border-sky-200 bg-sky-50 text-sky-700'
  if (stage === 'completed') return 'border-indigo-200 bg-indigo-50 text-indigo-700'
  if (stage === 'booked') return 'border-emerald-200 bg-emerald-50 text-emerald-700'
  if (stage === 'lost') return 'border-rose-200 bg-rose-50 text-rose-600'
  return 'border-[var(--app-line)] text-[var(--app-muted)]'
}

function moveDateLabel(lead: CRMLead, quote: CRMQuote | null) {
  const date = quote?.moveDate || lead.moveDate
  return date ? formatDate(date) : 'Date TBD'
}

function sortBookedLeads(left: DecoratedLeadRow, right: DecoratedLeadRow) {
  const leftDate = new Date(left.quote?.moveDate || left.lead.moveDate || left.lead.createdAt).getTime()
  const rightDate = new Date(right.quote?.moveDate || right.lead.moveDate || right.lead.createdAt).getTime()
  return leftDate - rightDate
}

function SalesLeadsIndexContent() {
  const sample = useSearchParams().get('sample') === '1' && typeof window !== 'undefined' &&
    window.location.hostname.startsWith('mission-control1-reputation-engine-') && window.location.hostname.endsWith('.vercel.app')
  return <LeadQueues key={String(sample)} sample={sample} />
}

function LeadQueues({ sample }: { sample: boolean }) {
  const [reviewId, setReviewId] = useState('')
  const [available, setAvailable] = useState(false)
  const searchParams = useSearchParams()
  const currentUser = useCurrentUser()
  const query = searchParams.get('q')?.trim().toLowerCase() ?? ''
  const [leads, setLeads] = useState<CRMLead[]>([])
  const [quotes, setQuotes] = useState<CRMQuote[]>([])
  const [followUps, setFollowUps] = useState<FollowUpLog[]>([])
  const [deletedLeads, setDeletedLeads] = useState<DeletedLeadRow[]>([])
  const [viewMode, setViewMode] = useState<LeadViewMode>(sample ? 'all' : 'focus')
  const [loading, setLoading] = useState(true)
  const [deletedLoading, setDeletedLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [backfilling, setBackfilling] = useState(false)
  const [backfillResult, setBackfillResult] = useState<string | null>(null)
  const [rowActionId, setRowActionId] = useState<string | null>(null)
  // Pending destructive row action — always confirmed through the shared dialog first.
  const [pendingRowAction, setPendingRowAction] = useState<{ kind: 'not-interested' | 'delete'; lead: CRMLead } | null>(null)

  const linkedLeads = useMemo(() => new Set(quotes.map(q => q.leadId)), [quotes])
  const [undo, setUndo] = useState<{ lead: CRMLead; previous: RouteChoice } | null>(null)
  async function classify(lead: CRMLead, choice: RouteChoice, reversing = false) {
    if (rowActionId) return
    if (sample) {
      const previous = latestRoute(lead)?.choice || 'auto'
      const saved = { ...lead, queueHistory: [...(lead.queueHistory || []), { choice, previous, by: 'Sample', at: new Date().toISOString() }] }
      setLeads(rows => rows.map(row => row.id === lead.id ? saved : row))
      setReviewId('')
      setUndo(reversing ? null : { lead: saved, previous })
      return
    }
    setRowActionId(lead.id)
    setError(null)
    try {
      const response = await fetch('/api/sales/leads/' + encodeURIComponent(lead.id) + '/classify', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ choice, version: latestRoute(lead)?.at || '' }),
      })
      const result = await response.json()
      if (!response.ok || !result.queueHistory) throw Error(result.error || 'Could not save classification.')
      const saved = { ...lead, queueHistory: result.queueHistory }
      setLeads(rows => rows.map(row => row.id === lead.id ? { ...row, queueHistory: result.queueHistory } : row))
      setReviewId('')
      setUndo(reversing ? null : { lead: saved, previous: latestRoute(lead)?.choice || 'auto' })
    } catch (err) { setError((err as Error).message) }
    finally { setRowActionId(null) }
  }

  function classifier(lead: CRMLead) {
    return <button type="button" className="rounded-md border bg-white px-3 py-2 text-xs font-semibold text-slate-900" onClick={() => setReviewId(lead.id)}>Review history</button>
  }
  function classifyControl(lead: CRMLead) {
    if (lead.leadKind === 'realtor_opportunity' || lead.commercialDisposition === 'not_a_lead' ||
        lead.commercialDisposition === 'support_case') return null
    const last = latestRoute(lead)
    const hold = protectedReason(lead) || (linkedLeads.has(lead.id) ? 'Linked quote' : null)
    if (hold && !last) return <span className="text-xs text-[var(--app-muted)]">{hold}</span>
    return <select title="Staff classifications outside sales pause automated sales follow-ups. Original routing restores the default." aria-label={'Classify ' + lead.name} disabled={!!rowActionId}
      className="max-w-full rounded-md border border-[var(--app-line)] bg-white px-2 py-1.5 text-xs text-slate-900"
      value={last?.choice || 'auto'} onChange={e => void classify(lead, e.target.value as RouteChoice)}>
      {Object.entries(routingLabels).map(([key, label]) =>
        <option key={key} value={key} disabled={!!hold && key !== 'auto' && key !== 'sales'}>
          {key === 'auto' && !last ? 'Classify…' : label}
        </option>)}
    </select>
  }

  const canManageLeadLifecycle = currentUser?.role === 'owner' || currentUser?.role === 'manager'

  async function loadDeletedLeads() {
    try {
      setDeletedLoading(true)
      const data = await fetchDeletedSalesLeads()
      setDeletedLeads(data as DeletedLeadRow[])
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setDeletedLoading(false)
    }
  }

  async function refresh(options?: { includeDeleted?: boolean }) {
    try {
      if (sample) {
        const now = new Date().toISOString()
        const choices: RouteChoice[] = ['sales','auto','auto','contractors','pitch','partners','operations','spam','auto','auto']
        setLeads(['Avery • Moving quote','Missed call','Unknown caller','Moving crew','Marketing offer','Referral partner','Existing customer inquiry','Robocall','Morgan • Booked move','Past inquiry'].map((name,i) => ({
          id: 'example-' + i, name, stage: i === 8 ? 'booked' : 'new', source: 'missed_call',
          createdAt: i === 9 ? '2025-03-01' : now, followUpDate: i === 9 ? '2025-03-10' : undefined, updatedAt: now, phone: '', email: '', notes: '', inventory: [],
          queueHistory: choices[i] === 'auto' ? [] : [{choice: choices[i], previous:'auto', by:'Sample', at:now}]
        } as unknown as CRMLead)))
        setAvailable(true)
        return
      }
      setLoading(true)
      setAvailable(false)
      const data = await fetchSalesOverview()
      setLeads(data.leads)
      setAvailable(true)
      setQuotes(data.quotes)
      setFollowUps(data.followUps)
      if (options?.includeDeleted) {
        await loadDeletedLeads()
      }
      setError(null)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setLoading(false)
    }
  }

  async function syncCallHistory() {
    try {
      setBackfilling(true)
      setBackfillResult(null)
      const res = await fetch('/api/sales/dialer/backfill-calls', { method: 'POST' })
      const data = await res.json() as { ok?: boolean; mapped?: number; patched?: number; skipped?: number; newLeadsCreated?: number; error?: string }
      if (data.error) {
        setBackfillResult(`Error: ${data.error}`)
      } else {
        const parts = []
        if (data.mapped) parts.push(`${data.mapped} new calls logged`)
        if (data.patched) parts.push(`${data.patched} recordings attached`)
        if (data.newLeadsCreated) parts.push(`${data.newLeadsCreated} new leads created`)
        setBackfillResult(parts.length ? `Done — ${parts.join(', ')}.` : 'Done — everything is up to date.')
        void refresh({ includeDeleted: viewMode === 'deleted' })
      }
    } catch {
      setBackfillResult('Failed to sync call history.')
    } finally {
      setBackfilling(false)
    }
  }

  async function handleDeleteLead(lead: CRMLead) {
    if (!canManageLeadLifecycle) {
      setError('Only a manager or the owner can delete leads.')
      return
    }
    setPendingRowAction({ kind: 'delete', lead })
  }

  async function executeDeleteLead(lead: CRMLead) {
    setPendingRowAction(null)

    try {
      setRowActionId(lead.id)
      await deleteSalesLead(lead.id)
      setLeads(current => current.filter(item => item.id !== lead.id))
      if (viewMode === 'deleted') {
        await loadDeletedLeads()
      }
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setRowActionId(null)
    }
  }

  async function handleRestoreLead(lead: DeletedLeadRow) {
    if (!canManageLeadLifecycle) {
      setError('Only a manager or the owner can restore leads.')
      return
    }

    try {
      setRowActionId(lead.id)
      await restoreDeletedSalesLead(lead.id)
      setDeletedLeads(current => current.filter(item => item.id !== lead.id))
      await refresh()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setRowActionId(null)
    }
  }

  async function handleMarkNotInterested(lead: CRMLead) {
    setPendingRowAction({ kind: 'not-interested', lead })
  }

  async function saveReviewedStatus(lead: CRMLead, patch: Partial<CRMLead>) {
    setRowActionId(lead.id)
    try {
      const saved = await updateSalesLead(lead.id, patch)
      setLeads(current => current.map(item => item.id === saved.id ? saved : item))
      setPendingRowAction(null)
      setError(null)
    } finally {
      setRowActionId(null)
    }
  }

  useEffect(() => {
    void refresh()
  }, [])

  // Re-fetch when the user returns to this page after editing a lead elsewhere.
  // Next.js keeps this component mounted during client-side nav, so the initial
  // useEffect only fires once per session — visibilitychange catches the "back" case.
  useEffect(() => {
    function handleVisible() {
      if (!sample && !document.hidden) void refresh()
    }
    document.addEventListener('visibilitychange', handleVisible)
    return () => document.removeEventListener('visibilitychange', handleVisible)
  }, [])

  useEffect(() => {
    if (!sample && viewMode === 'deleted' && deletedLeads.length === 0 && !deletedLoading) {
      void loadDeletedLeads()
    }
  }, [deletedLeads.length, deletedLoading, viewMode])

  const today = torontoDate()

  const decoratedLeads = useMemo<DecoratedLeadRow[]>(() => {
    const activity = new Map<string, string[]>()
    function add(id: string | undefined, ...dates: (string | undefined)[]) {
      if (!id) return
      if (!activity.has(id)) activity.set(id, [])
      for (const date of dates) if (date) activity.get(id)!.push(date)
    }
    for (const q of quotes) add(q.leadId, q.createdAt, q.sentAt, q.viewedAt, q.acceptedAt, q.respondedAt)
    for (const f of followUps) add(f.leadId, f.date, f.createdAt)
    const quoteMap = new Map(quotes.map(item => [item.id, item]))
    const filtered = leads.filter(lead => matchesLeadQuery(lead, query))
    return filtered.map(lead => {
      const quote = lead.quoteId ? quoteMap.get(lead.quoteId) || null : null
      const guidance = getLeadGuidance(lead, quote, followUps)
      const isBooked = isBookedLikeStage(lead.stage)
      const isClosed = isClosedLeadStage(lead.stage)
      const isActionable = getSalesWorkQueue(lead) === 'sales' && !isBooked && !isClosed && lead.stage !== 'nurture' && guidance.action.priority >= 50
      const older = !isClosed && !isBooked && lead.stage !== 'nurture' && getSalesWorkQueue(lead) === 'sales' &&
        olderFollowUp(lead, today, activity.get(lead.id))
      if (older || (guidance.action.category === 'customer_reply' && Date.parse(lead.lastInboundAt || '') < Date.now() - 86400000)) {
        guidance.action = { ...guidance.action, nextAction: 'Review conversation before following up', reason: older ? 'Older reminder' : 'Earlier customer reply' }
      }
      return { lead, quote, guidance, isBooked, isClosed, isActionable, older }
    })
  }, [followUps, leads, query, quotes, today])

  const focusLeads = useMemo(
    () => decoratedLeads.filter(item => item.isActionable && !item.older).sort((left, right) => compareLeadsByGuidance(left, right)),
    [decoratedLeads]
  )
  const reviewLeads = decoratedLeads.filter(item => getSalesWorkQueue(item.lead) === 'review' && item.lead.commercialDisposition !== 'support_case')
  const lostLeads = decoratedLeads.filter(item => getSalesWorkQueue(item.lead) === 'sales' && item.lead.stage === 'lost')
  const nurtureLeads = useMemo(() => decoratedLeads.filter(item => getSalesWorkQueue(item.lead) === 'sales' && item.lead.stage === 'nurture').sort((a, b) => compareLeadsByGuidance(a, b)), [decoratedLeads])
  const bookedLeads = useMemo(
    () => decoratedLeads.filter(item => item.isBooked).sort(sortBookedLeads),
    [decoratedLeads]
  )
  const activeLeads = useMemo(
    () => decoratedLeads.filter(item => (!item.isClosed || item.isBooked)).sort((left, right) => compareLeadsByGuidance(left, right)),
    [decoratedLeads]
  )
  const realtorLeads = useMemo(
    () => decoratedLeads
      .filter(item => getSalesWorkQueue(item.lead) === 'realtor' && !item.isClosed)
      .sort((a, b) => {
        // Un-pitched first, then by follow-up date
        const aPitched = !!a.lead.realtorOutreachStartedAt
        const bPitched = !!b.lead.realtorOutreachStartedAt
        if (aPitched !== bPitched) return aPitched ? 1 : -1
        return (a.lead.followUpDate || '').localeCompare(b.lead.followUpDate || '')
      }),
    [decoratedLeads]
  )
  const visibleDeletedLeads = useMemo(
    () =>
      [...deletedLeads]
        .filter(lead => matchesLeadQuery(lead, query))
        .sort((left, right) => new Date(right._deletedAt || right.createdAt).getTime() - new Date(left._deletedAt || left.createdAt).getTime()),
    [deletedLeads, query]
  )

  const todaysCallList = useMemo(
    () => decoratedLeads.filter(({ lead, older }) => !older &&
      ['sales','qualify','partners'].includes(getSalesWorkQueue(lead)) && !['partners','qualify'].includes(latestRoute(lead)?.choice || '') && lead.followUpDate && lead.followUpDate <= today &&
      lead.stage !== 'nurture' && !isBookedLikeStage(lead.stage) && !isClosedLeadStage(lead.stage)
    ).sort((a, b) => (a.lead.followUpDate || '').localeCompare(b.lead.followUpDate || '')),
    [decoratedLeads, today]
  )

  const routed = {
    older: decoratedLeads.filter(r => r.older),
    qualify: decoratedLeads.filter(r => getSalesWorkQueue(r.lead) === 'qualify'),
    partners: decoratedLeads.filter(({ lead, isClosed, isBooked }) => {
      const queue = getSalesWorkQueue(lead)
      return queue === 'partners' || (queue === 'sales' && !isClosed && !isBooked &&
        lead.leadKind === 'partner_opportunity' && (!latestRoute(lead) || latestRoute(lead)?.choice === 'auto'))
    }),
    operations: decoratedLeads.filter(r => getSalesWorkQueue(r.lead) === 'operations' || r.lead.commercialDisposition === 'support_case'),
    contractors: decoratedLeads.filter(r => getSalesWorkQueue(r.lead) === 'contractors'),
  }
  const primary: LeadViewMode[] = ['focus','qualify','older','booked','all']
  function countFor(mode: typeof LEAD_VIEW_MODES[number]) {
    if (!available) return "—"
    return routed[mode.id as keyof typeof routed]?.length ?? (
                mode.id === 'review' ? reviewLeads.length : mode.id === 'lost' ? lostLeads.length : mode.id === 'nurture' ? nurtureLeads.length : mode.id === 'focus'
                  ? focusLeads.length
                  : mode.id === 'booked'
                    ? bookedLeads.length
                    : mode.id === 'realtor'
                      ? realtorLeads.length
                      : mode.id === 'deleted'
                        ? deletedLeads.length
                        : activeLeads.length)
  }
  const routedRows = viewMode in routed ? routed[viewMode as keyof typeof routed] : undefined
  const visibleLeads = routedRows ?? (viewMode === 'review' ? reviewLeads : viewMode === 'lost' ? lostLeads : viewMode === 'nurture' ? nurtureLeads : viewMode === 'focus' ? focusLeads : viewMode === 'booked' ? bookedLeads : viewMode === 'realtor' ? realtorLeads : activeLeads)
  const reviewIndex = visibleLeads.findIndex(row => row.lead.id === reviewId)
  const selected = reviewIndex >= 0 ? visibleLeads[reviewIndex].lead : null
  const nextRow = visibleLeads[reviewIndex + 1]
  const emptyText = routedRows ? 'No matching records in this queue.' : viewMode === 'review' ? 'No reviewed non-sales or service records match this filter.' : viewMode === 'lost' ? 'No lost leads match this filter.' : viewMode === 'nurture' ? 'No leads in Nurture match this filter.' :
    viewMode === 'focus'
      ? 'No leads currently need live follow-up.'
      : viewMode === 'booked'
        ? 'No booked jobs match this filter.'
        : viewMode === 'realtor'
          ? 'No realtor opportunity leads yet. They auto-generate when a customer\'s destination is set.'
          : viewMode === 'deleted'
            ? 'No deleted leads found.'
            : 'No active leads match this filter.'

  return (
    <div className="crm-shell space-y-6">
      {selected && <LeadEvidence key={selected.id} lead={selected} sample={sample} close={() => setReviewId('')}
        next={nextRow && !rowActionId ? () => setReviewId(nextRow.lead.id) : undefined}>
        {classifyControl(selected)}
        {!sample && <Link href={'/sales/leads/' + encodeURIComponent(selected.id)}>Full lead →</Link>}
        {error && <p role="alert" className="text-rose-700">{error}</p>}
      </LeadEvidence>}
      <section className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="font-display text-[28px] font-semibold tracking-tight text-[var(--app-ink)]">Leads</h1>
          <div className="mt-1 text-sm text-[var(--app-muted)]">What needs a response or decision now.</div>
        </div>
        {sample ? <span className="rounded-lg bg-amber-100 p-3 text-sm">Sample leads only. Try changing a category or undoing it. Reload to reset.</span> : <details className="relative self-start lg:self-auto">
          <summary className="crm-button cursor-pointer list-none">Tools</summary>
          <div className="absolute right-0 z-30 mt-2 grid w-52 gap-1 rounded-[10px] border border-[var(--app-line)] bg-white p-2 shadow-lg">
            <button onClick={() => void refresh({ includeDeleted: viewMode === 'deleted' })} className="rounded-[7px] px-3 py-2 text-left text-sm hover:bg-[var(--app-bg)]">Refresh data</button>
            <button onClick={() => void syncCallHistory()} disabled={backfilling} className="rounded-[7px] px-3 py-2 text-left text-sm hover:bg-[var(--app-bg)] disabled:opacity-50">{backfilling ? 'Syncing…' : 'Sync call history'}</button>
            <Link href="/sales/cleanup" className="rounded-[7px] px-3 py-2 text-sm text-[var(--app-muted)] hover:bg-[var(--app-bg)] hover:text-rose-700">Review junk leads</Link>
          </div>
        </details>}
      </section>

      {undo && <div role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-950">
        {undo.lead.name} · {routingLabels[latestRoute(undo.lead)?.choice || 'auto']}
        <button type="button" className="ml-4 font-semibold underline" disabled={!!rowActionId}
          onClick={() => void classify(undo.lead, undo.previous, true)}>Undo</button>
      </div>}
      <section className="border-b border-[var(--app-line)] pb-3">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap gap-2">
            {LEAD_VIEW_MODES.filter(mode => primary.includes(mode.id)).map(mode => {
              const count = countFor(mode)
              const active = viewMode === mode.id
              return (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => setViewMode(mode.id)}
                  className={`rounded-[7px] border px-3 py-2 text-sm font-semibold transition ${
                    active
                      ? 'border-[var(--app-ink)] bg-[var(--app-ink)] text-white'
                      : 'border-[var(--app-line)] bg-white text-[var(--app-muted)] hover:border-[var(--app-ink)] hover:text-[var(--app-ink)]'
                  }`}
                >
                  {mode.label} · {count}
                </button>
              )
            })}
            <select aria-label="Other queues" className="rounded-lg border bg-white px-3 py-2 text-sm text-slate-900"
              value={primary.includes(viewMode) ? '' : viewMode}
              onChange={e => setViewMode(e.target.value as LeadViewMode)}>
              <option value="" disabled>Other queues</option>
              {LEAD_VIEW_MODES.filter(mode => !primary.includes(mode.id) && !(sample && mode.id === 'deleted')).map(mode =>
                <option value={mode.id} key={mode.id}>{mode.label} · {countFor(mode)}</option>)}
            </select>
          </div>
          <div className="text-sm text-[var(--app-muted)]">
            {LEAD_VIEW_MODES.find(mode => mode.id === viewMode)?.description}
          </div>
        </div>
      </section>

      {/* Today's Calls / Overdue Follow-ups */}
      {available && !sample && (viewMode === 'focus' || viewMode === 'all') && todaysCallList.length > 0 && (
        <section className="overflow-hidden rounded-[10px] border border-[var(--app-line)] bg-white">
          <div className="flex items-center justify-between border-b border-[var(--app-line)] px-5 py-3">
            <span className="text-sm font-semibold text-[var(--app-ink)]">
              {todaysCallList.filter(({ lead }) => (lead.followUpDate || '') < today).length > 0
                ? `${todaysCallList.filter(({ lead }) => (lead.followUpDate || '') < today).length} overdue · `
                : ''}{todaysCallList.filter(({ lead }) => lead.followUpDate === today).length} due today
            </span>
            <span className="text-xs text-[var(--app-muted)]">Call queue</span>
          </div>
          <div className="divide-y divide-[var(--app-line)]">
            {todaysCallList.slice(0, 6).map(({ lead, guidance }) => (
              <Link key={lead.id} href={`/sales/leads/${lead.id}`} className="group flex items-center justify-between gap-4 px-5 py-3 transition hover:bg-[var(--app-bg)]">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    {(lead.followUpDate || '') < today && (
                      <span className="h-2 w-2 rounded-full bg-rose-500" />
                    )}
                    <span className="font-medium text-[var(--app-ink)]">{lead.name || 'Unnamed'}</span>
                    <span className="text-xs text-[var(--app-muted)]">{(lead.followUpDate || '') < today ? `Overdue since ${lead.followUpDate}` : 'Due today'}</span>
                  </div>
                  <div className="mt-0.5 text-xs text-[var(--app-muted)]">{guidance.action.nextAction}</div>
                </div>
                <span className="shrink-0 text-sm font-semibold text-[var(--app-accent)] opacity-0 transition group-hover:opacity-100">Open →</span>
              </Link>
            ))}
          </div>
          {todaysCallList.length > 6 ? <div className="border-t border-[var(--app-line)] px-5 py-2 text-xs text-[var(--app-muted)]">Showing the 6 oldest. {todaysCallList.length - 6} remain in the Follow-Up queue.</div> : null}
        </section>
      )}

      {backfillResult ? (
        <div className="rounded-lg border border-[var(--app-line)] bg-[var(--app-panel)] px-4 py-3 text-sm text-[var(--app-ink)]">
          {backfillResult}
        </div>
      ) : null}

      {error ? (
        <div className="flex items-center justify-between gap-4 rounded-[8px] border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-700">
          <span>{error.includes('aborted') || error.includes('timeout') ? 'Lead data took too long to load. Your records are safe.' : error}</span>
          <button type="button" onClick={() => void refresh()} className="shrink-0 rounded-[7px] border border-rose-300 bg-white px-3 py-1.5 font-semibold hover:bg-rose-100">Retry</button>
        </div>
      ) : null}

      {loading ? (
        <div className="rounded-[8px] border border-[var(--app-line)] bg-[var(--app-panel)] px-5 py-16 text-center text-sm text-[var(--app-muted)]">Loading leads...</div>
      ) : !available ? (
        <div role="status" className="rounded-lg border bg-white p-6">Lead counts are unavailable. No queues have been checked.</div>
      ) : sample ? (
        <section className="divide-y rounded-lg border bg-white">
          {!visibleLeads.length && <p className="p-5">{emptyText}</p>}
          {visibleLeads.map(({lead}) => <div key={lead.id} className="flex flex-wrap items-center justify-between gap-3 p-5">
            <strong>{lead.name}</strong>{classifier(lead)}
          </div>)}
        </section>
      ) : viewMode === 'deleted' ? (
        <div className="rounded-[8px] border border-[var(--app-line)] bg-[var(--app-panel)]">
          <div className="border-b border-[var(--app-line)] px-5 py-3 text-sm text-[var(--app-muted)]">
            Deleted leads stay out of the rep workflow but can be restored here.
          </div>
          {deletedLoading ? (
            <div className="px-5 py-16 text-center text-sm text-[var(--app-muted)]">Loading deleted leads...</div>
          ) : visibleDeletedLeads.length === 0 ? (
            <div className="px-5 py-16 text-center text-sm text-[var(--app-muted)]">{emptyText}</div>
          ) : (
            <div className="divide-y divide-[var(--app-line)]">
              {visibleDeletedLeads.map(lead => (
                <div key={lead.id} className="flex flex-col gap-3 px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="font-medium text-[var(--app-ink)]">{lead.name || 'Unnamed lead'}</div>
                      <span className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.12em] ${stageClasses(lead.stage)}`}>
                        {lead.stage.replace(/_/g, ' ')}
                      </span>
                    </div>
                    <div className="mt-1 text-sm text-[var(--app-muted)]">
                      {lead.originAddress || lead.originCity || 'Origin TBD'} → {lead.destAddress || lead.destCity || 'Destination TBD'}
                    </div>
                    <div className="mt-1 text-xs text-[var(--app-muted)]">
                      Deleted {formatRelativeTime(lead._deletedAt || lead.createdAt)} · Owner {getLeadAssignedRepName(lead) || 'Unassigned'}
                    </div>
                  </div>
                  {canManageLeadLifecycle ? (
                    <button
                      type="button"
                      onClick={() => void handleRestoreLead(lead)}
                      disabled={rowActionId === lead.id}
                      className="rounded-[8px] border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-60"
                    >
                      {rowActionId === lead.id ? 'Restoring...' : 'Restore Lead'}
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </div>
      ) : viewMode === 'nurture' ? (
        <div className="space-y-3">
          {!nurtureLeads.length && <p>{emptyText}</p>}
          {nurtureLeads.map(({ lead, guidance }) => <Link key={lead.id} href={`/sales/leads/${lead.id}`} className="block rounded-lg border bg-white p-4">
            <div className="font-semibold">{lead.name}</div>
            <div className="text-sm">{[lead.phone, lead.email].filter(Boolean).join(' · ') || 'Contact details missing'}</div>
            <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-4">
              <div><dt>Market</dt><dd>{guidance.branchLabel}</dd></div>
              <div><dt>Expected move</dt><dd>{lead.moveDate || 'Needs confirmation'}</dd></div>
              <div><dt>Last contact</dt><dd>{(() => { const at = [lead.nurtureLastCheckInAt, lead.lastInboundAt, lead.lastOutboundAt, ...(lead.callLogs || []).map(call => call.date), ...followUps.filter(log => log.leadId === lead.id && ['call', 'email', 'sms'].includes(log.type)).map(log => log.date)].filter((value): value is string => Boolean(value)).sort().at(-1); return at ? formatRelativeTime(at) : 'No contact recorded' })()}</dd></div>
              <div><dt>Next check-in</dt><dd>{lead.followUpDate || 'Set check-in date'}</dd></div>
            </dl>
            <p className="mt-3 text-sm text-violet-700">Open to log a check-in or update the schedule</p>
          </Link>)}
        </div>
      ) : (
        <div className="rounded-[8px] border border-[var(--app-line)] bg-[var(--app-panel)]">
          <div className="space-y-3 p-3 md:hidden">
            {visibleLeads.length === 0 ? (
              <div className="rounded-[18px] border border-dashed border-[var(--app-line)] bg-[var(--app-bg)] px-4 py-12 text-center text-sm text-[var(--app-muted)]">
                {emptyText}
              </div>
            ) : (
              visibleLeads.map(({ lead, quote, guidance }) => (
                <div key={lead.id} className="rounded-[18px] border border-[var(--app-line)] bg-[var(--app-bg)] p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="truncate font-medium text-[var(--app-ink)]">{lead.name}</div>
                        <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${heatBadgeClasses(guidance.heat.tone)}`}>
                          {guidance.heat.label} · {guidance.heat.score}
                        </span>
                      </div>
                      <div className="mt-1 text-xs text-[var(--app-muted)]">
                        {guidance.stageLabel} · {guidance.branchLabel} · Owner {guidance.ownerLabel}
                      </div>
                    </div>
                    <span className={`shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.12em] ${stageClasses(lead.stage)}`}>
                      {guidance.stageLabel}
                    </span>
                  </div>
                  <div className="mt-3 text-sm text-[var(--app-muted)]">
                    {lead.originAddress || lead.originCity || 'Origin TBD'} → {lead.destAddress || lead.destCity || 'Destination TBD'}
                  </div>
                  <div className="mt-3 rounded-[12px] bg-white px-3 py-3">
                    <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--app-muted)]">Next Action</div>
                    <div className="mt-1 text-sm font-semibold text-[var(--app-ink)]">{guidance.action.nextAction}</div>
                    <div className="mt-1 text-xs text-[var(--app-muted)]">{guidance.action.reason}</div>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
                    <div>
                      <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--app-muted)]">Move</div>
                      <div className="mt-1 text-[var(--app-ink)]">{moveDateLabel(lead, quote)}</div>
                    </div>
                    <div>
                      <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--app-muted)]">Last Activity</div>
                      <div className="mt-1 text-[var(--app-ink)]">{formatRelativeTime(guidance.latestActivity.at)}</div>
                    </div>
                  </div>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <Link href={`/sales/leads/${lead.id}`} className="crm-button">Open Lead</Link>
                    {classifier(lead)}
                    <button
                      type="button"
                      onClick={() => void handleMarkNotInterested(lead)}
                      disabled={rowActionId === lead.id}
                      className="rounded-[8px] border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-500 hover:bg-slate-50 disabled:opacity-60"
                    >
                      ✕ Not Interested
                    </button>
                    {canManageLeadLifecycle ? (
                      <button
                        type="button"
                        onClick={() => void handleDeleteLead(lead)}
                        disabled={rowActionId === lead.id}
                        className="rounded-[8px] border border-rose-200 bg-white px-4 py-2 text-sm font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-60"
                      >
                        {rowActionId === lead.id ? '...' : 'Delete'}
                      </button>
                    ) : null}
                  </div>
                </div>
              ))
            )}
          </div>
          <div className="hidden md:block">
            <div className="grid grid-cols-[minmax(0,1.2fr)_140px_minmax(0,1fr)_140px_130px_120px] gap-4 border-b border-[var(--app-line)] px-5 py-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--app-muted)]">
              <div>Lead</div>
              <div>Heat</div>
              <div>Next Action</div>
              <div>Move</div>
              <div>Last Activity</div>
              <div>Actions</div>
            </div>
            {visibleLeads.length === 0 ? (
              <div className="px-5 py-16 text-center text-sm text-[var(--app-muted)]">{emptyText}</div>
            ) : (
              <div>
                {visibleLeads.map(({ lead, quote, guidance }) => (
                  <div
                    key={lead.id}
                    className="grid grid-cols-[minmax(0,1.2fr)_140px_minmax(0,1fr)_140px_130px_120px] gap-4 border-b border-[var(--app-line)] px-5 py-4 text-sm"
                  >
                    <Link href={`/sales/leads/${lead.id}`} className="min-w-0 hover:opacity-80">
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="font-medium text-[var(--app-ink)]">{lead.name}</div>
                        <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${stageClasses(lead.stage)}`}>
                          {guidance.stageLabel}
                        </span>
                        {viewMode !== 'older' && guidance.action.priority >= 80 && (
                          <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-bold text-rose-700">⚡ Urgent</span>
                        )}
                      </div>
                      <div className="mt-0.5 text-xs text-[var(--app-muted)]">
                        {guidance.branchLabel} · Owner {guidance.ownerLabel}
                      </div>
                      <div className="mt-1 text-xs text-[var(--app-muted)]">
                        {lead.originAddress || lead.originCity || 'Origin TBD'} → {lead.destAddress || lead.destCity || 'Destination TBD'}
                      </div>
                    </Link>
                    <div className="self-start">
                      <div className="mb-2">{classifier(lead)}</div>
                      <div className={`inline-flex rounded-full border px-2.5 py-1 text-[11px] font-semibold ${heatBadgeClasses(guidance.heat.tone)}`}>
                        {guidance.heat.label} · {guidance.heat.score}
                      </div>
                      <div className="mt-2 text-xs text-[var(--app-muted)]">{guidance.heat.reasons[0] || 'No heat signal'}</div>
                    </div>
                    <Link href={`/sales/leads/${lead.id}`} className="min-w-0 hover:opacity-80">
                      <div className="font-medium text-[var(--app-ink)]">{guidance.action.nextAction}</div>
                      <div className="mt-1 text-xs text-[var(--app-muted)]">{guidance.action.reason}</div>
                    </Link>
                    <div className="text-[var(--app-ink)]">{moveDateLabel(lead, quote)}</div>
                    <div className="text-[var(--app-muted)]">{formatRelativeTime(guidance.latestActivity.at)}</div>
                    <div className="flex items-start justify-end gap-2">
                      <Link href={`/sales/leads/${lead.id}`} className="rounded-[8px] border border-[var(--app-line)] bg-white px-3 py-2 text-xs font-semibold text-[var(--app-ink)] hover:border-[var(--app-ink)]">
                        Open
                      </Link>
                      <button
                        type="button"
                        onClick={() => void handleMarkNotInterested(lead)}
                        disabled={rowActionId === lead.id}
                        title="Mark as not interested — removes from active pipeline"
                        className="rounded-[8px] border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-500 hover:bg-slate-50 disabled:opacity-60"
                      >
                        ✕ Not Interested
                      </button>
                      {canManageLeadLifecycle ? (
                        <button
                          type="button"
                          onClick={() => void handleDeleteLead(lead)}
                          disabled={rowActionId === lead.id}
                          className="rounded-[8px] border border-rose-200 bg-white px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-60"
                        >
                          {rowActionId === lead.id ? '...' : 'Delete'}
                        </button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
      {pendingRowAction?.kind === 'not-interested' && <LostLeadDialog
        key={pendingRowAction.lead.id}
        lead={pendingRowAction.lead}
        onCancel={() => setPendingRowAction(null)}
        onSave={patch => saveReviewedStatus(pendingRowAction.lead, patch)}
      />}
      <ConfirmDialog
        open={pendingRowAction?.kind === 'delete'}
        title={pendingRowAction?.kind === 'delete' ? 'Delete this lead?' : 'Mark as not interested?'}
        message={
          pendingRowAction?.kind === 'delete'
            ? `Remove ${pendingRowAction.lead.name || 'this lead'} from the active queue? You can restore it from Deleted later.`
            : `Move ${pendingRowAction?.lead.name || 'this lead'} to lost as not interested? It leaves the active pipeline.`
        }
        confirmLabel={pendingRowAction?.kind === 'delete' ? 'Delete lead' : 'Mark not interested'}
        destructive
        busy={rowActionId === pendingRowAction?.lead.id}
        onConfirm={() => {
          if (!pendingRowAction) return
          if (pendingRowAction.kind === 'delete') void executeDeleteLead(pendingRowAction.lead)

        }}
        onCancel={() => setPendingRowAction(null)}
      />
    </div>
  )
}

export default function SalesLeadsIndexPage() {
  return (
    <Suspense fallback={<div className="crm-shell"><div className="crm-panel px-5 py-16 text-center text-sm text-[var(--app-muted)]">Loading leads...</div></div>}>
      <SalesLeadsIndexContent />
    </Suspense>
  )
}
