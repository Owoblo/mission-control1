'use client'
import { LeadAttentionEvidence } from '@/app/components/sales/lead-attention-evidence'
import { CustomerCommunicationStatus } from '@/app/components/sales/customer-communication-status'

import { CustomerFeedbackPanel } from '@/app/components/sales/customer-feedback-panel'
import { PartnerHandoffPanel } from '@/app/components/sales/partner-handoff-panel'
import { resolveQuoteDraftPricing } from '@/lib/quote-draft-pricing'
import { rebaseQuoteDraftUpdate } from '@/lib/quote-draft-revision'
import { lostTransitionError } from '@/lib/lead-verification'
import { AdditionalJobsPanel } from '@/app/components/sales/lead-detail/additional-jobs-panel'
import PaymentRecoveryPanel from '@/app/components/payment-recovery-panel'

import { OperatingPlanPanel } from '@/app/components/sales/lead-detail/operating-plan-panel'
import Link from 'next/link'
import { readMlsScan } from '@/lib/mls-scan-stream'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useParams, useRouter, useSearchParams } from 'next/navigation'
import { PromiseTracker } from '@/app/components/sales/promise-tracker'
import { OpportunityNetworkWorkspace } from '@/app/components/sales/opportunity-network-workspace'
import type {
  LeadEmailMessage,
  LeadSmsMessage,
} from '@/app/components/sales/lead-detail/lead-communications-panel'
import {
  buildDraftLeadSignature,
  buildLeadDraftPayload,
  buildSavedLeadSignature,
  createLeadDraftState,
} from '@/app/components/sales/lead-detail/lead-draft'
import dynamic from 'next/dynamic'
const CollectCardModal = dynamic(
  () => import('@/app/components/sales/collect-card-modal').then(m => ({ default: m.CollectCardModal })),
  { ssr: false }
)
const ConsultationBookingModal = dynamic(
  () => import('@/app/components/sales/consultation-booking-modal').then(m => ({ default: m.ConsultationBookingModal })),
  { ssr: false }
)
const EstimateDraftModal = dynamic(
  () => import('@/app/components/sales/lead-detail/estimate-draft-modal').then(m => ({ default: m.EstimateDraftModal })),
  { ssr: false }
)
const FastLaneModal = dynamic(
  () => import('@/app/components/sales/fast-lane-modal').then(m => ({ default: m.FastLaneModal })),
  { ssr: false }
)

type ReviewRequestPreview = {
  smsBody: string
  emailSubject: string
  emailBody: string
  reviewFlowUrl: string
  googleReviewUrl: string
  profileLabel: string
  brandName: string
  originAddress: string
}
const InventoryVerificationPanel = dynamic(
  () => import('@/app/components/sales/lead-detail/inventory-verification-panel').then(m => ({ default: m.InventoryVerificationPanel })),
  { ssr: false }
)
const LeadCommunicationsPanel = dynamic(
  () => import('@/app/components/sales/lead-detail/lead-communications-panel').then(m => ({ default: m.LeadCommunicationsPanel })),
  { ssr: false }
)
const LeadTimeline = dynamic(
  () => import('@/app/components/sales/lead-detail/lead-timeline').then(m => ({ default: m.LeadTimeline })),
  { ssr: false }
)
const PhotoRequestDialog = dynamic(
  () => import('@/app/components/sales/lead-detail/photo-request-dialog').then(m => ({ default: m.PhotoRequestDialog })),
  { ssr: false }
)
const VideoSurveyPanel = dynamic(
  () => import('@/app/components/sales/lead-detail/video-survey-panel').then(m => ({ default: m.VideoSurveyPanel })),
  { ssr: false }
)
const PaymentReceiptCenter = dynamic(
  () => import('@/app/components/sales/payment-receipt-center').then(m => ({ default: m.PaymentReceiptCenter })),
  { ssr: false }
)
import { LeadBasicsPanel } from '@/app/components/sales/lead-detail/lead-basics-panel'
import { ListingMatchPicker } from '@/app/components/sales/listing-match-picker'
import { CRMRecordContext, CRMRecordLayout, CRMRecordMain, CRMRecordWidget } from '@/app/components/crm-layout'
import { useCurrentUser } from '@/lib/hooks/use-current-user'
import {
  DEFAULT_ROOM_OPTIONS,
  buildRoomBreakdown,
  normalizeRoomName,
  roomDisplayOrder,
} from '@/app/components/sales/lead-detail/helpers'
import { INVENTORY_PRESETS, createInventoryItemFromPreset } from '@/lib/item-presets'
import { hasRichListingContext, shouldPreferListingSnapshot } from '@/lib/listing'
import { getMovePolicyFinding } from '@/lib/move-policy'
import {
  getListingSideContactDisplayName,
  getListingSideContactFirstName,
  getListingSideContactRoleLabel,
  isPersonalEmailDomain,
} from '@/lib/realtor-opportunity'
import { buildStarterInventoryPlan, mergeStarterInventory } from '@/lib/starter-inventory'
import { formatRelativeTime, getLeadGuidance } from '@/lib/lead-guidance'
import {
  getDefaultSaturnBranchNumber,
  getSaturnBranchLabel,
  getSaturnBusinessNumberFromSmsMessage,
  pickSaturnBranchPhoneNumber,
} from '@/lib/sales-phones'
import { VerificationPanel } from '@/app/components/sales/lead-detail/verification-panel'
import { DEPOSIT_METHODS, FOLLOW_UP_STATUSES, LEAD_CONTEXT_FLAGS, LOST_REASONS, SALES_LEAD_STAGES, computeQuoteTotals, deriveInventoryMetrics, estimateLeadQuote, formatDate, formatDateTime, formatMoney, getDefaultPaymentTerms, getLeadAssignedRepName, getSalesBranchLabel, isAutoGeneratedEstimateLineItemDescription, isBookedLikeStage, isClosedLeadStage } from '@/lib/sales'
import { buildTentativeReservationSms, buildTentativeReservationUpdate, TENTATIVE_REASON_LABELS } from '@/lib/tentative-reservation'
import { NurtureDialog } from '@/app/components/sales/nurture-dialog'
import { confirmJob, createLeadQuote, deleteSalesLead, deleteSalesQuote, enrichSalesAddress, fetchSalesLead, fetchSalesLeadFollowUps, fetchSalesQuote, fetchSalesUsers, handoffRealtorOpportunityLead, saveLeadConsultation, saveSalesFollowUp, sendSalesMessage, updateSalesLead, updateSalesQuote, uploadLeadMedia } from '@/lib/sales-api'
import { sanitizeInventoryRooms } from '@/lib/inventory-sanitizer'
import { buildInventoryVerificationChoiceKeyMap } from '@/lib/inventory-verification'
import { detectSpamLead } from '@/lib/spam-detector'
import { displayEmailSubject } from '@/lib/email-display'
import { isPhotoSurveyLinkExpired } from '@/lib/survey-links'
import { deriveJobReadiness, deriveOperatingExceptions, deriveOperatingStage, OPERATING_STAGE_META } from '@/lib/job-spine'
import { ConfirmDialog } from '@/app/components/sales/confirm-dialog'
import type { UserRole } from '@/lib/auth'
import type { PartnerDirectoryEntry } from '@/lib/partner-directory'
import type {
  CRMAutomationJob,
  CustomerQuoteScope,
  CRMLead,
  CRMQuote,
  EstimateRouteContext,
  FollowUpLog,
  InventoryItem,
  JobFactors,
  LeadAutomationSettings,
  QuoteLineItem,
  ListingMatch,
  ListingMatchStatus,
} from '@/lib/types'

interface SalesUserOption {
  id: string
  name: string
  role: UserRole
}

type AutoSaveState = 'idle' | 'dirty' | 'saving' | 'saved' | 'error'

const DEFAULT_AUTOMATION_SETTINGS: Required<LeadAutomationSettings> = {
  nudgeIfQuoteNotOpened: true,
  nudgeIfSurveyNotCompleted: true,
  nudgeIfQuoteViewedNoResponse: true,
  nudgeBeforeQuoteExpires: true,
}

function resolveAutomationSettings(settings?: LeadAutomationSettings | null): Required<LeadAutomationSettings> {
  return {
    ...DEFAULT_AUTOMATION_SETTINGS,
    ...(settings || {}),
  }
}

function automationJobLabel(job: CRMAutomationJob) {
  if (job.kind === 'quote_followup') return 'Quote not opened'
  if (job.kind === 'quote_viewed_followup') return 'Quote viewed, no response'
  if (job.kind === 'quote_expiry_followup') return 'Quote expires soon'
  if (job.kind === 'survey_followup') return 'Survey incomplete'
  if (job.kind === 'move_reminder') return 'Booked move reminder'
  if (job.kind === 'stale_reactivation') return 'Stale lead reactivation'
  if (job.kind === 'lost_feedback') return 'Lost lead feedback'
  return 'Scheduled automation'
}

function isCustomerFacingQuote(quote?: CRMQuote | null) {
  if (!quote) return false
  return Boolean(
    quote.billingModel === 'binding' ||
    quote.sentAt ||
    quote.viewedAt ||
    quote.acceptedAt ||
    quote.depositPaidAt ||
    ['sent', 'viewed', 'accepted', 'invoiced'].includes(quote.status)
  )
}

export default function SalesLeadDetailPage() {
  const params = useParams() as { id?: string }
  const router = useRouter()
  const searchParams = useSearchParams()
  const currentUser = useCurrentUser()
  const estimateIntent = searchParams?.get('estimate') === '1'
  const [lead, setLead] = useState<CRMLead | null>(null)
  const [quote, setQuote] = useState<CRMQuote | null>(null)
  const removedInventoryKeysRef = useRef<Set<string>>(new Set())
  const inventoryPersistTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const inventoryPersistRevisionRef = useRef(0)
  const inventoryPersistPendingRef = useRef(false)
  const leadPollInFlightRef = useRef(false)
  const smsFetchInFlightRef = useRef(false)
  const emailFetchInFlightRef = useRef(false)
  const [followUps, setFollowUps] = useState<FollowUpLog[]>([])
  const [automationSettings, setAutomationSettings] = useState<Required<LeadAutomationSettings>>(DEFAULT_AUTOMATION_SETTINGS)
  const [automationJobs, setAutomationJobs] = useState<CRMAutomationJob[]>([])
  const [automationLoading, setAutomationLoading] = useState(false)
  const [automationSavingKey, setAutomationSavingKey] = useState<string | null>(null)
  const [showUnsavedLeaveModal, setShowUnsavedLeaveModal] = useState(false)
  const [unsavedLeaveBusy, setUnsavedLeaveBusy] = useState(false)
  const [stage, setStage] = useState<CRMLead['stage']>('new')
  const [showNurture, setShowNurture] = useState(false)
  const [followUpDate, setFollowUpDate] = useState('')
  const [followUpStatus, setFollowUpStatus] = useState<CRMLead['followUpStatus'] | ''>('')
  const [leadName, setLeadName] = useState('')
  const [leadPhone, setLeadPhone] = useState('')
  const [leadEmail, setLeadEmail] = useState('')
  const [moveDate, setMoveDate] = useState('')
  const [moveDateFlexible, setMoveDateFlexible] = useState(false)
  const [moveDateFlexibleReason, setMoveDateFlexibleReason] = useState('')
  const [moveType, setMoveType] = useState<CRMLead['moveType']>('residential')
  const [propertyBedrooms, setPropertyBedrooms] = useState<CRMLead['propertyBedrooms']>()
  const [propertyType, setPropertyType] = useState<CRMLead['propertyType']>()
  const [originStairFlights, setOriginStairFlights] = useState(0)
  const [destStairFlights, setDestStairFlights] = useState(0)
  const [originElevatorAccess, setOriginElevatorAccess] = useState<boolean | undefined>(undefined)
  const [destElevatorAccess, setDestElevatorAccess] = useState<boolean | undefined>(undefined)
  const [branch, setBranch] = useState<CRMLead['branch']>()
  const [leadSource, setLeadSource] = useState('')
  const [referralCustomerName, setReferralCustomerName] = useState('')
  const [partnerReferral, setPartnerReferral] = useState<PartnerDirectoryEntry | null>(null)
  const [originAddress, setOriginAddress] = useState('')
  const [originCity, setOriginCity] = useState('')
  const [originAccess, setOriginAccess] = useState('')
  const [destAddress, setDestAddress] = useState('')
  const [destCity, setDestCity] = useState('')
  const [destAccess, setDestAccess] = useState('')
  const [parkingNotes, setParkingNotes] = useState('')
  const [moveReason, setMoveReason] = useState('')
  const [customerPriority, setCustomerPriority] = useState('')
  const [notes, setNotes] = useState('')
  const [realtorBrokerage, setRealtorBrokerage] = useState('')
  const [inventory, setInventory] = useState<InventoryItem[]>([])
  const [inventoryLoading, setInventoryLoading] = useState(false)
  const [analysisBusy, setAnalysisBusy] = useState(false)
  const [activePhotoIndex, setActivePhotoIndex] = useState(0)
  const [activityType, setActivityType] = useState<FollowUpLog['type']>('call')
  const [activityNotes, setActivityNotes] = useState('')
  const [presetSearch, setPresetSearch] = useState('')
  const [saving, setSaving] = useState(false)
  const [autoSaveState, setAutoSaveState] = useState<AutoSaveState>('idle')
  const [lastAutoSavedAt, setLastAutoSavedAt] = useState<string | null>(null)
  const [creatingQuote, setCreatingQuote] = useState(false)
  const [surveyBusy, setSurveyBusy] = useState(false)
  const existingSurveyToken = (lead as unknown as Record<string, unknown>)?.surveyToken as string | undefined
  const existingSurveyExpiry = (lead as unknown as Record<string, unknown>)?.surveyTokenExpiresAt as string | undefined
  const existingSurveyIsExpired = isPhotoSurveyLinkExpired(existingSurveyExpiry)
  const [surveyUrl, setSurveyUrl] = useState<string | null>(
    existingSurveyToken && existingSurveyToken !== 'set' && !existingSurveyIsExpired
      ? (typeof window !== 'undefined' ? `${window.location.origin}/survey/${existingSurveyToken}` : null)
      : null
  )
  const [mediaUploadRoom, setMediaUploadRoom] = useState<string>('Living Room')
  const [mediaUploadPurpose, setMediaUploadPurpose] = useState<'customer_media' | 'receipt'>('customer_media')
  const [mediaUploadFiles, setMediaUploadFiles] = useState<File[]>([])
  const [mediaUploadBusy, setMediaUploadBusy] = useState(false)
  const [mediaUploadNotice, setMediaUploadNotice] = useState<string | null>(null)
  const [loggingActivity, setLoggingActivity] = useState(false)
  const [consultationActive, setConsultationActive] = useState(false)
  const [consultationSaving, setConsultationSaving] = useState(false)
  const [consultationNotes, setConsultationNotes] = useState('')
  const [consultationSummary, setConsultationSummary] = useState('')
  const [consultationSeconds, setConsultationSeconds] = useState(0)
  const [deleteBusy, setDeleteBusy] = useState(false)
  const [blockLeadBusy, setBlockLeadBusy] = useState(false)
  const [blockLeadNotice, setBlockLeadNotice] = useState<string | null>(null)
  const [leadCommandBarCompact, setLeadCommandBarCompact] = useState(false)
  const [guidancePanelCollapsed, setGuidancePanelCollapsed] = useState(() => {
    try {
      const stored = localStorage.getItem('ss_guidance_collapsed')
      return stored == null ? true : stored === '1'
    } catch {
      return true
    }
  })
  const [simpleLeadView, setSimpleLeadView] = useState(() => {
    try {
      const stored = localStorage.getItem('ss_simple_lead_view')
      return stored == null ? true : stored === '1'
    } catch {
      return true
    }
  })
  function toggleGuidancePanel() {
    setGuidancePanelCollapsed(v => {
      const next = !v
      try { localStorage.setItem('ss_guidance_collapsed', next ? '1' : '0') } catch {}
      return next
    })
  }
  function toggleSimpleLeadView() {
    setSimpleLeadView(v => {
      const next = !v
      try { localStorage.setItem('ss_simple_lead_view', next ? '1' : '0') } catch {}
      return next
    })
  }
  const [contextFlag, setContextFlag] = useState<string>('')
  const [assignedRep, setAssignedRep] = useState<string>('')
  const [assignedRepUserId, setAssignedRepUserId] = useState<string>('')
  const [salesUsers, setSalesUsers] = useState<SalesUserOption[]>([])
  const [estimateDate, setEstimateDate] = useState<string>('')
  const [estimateTime, setEstimateTime] = useState<string>('')
  // Lost reason modal
  const [showLostModal, setShowLostModal] = useState(false)
  const [lostReason, setLostReason] = useState<string>('')
  const [tentativeDecisionDate, setTentativeDecisionDate] = useState(() => new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10))
  const [tentativeReason, setTentativeReason] = useState<NonNullable<CRMLead['tentativeReason']>>('reviewing_estimate')
  const [tentativeNotes, setTentativeNotes] = useState('')
  const [tentativeSendSms, setTentativeSendSms] = useState(true)
  const [tentativeSaving, setTentativeSaving] = useState(false)
  const [lostNotes, setLostNotes] = useState<string>('')
  const [aiLossLoading, setAiLossLoading] = useState(false)
  const [aiLossSuggested, setAiLossSuggested] = useState(false)
  const [pendingStage, setPendingStage] = useState<CRMLead['stage'] | null>(null)
  const [fastLaneOpen, setFastLaneOpen] = useState(false)
  const [showApptSmsModal, setShowApptSmsModal] = useState(false)
  const [apptSmsPendingPayload, setApptSmsPendingPayload] = useState<Record<string, unknown> | null>(null)
  const [showConsultationModal, setShowConsultationModal] = useState(false)
  const [showPhotoRequestDialog, setShowPhotoRequestDialog] = useState(false)
  const [photoRequestData, setPhotoRequestData] = useState<{ surveyUrl: string; draftSms: string; token: string } | null>(null)
  const [photoRequestSmsBody, setPhotoRequestSmsBody] = useState('')
  const [photoRequestSending, setPhotoRequestSending] = useState(false)
  const [removedMediaUndo, setRemovedMediaUndo] = useState<{ assetId: string; label: string; timer: ReturnType<typeof setTimeout> } | null>(null)
  const [dispatchBriefOpen, setDispatchBriefOpen] = useState(false)
  const [dispatchBriefText, setDispatchBriefText] = useState('')
  const [dispatchBriefBusy, setDispatchBriefBusy] = useState(false)
  // In-UI confirm dialog (replaces window.confirm)
  const [confirmDialog, setConfirmDialog] = useState<{
    open: boolean; title: string; message: string; confirmLabel?: string; destructive?: boolean; resolve: (ok: boolean) => void
  }>({ open: false, title: '', message: '', resolve: () => {} })
  function showConfirm(title: string, message: string, opts?: { confirmLabel?: string; destructive?: boolean }): Promise<boolean> {
    return new Promise(resolve => {
      setConfirmDialog({ open: true, title, message, ...opts, resolve })
    })
  }
  function dismissConfirm(ok: boolean) {
    confirmDialog.resolve(ok)
    setConfirmDialog(d => ({ ...d, open: false }))
  }
  // Confirm job modal
  const [showConfirmJobModal, setShowConfirmJobModal] = useState(false)
  const [confirmJobDeposit, setConfirmJobDeposit] = useState<string>('')
  const [confirmJobDepositMethod, setConfirmJobDepositMethod] = useState<string>('E-Transfer')
  const [confirmJobBusy, setConfirmJobBusy] = useState(false)
  const [depositLinkBusy, setDepositLinkBusy] = useState(false)
  const [logDepositOpen, setLogDepositOpen] = useState(false)
  const [logDepositAmount, setLogDepositAmount] = useState('')
  const [logDepositMethod, setLogDepositMethod] = useState<'cash' | 'etransfer' | 'cheque'>('etransfer')
  const [logDepositNote, setLogDepositNote] = useState('')
  const [logDepositBusy, setLogDepositBusy] = useState(false)
  const [receiptEmail, setReceiptEmail] = useState('')
  const [receiptSendSms, setReceiptSendSms] = useState(true)
  const [receiptBusy, setReceiptBusy] = useState(false)
  const [receiptNotice, setReceiptNotice] = useState<string | null>(null)
  const [chargeDepositBusy, setChargeDepositBusy] = useState(false)
  const [chargeBalanceBusy, setChargeBalanceBusy] = useState(false)
  const [chargeBalanceFlash, setChargeBalanceFlash] = useState<{ amount: number; remaining: number } | null>(null)
  const [sendInvoiceBusy, setSendInvoiceBusy] = useState(false)
  const [balanceOverrideAmount, setBalanceOverrideAmount] = useState('')
  const [balanceOverrideNote, setBalanceOverrideNote] = useState('')
  const [reviewSentBusy, setReviewSentBusy] = useState(false)
  const [reviewSent, setReviewSent] = useState(false)
  const [reviewPreviewOpen, setReviewPreviewOpen] = useState(false)
  const [reviewPreviewBusy, setReviewPreviewBusy] = useState(false)
  const [reviewPreview, setReviewPreview] = useState<ReviewRequestPreview | null>(null)
  const [collectCardOpen, setCollectCardOpen] = useState(false)
  const [incidentOpen, setIncidentOpen] = useState(false)
  const [incidentType, setIncidentType] = useState<'damage' | 'complaint' | 'lost_item' | 'delay' | 'other'>('damage')
  const [incidentDesc, setIncidentDesc] = useState('')
  const [incidentBusy, setIncidentBusy] = useState(false)
  const [quoteModalOpen, setQuoteModalOpen] = useState(false)
  const [quoteModalBusy, setQuoteModalBusy] = useState(false)
  const quoteSaveInFlight = useRef(false)
  const [quoteSaveNotice, setQuoteSaveNotice] = useState('')
  const [quoteModalDirty, setQuoteModalDirty] = useState(false)
  const [additionalQuotes, setAdditionalQuotes] = useState<CRMQuote[]>([])
  const [quoteLineItems, setQuoteLineItems] = useState<QuoteLineItem[]>([])
  const [quoteDiscountAmount, setQuoteDiscountAmount] = useState(0)
  const [quoteDiscountLabel, setQuoteDiscountLabel] = useState('')
  const [quoteMoveDescription, setQuoteMoveDescription] = useState('')
  const [quoteInternalNotes, setQuoteInternalNotes] = useState('')
  const [quoteMoveTime, setQuoteMoveTime] = useState('09:00')
  const [quoteLegs, setQuoteLegs] = useState<import('@/lib/types').QuoteLeg[]>([])
  const [jobFactors, setJobFactors] = useState<JobFactors>({})
  const [recalculateBusy, setRecalculateBusy] = useState(false)
  // Ref always holds the latest quoteLineItems — avoids stale closure in auto-recalculate effect
  const quoteLineItemsRef = useRef<QuoteLineItem[]>([])
  const quoteDraftTypeRef = useRef<'standard' | 'labor_only' | 'packing_only' | 'long_distance' | 'storage'>('standard')
  const pricingMetaRef = useRef<{
    crewSize: number
    estimatedHours: number
    truckCount: number
    estimatedWeightLbs?: number
    longDistanceDistanceKm?: number
    longDistanceTruckCost?: number
    longDistanceGasCost?: number
    longDistanceInsuranceCost?: number
    longDistanceMiscCost?: number
    longDistanceMarkupRate?: number
  }>({ crewSize: 3, estimatedHours: 3, truckCount: 1 })
  const composerUserEdited = useRef(false)
  const [outcomeOpen, setOutcomeOpen] = useState(false)
  const [onsiteChangeOpen, setOnsiteChangeOpen] = useState(false)
  const [onsiteReason, setOnsiteReason] = useState('')
  const [onsiteNote, setOnsiteNote] = useState('')
  const [onsiteDeltaHours, setOnsiteDeltaHours] = useState('')
  const [onsiteExtraCost, setOnsiteExtraCost] = useState('')
  const [onsiteNotifyCustomer, setOnsiteNotifyCustomer] = useState(false)
  const [onsiteChangeType, setOnsiteChangeType] = useState<'onsite_addition' | 'scope_change' | 'customer_request' | 'correction'>('onsite_addition')
  const [onsiteBusy, setOnsiteBusy] = useState(false)
  const [onsiteDone, setOnsiteDone] = useState(false)
  const [outcomeActualHours, setOutcomeActualHours] = useState('')
  const [outcomeActualCrew, setOutcomeActualCrew] = useState('')
  const [outcomeDamage, setOutcomeDamage] = useState(false)
  const [outcomeRating, setOutcomeRating] = useState<number>(0)
  const [outcomeReview, setOutcomeReview] = useState(false)
  const [outcomeReferral, setOutcomeReferral] = useState(false)
  const [outcomeNotes, setOutcomeNotes] = useState('')
  const [outcomeBusy, setOutcomeBusy] = useState(false)
  const [outcomeSaved, setOutcomeSaved] = useState(false)
  const [composerOpen, setComposerOpen] = useState(false)
  const [composerChannel, setComposerChannel] = useState<'sms' | 'email'>('sms')
  const [composerSubject, setComposerSubject] = useState('Following up — Saturn Star Moving')
  const [composerBody, setComposerBody] = useState('')
  const [composerBusy, setComposerBusy] = useState(false)
  const [scBusy, setScBusy] = useState(false)
  const [emailMessages, setEmailMessages] = useState<LeadEmailMessage[]>([])
  const [emailsLoading, setEmailsLoading] = useState(false)
  const [smsMessages, setSmsMessages] = useState<LeadSmsMessage[]>([])
  const [smsLoading, setSmsLoading] = useState(false)
  const [smsSending, setSmsSending] = useState(false)
  const [smsSendError, setSmsSendError] = useState<string | null>(null)
  const [smsInput, setSmsInput] = useState('')
  const [smsChannel, setSmsChannel] = useState<'sms' | 'whatsapp'>('sms')
  const smsAreaRef = useRef<HTMLDivElement>(null)
  const [listingLookupBusy, setListingLookupBusy] = useState(false)
  const [listingDecision, setListingDecision] = useState<{ status: ListingMatchStatus; candidates: ListingMatch[]; requestedUnit: string | null } | null>(null)
  const [scanProgress, setScanProgress] = useState<{ batch: number; totalBatches: number; status: string } | null>(null)
  const [scanResult, setScanResult] = useState<{ totalItems: number; truckLabel: string; cubicFeet: number; flags: string[] } | null>(null)
  const [activeTab, setActiveTab] = useState<'timeline' | 'emails' | 'sms'>('timeline')
  const [error, setError] = useState<string | null>(null)
  const [handoffName, setHandoffName] = useState('')
  const [handoffPhone, setHandoffPhone] = useState('')
  const [handoffEmail, setHandoffEmail] = useState('')
  const [handoffBusy, setHandoffBusy] = useState(false)
  const [opportunityNotice, setOpportunityNotice] = useState<string | null>(null)
  const previousOpportunityLeadIdRef = useRef<string | undefined>(undefined)
  const consultationRecorderRef = useRef<MediaRecorder | null>(null)
  const consultationStreamRef = useRef<MediaStream | null>(null)
  const consultationChunksRef = useRef<Blob[]>([])
  const mediaUploadInputRef = useRef<HTMLInputElement | null>(null)
  const pendingLeaveActionRef = useRef<'history-back' | string | null>(null)
  const historyGuardArmedRef = useRef(false)
  const bypassLeaveGuardRef = useRef(false)
  const autoSaveTimerRef = useRef<number | null>(null)
  const draftLeadSignatureRef = useRef<string | null>(null)
  const autoSaveBlockedSignatureRef = useRef<string | null>(null)
  const assignmentOptions = useMemo(() => {
    const options = [...salesUsers]
    if (assignedRep && !options.some(user => user.id === assignedRepUserId || user.name === assignedRep)) {
      options.unshift({
        id: assignedRepUserId || `legacy:${assignedRep}`,
        name: assignedRep,
        role: 'sales_rep',
      })
    }
    return options
  }, [assignedRep, assignedRepUserId, salesUsers])
  const assignedRepSelectValue = useMemo(() => {
    if (assignedRepUserId) return assignedRepUserId
    return assignmentOptions.find(user => user.name === assignedRep)?.id || ''
  }, [assignedRep, assignedRepUserId, assignmentOptions])
  const leadOwnerName = useMemo(() => getLeadAssignedRepName(lead) || 'Unassigned', [lead])
  const canReassignCurrentLead = currentUser?.role === 'owner' || currentUser?.role === 'manager'
  const canDeleteCurrentLead = currentUser?.role === 'owner' || currentUser?.role === 'manager'
  const canControlLeadAutomation = useMemo(() => {
    if (!lead || !currentUser) return false
    if (currentUser.role === 'owner' || currentUser.role === 'manager') return true
    const ownerUserId = lead.assignedRepUserId?.trim()
    const ownerName = getLeadAssignedRepName(lead)?.trim()
    if (!ownerUserId && !ownerName) return false
    return currentUser.userId === ownerUserId || (!!currentUser.name && currentUser.name === ownerName)
  }, [currentUser, lead])
  const canHandleCurrentLeadCommunication = useMemo(() => {
    if (!lead || !currentUser) return false
    return currentUser.role === 'owner' || currentUser.role === 'manager' || currentUser.role === 'sales_rep'
  }, [currentUser, lead])
  const canHandleCurrentLeadPayments = useMemo(() => {
    if (!lead || !currentUser) return false
    if (currentUser.role === 'owner' || currentUser.role === 'manager') return true
    if (currentUser.role !== 'sales_rep') return false
    const ownerUserId = lead.assignedRepUserId?.trim()
    const ownerName = getLeadAssignedRepName(lead)?.trim()
    if (!ownerUserId && !ownerName) return true
    return currentUser.userId === ownerUserId || (!!currentUser.name && currentUser.name === ownerName)
  }, [currentUser, lead])
  // Any rep with CRM access can edit any lead — assignment is informational only.
  // Changes are tagged to the acting user via follow-up log entries.
  const canEditCurrentLead = useMemo(() => {
    if (!lead || !currentUser) return false
    return true
  }, [currentUser, lead])
  const leadReadOnlyReason = useMemo(() => null, [])
  const coreWorkflowNote = useMemo(() => {
    const note = lead?.followUpNote?.trim() || ''
    if (/^Provisional quote sent\. Collect before final confirmation:/i.test(note)) {
      return 'Provisional quote sent — scope follow-up required before final confirmation.'
    }
    return note
  }, [lead?.followUpNote])

  useEffect(() => {
    function syncLeadCommandBarMode() {
      setLeadCommandBarCompact(window.scrollY > 220)
    }

    syncLeadCommandBarMode()
    window.addEventListener('scroll', syncLeadCommandBarMode, { passive: true })
    return () => window.removeEventListener('scroll', syncLeadCommandBarMode)
  }, [])

  function ensureLeadEditable() {
    if (canEditCurrentLead) return true
    setError(leadReadOnlyReason || 'This lead is view-only for you.')
    return false
  }

  function ensureLeadCommunicationAccess() {
    if (canHandleCurrentLeadCommunication) return true
    setError('You do not have access to handle calls or follow-ups on this lead.')
    return false
  }

  function ensureLeadPaymentAccess() {
    if (canHandleCurrentLeadPayments) return true
    setError('You do not have permission to collect or charge cards on this lead.')
    return false
  }

  const helcimState=(quote as (CRMQuote & {helcimReservation?:{state:string;consentAt?:string;cardAvailable?:boolean}})|null)?.helcimReservation
  const helcimCard=!!(helcimState?.state==='done' && helcimState.consentAt && helcimState.cardAvailable)
  const hasStoredPaymentCard = helcimState ? helcimCard : !!quote?.depositStripePaymentMethodId
  const storedPaymentCardLabel = useMemo(() => {
    if (helcimCard) return 'Helcim'
    const brand = (quote?.depositStripeCardBrand || '').trim()
    const last4 = (quote?.depositStripeCardLast4 || '').trim()
    if (brand && last4) return `${brand.toUpperCase()} ending ${last4}`
    if (last4) return `Card ending ${last4}`
    if (brand) return `${brand.toUpperCase()} card`
    return 'Card on file'
  }, [helcimCard, quote?.depositStripeCardBrand, quote?.depositStripeCardLast4])

  function applyLeadSnapshot(nextLead: CRMLead, options?: { hydrateForm?: boolean; preserveInventory?: boolean }) {
    const incomingRemovedKeys = new Set(nextLead.removedInventoryItemKeys || [])
    removedInventoryKeysRef.current.forEach(key => incomingRemovedKeys.add(key))
    removedInventoryKeysRef.current = incomingRemovedKeys
    const filteredInventory = filterRemovedInventoryItems(nextLead.inventory || [])
    const filteredMetrics = deriveInventoryMetrics(filteredInventory)
    const normalizedLead = {
      ...nextLead,
      inventory: filteredMetrics.inventory,
      totalItems: filteredMetrics.totalItems,
      totalCubicFeet: filteredMetrics.totalCubicFeet,
      totalWeightLbs: filteredMetrics.totalWeightLbs,
      roomBreakdown: buildRoomBreakdown(filteredMetrics.inventory),
      removedInventoryItemKeys: Array.from(incomingRemovedKeys),
    }
    setLead(normalizedLead)

    if (!options?.hydrateForm) {
      return
    }

    const draftState = createLeadDraftState(normalizedLead)
    setStage(draftState.stage)
    setFollowUpDate(draftState.followUpDate)
    setFollowUpStatus(draftState.followUpStatus)
    setLeadName(draftState.leadName)
    setLeadPhone(draftState.leadPhone)
    setLeadEmail(draftState.leadEmail)
    setMoveDate(draftState.moveDate)
    setMoveDateFlexible(draftState.moveDateFlexible)
    setMoveDateFlexibleReason(draftState.moveDateFlexibleReason)
    setMoveType(draftState.moveType)
    setPropertyBedrooms(draftState.propertyBedrooms)
    setPropertyType(draftState.propertyType)
    setOriginStairFlights(draftState.originStairFlights ?? 0)
    setDestStairFlights(draftState.destStairFlights ?? 0)
    setOriginElevatorAccess(draftState.originElevatorAccess)
    setDestElevatorAccess(draftState.destElevatorAccess)
    setBranch(draftState.branch)
    setLeadSource(draftState.leadSource)
    setReferralCustomerName(draftState.referralCustomerName)
    setPartnerReferral(draftState.partnerReferral)
    setOriginAddress(draftState.originAddress)
    setOriginCity(draftState.originCity)
    setOriginAccess(draftState.originAccess)
    setDestAddress(draftState.destAddress)
    setDestCity(draftState.destCity)
    setDestAccess(draftState.destAccess)
    setParkingNotes(draftState.parkingNotes)
    setMoveReason(draftState.moveReason)
    setCustomerPriority(draftState.customerPriority)
    setNotes(draftState.notes)
    setRealtorBrokerage(draftState.realtorBrokerage)
    if (!options?.preserveInventory) setInventory(filterRemovedInventoryItems(draftState.inventory || []))
    setJobFactors(draftState.jobFactors)
    setContextFlag(draftState.contextFlag)
    setAssignedRep(draftState.assignedRep)
    setAssignedRepUserId(draftState.assignedRepUserId)
    setEstimateDate(draftState.estimateDate)
    setEstimateTime(draftState.estimateTime)
    setLostReason(draftState.lostReason)
    setLostNotes(draftState.lostNotes)
    setAutomationSettings(resolveAutomationSettings(nextLead.automationSettings))
    setMediaUploadNotice(null)
    setHandoffName('')
    setHandoffPhone('')
    setHandoffEmail('')
  }

  function mergeFollowUpLog(entry: FollowUpLog) {
    setFollowUps(current =>
      [...current.filter(item => item.id !== entry.id), entry].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
    )
  }

  function applyAutomationLeadState(nextLead: CRMLead) {
    setLead(current =>
      current
        ? {
            ...current,
            automationSettings: nextLead.automationSettings,
            automationStatus: nextLead.automationStatus,
            automationPausedUntil: nextLead.automationPausedUntil,
            automationPauseReason: nextLead.automationPauseReason,
            automationHandoffAt: nextLead.automationHandoffAt,
            automationHandoffReason: nextLead.automationHandoffReason,
            lastAutomationOutboundAt: nextLead.lastAutomationOutboundAt,
            automationLastJobAt: nextLead.automationLastJobAt,
          }
        : nextLead
    )
    setAutomationSettings(resolveAutomationSettings(nextLead.automationSettings))
  }

  async function refreshAutomationState(leadId: string) {
    setAutomationLoading(true)
    try {
      const response = await fetch(`/api/sales/leads/${leadId}/automation`, {
        cache: 'no-store',
        credentials: 'include',
      })

      if (response.status === 403) {
        setAutomationJobs([])
        setAutomationSettings(resolveAutomationSettings(lead?.automationSettings))
        return
      }

      const payload = await response.json() as {
        error?: string
        lead?: CRMLead
        settings?: Required<LeadAutomationSettings>
        jobs?: CRMAutomationJob[]
      }

      if (!response.ok) {
        throw new Error(payload.error || 'Failed to load automation state')
      }

      if (payload.lead) {
        applyAutomationLeadState(payload.lead)
      } else if (payload.settings) {
        setAutomationSettings(resolveAutomationSettings(payload.settings))
      }
      setAutomationJobs(payload.jobs || [])
    } catch (err) {
      setAutomationJobs([])
      setError((err as Error).message)
    } finally {
      setAutomationLoading(false)
    }
  }

  async function updateLeadAutomationSettings(patch: Partial<LeadAutomationSettings>, savingKey: string) {
    if (!lead?.id) return
    setAutomationSavingKey(savingKey)
    try {
      const response = await fetch(`/api/sales/leads/${lead.id}/automation`, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ settings: patch }),
      })
      const payload = await response.json() as {
        error?: string
        lead?: CRMLead
        settings?: Required<LeadAutomationSettings>
        jobs?: CRMAutomationJob[]
      }
      if (!response.ok) {
        throw new Error(payload.error || 'Failed to update automation settings')
      }
      if (payload.lead) {
        applyAutomationLeadState(payload.lead)
      } else if (payload.settings) {
        setAutomationSettings(resolveAutomationSettings(payload.settings))
      }
      setAutomationJobs(payload.jobs || [])
      setError(null)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setAutomationSavingKey(null)
    }
  }

  async function cancelLeadAutomationJob(jobId: string) {
    if (!lead?.id) return
    setAutomationSavingKey(jobId)
    try {
      const response = await fetch(`/api/sales/leads/${lead.id}/automation`, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'cancel_job', jobId }),
      })
      const payload = await response.json() as {
        error?: string
        lead?: CRMLead
        jobs?: CRMAutomationJob[]
      }
      if (!response.ok) {
        throw new Error(payload.error || 'Failed to cancel scheduled nudge')
      }
      if (payload.lead) {
        applyAutomationLeadState(payload.lead)
      }
      setAutomationJobs(payload.jobs || [])
      setError(null)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setAutomationSavingKey(null)
    }
  }

  async function refresh(currentLeadId: string): Promise<{ quoteId?: string } | null> {
    try {
      const nextLead = await fetchSalesLead(currentLeadId)
      if (nextLead && !lead) applyLeadSnapshot(nextLead, { hydrateForm: true })
      // Quote and timeline data are useful, but they must never make the lead itself
      // disappear when an auxiliary Supabase request is temporarily slow.
      const quotePayload = nextLead?.quoteId
        ? await fetchSalesQuote(nextLead.quoteId).catch(() => null)
        : null
      setQuote(quotePayload?.quote || null)
      setQuoteDiscountAmount(Number(quotePayload?.quote?.discountAmount || 0))
      setQuoteDiscountLabel(quotePayload?.quote?.discountLabel || '')
      setQuoteMoveTime(quotePayload?.quote?.moveTime || '09:00')
      // Restore pricing meta from saved quote so Save Draft doesn't overwrite with defaults
      if (quotePayload?.quote) {
        const q = quotePayload.quote
        quoteDraftTypeRef.current = q.quoteType || 'standard'
        setQuoteLegs(q.legs || [])
        pricingMetaRef.current = {
          crewSize: q.crewSize || 3,
          estimatedHours: q.estimatedHours || 3,
          truckCount: q.truckCount || 1,
          estimatedWeightLbs: q.estimatedWeightLbs,
          longDistanceDistanceKm: q.longDistanceDistanceKm,
          longDistanceTruckCost: q.longDistanceTruckCost,
          longDistanceGasCost: q.longDistanceGasCost,
          longDistanceInsuranceCost: q.longDistanceInsuranceCost,
          longDistanceMiscCost: q.longDistanceMiscCost,
          longDistanceMarkupRate: q.longDistanceMarkupRate,
        }
      }
      // Load additional quotes (multi-job leads)
      const extraIds = (nextLead?.quoteIds || []).filter(qid => qid !== nextLead?.quoteId)
      if (extraIds.length > 0) {
        const extras = await Promise.all(
          extraIds.map(qid => fetchSalesQuote(qid).then(r => r?.quote).catch(() => null))
        )
        setAdditionalQuotes(extras.filter(Boolean) as CRMQuote[])
      } else {
        setAdditionalQuotes([])
      }
      const leadFollowUps = await fetchSalesLeadFollowUps(currentLeadId).catch(() => [])
      setFollowUps(leadFollowUps)
      if (nextLead) {
        // Only reset form fields if the rep has no unsaved edits — prevents background
        // automation refreshes from overwriting addresses or other in-progress changes.
        const hasInFlightEdits = draftLeadSignatureRef.current !== null &&
          autoSaveBlockedSignatureRef.current === null
        applyLeadSnapshot(nextLead, { hydrateForm: !hasInFlightEdits, preserveInventory: inventoryPersistPendingRef.current })
        // Always sync inventory from DB — scan results must reach the estimate modal
        // regardless of whether the rep has in-flight edits on other fields.
        if (hasInFlightEdits && !inventoryPersistPendingRef.current && Array.isArray(nextLead.inventory)) {
          setInventory(filterRemovedInventoryItems(nextLead.inventory))
        }
        setAutomationSettings(resolveAutomationSettings(nextLead.automationSettings))
        // Fetch inbound emails from Zoho (stored in email_messages table) for this lead's email
        if (nextLead.email) {
          fetch(`/api/sales/email-messages?email=${encodeURIComponent(nextLead.email)}`)
            .then(r => r.ok ? r.json() : [])
            .then((msgs: typeof emailMessages) => setEmailMessages(msgs))
            .catch(() => {})
        }
        void refreshAutomationState(nextLead.id)
      }
      setError(nextLead ? null : 'Lead not found')
      return nextLead ? { quoteId: nextLead.quoteId } : null
    } catch (err) {
      setError((err as Error).message)
      return null
    }
  }

  useEffect(() => {
    fetchSalesUsers()
      .then(setSalesUsers)
      .catch(() => setSalesUsers([]))
  }, [])

  useEffect(() => {
    setReceiptEmail(lead?.email || '')
    setReceiptNotice(null)
  }, [lead?.id])

  useEffect(() => {
    if (!params?.id) return
    setLead(null)
    setQuote(null)
    setFollowUps([])
    setAutomationJobs([])
    setAutomationSettings(DEFAULT_AUTOMATION_SETTINGS)
    setError(null)
    void refresh(params.id).then(async (data) => {
      if (estimateIntent) {
        if (data?.quoteId) {
          setQuoteModalOpen(true)
        } else {
          // No quote yet — create one so Save Draft / Preview & Send are enabled
          await createQuote()
        }
      }
    })
  }, [estimateIntent, params?.id])

  useEffect(() => {
    if (!lead || lead.leadKind === 'realtor_opportunity') {
      previousOpportunityLeadIdRef.current = lead?.destinationOpportunityLeadId
      return
    }

    if (lead.destinationOpportunityLeadId && lead.destinationOpportunityLeadId !== previousOpportunityLeadIdRef.current) {
      setOpportunityNotice('Realtor opportunity lead generated from this destination.')
    }

    previousOpportunityLeadIdRef.current = lead.destinationOpportunityLeadId
  }, [lead?.destinationOpportunityLeadId, lead?.leadKind])

  // ── Auto-poll lead every 10s to pick up new calls in real-time ──────────────
  useEffect(() => {
    if (!params?.id) return
    const interval = window.setInterval(async () => {
      if (document.hidden || leadPollInFlightRef.current) return
      leadPollInFlightRef.current = true
      try {
        const nextLead = await fetchSalesLead(params.id!).catch(() => null)
        if (nextLead) {
          setLead(prev => {
            if (!prev) return nextLead
            // Merge live fields without overwriting active form edits
            return { ...prev, callLogs: nextLead.callLogs }
          })
        }
      } finally {
        leadPollInFlightRef.current = false
      }
    }, 10_000)
    return () => clearInterval(interval)
  }, [params?.id])

  useEffect(() => {
    if (!params?.id) return

    function handleDialerLeadCallLogged(event: Event) {
      const customEvent = event as CustomEvent<{ leadId?: string; lead?: CRMLead | null }>
      if (!customEvent.detail?.leadId || customEvent.detail.leadId !== params.id || !customEvent.detail.lead) return

      setLead(prev => {
        if (!prev) return customEvent.detail!.lead!
        return {
          ...prev,
          callLogs: customEvent.detail!.lead!.callLogs,
          lastInboundAt: customEvent.detail!.lead!.lastInboundAt,
          lastOutboundAt: customEvent.detail!.lead!.lastOutboundAt,
          lastHumanOutboundAt: customEvent.detail!.lead!.lastHumanOutboundAt,
        }
      })
    }

    window.addEventListener('crm:lead-call-logged', handleDialerLeadCallLogged)
    return () => {
      window.removeEventListener('crm:lead-call-logged', handleDialerLeadCallLogged)
    }
  }, [params?.id])

  // Recording archive/transcription is handled by webhooks for new calls. Older or
  // missing calls stay available through explicit timeline actions so opening a
  // lead does not fan out to Twilio/OpenAI.

  useEffect(() => {
    if (!lead?.supabaseListing?.address) return

    const leadId = lead.id
    const listingAddress = lead.supabaseListing.address
    const currentListing = lead.supabaseListing

    let cancelled = false

    const hasInventory = (lead.inventory || []).length > 0
    const hasInventoryDecisions = hasInventory || (lead.removedInventoryItemKeys || []).length > 0 || removedInventoryKeysRef.current.size > 0
    const hasListingScanSnapshot = !!lead.listingScanSnapshot
    const needsHydration = !hasInventory || !hasListingScanSnapshot || !hasRichListingContext(lead.supabaseListing)

    if (!needsHydration) return

    async function hydrateInventoryFromListing() {
      try {
        setInventoryLoading(true)
        const result = await enrichSalesAddress(listingAddress, false)
        if (cancelled) return

        const updates: Partial<import('@/lib/types').CRMLead> = {}

        if (result.listing && shouldPreferListingSnapshot(currentListing, result.listing)) {
          updates.supabaseListing = result.listing
        }

        if (result.scan) {
          updates.listingScanSnapshot = result.scan
          const nextInventory = result.scan.inventory || []
          // Background listing hydration should not overwrite rep-curated inventory.
          // Explicit Scan from MLS still replaces inventory in generateInventoryFromPhotos().
          if (!hasInventoryDecisions && nextInventory.length > 0) {
            const filteredScanInventory = filterRemovedInventoryItems(nextInventory)
            const nextMetrics = deriveInventoryMetrics(filteredScanInventory)
            setInventory(nextMetrics.inventory)
            updates.inventory = nextMetrics.inventory
            updates.totalItems = nextMetrics.totalItems
            updates.totalCubicFeet = nextMetrics.totalCubicFeet
            updates.totalWeightLbs = nextMetrics.totalWeightLbs
            updates.roomBreakdown = buildRoomBreakdown(nextMetrics.inventory)
          }
        }

        if (Object.keys(updates).length > 0) {
          const saved = await updateSalesLead(leadId, updates)
          if (!cancelled) setLead(saved)
        }
      } catch (err) {
        if (!cancelled) {
          setError((err as Error).message)
        }
      } finally {
        if (!cancelled) {
          setInventoryLoading(false)
        }
      }
    }

    void hydrateInventoryFromListing()

    return () => {
      cancelled = true
    }
  }, [lead?.id, lead?.inventory, lead?.listingScanSnapshot, lead?.supabaseListing, lead?.supabaseListing?.address])

  const listingPhotos = useMemo(
    () =>
      (lead?.supabaseListing?.carouselphotos || [])
        .map(photo => (typeof photo === 'string' ? photo : photo?.url))
        .filter((value): value is string => !!value),
    [lead?.supabaseListing?.carouselphotos]
  )

  useEffect(() => {
    if (!analysisBusy || listingPhotos.length <= 1) return
    const timer = window.setInterval(() => {
      setActivePhotoIndex(current => (current + 1) % listingPhotos.length)
    }, 1200)

    return () => window.clearInterval(timer)
  }, [analysisBusy, listingPhotos.length])

  useEffect(() => {
    if (activePhotoIndex >= listingPhotos.length) {
      setActivePhotoIndex(0)
    }
  }, [activePhotoIndex, listingPhotos.length])

  // Restore only a live survey URL. Expired links must never be copied or resent.
  useEffect(() => {
    if (existingSurveyIsExpired) {
      setSurveyUrl(null)
    } else if (!surveyUrl && existingSurveyToken && existingSurveyToken !== 'set') {
      setSurveyUrl(`${window.location.origin}/survey/${existingSurveyToken}`)
    }
  }, [existingSurveyIsExpired, existingSurveyToken, surveyUrl])

  const timeline = useMemo(() => {
    const systemEvents = [
      quote ? { id: `quote-created-${quote.id}`, kind: 'quote draft', text: `${quote.number} created as draft.`, date: quote.createdAt, actor: 'system', amount: quote.total, quoteId: quote.id } : null,
      quote?.sentAt ? { id: `quote-sent-${quote.id}`, kind: 'quote sent', text: `${quote.number} sent to customer for review.`, date: quote.sentAt, actor: 'rep', amount: quote.total, quoteId: quote.id } : null,
      quote?.viewedAt ? { id: `quote-viewed-${quote.id}`, kind: 'quote viewed', text: `${quote.number} opened by customer.`, date: quote.viewedAt, actor: 'customer', amount: quote.total, quoteId: quote.id } : null,
      quote?.acceptedAt ? { id: `quote-accepted-${quote.id}`, kind: 'quote accepted', text: `${quote.number} accepted by customer.`, date: quote.acceptedAt, actor: 'customer', amount: quote.total, quoteId: quote.id } : null,
      quote?.status === 'declined' && quote?.respondedAt
        ? { id: `quote-declined-${quote.id}`, kind: 'quote declined', text: `${quote.number} declined by customer.`, date: quote.respondedAt, actor: 'customer', amount: quote.total, quoteId: quote.id }
        : null,
    ].filter(Boolean) as Array<{ id: string; kind: string; text: string; date: string; actor?: string; amount?: number; quoteId?: string }>

    const logs = [...(lead?.callLogs || [])].map(item => {
      const isInboundCall = item.type === 'call' && (item.notes || '').toLowerCase().includes('inbound')
      const hasEnrichment = !!(item.recordingUrl || item.recordingSid || item.transcript || item.aiSummary)
      const isVm = item.isVoicemail || (item.transcript || '').startsWith('[Voicemail]')
      const branchLabel = getSaturnBranchLabel(item.branchNumber)
      const text =
        item.type === 'call' && isVm
          ? `Went to voicemail${item.duration ? ` — ${item.duration}` : ''}.${item.transcript ? ' Recording transcribed.' : (item.recordingUrl || item.recordingSid) ? ' Recording processing…' : ''}`
          : item.type === 'call' && isInboundCall && hasEnrichment
            ? `Inbound call completed${item.duration ? ` — ${item.duration}` : ''}.`
            : item.type === 'consultation' && (item.recordingUrl || item.recordingSid) && !item.transcript && !item.aiSummary
              ? 'In-house consultation recorded. Click to retry transcription.'
              : item.notes || item.type

      return {
        id: item.id,
        kind: item.type,
        text,
        date: item.date,
        actor: item.source === 'consultation' ? 'rep' : item.type === 'call' ? 'rep' : 'system',
        recordingUrl: item.recordingUrl,
        recordingSid: item.recordingSid,
        recordingStatus: item.recordingStatus,
        transcriptionStatus: item.transcriptionStatus,
        transcriptionError: item.transcriptionError,
        recordingUnavailable: item.recordingUnavailable,
        recordingUnavailableReason: item.recordingUnavailableReason,
        transcript: item.transcript,
        aiSummary: item.aiSummary,
        duration: item.duration,
        phone: item.phone,
        branchLabel: branchLabel || undefined,
        branchNumber: item.branchNumber,
        isVoicemail: isVm || undefined,
        callSid: (item as any).callSid || undefined,
        repName: (item as any).repName || undefined,
      }
    })

    const fu = followUps.map(item => ({
      id: item.id,
      kind: item.type,
      text: item.notes || 'Follow-up logged',
      date: item.date,
      actor: 'rep',
      aiSummary: item.aiSummary,
    }))

    // Merge inbound emails from Zoho (email_messages table) — these won't be in followUps
    const inboundEmails = emailMessages
      .filter(m => m.direction === 'inbound')
      .map(m => ({
        id: m.id,
        kind: 'email' as const,
        text: m.body || displayEmailSubject(m.subject),
        emailSubject: displayEmailSubject(m.subject),
        date: m.sentAt,
        actor: 'customer' as const,
      }))

    return [...systemEvents, ...logs, ...fu, ...inboundEmails].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
  }, [followUps, lead, quote, emailMessages])
  const latestCallInsight = useMemo(() => {
    const callLogs = lead?.callLogs || []
    return callLogs.find(item => item.aiSummary || item.transcript || item.recordingUrl || item.recordingSid) || null
  }, [lead?.callLogs])

  const aiNudge = useMemo(() => {
    if (!lead) return null
    // Sales nudges expire when the work has crossed into completion. Historical
    // follow-up dates must never make a paid or completed job look operationally late.
    const financiallySettled = lead.paymentStatus === 'paid_in_full' || Boolean(quote?.balancePaidAt) || (Boolean(quote) && Number(quote?.balance || 0) <= 0)
    const moveHasPassed = Boolean(lead.moveDate && lead.moveDate.slice(0, 10) < new Date().toISOString().slice(0, 10))
    if (['completed', 'customer_success', 'lost'].includes(lead.stage) || financiallySettled || (moveHasPassed && quote?.acceptedAt)) return null
    const now = Date.now()
    const dayMs = 86400000

    // Follow-up date overdue
    if (lead.followUpDate) {
      const due = new Date(lead.followUpDate).getTime()
      const daysOver = Math.floor((now - due) / dayMs)
      if (daysOver > 0) return { urgency: 'high', icon: '⚠️', text: `Follow-up was due ${daysOver === 1 ? 'yesterday' : `${daysOver} days ago`}`, action: 'Reach out now' }
      if (daysOver === 0) return { urgency: 'high', icon: '📅', text: 'Follow-up is due today', action: 'Reach out today' }
    }

    // Quote sent but not viewed in 3+ days
    if (quote?.sentAt && !quote.viewedAt) {
      const daysSinceSent = Math.floor((now - new Date(quote.sentAt).getTime()) / dayMs)
      if (daysSinceSent >= 3) return { urgency: 'medium', icon: '👀', text: `Quote sent ${daysSinceSent} days ago — not opened yet`, action: 'Send a quick nudge' }
    }

    // Quote viewed but no response in 2+ days
    if (quote?.viewedAt && quote.status === 'sent') {
      const daysSinceViewed = Math.floor((now - new Date(quote.viewedAt).getTime()) / dayMs)
      if (daysSinceViewed >= 2) return { urgency: 'medium', icon: '⏳', text: `Quote viewed ${daysSinceViewed} days ago — no response`, action: 'Check in on their decision' }
    }

    // AI-suggested next action from last call
    if (latestCallInsight?.aiSummary?.nextAction) {
      const callDate = latestCallInsight.date ? new Date(latestCallInsight.date).getTime() : 0
      const daysSinceCall = Math.floor((now - callDate) / dayMs)
      const followUpDays = latestCallInsight.aiSummary.followUpDays || 2
      if (daysSinceCall >= followUpDays) {
        return { urgency: 'medium', icon: '💡', text: latestCallInsight.aiSummary.nextAction, action: latestCallInsight.aiSummary.followUpReason || `${daysSinceCall} days since last call` }
      }
    }

    // No contact in 7+ days for active leads
    if (!isClosedLeadStage(lead.stage)) {
      const allDates = [
        ...followUps.map(f => f.date),
        ...(lead.callLogs || []).map(c => c.date),
        lead.createdAt,
      ].filter(Boolean).map(d => new Date(d).getTime())
      const lastContact = Math.max(...allDates)
      const daysSince = Math.floor((now - lastContact) / dayMs)
      if (daysSince >= 7) return { urgency: 'low', icon: '💤', text: `No contact in ${daysSince} days`, action: 'Time to check in' }
    }

    return null
  }, [lead, quote, latestCallInsight, followUps])
  const quoteEngagement = useMemo(() => {
    if (!quote) {
      return [
        { label: 'No quote yet', value: 'Build the first estimate', complete: false },
      ]
    }

    return [
      { label: 'Draft built', value: formatDateTime(quote.createdAt), complete: true },
      { label: 'Sent', value: quote.sentAt ? formatDateTime(quote.sentAt) : 'Not sent yet', complete: !!quote.sentAt },
      { label: 'Viewed', value: quote.viewedAt ? formatDateTime(quote.viewedAt) : 'Not viewed yet', complete: !!quote.viewedAt },
      {
        label: quote.status === 'accepted' ? 'Accepted' : quote.status === 'declined' ? 'Declined' : 'Awaiting response',
        value:
          quote.status === 'accepted'
            ? formatDateTime(quote.acceptedAt || quote.respondedAt || quote.createdAt)
            : quote.status === 'declined'
              ? formatDateTime(quote.respondedAt || quote.createdAt)
              : 'Pending customer response',
        complete: quote.status === 'accepted' || quote.status === 'declined',
      },
    ]
  }, [quote])
  const leadGuidance = useMemo(() => {
    if (!lead) return null
    return getLeadGuidance(lead, quote, followUps)
  }, [followUps, lead, quote])

  const spamSignal = useMemo(() => lead ? detectSpamLead(lead) : { isSpam: false }, [lead])

  useEffect(() => {
    return () => {
      if (inventoryPersistTimerRef.current) clearTimeout(inventoryPersistTimerRef.current)
    }
  }, [])

  useEffect(() => {
    if (!consultationActive) return
    const timer = window.setInterval(() => {
      setConsultationSeconds(current => current + 1)
    }, 1000)
    return () => window.clearInterval(timer)
  }, [consultationActive])

  const inventoryMetrics = useMemo(() => deriveInventoryMetrics(inventory), [inventory])
  const textParsedInventoryReviewItems = useMemo(
    () => inventory.filter(item =>
      item.status === 'needs_confirmation' &&
      item.source === 'customer_verification' &&
      /automatically parsed from customer sms/i.test(item.notes || '')
    ),
    [inventory],
  )
  const leadDraftState = useMemo(() => ({
    stage,
    followUpDate,
    followUpStatus,
    leadName,
    leadPhone,
    leadEmail,
    moveDate,
    moveDateFlexible,
    moveDateFlexibleReason,
    moveType,
    propertyBedrooms,
    propertyType,
    originStairFlights,
    destStairFlights,
    originElevatorAccess,
    destElevatorAccess,
    branch,
    leadSource,
    referralCustomerName,
    partnerReferral,
    originAddress,
    originCity,
    originAccess,
    destAddress,
    destCity,
    destAccess,
    parkingNotes,
    moveReason,
    customerPriority,
    notes,
    realtorBrokerage,
    jobFactors,
    contextFlag,
    assignedRep,
    assignedRepUserId,
    estimateDate,
    estimateTime,
    lostReason,
    lostNotes,
  }), [
    assignedRep,
    assignedRepUserId,
    branch,
    contextFlag,
    customerPriority,
    destAccess,
    destAddress,
    destCity,
    estimateDate,
    estimateTime,
    followUpDate,
    followUpStatus,
    jobFactors,
    leadEmail,
    leadName,
    leadPhone,
    leadSource,
    referralCustomerName,
    partnerReferral,
    lostNotes,
    lostReason,
    moveDate,
    moveDateFlexible,
    moveDateFlexibleReason,
    moveReason,
    moveType,
    propertyBedrooms,
    propertyType,
    originStairFlights,
    destStairFlights,
    originElevatorAccess,
    destElevatorAccess,
    notes,
    originAccess,
    originAddress,
    originCity,
    parkingNotes,
    realtorBrokerage,
    stage,
  ])
  const leadDraftPayload = useMemo(() => {
    if (!lead) return null
    return buildLeadDraftPayload(lead, leadDraftState)
  }, [lead, leadDraftState])
  const savedLeadSignature = useMemo(() => {
    if (!lead) return null
    return buildSavedLeadSignature(lead)
  }, [lead])
  const draftLeadSignature = useMemo(() => {
    if (!lead) return null
    return buildDraftLeadSignature(leadDraftState)
  }, [lead, leadDraftState])
  useEffect(() => {
    draftLeadSignatureRef.current = draftLeadSignature
  }, [draftLeadSignature])
  const hasUnsavedChanges = useMemo(() => {
    if (!canEditCurrentLead || !lead || !savedLeadSignature || !draftLeadSignature) return false
    return savedLeadSignature !== draftLeadSignature
  }, [canEditCurrentLead, draftLeadSignature, lead, savedLeadSignature])
  const stagePersistPending = !!lead && stage !== (lead.stage || 'new')
  const autoSaveMeta = useMemo(() => {
    if (!canEditCurrentLead) {
      return {
        label: 'View only',
        detail: 'This lead is read-only for you.',
        tone: 'border-slate-200 bg-slate-50 text-slate-600',
      }
    }

    if (stagePersistPending) {
      return {
        label: 'Stage change pending',
        detail: 'This stage move is being confirmed before it is saved.',
        tone: 'border-violet-200 bg-violet-50 text-violet-700',
      }
    }

    if (autoSaveState === 'saving' || saving) {
      return {
        label: 'Saving changes…',
        detail: 'Edits are syncing automatically.',
        tone: 'border-sky-200 bg-sky-50 text-sky-700',
      }
    }

    if (autoSaveState === 'error') {
      return {
        label: 'Autosave paused',
        detail: 'The latest edit did not save. Retry once the error is cleared.',
        tone: 'border-rose-200 bg-rose-50 text-rose-700',
      }
    }

    if (hasUnsavedChanges) {
      return {
        label: 'Changes pending',
        detail: 'This lead will save automatically in a moment.',
        tone: 'border-amber-200 bg-amber-50 text-amber-800',
      }
    }

    if (lastAutoSavedAt) {
      return {
        label: `Saved ${formatRelativeTime(lastAutoSavedAt)}`,
        detail: 'Changes save automatically.',
        tone: 'border-emerald-200 bg-emerald-50 text-emerald-700',
      }
    }

    return {
      label: 'Autosave on',
      detail: 'Changes save automatically.',
      tone: 'border-slate-200 bg-slate-50 text-slate-600',
    }
  }, [autoSaveState, canEditCurrentLead, hasUnsavedChanges, lastAutoSavedAt, saving, stagePersistPending])

  function markLeadPersisted() {
    autoSaveBlockedSignatureRef.current = null
    setLastAutoSavedAt(new Date().toISOString())
    setAutoSaveState('saved')
  }

  useEffect(() => {
    if (autoSaveTimerRef.current) {
      window.clearTimeout(autoSaveTimerRef.current)
      autoSaveTimerRef.current = null
    }

    if (!lead?.id || !canEditCurrentLead) {
      setAutoSaveState('idle')
      autoSaveBlockedSignatureRef.current = null
      return
    }

    if (saving) {
      setAutoSaveState('saving')
      return
    }

    if (!hasUnsavedChanges) {
      autoSaveBlockedSignatureRef.current = null
      setAutoSaveState(lastAutoSavedAt ? 'saved' : 'idle')
      return
    }

    if (stagePersistPending || showLostModal || showApptSmsModal || showConfirmJobModal) {
      setAutoSaveState('dirty')
      return
    }

    if (draftLeadSignature && autoSaveBlockedSignatureRef.current === draftLeadSignature) {
      setAutoSaveState('error')
      return
    }

    setAutoSaveState('dirty')
    autoSaveTimerRef.current = window.setTimeout(() => {
      const submittedSignature = draftLeadSignatureRef.current
      void saveLead({
        preserveInFlightEdits: true,
        submittedSignature,
      }).then(saved => {
        if (!saved && submittedSignature) {
          autoSaveBlockedSignatureRef.current = submittedSignature
          setAutoSaveState('error')
        }
      })
    }, 900)

    return () => {
      if (autoSaveTimerRef.current) {
        window.clearTimeout(autoSaveTimerRef.current)
        autoSaveTimerRef.current = null
      }
    }
  }, [
    canEditCurrentLead,
    draftLeadSignature,
    hasUnsavedChanges,
    lastAutoSavedAt,
    lead?.id,
    saving,
    showApptSmsModal,
    showConfirmJobModal,
    showLostModal,
    stagePersistPending,
  ])
  const quoteModalTotals = useMemo(() => {
    const depositRate = quote && quote.total > 0 ? quote.deposit / quote.total : 0.3
    return computeQuoteTotals(quoteLineItems, depositRate, quoteDiscountAmount)
  }, [quote, quoteDiscountAmount, quoteLineItems])
  const groupedInventory = useMemo(() => {
    const groups = new Map<string, Array<{ item: InventoryItem; index: number }>>()
    inventory.forEach((item, index) => {
      const room = normalizeRoomName(item.room)
      const existing = groups.get(room) || []
      existing.push({ item, index })
      groups.set(room, existing)
    })
    return Array.from(groups.entries()).sort((a, b) => {
      const orderDiff = roomDisplayOrder(a[0]) - roomDisplayOrder(b[0])
      return orderDiff !== 0 ? orderDiff : a[0].localeCompare(b[0])
    })
  }, [inventory])
  const presetMatches = useMemo(() => {
    const term = presetSearch.trim().toLowerCase()
    if (!term) return INVENTORY_PRESETS.slice(0, 8)
    return INVENTORY_PRESETS.filter(preset => preset.label.toLowerCase().includes(term)).slice(0, 8)
  }, [presetSearch])

  useEffect(() => {
    if (!hasUnsavedChanges) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      delete (window as any).__onNavAttempt
      return
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ;(window as any).__onNavAttempt = (href: string) => {
      pendingLeaveActionRef.current = href
      setShowUnsavedLeaveModal(true)
    }

    function handleBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault()
      event.returnValue = ''
    }

    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      delete (window as any).__onNavAttempt
    }
  }, [hasUnsavedChanges])

  useEffect(() => {
    if (!lead?.id || !hasUnsavedChanges || historyGuardArmedRef.current) return
    window.history.pushState({ leadLeaveGuard: lead.id }, '', window.location.href)
    historyGuardArmedRef.current = true
  }, [hasUnsavedChanges, lead?.id])

  useEffect(() => {
    function handlePopState() {
      if (bypassLeaveGuardRef.current) {
        bypassLeaveGuardRef.current = false
        return
      }

      if (historyGuardArmedRef.current && !hasUnsavedChanges) {
        bypassLeaveGuardRef.current = true
        window.history.back()
        return
      }

      if (!hasUnsavedChanges) return

      pendingLeaveActionRef.current = 'history-back'
      setShowUnsavedLeaveModal(true)
      window.history.pushState({ leadLeaveGuard: lead?.id || 'lead' }, '', window.location.href)
    }

    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [hasUnsavedChanges, lead?.id])

  function continuePendingLeave() {
    const pendingLeaveAction = pendingLeaveActionRef.current
    pendingLeaveActionRef.current = null
    setShowUnsavedLeaveModal(false)
    setUnsavedLeaveBusy(false)
    bypassLeaveGuardRef.current = true

    // Nav-link intercept: any string that's a URL path
    if (pendingLeaveAction && pendingLeaveAction !== 'history-back') {
      router.push(pendingLeaveAction)
      return
    }

    if (pendingLeaveAction === 'history-back') {
      if (historyGuardArmedRef.current) {
        window.history.go(-2)
        return
      }
      if (window.history.length > 1) {
        router.back()
        return
      }
    }

    router.push('/sales/leads')
  }

  function handleBackNavigation() {
    if (!hasUnsavedChanges) {
      if (window.history.length > 1) {
        router.back()
        return
      }
      router.push('/sales/leads')
      return
    }

    pendingLeaveActionRef.current = 'history-back'
    setShowUnsavedLeaveModal(true)
  }

  async function handleSaveAndLeave() {
    setUnsavedLeaveBusy(true)
    const saved = await saveLead()
    if (!saved) {
      setUnsavedLeaveBusy(false)
      setShowUnsavedLeaveModal(false)
      pendingLeaveActionRef.current = null
      return
    }
    continuePendingLeave()
  }

  function handleDiscardAndLeave() {
    continuePendingLeave()
  }

  function handleStayOnLead() {
    pendingLeaveActionRef.current = null
    setShowUnsavedLeaveModal(false)
    setUnsavedLeaveBusy(false)
  }

  async function handleLeadCommandAction(action: string) {
    if (!lead) return

    if (action === 'call_now' || action === 'call_back') {
      const targetPhone =
        lead.primaryContactRole === 'realtor'
          ? lead.realtorPhone
          : lead.phone

      if (targetPhone) {
        const contactName =
          lead.primaryContactRole === 'realtor'
            ? getListingSideContactDisplayName(lead)
            : (lead.name || 'Customer')
        window.dispatchEvent(new CustomEvent('crm:open-dialer', { detail: { phone: targetPhone, leadId: lead.id, name: contactName } }))
      } else if (lead.primaryContactRole === 'realtor') {
        setOpportunityNotice('No listing-side phone is on file yet. Search the listing contact or add it manually before calling.')
      }
      return
    }

    if (action === 'send_sms' || action === 'reply_now') {
      setActiveTab('sms')
      return
    }

    if (action === 'send_deposit_sms') {
      await sendDepositLink()
      return
    }

    if (action === 'open_quote' || action === 'send_quote') {
      await openQuoteBuilder()
      return
    }

    if (action === 'assign_to_me' && currentUser?.userId) {
      const updated = await updateSalesLead(lead.id, {
        assignedRep: currentUser.name || undefined,
        assignedRepName: currentUser.name || undefined,
        assignedRepUserId: currentUser.userId,
      })
      applyLeadSnapshot(updated, { hydrateForm: true })
      markLeadPersisted()
      return
    }

    if (action === 'collect_deposit') {
      if (quote) {
        setCollectCardOpen(true)
      }
      return
    }

    if (action === 'confirm_move_date') {
      setActiveTab('timeline')
      return
    }

    if (action === 'mark_lost') {
      setPendingStage('lost')
      openLostModal()
      return
    }

    if (action === 'move_to_nurture') {
      if (lead && ensureLeadEditable()) setShowNurture(true)
      return
    }

    if (action === 'snooze') {
      const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)
      setFollowUpDate(tomorrow)
      return
    }
  }

  function recalculateEstimate(options?: {
    quoteType?: 'standard' | 'labor_only' | 'packing_only' | 'long_distance' | 'storage'
    distanceKm?: number
    routeContext?: EstimateRouteContext
  }, allowCustomerFacingRevision = false) {
    if (!lead) return
    const quoteIsFinalized =
      Boolean(quote?.acceptedAt) ||
      quote?.status === 'accepted' ||
      quote?.status === 'invoiced' ||
      lead.stage === 'booked'
    const quoteHasProtectedSnapshot =
      isCustomerFacingQuote(quote) &&
      Number(quote?.total || 0) > 0 &&
      (quote?.lineItems || []).some(item => Number(item.amount || 0) > 0)
    if (quoteIsFinalized || (!allowCustomerFacingRevision && quoteHasProtectedSnapshot)) return
    // Never auto-recalculate when an override is active — it would stack old + new price
    if (quoteLineItemsRef.current.some(li =>
      li.description === 'Moving Services — Agreed Rate' ||
      li.description === 'Long-Distance Moving Service — All Inclusive'
    )) return
    setRecalculateBusy(true)
    try {
      const effectiveQuoteType = options?.quoteType || quoteDraftTypeRef.current || quote?.quoteType || 'standard'
      quoteDraftTypeRef.current = effectiveQuoteType
      const snapshot: CRMLead = {
        ...lead,
        inventory,
        totalCubicFeet: inventoryMetrics.totalCubicFeet,
        totalWeightLbs: inventoryMetrics.totalWeightLbs,
        moveType,
        quoteType: effectiveQuoteType,
      }
      const estimate = estimateLeadQuote(snapshot, {
        quoteType: effectiveQuoteType,
        distanceKm: options?.distanceKm,
        routeContext: options?.routeContext,
        legs: quoteLegs.length > 0 ? quoteLegs : undefined,
      }, jobFactors)
      setQuoteLineItems(current => {
        const manualItems = current.filter(item => !isAutoGeneratedEstimateLineItemDescription(item.description))
        return [...estimate.lineItems, ...manualItems]
      })
      setQuoteModalDirty(true)
      pricingMetaRef.current = {
        crewSize: estimate.crewSize || 3,
        estimatedHours: estimate.estimatedHours || 3,
        truckCount: estimate.truckCount || 1,
        estimatedWeightLbs: estimate.estimatedWeightLbs || undefined,
        longDistanceDistanceKm: estimate.longDistanceDistanceKm || undefined,
        longDistanceTruckCost: estimate.longDistanceTruckCost || undefined,
        longDistanceGasCost: estimate.longDistanceGasCost || undefined,
        longDistanceInsuranceCost: estimate.longDistanceInsuranceCost || undefined,
        longDistanceMiscCost: estimate.longDistanceMiscCost || undefined,
        longDistanceMarkupRate: estimate.longDistanceMarkupRate || undefined,
      }
    } finally {
      setRecalculateBusy(false)
    }
  }

  const handleModalRecalculate = useCallback((options?: {
    quoteType?: 'standard' | 'labor_only' | 'packing_only' | 'long_distance' | 'storage'
    distanceKm?: number
    routeContext?: EstimateRouteContext
  }) => {
    if (options?.quoteType) quoteDraftTypeRef.current = options.quoteType
    recalculateEstimate(options, true)
  }, [lead, inventory, inventoryMetrics.totalCubicFeet, inventoryMetrics.totalWeightLbs, moveType, jobFactors, quoteLegs])

  // Keep ref in sync so auto-recalculate can read latest line items without stale closure
  useEffect(() => { quoteLineItemsRef.current = quoteLineItems }, [quoteLineItems])

  // Re-derive line items whenever inventory or job factors change while the modal is open
  // This keeps Draft Summary in sync with the live breakdown whenever factors are toggled
  useEffect(() => {
    if (!quoteModalOpen || !lead) return
    if (isCustomerFacingQuote(quote) && Number(quote?.total || 0) > 0 && (quote?.lineItems || []).some(item => Number(item.amount || 0) > 0)) return
    // Use ref (not state) to avoid stale closure — always reads the latest line items
    if (quoteLineItemsRef.current.some(li =>
      li.description === 'Moving Services — Agreed Rate' ||
      li.description === 'Long-Distance Moving Service — All Inclusive'
    )) return
    recalculateEstimate()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inventoryMetrics.totalCubicFeet, inventoryMetrics.totalWeightLbs, quoteModalOpen, jobFactors, quoteLegs, quote])

  async function saveLead(options?: {
    skipLostCheck?: boolean
    pendingStageName?: CRMLead['stage']
    preserveInFlightEdits?: boolean
    submittedSignature?: string | null
  }) {
    if (!lead) return false
    if (!ensureLeadEditable()) return false

    // Intercept: moving to 'lost' requires a reason first
    const targetStage = options?.pendingStageName ?? stage
    if (targetStage === 'lost' && lead.stage !== 'lost' && !options?.skipLostCheck) {
      setPendingStage(targetStage)
      openLostModal()
      return false
    }

    const prevStage = lead.stage
    const stageChanged = targetStage !== prevStage

    // Intercept: moving to 'estimate_scheduled' — ask rep if they want to auto-send SMS
    if (targetStage === 'estimate_scheduled' && prevStage !== 'estimate_scheduled' && lead.phone && !options?.skipLostCheck) {
      const draftPayload = { ...(leadDraftPayload || {}), stage: targetStage }
      setApptSmsPendingPayload(draftPayload)
      setShowApptSmsModal(true)
      return false
    }

    if (targetStage === 'booked' && prevStage !== 'booked') {
      if (!quote) {
        setError('Create and send a quote before moving this lead to Booked.')
        setStage(prevStage)
        return false
      }
      openConfirmJobModal()
      return false
    }

    // Skip the confirm dialog when coming from a dedicated modal (e.g. lost modal already
    // got explicit confirmation from the rep — a second window.confirm is confusing and
    // causes reps to cancel the save accidentally).
    if (stageChanged && !options?.skipLostCheck) {
      const ok = await showConfirm(
        'Move lead stage?',
        `Move from "${prevStage.replace(/_/g, ' ')}" to "${targetStage.replace(/_/g, ' ')}"?`,
        { confirmLabel: 'Move' }
      )
      if (!ok) { setStage(prevStage); return false }
    }

    try {
      setSaving(true)
      if (targetStage === 'nurture' && prevStage !== 'nurture') { setShowLostModal(false); setPendingStage(null); setShowNurture(true); setStage(prevStage); return false }
      const payload: Partial<CRMLead> = { ...(leadDraftPayload || {}), stage: targetStage }
      if (targetStage === 'lost' && !payload.lostReason) {
        payload.lostReason = lostReason || undefined
        payload.lostNotes = lostNotes || undefined
      }
      if (targetStage === 'nurture' && ['timing', 'no_response'].includes(lostReason)) {
        payload.followUpNote = lostNotes.trim() || 'Waiting on customer timing / response; keep active for follow-up.'
        payload.lostReason = undefined
        payload.lostNotes = undefined
      }
      const saved = await updateSalesLead(lead.id, payload)
      const shouldHydrateForm = !options?.preserveInFlightEdits || draftLeadSignatureRef.current === (options.submittedSignature ?? null)
      applyLeadSnapshot(saved, { hydrateForm: shouldHydrateForm })
      markLeadPersisted()

      // Log stage change to timeline automatically
      if (stageChanged) {
        const prevLabel = SALES_LEAD_STAGES.find(s => s.id === prevStage)?.label || prevStage
        const nextLabel = SALES_LEAD_STAGES.find(s => s.id === targetStage)?.label || targetStage
        const lostNote = targetStage === 'lost' && lostReason
          ? ` Reason: ${LOST_REASONS.find(r => r.id === lostReason)?.label || lostReason}.`
          : ''
        const actorTag = currentUser?.name ? ` [by ${currentUser.name}]` : ''
        await saveSalesFollowUp({
          leadId: lead.id,
          type: 'status_change',
          notes: `Stage: ${prevLabel} → ${nextLabel}.${lostNote}${actorTag}`,
          date: new Date().toISOString(),
        }).catch(() => {})
        void refresh(lead.id)
      }

      setError(null)
      return true
    } catch (err) {
      setError((err as Error).message)
      return false
    } finally {
      setSaving(false)
    }
  }

  function openLostModal() {
    setError(null)
    setLostReason('')
    setLostNotes('')
    setAiLossSuggested(false)
    setShowLostModal(true)
    if (!lead) return
    setAiLossLoading(true)
    fetch(`/api/sales/leads/${lead.id}/suggest-loss-reason`, { credentials: 'include' })
      .then(r => r.ok ? r.json() : null)
      .then((data: { suggestedReason: string | null; suggestedNotes: string } | null) => {
        if (data?.suggestedReason) {
          setLostReason(data.suggestedReason)
          setLostNotes(data.suggestedNotes || '')
          setAiLossSuggested(true)
        }
      })
      .catch(() => {})
      .finally(() => setAiLossLoading(false))
  }

  async function handleConfirmLost() {
    if (!lostReason || (!['timing', 'no_response'].includes(lostReason) && !lostNotes.trim())) return
    const target = ['timing', 'no_response'].includes(lostReason) ? 'nurture' : pendingStage || 'lost'
    if (!lead) return
    const validation = target === 'lost' ? lostTransitionError({ ...lead, stage: 'new' }, { ...lead, stage: 'lost', lostReason, lostNotes }) : null
    if (validation) { setError(validation); return }
    const saved = await saveLead({ skipLostCheck: true, pendingStageName: target })
    if (saved) { setShowLostModal(false); setPendingStage(null) }
  }

  async function handleApptSmsConfirm(sendSms: boolean) {
    if (!lead || !apptSmsPendingPayload) return
    setShowApptSmsModal(false)
    const payload = apptSmsPendingPayload
    setApptSmsPendingPayload(null)
    try {
      setSaving(true)
      const saved = await updateSalesLead(lead.id, { ...payload, ...(sendSms ? { sendAppointmentSms: true } : {}) } as Parameters<typeof updateSalesLead>[1])
      applyLeadSnapshot(saved, { hydrateForm: true })
      markLeadPersisted()
      const prevLabel = SALES_LEAD_STAGES.find(s => s.id === lead.stage)?.label || lead.stage
      const nextLabel = SALES_LEAD_STAGES.find(s => s.id === 'estimate_scheduled')?.label || 'Estimate Scheduled'
      await saveSalesFollowUp({ leadId: lead.id, type: 'status_change', notes: `Stage: ${prevLabel} → ${nextLabel}.`, date: new Date().toISOString() }).catch(() => {})
      void refresh(lead.id)
      setError(null)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  async function handleBookConsultation(data: {
    estimateDate: string
    estimateTime: string
    consultationTriggerReason: string
    consultationAssignedManagerName: string
    consultationAssignedManagerId: string
    consultationCustomerConcern: string
    consultationPreVisitBrief: string
    sendSms: boolean
  }) {
    if (!lead) return
    setShowConsultationModal(false)
    try {
      setSaving(true)
      const saved = await updateSalesLead(lead.id, {
        stage: 'estimate_scheduled',
        estimateDate: data.estimateDate,
        estimateTime: data.estimateTime,
        consultationTriggerReason: data.consultationTriggerReason,
        consultationAssignedManagerName: data.consultationAssignedManagerName,
        consultationAssignedManagerId: data.consultationAssignedManagerId,
        consultationCustomerConcern: data.consultationCustomerConcern,
        consultationPreVisitBrief: data.consultationPreVisitBrief,
        consultationStatus: 'booked',
        consultationBookedAt: new Date().toISOString(),
        ...(data.sendSms ? { sendAppointmentSms: true } : {}),
      } as Parameters<typeof updateSalesLead>[1])
      applyLeadSnapshot(saved, { hydrateForm: true })
      markLeadPersisted()
      await saveSalesFollowUp({
        leadId: lead.id,
        type: 'visit',
        notes: `In-Home Move Consultation booked for ${data.estimateDate}${data.estimateTime ? ` at ${data.estimateTime}` : ''}${data.consultationAssignedManagerName ? ` — ${data.consultationAssignedManagerName}` : ''}.`,
        date: new Date().toISOString(),
      }).catch(() => {})
      void refresh(lead.id)
      setError(null)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  async function handleConfirmJob() {
    if (!lead) return
    if (!ensureLeadEditable()) return
    try {
      setConfirmJobBusy(true)
      const saved = await confirmJob(lead.id, {
        depositAmount: confirmJobDeposit ? Number(confirmJobDeposit) : undefined,
        depositMethod: confirmJobDepositMethod || undefined,
        sendConfirmation: true,
      })
      applyLeadSnapshot(saved, { hydrateForm: true })
      markLeadPersisted()
      setShowConfirmJobModal(false)
      void refresh(lead.id)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setConfirmJobBusy(false)
    }
  }

  function openConfirmJobModal() {
    // Never infer money received from the quote. The rep must enter the
    // amount that actually cleared, or use an already recorded payment.
    setConfirmJobDeposit('')
    setConfirmJobDepositMethod(lead?.depositMethod || 'E-Transfer')
    setShowConfirmJobModal(true)
  }

  function closeConfirmJobModal() {
    setShowConfirmJobModal(false)
    setConfirmJobDeposit('')
    setConfirmJobDepositMethod(lead?.depositMethod || 'E-Transfer')
    setStage(lead?.stage || 'new')
  }

  function getQuoteOptionLabel(targetQuote: CRMQuote) {
    return targetQuote.jobLabel || targetQuote.moveDescription?.replace(/^Quote option:\s*/i, '').trim() || targetQuote.number
  }

  async function createQuote(asAdditionalJob = false) {
    if (!lead) return
    if (!ensureLeadEditable()) return
    const jobLabel = asAdditionalJob && typeof window !== 'undefined'
      ? window.prompt('Name this separate quote option', 'Separate moving option')?.trim()
      : ''
    if (asAdditionalJob && jobLabel === undefined) return
    try {
      setCreatingQuote(true)
      const currentQuote = quote
      const result = await createLeadQuote(lead.id, {
        separateJob: asAdditionalJob,
        ...(jobLabel ? { jobLabel } : {}),
      })
      setLead(result.lead)
      if (asAdditionalJob) {
        // Open the new job while keeping the previous quote reachable from the linked jobs list.
        setAdditionalQuotes(prev => {
          const linked = [
            ...(currentQuote ? [currentQuote] : []),
            ...prev,
          ].filter(item => item.id !== result.quote.id)
          return Array.from(new Map(linked.map(item => [item.id, item])).values())
        })
      }
      // Open the new quote in the builder regardless
      setQuote(result.quote)
      quoteDraftTypeRef.current = result.quote.quoteType || 'standard'
      setQuoteLegs(result.quote.legs || [])
      setQuoteLineItems(result.quote.lineItems || [])
      setQuoteDiscountAmount(Number(result.quote.discountAmount || 0))
      setQuoteDiscountLabel(result.quote.discountLabel || '')
      setQuoteMoveDescription(result.quote.moveDescription || '')
      setQuoteInternalNotes(result.quote.internalNotes || '')
      if (result.quote.moveTime) setQuoteMoveTime(result.quote.moveTime)
      setQuoteModalDirty(false)
      setQuoteModalOpen(true)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setCreatingQuote(false)
    }
  }

  async function removeLinkedQuote(targetQuote: CRMQuote) {
    if (!lead) return
    if (!ensureLeadEditable()) return
    if (targetQuote.id === quote?.id || targetQuote.status !== 'draft' || targetQuote.acceptedAt || targetQuote.depositPaidAt) {
      setError('Only unused draft linked jobs can be removed.')
      return
    }
    const confirmed = await showConfirm(
      'Remove linked draft job?',
      `${targetQuote.number} will be removed from this lead. Sent, booked, and paid jobs cannot be removed here.`,
      { confirmLabel: 'Remove draft', destructive: true }
    )
    if (!confirmed) return
    try {
      setCreatingQuote(true)
      const result = await deleteSalesQuote(targetQuote.id)
      setAdditionalQuotes(prev => prev.filter(item => item.id !== targetQuote.id))
      if (result.lead) {
        applyLeadSnapshot(result.lead, { hydrateForm: false })
      } else {
        setLead(current => current
          ? { ...current, quoteIds: (current.quoteIds || []).filter(id => id !== targetQuote.id) }
          : current
        )
      }
      setError(null)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setCreatingQuote(false)
    }
  }

  async function requestPhotoSurvey() {
    if (!lead) return
    if (!ensureLeadEditable()) return
    setSurveyBusy(true)
    try {
      // Generate link first (skipSms=true) — we'll show a dialog to let rep review before sending
      const res = await fetch(`/api/sales/leads/${lead.id}/survey`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ skipSms: true }),
      })
      const data = await res.json() as { surveyUrl?: string; defaultSmsTemplate?: string | null; token?: string; expiresAt?: string; error?: string }
      if (!res.ok || data.error) throw new Error(data.error || 'Failed to generate survey link')
      const newSurveyUrl = data.surveyUrl || null
      setSurveyUrl(newSurveyUrl)
      setLead(prev => prev ? { ...prev, surveyToken: data.token, surveyTokenExpiresAt: data.expiresAt, surveyRequestedAt: new Date().toISOString() } as typeof prev : prev)

      if (lead.phone && newSurveyUrl) {
        // Show the dialog so rep can review/edit the SMS before sending
        setPhotoRequestData({ surveyUrl: newSurveyUrl, draftSms: data.defaultSmsTemplate || '', token: data.token || '' })
        setPhotoRequestSmsBody(data.defaultSmsTemplate || '')
        setShowPhotoRequestDialog(true)
      }
    } catch (err) {
      setError('Could not generate survey link. Please try again.')
      console.error(err)
    } finally {
      setSurveyBusy(false)
    }
  }

  async function generateSurveyLinkOnly() {
    if (!lead) return
    if (!ensureLeadEditable()) return
    setSurveyBusy(true)
    try {
      const res = await fetch(`/api/sales/leads/${lead.id}/survey`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ skipSms: true }),
      })
      const data = await res.json() as { surveyUrl?: string; token?: string; expiresAt?: string; error?: string }
      if (!res.ok || data.error) throw new Error(data.error || 'Failed to generate link')
      const url = data.surveyUrl || null
      setSurveyUrl(url)
      setLead(prev => prev ? { ...prev, surveyToken: data.token, surveyTokenExpiresAt: data.expiresAt, surveyRequestedAt: new Date().toISOString() } as typeof prev : prev)
      // Auto-copy to clipboard
      if (url) void navigator.clipboard.writeText(url).catch(() => {})
    } catch (err) {
      setError('Could not generate survey link. Please try again.')
      console.error(err)
    } finally {
      setSurveyBusy(false)
    }
  }

  async function sendPhotoRequestSms() {
    if (!lead || !photoRequestData) return
    setPhotoRequestSending(true)
    try {
      const phone = lead.phone!.replace(/\D/g, '')
      const e164 = phone.startsWith('1') ? `+${phone}` : `+1${phone}`
      await fetch('/api/sales/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ channel: 'sms', to: e164, body: photoRequestSmsBody, leadId: lead.id, notes: 'Photo survey request' }),
      })
      setSmsMessages(prev => [...prev, {
        id: `survey_${Date.now()}`,
        from_number: getDefaultSaturnBranchNumber(),
        to_number: e164,
        body: photoRequestSmsBody,
        direction: 'outbound' as const,
        lead_id: lead.id ?? null,
        created_at: new Date().toISOString(),
      }])
      setActiveTab('sms')
      setShowPhotoRequestDialog(false)
      setTimeout(() => { if (smsAreaRef.current) smsAreaRef.current.scrollTop = smsAreaRef.current.scrollHeight }, 60)
    } catch { /* ignore */ } finally { setPhotoRequestSending(false) }
  }

  async function handleSendToPartyB(phone: string, body: string) {
    if (!lead) return
    setPhotoRequestSending(true)
    try {
      // Generate Party B survey token
      const partyBLabel = lead.jobFactors?.personBLabel || 'Party B'
      const surveyRes = await fetch(`/api/sales/leads/${lead.id}/survey`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ skipSms: true, partyB: true, partyBLabel }),
      })
      const surveyData = await surveyRes.json() as { surveyUrl?: string; token?: string; error?: string }
      if (!surveyRes.ok || surveyData.error) throw new Error(surveyData.error || 'Failed to generate Party B link')
      const partyBUrl = surveyData.surveyUrl || ''
      setLead(prev => prev ? { ...prev, surveyTokenPartyB: 'set' } as typeof prev : prev)

      // Replace placeholder URL in body with the real Party B link
      const smsBody = body.includes(photoRequestData?.surveyUrl || '__none__')
        ? body.replace(photoRequestData?.surveyUrl || '', partyBUrl)
        : `${body}\n${partyBUrl}`

      const digits = phone.replace(/\D/g, '')
      const e164 = digits.startsWith('1') ? `+${digits}` : `+1${digits}`
      await fetch('/api/sales/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ channel: 'sms', to: e164, body: smsBody, leadId: lead.id, notes: `Party B photo survey — ${partyBLabel}` }),
      })
      setSmsMessages(prev => [...prev, {
        id: `survey_b_${Date.now()}`,
        from_number: getDefaultSaturnBranchNumber(),
        to_number: e164,
        body: smsBody,
        direction: 'outbound' as const,
        lead_id: lead.id ?? null,
        created_at: new Date().toISOString(),
      }])
      setShowPhotoRequestDialog(false)
      setActiveTab('sms')
      setTimeout(() => { if (smsAreaRef.current) smsAreaRef.current.scrollTop = smsAreaRef.current.scrollHeight }, 60)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setPhotoRequestSending(false)
    }
  }

  function handleRemoveMedia(assetId: string) {
    if (!lead) return
    const asset = (lead.mediaAssets || []).find(a => a.id === assetId)
    const label = asset?.filename || asset?.room || 'file'
    setLead(prev => {
      if (!prev) return prev
      return {
        ...prev,
        mediaAssets: (prev.mediaAssets || []).map(a =>
          a.id === assetId ? { ...a, removed: true, removedAt: new Date().toISOString() } : a
        ),
      }
    })
    if (removedMediaUndo) {
      clearTimeout(removedMediaUndo.timer)
    }
    const timer = setTimeout(() => {
      void persistMediaRemoval(assetId)
      setRemovedMediaUndo(null)
    }, 5000)
    setRemovedMediaUndo({ assetId, label, timer })
  }

  function handleUndoRemoveMedia() {
    if (!removedMediaUndo) return
    clearTimeout(removedMediaUndo.timer)
    const { assetId } = removedMediaUndo
    setRemovedMediaUndo(null)
    setLead(prev => {
      if (!prev) return prev
      return {
        ...prev,
        mediaAssets: (prev.mediaAssets || []).map(a =>
          a.id === assetId ? { ...a, removed: undefined, removedAt: undefined } : a
        ),
      }
    })
  }

  async function persistMediaRemoval(assetId: string) {
    if (!lead) return
    try {
      const response = await fetch(`/api/sales/leads/${lead.id}/media/${assetId}/remove`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
      })
      const result = await response.json().catch(() => ({})) as { error?: string }
      if (!response.ok) throw new Error(result.error || 'Failed to delete uploaded media')
      await refresh(lead.id)
    } catch (err) {
      console.error('[media/remove] failed:', err)
      setLead(prev => prev ? { ...prev, mediaAssets: (prev.mediaAssets || []).map(asset => asset.id === assetId ? { ...asset, removed: undefined, removedAt: undefined } : asset) } : prev)
      setError(err instanceof Error ? err.message : 'Failed to delete uploaded media')
    }
  }

  async function handleScanSurveyMedia() {
    if (!lead) return
    setSurveyBusy(true)
    try {
      const res = await fetch(`/api/sales/leads/${lead.id}/scan-survey`, { method: 'POST', credentials: 'include' })
      const data = await res.json() as { ok?: boolean; error?: string }
      if (!res.ok || data.error) throw new Error(data.error || 'Failed to scan customer media')
      await refresh(lead.id)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSurveyBusy(false)
    }
  }

  async function submitOnsiteChange() {
    if (!lead || !onsiteReason.trim()) return
    setOnsiteBusy(true)
    try {
      const res = await fetch(`/api/sales/leads/${lead.id}/onsite-change`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          changeType: onsiteChangeType,
          reason: onsiteReason.trim(),
          note: onsiteNote.trim() || undefined,
          deltaHours: onsiteDeltaHours ? Number(onsiteDeltaHours) : undefined,
          estimatedExtraCost: onsiteExtraCost ? Number(onsiteExtraCost) : undefined,
          notifyCustomer: onsiteNotifyCustomer,
        }),
      })
      const data = await res.json() as { ok?: boolean; error?: string; log?: import('@/lib/types').FollowUpLog; quote?: import('@/lib/types').CRMQuote }
      if (!res.ok || data.error) throw new Error(data.error)
      if (data.log) mergeFollowUpLog(data.log)
      if (data.quote) setQuote(data.quote)
      setOnsiteDone(true)
      setOnsiteReason('')
      setOnsiteNote('')
      setOnsiteDeltaHours('')
      setOnsiteExtraCost('')
      setTimeout(() => { setOnsiteChangeOpen(false); setOnsiteDone(false) }, 2000)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setOnsiteBusy(false)
    }
  }

  async function generateDispatchBrief() {
    if (!lead) return
    setDispatchBriefBusy(true)
    setDispatchBriefOpen(true)
    try {
      const res = await fetch(`/api/sales/leads/${lead.id}/dispatch-brief`, { method: 'POST', credentials: 'include' })
      const data = await res.json() as { brief?: string; error?: string }
      setDispatchBriefText(data.brief || 'Could not generate brief.')
    } catch { setDispatchBriefText('Error generating brief.') }
    finally { setDispatchBriefBusy(false) }
  }

  async function handleRepMediaUpload() {
    if (!lead || mediaUploadFiles.length === 0) return
    if (!ensureLeadEditable()) return
    if (autoSaveTimerRef.current) {
      window.clearTimeout(autoSaveTimerRef.current)
      autoSaveTimerRef.current = null
    }
    setMediaUploadBusy(true)
    setAutoSaveState('saving')
    setMediaUploadNotice(null)
    try {
      const result = await uploadLeadMedia(lead.id, {
        room: mediaUploadPurpose === 'receipt' ? 'Receipts' : normalizeRoomName(mediaUploadRoom),
        files: mediaUploadFiles,
        purpose: mediaUploadPurpose,
      })
      if (result.lead) {
        applyLeadSnapshot(result.lead, { hydrateForm: true })
        markLeadPersisted()
      } else {
        await refresh(lead.id)
      }
      setMediaUploadFiles([])
      if (mediaUploadInputRef.current) {
        mediaUploadInputRef.current.value = ''
      }
      if (mediaUploadPurpose === 'receipt') {
        setMediaUploadNotice(
          `Uploaded ${result.uploadedCount} receipt file${result.uploadedCount === 1 ? '' : 's'} to this lead.`
        )
      } else if (result.analyzeWarning) {
        setMediaUploadNotice(result.analyzeWarning)
      } else {
        setMediaUploadNotice(
          `Uploaded ${result.uploadedCount} file${result.uploadedCount === 1 ? '' : 's'} · processed ${result.analyzedImageCount} image${result.analyzedImageCount === 1 ? '' : 's'} across ${result.scanBatchCount || 0} scan batch${(result.scanBatchCount || 0) === 1 ? '' : 'es'} · detected ${result.detectedItems?.length ?? 0} inventory item${(result.detectedItems?.length ?? 0) === 1 ? '' : 's'}${result.skippedVideoCount ? ` · stored ${result.skippedVideoCount} file${result.skippedVideoCount === 1 ? '' : 's'} for manual review` : ''}.`
        )
      }
    } catch (err) {
      setMediaUploadNotice((err as Error).message)
    } finally {
      setMediaUploadBusy(false)
      setAutoSaveState('saved')
    }
  }

  async function openQuoteBuilder() {
    if (!lead) return
    if (!ensureLeadEditable()) return
    if (!quote) {
      await createQuote()
      return
    }
    setQuoteLegs(quote.legs || [])
    quoteDraftTypeRef.current = quote.quoteType || 'standard'
    setQuoteLineItems(quote.lineItems || [])
    setQuoteDiscountAmount(Number(quote.discountAmount || 0))
    setQuoteDiscountLabel(quote.discountLabel || '')
    setQuoteMoveDescription(quote.moveDescription || '')
    setQuoteInternalNotes(quote.internalNotes || '')
    setQuoteModalDirty(false)
    setQuoteModalOpen(true)
  }

  function updateQuoteLineItem(index: number, field: keyof QuoteLineItem, value: string) {
    setQuoteLineItems(current =>
      current.map((item, itemIndex) =>
        itemIndex === index
          ? {
              ...item,
              [field]: field === 'amount' ? Number(value || 0) : value,
              ...(field === 'amount' ? { pricingSource: 'manual' as const } : {}),
            }
          : item
      )
    )
    setQuoteModalDirty(true)
  }

  function addQuoteLineItem() {
    setQuoteLineItems(current => [...current, { description: '', details: '', amount: 0, pricingSource: 'manual' }])
    setQuoteModalDirty(true)
  }

  function removeQuoteLineItem(index: number) {
    setQuoteLineItems(current => current.filter((_, itemIndex) => itemIndex !== index))
    setQuoteModalDirty(true)
  }

  async function saveQuoteDraft(overrides?: {
    allowPricingRevision?: boolean
    moveDescription?: string
    internalNotes?: string
    conditionalClause?: string
    quoteType?: 'standard' | 'labor_only' | 'packing_only' | 'long_distance' | 'storage'
    customerScope?: CustomerQuoteScope
    scopeStatus?: 'confirmed' | 'provisional'
  }): Promise<boolean> {
    if (!quote) { setError('The quote has not loaded. Reopen the estimate and try again.'); return false }
    if (!ensureLeadEditable()) return false
    if (quoteSaveInFlight.current) return false
    quoteSaveInFlight.current = true
    setError(null)
    setQuoteSaveNotice('')
    try {
      setQuoteModalBusy(true)
      const nextMoveDescription = overrides?.moveDescription ?? quoteMoveDescription
      const nextInternalNotes = overrides?.internalNotes ?? quoteInternalNotes
      const effectivePaymentTerms = quote.paymentTerms || getDefaultPaymentTerms(moveType)
      const depositRate = effectivePaymentTerms === 'deposit_required'
        ? (quote.total > 0 ? quote.deposit / quote.total : 0.3)
        : 0
      const { hasExplicitPriceRevision, preserveCustomerFacingPricing, sourceLineItems, effectiveDiscount,
        totals, overrideLineItem, proposedOverride: proposedOverrideLineItem, priceOverrideTotal } = resolveQuoteDraftPricing(
          quote, quoteLineItems, quoteDiscountAmount, depositRate, isCustomerFacingQuote(quote), overrides?.allowPricingRevision,
        )
      const quoteHasMovingScope = sourceLineItems.some(item => /moving service|full-service moving|moving labor|\[leg\s+\d+\]/i.test(`${item.description} ${item.details || ''}`))
      const selectedQuoteType = overrides?.quoteType || quote.quoteType || 'standard'
      const effectiveQuoteMoveType: CRMLead['moveType'] =
        (jobFactors.conjointMove || quoteLegs.length > 1 || quoteHasMovingScope) && moveType === 'labor-only'
          ? 'residential'
          : moveType
      const effectiveQuoteType =
        (jobFactors.conjointMove || quoteLegs.length > 1 || quoteHasMovingScope) && selectedQuoteType === 'labor_only'
          ? 'standard'
          : selectedQuoteType
      const draftUpdates = {
        ...(hasExplicitPriceRevision ? {
          pricingRevisionReason: proposedOverrideLineItem?.details || 'Sales rep saved a revised estimate after inventory, access or handling changes.',
        } : {}),
        revision: quote.revision || 0,
        truckSize: lead?.truckSize || quote.truckSize,
        moveType: effectiveQuoteMoveType,
        quoteType: effectiveQuoteType,
        customerScope: overrides?.customerScope || quote.customerScope,
        scopeStatus: overrides?.scopeStatus || quote.scopeStatus,
        billingModel: quote.billingModel || 'binding',
        paymentTerms: effectivePaymentTerms,
        lineItems: totals.lineItems,
        discountAmount: effectiveDiscount,
        discountLabel: effectiveDiscount > 0 ? quoteDiscountLabel || undefined : '',
        subtotal: totals.subtotal,
        hst: totals.hst,
        total: totals.total,
        deposit: totals.deposit,
        balance: totals.balance,
        // Pricing and operations are separate snapshots. A customer-facing fixed
        // price remains protected while inventory edits refresh the internal
        // crew, truck, duration, and weight model used to judge that price.
        crewSize: pricingMetaRef.current.crewSize || quote.crewSize,
        estimatedHours: pricingMetaRef.current.estimatedHours || quote.estimatedHours,
        truckCount: pricingMetaRef.current.truckCount || quote.truckCount,
        estimatedWeightLbs: pricingMetaRef.current.estimatedWeightLbs ?? quote.estimatedWeightLbs,
        longDistanceDistanceKm: preserveCustomerFacingPricing ? quote.longDistanceDistanceKm : pricingMetaRef.current.longDistanceDistanceKm,
        longDistanceTruckCost: preserveCustomerFacingPricing ? quote.longDistanceTruckCost : pricingMetaRef.current.longDistanceTruckCost,
        longDistanceGasCost: preserveCustomerFacingPricing ? quote.longDistanceGasCost : pricingMetaRef.current.longDistanceGasCost,
        longDistanceInsuranceCost: preserveCustomerFacingPricing ? quote.longDistanceInsuranceCost : pricingMetaRef.current.longDistanceInsuranceCost,
        longDistanceMiscCost: preserveCustomerFacingPricing ? quote.longDistanceMiscCost : pricingMetaRef.current.longDistanceMiscCost,
        longDistanceMarkupRate: preserveCustomerFacingPricing ? quote.longDistanceMarkupRate : pricingMetaRef.current.longDistanceMarkupRate,
        destAddress: destAddress || lead?.destAddress || undefined,
        destCity: destCity || lead?.destCity || undefined,
        originAddress: originAddress || lead?.originAddress || undefined,
        originCity: originCity || lead?.originCity || undefined,
        legs: quoteLegs.length > 0 ? quoteLegs : undefined,
        moveTime: quoteMoveTime || '09:00',
        moveDescription: nextMoveDescription || undefined,
        internalNotes: nextInternalNotes || undefined,
        conditionalClause: overrides?.conditionalClause !== undefined ? (overrides.conditionalClause || undefined) : quote.conditionalClause,
        priceOverrideTotal,
        priceOverrideReason: preserveCustomerFacingPricing
          ? quote.priceOverrideReason
          : overrideLineItem?.details || '',
      } satisfies Partial<CRMQuote> & { pricingRevisionReason?: string }
      const latest = await fetchSalesQuote(quote.id)
      if (!latest) throw new Error('The quote could not be reloaded. Your draft is still open; please try again.')
      const result = await updateSalesQuote(quote.id, rebaseQuoteDraftUpdate(quote, latest.quote, draftUpdates))
      setQuote(result.quote)
      if (result.lead) setLead(result.lead)
      setQuoteLineItems(result.quote.lineItems || [])
      setQuoteDiscountAmount(Number(result.quote.discountAmount || 0))
      setQuoteDiscountLabel(result.quote.discountLabel || '')
      setQuoteMoveDescription(result.quote.moveDescription || '')
      setQuoteInternalNotes(result.quote.internalNotes || '')
      // Persist inventory + job factors to lead alongside the quote save
      // Must await so inventory is in DB before any navigation happens
      if (lead) {
        try {
          const filteredQuoteInventory = filterRemovedInventoryItems(inventoryMetrics.inventory)
          const filteredQuoteMetrics = deriveInventoryMetrics(filteredQuoteInventory)
          await updateSalesLead(lead.id, {
            inventory: filteredQuoteMetrics.inventory,
            totalItems: filteredQuoteMetrics.totalItems,
            totalCubicFeet: filteredQuoteMetrics.totalCubicFeet,
            totalWeightLbs: filteredQuoteMetrics.totalWeightLbs,
            roomBreakdown: buildRoomBreakdown(filteredQuoteMetrics.inventory),
            removedInventoryItemKeys: Array.from(removedInventoryKeysRef.current),
            ...(Object.keys(jobFactors).length > 0 ? { jobFactors } : {}),
          })
        } catch (err) {
          setError(`The quote was saved, but inventory/handling could not be saved: ${(err as Error).message}. Please retry before previewing.`)
          return false
        }
      }
      setQuoteModalDirty(false)
      setQuoteSaveNotice('Draft saved successfully.')
      return true
    } catch (err) {
      setError((err as Error).message)
      return false
    } finally {
      quoteSaveInFlight.current = false
      setQuoteModalBusy(false)
    }
  }

  async function saveAndPreviewQuote(options?: {
    provisional?: boolean
    missingItems?: string[]
    moveDescription?: string
    internalNotes?: string
    conditionalClause?: string
    quoteType?: 'standard' | 'labor_only' | 'packing_only' | 'long_distance' | 'storage'
    customerScope?: CustomerQuoteScope
  }) {
    if (!quote) return
    if (!ensureLeadEditable()) return
    const saved = await saveQuoteDraft({
      allowPricingRevision: true,
      moveDescription: options?.moveDescription,
      internalNotes: options?.internalNotes,
      conditionalClause: options?.conditionalClause,
      quoteType: options?.quoteType,
      customerScope: options?.customerScope,
      scopeStatus: options?.provisional ? 'provisional' : 'confirmed',
    })
    if (!saved) return
    if (options?.provisional && lead) {
      const followUpDate = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
      const missingCount = (options.missingItems || []).filter(Boolean).length
      const followUpText = `Provisional quote sent — confirm scope blind spots and access before finalizing${missingCount ? ` (${missingCount} items pending)` : ''}.`
      try {
        const followUpResult = await saveSalesFollowUp({
          leadId: lead.id,
          quoteId: quote.id,
          type: 'note',
          notes: followUpText,
          followUpDate,
        })
        mergeFollowUpLog(followUpResult.log)
        const refreshedLead = await updateSalesLead(lead.id, {
          followUpDate,
          followUpNote: followUpText,
        })
        setLead(refreshedLead)
      } catch (err) {
        setError((err as Error).message)
        return
      }
    }
    router.push(`/sales/quotes/${quote.id}?send=1${options?.provisional ? '&provisional=1' : ''}`)
  }

  async function sendDepositLink() {
    if (!quote || !lead) return
    if (!ensureLeadPaymentAccess()) return
    try {
      setDepositLinkBusy(true)
      const appUrl = process.env.NEXT_PUBLIC_APP_URL || window.location.origin
      const acceptUrl = `${appUrl}/quote-accept?id=${encodeURIComponent(quote.id)}&token=${encodeURIComponent(quote.acceptToken || '')}`
      const r = await fetch('/api/sales/stripe/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ quoteId: quote.id }),
      })
      const payload = await r.json() as { url?: string; error?: string }
      if (!r.ok || !payload.url) throw new Error(payload.error || 'Could not create payment link')
      // Open payment link — rep copies it or forwards to customer
      window.open(payload.url, '_blank')
      // Also send via SMS if phone available
      if (lead.phone) {
        const smsBody = encodeURIComponent(
          `Hi ${lead.name?.split(' ')[0] || 'there'}, please complete your Saturn Star deposit here to lock in your move date: ${payload.url}`
        )
        window.open(`sms:${lead.phone}?body=${smsBody}`)
      }
      void acceptUrl // used above
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setDepositLinkBusy(false)
    }
  }

  async function chargeSavedDeposit() {
    if (!lead || !quote) return
    if (!ensureLeadPaymentAccess()) return
    if (!quote.depositStripePaymentMethodId) {
      setError('No saved card on file yet. Use Take Card By Phone first.')
      return
    }

    if (!await showConfirm('Charge saved deposit?', `Charge ${formatMoney(quote.deposit)} to the saved card on file?`, { confirmLabel: 'Charge deposit', destructive: true })) {
      return
    }

    try {
      setChargeDepositBusy(true)
      const operationStorageKey = `ssm:charge-deposit:${quote.id}`
      const operationId = sessionStorage.getItem(operationStorageKey) || crypto.randomUUID()
      sessionStorage.setItem(operationStorageKey, operationId)
      const response = await fetch('/api/sales/stripe/charge-deposit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ leadId: lead.id, quoteId: quote.id, operationId }),
      })
      const payload = await response.json() as {
        ok?: boolean
        error?: string
        cardLast4?: string
        lead?: CRMLead
        quote?: CRMQuote
      }
      if (!response.ok || !payload.ok || !payload.lead || !payload.quote) {
        throw new Error(payload.error || 'Deposit charge failed')
      }

      sessionStorage.removeItem(operationStorageKey)
      setLead(payload.lead)
      setQuote(payload.quote)
      setError(null)

    } catch (err) {
      setError((err as Error).message)
    } finally {
      setChargeDepositBusy(false)
    }
  }

  async function logManualDeposit() {
    if (!lead || !quote) return
    if (!ensureLeadEditable()) return
    try {
      setLogDepositBusy(true)
      const response = await fetch(`/api/sales/quotes/${quote.id}/manual-deposit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          method: logDepositMethod,
          note: logDepositNote,
          amount: Number(logDepositAmount),
          sendReceipt: true,
          sendSmsReceipt: true,
          recordAccounting: true,
        }),
      })
      const payload = await response.json() as {
        ok?: boolean
        error?: string
        lead?: CRMLead
        quote?: CRMQuote
        receiptSent?: boolean
        smsReceiptSent?: boolean
      }
      if (!response.ok || !payload.ok || !payload.lead || !payload.quote) {
        throw new Error(payload.error || 'Manual deposit verification failed')
      }

      setLead(payload.lead)
      setQuote(payload.quote)
      setReceiptEmail(payload.lead.email || '')
      setLogDepositOpen(false)
      setLogDepositAmount('')
      setLogDepositNote('')
      setError(null)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setLogDepositBusy(false)
    }
  }

  async function resendDepositReceipt() {
    if (!lead || !quote) return
    if (!ensureLeadEditable()) return
    const toEmail = receiptEmail.trim()
    if (!toEmail) {
      setError('Add the customer email before sending the receipt.')
      return
    }

    try {
      setReceiptBusy(true)
      setReceiptNotice(null)
      const response = await fetch(`/api/sales/quotes/${quote.id}/deposit-receipt`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          toEmail,
          updateLeadEmail: true,
          sendSms: receiptSendSms,
        }),
      })
      const payload = await response.json() as {
        ok?: boolean
        error?: string
        lead?: CRMLead
        quote?: CRMQuote
        email?: string
        receiptSent?: boolean
        smsSent?: boolean
        receiptError?: string
        smsError?: string
      }
      if (!response.ok || !payload.ok || !payload.lead || !payload.quote) {
        throw new Error(payload.error || 'Receipt send failed')
      }

      setLead(payload.lead)
      setQuote(payload.quote)
      setLeadEmail(payload.lead.email || '')
      setReceiptEmail(payload.email || payload.lead.email || toEmail)
      const sentChannels = [
        payload.receiptSent !== false ? `email to ${payload.email || toEmail}` : '',
        payload.smsSent ? `SMS to ${payload.lead.phone || lead.phone}` : '',
      ].filter(Boolean)
      const failedChannels = [
        payload.receiptError ? `Email issue: ${payload.receiptError}` : '',
        payload.smsError ? `SMS issue: ${payload.smsError}` : '',
      ].filter(Boolean)
      setReceiptNotice([
        sentChannels.length ? `Receipt sent by ${sentChannels.join(' and ')}.` : 'Receipt request finished.',
        failedChannels.length ? failedChannels.join(' ') : '',
      ].filter(Boolean).join(' '))
      setError(null)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setReceiptBusy(false)
    }
  }

  async function clearManualDepositMark() {
    if (!lead || !quote) return
    if (!ensureLeadEditable()) return
    if (!await showConfirm('Clear deposit?', 'Remove the recorded deposit? Only do this if it was logged by mistake.', { confirmLabel: 'Clear', destructive: true })) return
    try {
      setLogDepositBusy(true)
      const response = await fetch(`/api/sales/quotes/${quote.id}/manual-deposit`, {
        method: 'DELETE',
        credentials: 'include',
      })
      const payload = await response.json() as {
        ok?: boolean
        error?: string
        lead?: CRMLead
        quote?: CRMQuote
      }
      if (!response.ok || !payload.ok || !payload.lead || !payload.quote) {
        throw new Error(payload.error || 'Could not clear deposit')
      }
      setLead(payload.lead)
      setQuote(payload.quote)
      setError(null)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setLogDepositBusy(false)
    }
  }

  async function chargeBalance(amountOverride?: number) {
    if (!lead || !quote) return
    if (!ensureLeadPaymentAccess()) return
    if (!hasStoredPaymentCard) {
      setError('No card is saved on file for this customer yet.')
      return
    }
    const chargeAmt = (amountOverride !== undefined && amountOverride > 0) ? amountOverride : quote.balance
    if (!await showConfirm('Charge balance?', `Charge ${formatMoney(chargeAmt)} to the card on file?`, { confirmLabel: 'Charge', destructive: true })) return
    try {
      setChargeBalanceBusy(true)
      const operationStorageKey = `ssm:charge-balance:${quote.id}:${chargeAmt}`
      const operationId = sessionStorage.getItem(operationStorageKey) || crypto.randomUUID()
      sessionStorage.setItem(operationStorageKey, operationId)
      const r = await fetch('/api/sales/stripe/charge-balance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ leadId: lead.id, quoteId: quote.id, operationId, amountOverride: amountOverride !== undefined && amountOverride > 0 ? amountOverride : undefined }),
      })
      const payload = await r.json() as { ok?: boolean; error?: string; balance?: number; amount?: number; cardLast4?: string; lead?: CRMLead; quote?: CRMQuote }
      if (!r.ok || !payload.ok || !payload.lead || !payload.quote) throw new Error(payload.error || 'Charge failed')
      sessionStorage.removeItem(operationStorageKey)
      setLead(payload.lead)
      setQuote(payload.quote)
      setBalanceOverrideAmount('')
      setBalanceOverrideNote('')
      setChargeBalanceFlash({ amount: chargeAmt, remaining: payload.balance ?? 0 })
      setTimeout(() => setChargeBalanceFlash(null), 6000)
      setError(null)
      if (payload.lead.email) {
        const paymentId = payload.quote.paymentRecords?.at(-1)?.id
        if (paymentId) void fetch(`/api/sales/quotes/${payload.quote.id}/payments`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ paymentId, email: payload.lead.email, sendEmail: true, sendSms: true }),
        }).catch(() => null)
      }
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setChargeBalanceBusy(false)
    }
  }

  async function sendBalanceInvoice() {
    if (!lead || !quote) return
    if (!ensureLeadPaymentAccess()) return
    const amount = Math.round(Number(balanceOverrideAmount || quote.balance) * 100) / 100
    if (!Number.isFinite(amount) || amount <= 0) {
      setError('Enter the invoice amount first.')
      return
    }
    const description = balanceOverrideNote.trim() || `Remaining balance - ${quote.number} - ${lead.name}`

    try {
      setSendInvoiceBusy(true)
      const response = await fetch('/api/sales/stripe/send-invoice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          leadId: lead.id,
          quoteId: quote.id,
          amountOverride: amount,
          description,
        }),
      })
      const payload = await response.json() as {
        ok?: boolean
        error?: string
        hostedInvoiceUrl?: string
        quote?: CRMQuote
      }
      if (!response.ok || !payload.ok) throw new Error(payload.error || 'Failed to send invoice')
      if (payload.quote) setQuote(payload.quote)
      if (payload.hostedInvoiceUrl) window.open(payload.hostedInvoiceUrl, '_blank')
      setError(null)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSendInvoiceBusy(false)
    }
  }

  async function saveOutcome() {
    if (!lead) return
    if (!ensureLeadEditable()) return
    setOutcomeBusy(true)
    try {
      const response = await fetch(`/api/sales/leads/${lead.id}/outcome`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          actual_hours: outcomeActualHours ? Number(outcomeActualHours) : undefined,
          expectedRevision: lead.operationalOutcome?.revision || 0,
          actual_crew: outcomeActualCrew ? Number(outcomeActualCrew) : undefined,
          damage_flag: outcomeDamage,
          customer_rating: outcomeRating || undefined,
          review_left: outcomeReview,
          referral_generated: outcomeReferral,
          notes: outcomeNotes.trim() || undefined,
        }),
      })
      const payload = await response.json() as { error?: string; warning?: string; lead?: CRMLead; quote?: CRMQuote | null }
      if (!response.ok) throw new Error(payload.error || 'Failed to save outcome')
      if (payload.lead) setLead(payload.lead)
      if (payload.quote !== undefined) setQuote(payload.quote)
      setOutcomeSaved(true)
      if (payload.warning) setError(payload.warning)
      setOutcomeOpen(false)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setOutcomeBusy(false)
    }
  }

  async function openReviewRequestPreview() {
    if (!lead || !ensureLeadEditable()) return
    setReviewPreviewOpen(true)
    setReviewPreviewBusy(true)
    setReviewPreview(null)
    setError(null)
    try {
      const response = await fetch('/api/sales/review-request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          leadId: lead.id,
          leadName: lead.name,
          leadEmail: lead.email,
          leadPhone: lead.phone,
          quoteNumber: quote?.number,
          channel: 'both',
          action: 'preview',
        }),
      })
      const payload = await response.json() as { error?: string; preview?: ReviewRequestPreview }
      if (!response.ok || !payload.preview) throw new Error(payload.error || 'Failed to prepare review request')
      setReviewPreview(payload.preview)
    } catch (err) {
      setError((err as Error).message)
      setReviewPreviewOpen(false)
    } finally {
      setReviewPreviewBusy(false)
    }
  }

  async function sendReviewRequest() {
    if (!lead) return
    if (!ensureLeadEditable()) return
    setReviewSentBusy(true)
    try {
      const response = await fetch('/api/sales/review-request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          leadId: lead.id,
          leadName: lead.name,
          leadEmail: lead.email,
          leadPhone: lead.phone,
          quoteNumber: quote?.number,
          channel: 'both',
          action: 'send',
        }),
      })
      const payload = await response.json() as { ok?: boolean; error?: string; lead?: CRMLead | null }
      if (!response.ok || payload.error) throw new Error(payload.error || 'Failed to send review request')
      if (payload.lead) setLead(payload.lead)
      setReviewSent(true)
      setReviewPreviewOpen(false)
      setError(null)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setReviewSentBusy(false)
    }
  }

  async function closeQuoteModal() {
    if (quoteModalDirty) {
      const saved = await saveQuoteDraft()
      if (!saved) return
    }
    setQuoteModalOpen(false)
  }

  async function lookupListingForLead() {
    if (!lead || !originAddress.trim()) {
      setError('Add an origin address first so the CRM can match the listing.')
      return
    }
    if (!ensureLeadEditable()) return

    try {
      setListingLookupBusy(true)
      // Step 1: match the listing
      const result = await enrichSalesAddress(originAddress.trim(), false)
      if (!result.listing) {
        setListingDecision({ status: result.status, candidates: result.candidates || [], requestedUnit: result.requestedUnit })
        setError(result.status === 'unit_not_found'
          ? `The building was found, but unit ${result.requestedUnit || ''} was not. Confirm the correct unit below.`
          : result.candidates?.length ? 'Choose the matching listing below before scanning photos.' : 'No listing found for the origin address. Check the address or upload customer photos.')
        setListingLookupBusy(false)
        return
      }
      setListingDecision(null)

      const updates: Partial<CRMLead> = {
        originAddress: originAddress.trim(),
        originCity: originCity || result.listing.city || undefined,
        supabaseListing: result.listing,
      }
      const saved = await updateSalesLead(lead.id, updates)
      setLead(saved)
      if (saved.originCity) setOriginCity(saved.originCity)
      setError(null)

      // Step 2: immediately kick off streaming photo scan
      if (!saved.supabaseListing?.carouselphotos?.length) {
        setError('Origin listing matched, but no listing photos are available to scan. Upload customer photos to build inventory.')
        setListingLookupBusy(false)
        return
      }
      void streamScanForLead(lead.id)
    } catch (err) {
      setError((err as Error).message)
      setListingLookupBusy(false)
    }
  }

  async function chooseListingForLead(candidate: ListingMatch) {
    if (!lead || !ensureLeadEditable()) return
    try {
      setListingLookupBusy(true)
      const result = await enrichSalesAddress(originAddress.trim(), false, false, { listingId: String(candidate.zpid) })
      if (!result.listing) throw new Error('That listing is no longer available.')
      const saved = await updateSalesLead(lead.id, {
        originAddress: originAddress.trim(),
        originCity: originCity || result.listing.city || undefined,
        supabaseListing: result.listing,
        listingScanSnapshot: null,
      })
      setLead(saved)
      setListingDecision(null)
      setError(null)
      if (!saved.supabaseListing?.carouselphotos?.length) {
        setError('Origin listing matched, but no listing photos are available to scan. Upload customer photos to build inventory.')
        setListingLookupBusy(false)
        return
      }
      void streamScanForLead(lead.id)
    } catch (err) {
      setError((err as Error).message)
      setListingLookupBusy(false)
    }
  }

  async function resolveListingLinkForLead(listingUrl: string) {
    if (!lead || !ensureLeadEditable()) return
    try {
      setListingLookupBusy(true)
      const result = await enrichSalesAddress(originAddress.trim(), false, false, { listingUrl })
      if (!result.listing) throw new Error('That listing could not be found. Check the link or MLS ID, or upload customer photos.')
      const saved = await updateSalesLead(lead.id, { supabaseListing: result.listing, listingScanSnapshot: null })
      setLead(saved)
      setListingDecision(null)
      setError(null)
      if (!saved.supabaseListing?.carouselphotos?.length) {
        setError('Origin listing matched, but no listing photos are available to scan. Upload customer photos to build inventory.')
        setListingLookupBusy(false)
        return
      }
      void streamScanForLead(lead.id)
    } catch (err) {
      setError((err as Error).message)
      setListingLookupBusy(false)
    }
  }

  async function overrideListingAddress(newAddress: string) {
    if (!lead || !ensureLeadEditable()) return
    try {
      setListingLookupBusy(true)
      const result = await enrichSalesAddress(newAddress, false)
      if (!result.listing) throw new Error('No listing found for that address — try a different unit or street format.')
      const updates: Partial<CRMLead> = {
        originAddress: newAddress,
        originCity: originCity || result.listing.city || undefined,
        supabaseListing: result.listing,
        listingScanSnapshot: null,
      }
      const saved = await updateSalesLead(lead.id, updates)
      setLead(saved)
      setOriginAddress(newAddress)
      if (saved.originCity) setOriginCity(saved.originCity)
      setError(null)
      if (!saved.supabaseListing?.carouselphotos?.length) {
        setError('Origin listing matched, but no listing photos are available to scan. Upload customer photos to build inventory.')
        setListingLookupBusy(false)
        return
      }
      void streamScanForLead(lead.id)
    } catch (err) {
      setError((err as Error).message)
      setListingLookupBusy(false)
    }
  }

  async function clearListing() {
    if (!lead || !ensureLeadEditable()) return
    const confirmed = await showConfirm(
      'Clear MLS listing?',
      'This removes the matched listing, photos, and AI-generated inventory. Contact info and quotes are kept. You can rebuild the inventory manually.',
      { confirmLabel: 'Clear listing', destructive: true }
    )
    if (!confirmed) return
    try {
      setListingLookupBusy(true)
      const saved = await updateSalesLead(lead.id, {
        supabaseListing: null,
        listingScanSnapshot: null,
        inventory: [],
        removedInventoryItemKeys: [],
        totalItems: 0,
        totalCubicFeet: 0,
        totalWeightLbs: 0,
      })
      removedInventoryKeysRef.current = new Set()
      setLead(saved)
      setInventory([])
      setError(null)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setListingLookupBusy(false)
    }
  }

  async function streamScanForLead(leadId: string) {
    try {
      if (!ensureLeadEditable()) return
      if (inventory.length > 0) {
        const confirmed = await showConfirm(
          'Replace inventory?',
          `Replace the origin inventory with a fresh MLS scan? Manual edits to those items will be replaced only after the scan succeeds. Second-pickup inventory will be kept.`,
          { confirmLabel: 'Re-scan', destructive: true }
        )
        if (!confirmed) return
      }
      setListingLookupBusy(true)
      setError(null)
      const inventoryRevision = inventoryPersistRevisionRef.current
      setScanProgress({ batch: 0, totalBatches: 0, status: 'Starting photo scan…' })
      const response = await fetch(`/api/sales/leads/${leadId}/scan-stream`, {
        method: 'POST', credentials: 'include', signal: AbortSignal.timeout(300_000),
      })
      const event = await readMlsScan(response, event => {
        setScanProgress({
          batch: event.batch ?? 0,
          totalBatches: event.totalBatches ?? 0,
          status: event.status || (event.type === 'batch' ? `Room ${event.batch}/${event.totalBatches} scanned…` : `Scanning ${event.totalPhotos ?? ''} photos…`),
        })
      })
      if (inventoryRevision !== inventoryPersistRevisionRef.current) throw new Error('Inventory changed during the scan. Your edits were kept. Re-scan when you have finished editing.')
      if (!event.allItems.length) throw new Error('No moving items were detected. Your existing inventory was kept. Review the listing photos or upload customer photos.')
      const nextInventory = filterRemovedInventoryItems(sanitizeInventoryRooms(event.allItems))
      const metrics = deriveInventoryMetrics([
        ...nextInventory,
        ...inventory.filter(item => item.owner === 'person_b'),
      ])
      const finalSaved = await updateSalesLead(leadId, {
        inventory: metrics.inventory,
        totalItems: metrics.totalItems,
        totalCubicFeet: metrics.totalCubicFeet,
        totalWeightLbs: metrics.totalWeightLbs,
        roomBreakdown: buildRoomBreakdown(metrics.inventory),
        listingScanSnapshot: event.scan || undefined,
        removedInventoryItemKeys: Array.from(removedInventoryKeysRef.current),
      })
      setInventory(metrics.inventory)
      applyLeadSnapshot(finalSaved, { hydrateForm: false })
      setQuoteModalDirty(true)
      if (event.truckRecommendation) {
        setScanResult({ totalItems: metrics.totalItems, truckLabel: event.truckRecommendation.label,
          cubicFeet: event.truckRecommendation.bufferedCubicFeet, flags: event.validationFlags ?? [] })
        setTimeout(() => setScanResult(null), 12000)
      }
    } catch (err) {
      setError(err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')
        ? 'MLS scan timed out. Your inventory was kept. Please retry.'
        : (err as Error).message)
    } finally {
      setListingLookupBusy(false)
      setScanProgress(null)
    }
  }

  function openDialer() {
    if (!lead?.phone || typeof window === 'undefined') return
    window.dispatchEvent(new CustomEvent('crm:open-dialer', { detail: { phone: lead.phone, leadId: lead.id, name: lead.name } }))
  }

  async function blockCurrentLeadNumber() {
    if (!lead?.phone || blockLeadBusy) return
    if (!window.confirm(`Block ${lead.name || lead.phone} from calling this business line?`)) return
    setBlockLeadBusy(true)
    setBlockLeadNotice(null)
    try {
      const response = await fetch('/api/sales/dialer/blocked-callers', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: lead.phone,
          displayName: lead.name || undefined,
          tag: 'Blocked',
          note: `Blocked from lead detail ${lead.id}.`,
        }),
      })
      const payload = await response.json() as { error?: string }
      if (!response.ok) throw new Error(payload.error || 'Could not block number')
      setBlockLeadNotice('This number is blocked from inbound calls.')
    } catch (error) {
      setBlockLeadNotice(error instanceof Error ? error.message : 'Could not block number')
    } finally {
      setBlockLeadBusy(false)
    }
  }

  async function fetchLeadEmails(leadId: string) {
    if (emailFetchInFlightRef.current) return
    emailFetchInFlightRef.current = true
    try {
      setEmailsLoading(true)
      const res = await fetch(`/api/sales/emails?leadId=${leadId}`)
      if (res.ok) {
        const data = await res.json() as typeof emailMessages
        setEmailMessages(data)
      }
    } catch { /* non-fatal */ } finally {
      emailFetchInFlightRef.current = false
      setEmailsLoading(false)
    }
  }

  const fetchLeadSms = useCallback(async (phone: string, showSpinner = false, leadId?: string) => {
    if (smsFetchInFlightRef.current) return
    smsFetchInFlightRef.current = true
    try {
      if (showSpinner) setSmsLoading(true)
      // Fetch by phone + lead_id together so messages with mismatched phone formats still appear
      const params = new URLSearchParams({ phone })
      if (leadId) params.set('leadId', leadId)
      const res = await fetch(`/api/sales/sms-threads?${params.toString()}`)
      if (res.ok) {
        const data = await res.json() as typeof smsMessages
        setSmsMessages(data)
        setTimeout(() => {
          if (smsAreaRef.current) smsAreaRef.current.scrollTop = smsAreaRef.current.scrollHeight
        }, 40)
      }
    } catch { /* non-fatal */ } finally {
      smsFetchInFlightRef.current = false
      if (showSpinner) setSmsLoading(false)
    }
  }, [])

  // Poll SMS every 8 s while SMS tab is active (fast refresh for live conversation)
  useEffect(() => {
    if (activeTab !== 'sms' || !lead?.phone) return
    void fetchLeadSms(lead.phone, true, lead.id)
    const interval = window.setInterval(() => {
      if (document.hidden) return
      void fetchLeadSms(lead!.phone!, false, lead!.id)
    }, 8_000)
    return () => clearInterval(interval)
  }, [activeTab, lead?.phone, fetchLeadSms])

  // Background SMS poll every 30s regardless of active tab — catches inbound SMS while rep is on Timeline/Emails
  const lastSeenSmsCount = useRef(0)
  const [hasNewSms, setHasNewSms] = useState(false)
  useEffect(() => {
    if (activeTab === 'sms') { setHasNewSms(false); lastSeenSmsCount.current = smsMessages.filter(m => m.direction === 'inbound').length; return }
    if (!lead?.phone) return
    const interval = window.setInterval(async () => {
      if (document.hidden || smsFetchInFlightRef.current) return
      smsFetchInFlightRef.current = true
      try {
        const params = new URLSearchParams({ phone: lead.phone! })
        if (lead.id) params.set('leadId', lead.id)
        const res = await fetch(`/api/sales/sms-threads?${params.toString()}`)
        if (!res.ok) return
        const data = await res.json() as typeof smsMessages
        const inboundCount = data.filter(m => m.direction === 'inbound').length
        if (inboundCount > lastSeenSmsCount.current) {
          setHasNewSms(true)
          setSmsMessages(data)
        }
      } catch { /* non-fatal */ } finally {
        smsFetchInFlightRef.current = false
      }
    }, 30_000)
    return () => clearInterval(interval)
  }, [activeTab, lead?.phone, lead?.id])

  const [leadPreferredBranchNumber, setLeadPreferredBranchNumber] = useState<string>('')
  useEffect(() => {
    setLeadPreferredBranchNumber('')
    if (!lead?.phone || !lead.id) return
    const controller = new AbortController()
    const query = new URLSearchParams({ leadId: lead.id, phone: lead.phone })
    void fetch(`/api/sales/dialer/caller-id?${query}`, { credentials: 'include', signal: controller.signal })
      .then(response => response.ok ? response.json() : null)
      .then(result => { if (!controller.signal.aborted && result?.fromNumber) setLeadPreferredBranchNumber(result.fromNumber) })
      .catch(() => {})
    return () => controller.abort()
  }, [lead?.id, lead?.phone, lead?.lastInboundAt, lead?.callLogs, smsMessages])

  const leadPreferredBranchLabel = useMemo(
    () => getSaturnBranchLabel(leadPreferredBranchNumber),
    [leadPreferredBranchNumber]
  )

  function getLeadFirstName(currentLead: CRMLead) {
    const rawName = currentLead.primaryContactRole === 'customer'
      ? currentLead.name
      : getListingSideContactFirstName(currentLead)
    if (!rawName || /^realtor lead\b/i.test(rawName)) return 'there'
    return rawName.split(' ')[0]
  }

  function getDestinationOpportunityStatusLabel(currentLead: CRMLead) {
    if (currentLead.destinationOpportunityStatus === 'generated') return 'Lead generated'
    if (currentLead.destinationOpportunityStatus === 'linked_existing') return 'Existing lead linked'
    if (currentLead.destinationOpportunityStatus === 'outside_area') return 'Outside local branch area'
    if (currentLead.destinationOpportunityStatus === 'no_match') return 'No MLS match found'
    return 'Not checked'
  }

  function getRealtorLookupStatusLabel(currentLead: CRMLead) {
    if (currentLead.realtorLookupStatus === 'matched') return 'Listing-side contact matched'
    if (currentLead.realtorLookupStatus === 'partial') return 'Brokerage matched, contact still needed'
    if (currentLead.realtorLookupStatus === 'missing') return 'Listing-side contact still missing'
    return 'Lookup not started'
  }

  function getRealtorContactKindLabel(currentLead: CRMLead) {
    return currentLead.realtorContactKind
      ? getListingSideContactRoleLabel(currentLead.realtorContactKind)
      : 'Not classified yet'
  }

  function openRealtorPitchSms() {
    if (!lead) return
    if (!ensureLeadCommunicationAccess()) return
    const firstName = getListingSideContactFirstName(lead)
    const address = lead.opportunityAddress || lead.destAddress || lead.originAddress || 'the property'
    const moveMonth = (() => {
      const d = lead.sourceLeadMoveDate || lead.moveDate
      if (!d) return 'the coming weeks'
      return new Date(d + 'T12:00:00').toLocaleDateString('en-CA', { month: 'long' })
    })()
    composerUserEdited.current = true  // lock template — skip AI override
    setComposerChannel('sms')
    setComposerSubject('')
    setComposerBody(
      `Hi ${firstName}, John here from Saturn Star Moving.\n\nQuick one — we're already coordinating a move at ${address} in ${moveMonth}.\n\nFor your clients: if they book through you, they get 20% off (our standard referral is 10%, but we double it for realtor partners). No paperwork on your end — just pass our number or send me theirs and I'll reach out directly.\n\nYour client saves more, you look great.\n\n— John | Saturn Star Moving | 226-773-2993`
    )
    setComposerOpen(true)
  }

  function openComposer(channel: 'sms' | 'email') {
    if (!lead) return
    if (!ensureLeadCommunicationAccess()) return
    const firstName = getLeadFirstName(lead)
    const opportunityAddress = lead.opportunityAddress || lead.originAddress || 'the property'
    composerUserEdited.current = false   // reset — AI may write the first draft
    setComposerChannel(channel)
    setComposerSubject(
      channel === 'email'
        ? lead.leadKind === 'realtor_opportunity' && lead.primaryContactRole === 'realtor'
          ? `Move opportunity at ${opportunityAddress} — Saturn Star Moving`
          : 'Following up — Saturn Star Moving'
        : ''
    )
    // Set a brief placeholder while AI drafts — user can start typing immediately
    setComposerBody(
      lead.leadKind === 'realtor_opportunity' && lead.primaryContactRole === 'realtor'
        ? (
            channel === 'sms'
              ? `Hi ${firstName}, this is Saturn Star Moving. We're already coordinating a move into ${opportunityAddress} and wanted to see if your client there needs a quote as well. We may be able to offer a discounted rate since our trucks are already heading that way.`
              : `Hi ${firstName},\n\nThis is Saturn Star Moving. We are already coordinating a move into ${opportunityAddress} and wanted to see if the current occupant also needs a moving quote.\n\nBecause our trucks are already scheduled for that address, we may be able to offer a discounted rate and move quickly. If helpful, we can also review the move remotely and keep the process simple for your client.\n\nLet me know if you would like us to reach out directly or send over details.\n\nSaturn Star Moving`
          )
        : (
            channel === 'sms'
              ? `Hi ${firstName}, this is Saturn Star Moving — just following up on your move. What date are you working with?`
              : `Hi ${firstName},\n\nJust following up on your move with Saturn Star Moving. Let me know if you have any questions or want to lock in a date.\n\nJohn\nSaturn Star Moving`
          )
    )
    setComposerOpen(true)
    // Immediately kick off AI — it will replace the placeholder only if user hasn't edited yet
    void runSmartCompose(channel, lead)
  }

  async function createTentativeReservation() {
    if (!lead || !ensureLeadEditable()) return
    setTentativeSaving(true)
    try {
      const updates = buildTentativeReservationUpdate({
        moveDate: moveDate || lead.moveDate,
        decisionDate: tentativeDecisionDate,
        reason: tentativeReason,
        notes: tentativeNotes,
      })
      let saved = await updateSalesLead(lead.id, updates)
      if (tentativeSendSms && lead.phone) {
        const body = buildTentativeReservationSms({
          customerName: lead.name,
          moveDate: moveDate || lead.moveDate,
          decisionDate: tentativeDecisionDate,
          flexibleDate: moveDateFlexible || lead.moveDateFlexible,
        })
        await sendSalesMessage({ leadId: lead.id, channel: 'sms', body, to: lead.phone })
        saved = await updateSalesLead(lead.id, { tentativeCustomerNotifiedAt: new Date().toISOString() })
      }
      setLead(saved)
      setFollowUpDate(tentativeDecisionDate)
      setFollowUpStatus('pending')
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create the tentative reservation.')
    } finally {
      setTentativeSaving(false)
    }
  }

  async function sendComposerMessage() {
    if (!lead) return
    if (!ensureLeadCommunicationAccess()) return
    const to = composerChannel === 'sms'
      ? (lead.primaryContactRole === 'realtor' ? lead.realtorPhone : lead.phone)
      : (lead.primaryContactRole === 'realtor' ? lead.realtorEmail : lead.email)
    if (!to || !composerBody.trim()) return

    try {
      setComposerBusy(true)
      const result = await sendSalesMessage({
        channel: composerChannel,
        to,
        subject: composerChannel === 'email' ? composerSubject.trim() || 'Following up — Saturn Star Moving' : undefined,
        body: composerBody.trim(),
        leadId: lead.id,
        quoteId: quote?.id,
        // Automatic sender is resolved on the server from this customer's inbound call history.
        notes: `${composerChannel.toUpperCase()} sent from lead detail`,
      })
      setComposerOpen(false)
      mergeFollowUpLog(result.log)
      // Mark realtor as pitched when first message is sent to a realtor opportunity lead
      if (
        lead.leadKind === 'realtor_opportunity' &&
        lead.primaryContactRole === 'realtor' &&
        !lead.realtorOutreachStartedAt
      ) {
        const updated = await updateSalesLead(lead.id, {
          realtorOutreachStatus: 'sent',
          realtorOutreachStartedAt: new Date().toISOString(),
          realtorLastTouchAt: new Date().toISOString(),
        }).catch(() => null)
        if (updated) setLead(updated)
      } else if (lead.leadKind === 'realtor_opportunity' && lead.primaryContactRole === 'realtor') {
        const updated = await updateSalesLead(lead.id, {
          realtorLastTouchAt: new Date().toISOString(),
        }).catch(() => null)
        if (updated) setLead(updated)
      }
      setError(null)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setComposerBusy(false)
    }
  }

  async function handleClientHandoff() {
    if (!lead) return
    if (!ensureLeadEditable()) return

    try {
      setHandoffBusy(true)
      const result = await handoffRealtorOpportunityLead(lead.id, {
        name: handoffName.trim(),
        phone: handoffPhone.trim() || undefined,
        email: handoffEmail.trim() || undefined,
      })
      applyLeadSnapshot(result.lead, { hydrateForm: true })
      mergeFollowUpLog(result.log)
      setOpportunityNotice('Lead switched from realtor contact to client contact.')
      setError(null)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setHandoffBusy(false)
    }
  }

  async function runSmartCompose(channel: 'sms' | 'email', currentLead: typeof lead) {
    if (!currentLead) return
    try {
      setScBusy(true)
      const smsHistory = followUps.filter(f => f.type === 'sms').map(f => ({ direction: 'outbound', body: f.notes || '', created_at: f.date }))
      const emailHistory = followUps.filter(f => f.type === 'email').map(f => ({ direction: 'outbound', subject: f.notes || '', body: '', created_at: f.date }))
      const res = await fetch('/api/sales/smart-compose', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lead: currentLead, smsHistory, emailHistory, channel }),
      })
      const data = await res.json() as { ok: boolean; draft?: string; subject?: string; error?: string }
      if (data.ok && data.draft && !composerUserEdited.current) {
        setComposerBody(data.draft)
        if (channel === 'email' && data.subject) setComposerSubject(data.subject)
      }
    } catch {
      // AI failed silently — user still has the default template in the box
    } finally {
      setScBusy(false)
    }
  }

  function handleCommunicationsTabChange(nextTab: 'timeline' | 'emails' | 'sms') {
    if (nextTab === 'emails') {
      setActiveTab('emails')
      setComposerChannel('email')
      setComposerBody('')
      if (lead?.id) {
        void fetchLeadEmails(lead.id)
      }
      return
    }

    setActiveTab(nextTab)
  }

  function handleComposerBodyChange(value: string, options?: { userEdited?: boolean }) {
    if (options?.userEdited) {
      composerUserEdited.current = true
    }
    setComposerBody(value)
  }

  function handleComposerRegenerate(channel: 'sms' | 'email') {
    composerUserEdited.current = false
    void runSmartCompose(channel, lead)
  }

  function appendOptimisticSmsMessage(body: string, fromNumber: string) {
    if (!lead?.phone) return
    setSmsMessages(current => [
      ...current,
      {
        id: `local_${Date.now()}`,
        from_number: fromNumber,
        to_number: lead.phone!,
        body,
        direction: 'outbound',
        lead_id: lead.id ?? null,
        created_at: new Date().toISOString(),
      },
    ])
    setTimeout(() => {
      if (smsAreaRef.current) smsAreaRef.current.scrollTop = smsAreaRef.current.scrollHeight
    }, 40)
  }

  async function handleInlineSmsSend() {
    if (!lead?.phone || smsSending || !smsInput.trim()) return
    const body = smsInput.trim()
    setSmsInput('')
    setSmsSendError(null)
    setSmsSending(true)
    const optimisticId = `local_${Date.now()}`
    try {
      const result = await sendSalesMessage({
        channel: smsChannel,
        to: lead.phone,
        body,
        leadId: lead.id,
        // Resolve the automatic sender on the server at send time.
      })
      setSmsMessages(current => [
        ...current,
        {
          id: optimisticId,
          from_number: result.result?.fromNumber || getDefaultSaturnBranchNumber(),
          to_number: lead.phone!,
          body,
          direction: 'outbound' as const,
          lead_id: lead.id ?? null,
          created_at: new Date().toISOString(),
        },
      ])
      setTimeout(() => {
        if (smsAreaRef.current) smsAreaRef.current.scrollTop = smsAreaRef.current.scrollHeight
      }, 40)
    } catch {
      // Restore the message so the rep can retry — common on iOS when network drops
      setSmsInput(body)
      setSmsSendError('Message failed to send — check your connection and try again.')
    } finally {
      setSmsSending(false)
    }
  }

  function persistInventorySnapshot(next: InventoryItem[], options: { immediate?: boolean; inventoryVerification?: CRMLead['inventoryVerification'] } = {}) {
    const revision = ++inventoryPersistRevisionRef.current
    inventoryPersistPendingRef.current = true
    const metrics = deriveInventoryMetrics(next)
    const leadPatch = {
      inventory: metrics.inventory,
      totalItems: metrics.totalItems,
      totalCubicFeet: metrics.totalCubicFeet,
      totalWeightLbs: metrics.totalWeightLbs,
      roomBreakdown: buildRoomBreakdown(metrics.inventory),
      removedInventoryItemKeys: Array.from(removedInventoryKeysRef.current),
      ...(options.inventoryVerification ? { inventoryVerification: options.inventoryVerification } : {}),
    }
    setLead(prev => prev ? { ...prev, ...leadPatch } : prev)
    if (!lead?.id) return
    if (inventoryPersistTimerRef.current) {
      clearTimeout(inventoryPersistTimerRef.current)
      inventoryPersistTimerRef.current = null
    }
    const save = () => {
      void updateSalesLead(lead.id, leadPatch)
        .then(saved => {
          if (revision !== inventoryPersistRevisionRef.current) return
          inventoryPersistPendingRef.current = false
          setLead(current => current ? {
            ...current,
            inventory: saved.inventory,
            totalItems: saved.totalItems,
            totalCubicFeet: saved.totalCubicFeet,
            totalWeightLbs: saved.totalWeightLbs,
            roomBreakdown: saved.roomBreakdown,
            removedInventoryItemKeys: saved.removedInventoryItemKeys,
          } : current)
          setError(null)
        })
        .catch(err => {
          if (revision !== inventoryPersistRevisionRef.current) return
          inventoryPersistPendingRef.current = false
          setError(`Inventory was not saved: ${(err as Error).message}`)
        })
    }
    if (options.immediate) {
      save()
    } else {
      inventoryPersistTimerRef.current = setTimeout(save, 500)
    }
  }

  function updateInventoryItem(index: number, field: keyof InventoryItem, value: string) {
    setInventory(current => {
      const next = current.map((item, itemIndex) =>
        itemIndex === index
          ? {
              ...item,
              ...(field === 'name' ? { nameNeedsConfirmation: false } : {}),
              ...(field === 'qty' ? { quantityNeedsConfirmation: false } : {}),
              [field]: field === 'qty' || field === 'cubicFeet' || field === 'weightLbs' ? Number(value || 0) : value,
            }
          : item
      )
      persistInventorySnapshot(next)
      return next
    })
  }

  async function confirmCustomerInventory() {
    if (!lead || !ensureLeadEditable()) return
    const confirmedAt = new Date().toISOString()
    const confirmedInventory = inventory.map(item =>
      item.included === false || item.status === 'excluded'
        ? item
        : { ...item, status: 'confirmed' as const, confirmReason: undefined }
    )
    const metrics = deriveInventoryMetrics(confirmedInventory)
    const saved = await updateSalesLead(lead.id, {
      inventory: metrics.inventory,
      totalItems: metrics.totalItems,
      totalCubicFeet: metrics.totalCubicFeet,
      totalWeightLbs: metrics.totalWeightLbs,
      roomBreakdown: buildRoomBreakdown(metrics.inventory),
      inventoryVerification: {
        ...(lead.inventoryVerification || {}),
        startedAt: lead.inventoryVerification?.startedAt || confirmedAt,
        lastUpdatedAt: confirmedAt,
        completedAt: confirmedAt,
      },
    })
    setInventory(metrics.inventory)
    applyLeadSnapshot(saved, { hydrateForm: false })
    setQuoteModalDirty(true)
  }

  function inventoryItemKey(item: InventoryItem) {
    return inventoryItemKeys(item)[0]
  }

  function normalizeInventoryKeyPart(value: unknown) {
    return String(value || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()
      .replace(/\s+/g, ' ')
  }

  function inventoryItemKeys(item: InventoryItem) {
    const owner = item.owner || 'person_a'
    const name = normalizeInventoryKeyPart(item.name || item.item)
    const room = normalizeInventoryKeyPart(item.room)
    const cubicFeet = Math.round(Number(item.cubicFeet || 0))
    const qty = Math.max(1, Number(item.qty || 1))
    const keys = [`stable:${owner}:${room}:${name}:${qty}:${cubicFeet}`]
    if (item.id) keys.push(`id:${String(item.id).toLowerCase()}`)
    return keys
  }

  function isRemovedInventoryItem(item: InventoryItem) {
    return inventoryItemKeys(item).some(key => removedInventoryKeysRef.current.has(key))
  }

  function rememberRemovedInventoryItem(item: InventoryItem) {
    inventoryItemKeys(item).forEach(key => removedInventoryKeysRef.current.add(key))
  }

  function forgetRemovedInventoryItem(item: InventoryItem) {
    inventoryItemKeys(item).forEach(key => removedInventoryKeysRef.current.delete(key))
  }

  function filterRemovedInventoryItems(items: InventoryItem[]) {
    return items.filter(item => !isRemovedInventoryItem(item))
  }

  function toggleInventoryItem(index: number) {
    setInventory(current => {
      const keyMap = buildInventoryVerificationChoiceKeyMap(
        current.filter(item => item.source !== 'customer_verification'),
      )
      const baseIndex = current
        .slice(0, index + 1)
        .filter(item => item.source !== 'customer_verification').length - 1
      const next = current.map((item, itemIndex) => {
        if (itemIndex !== index) return item
        const nowIncluded = item.included === false
        return {
          ...item,
          included: nowIncluded,
          exclusionReason: nowIncluded ? '' : item.exclusionReason || 'Excluded from move scope',
          policyOverride: nowIncluded && (item.policyCategory === 'default_exclude' || getMovePolicyFinding(item)?.category === 'default_exclude') ? 'include' as const : undefined,
        }
      })
      const itemKey = keyMap.get(baseIndex)
      const toggledItem = next[index]
      const existingVerification = lead?.inventoryVerification
      const inventoryVerification = itemKey && existingVerification
        ? {
            ...existingVerification,
            lastUpdatedAt: new Date().toISOString(),
            itemChoices: (existingVerification.itemChoices || []).map(choice =>
              choice.itemKey === itemKey
                ? {
                    ...choice,
                    decision: toggledItem?.included === false ? 'not_going' as const : 'going' as const,
                    updatedAt: new Date().toISOString(),
                    updatedBy: 'rep' as const,
                  }
                : choice
            ),
          }
        : undefined
      // Immediately persist inventory to server so Include Back survives page reloads.
      persistInventorySnapshot(next, { immediate: true, inventoryVerification })
      return next
    })
  }

  function removeInventoryItem(index: number) {
    setInventory(current => {
      const removedItem = current[index]
      if (!removedItem) return current
      rememberRemovedInventoryItem(removedItem)
      const next = current.filter((_, i) => i !== index)
      persistInventorySnapshot(next, { immediate: true })
      return next
    })
  }

  function addPresetItem(presetId: string) {
    const preset = INVENTORY_PRESETS.find(item => item.id === presetId)
    if (!preset) return
    setInventory(current => {
      const next = [...current, createInventoryItemFromPreset(preset)]
      persistInventorySnapshot(next, { immediate: true })
      return next
    })
    setPresetSearch('')
  }

  function applyStarterInventory() {
    const plan = buildStarterInventoryPlan({
      bedrooms: propertyBedrooms,
      propertyType,
    })
    if (!plan) return 0
    setInventory(current => {
      const next = mergeStarterInventory(current, plan.items)
      persistInventorySnapshot(next, { immediate: true })
      return next
    })
    return plan.items.length
  }

  async function openFastLaneQuote() {
    if (!lead || !ensureLeadEditable()) return
    if (hasUnsavedChanges) {
      const saved = await saveLead({
        preserveInFlightEdits: true,
        submittedSignature: draftLeadSignatureRef.current,
      })
      if (!saved) return
    }
    setFastLaneOpen(true)
  }

  async function logActivity() {
    if (!lead || !activityNotes.trim()) return
    if (!ensureLeadCommunicationAccess()) return
    try {
      setLoggingActivity(true)
      const result = await saveSalesFollowUp({
        leadId: lead.id,
        quoteId: quote?.id,
        type: activityType,
        notes: activityNotes.trim(),
        followUpDate: followUpDate || undefined,
      })
      setActivityNotes('')
      mergeFollowUpLog(result.log)
      if (result.lead) {
        applyLeadSnapshot(result.lead)
      }
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setLoggingActivity(false)
    }
  }

  async function logIncident() {
    if (!lead || !incidentDesc.trim()) return
    if (!ensureLeadEditable()) return
    setIncidentBusy(true)
    try {
      const r = await fetch('/api/sales/leads/note', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          leadId: lead.id,
          text: `[INCIDENT — ${incidentType.replace('_', ' ').toUpperCase()}] ${incidentDesc.trim()}`,
          type: 'incident',
        }),
      })
      const result = await r.json() as { log?: FollowUpLog }
      if (result.log) mergeFollowUpLog(result.log)
      setIncidentOpen(false)
      setIncidentDesc('')
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setIncidentBusy(false)
    }
  }

  async function startConsultation() {
    if (!ensureLeadCommunicationAccess()) return
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const recorder = new MediaRecorder(stream)
      consultationChunksRef.current = []
      recorder.ondataavailable = event => {
        if (event.data.size > 0) {
          consultationChunksRef.current.push(event.data)
        }
      }
      recorder.start()
      consultationRecorderRef.current = recorder
      consultationStreamRef.current = stream
      setConsultationSeconds(0)
      setConsultationActive(true)
      setError(null)
    } catch (err) {
      setError((err as Error).message || 'Unable to access microphone for consultation recording.')
    }
  }

  async function stopConsultation() {
    if (!lead) return
    if (!ensureLeadCommunicationAccess()) return

    try {
      setConsultationSaving(true)
      const recorder = consultationRecorderRef.current
      const stream = consultationStreamRef.current
      let recordingUrl: string | undefined

      if (recorder && recorder.state !== 'inactive') {
        const audioBlob = await new Promise<Blob>(resolve => {
          recorder.onstop = () => {
            // Strip codec params (e.g. "audio/webm;codecs=opus" → "audio/webm") so data URL parses cleanly
            const mimeBase = (recorder.mimeType || 'audio/webm').split(';')[0]
            resolve(new Blob(consultationChunksRef.current, { type: mimeBase }))
          }
          recorder.stop()
        })
        if (stream) {
          stream.getTracks().forEach(track => track.stop())
        }
        if (audioBlob.size > 0) {
          recordingUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader()
            reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : '')
            reader.onerror = () => reject(new Error('Failed to encode consultation recording.'))
            reader.readAsDataURL(audioBlob)
          })
        }
      }

      const saved = await saveLeadConsultation(lead.id, {
        notes: consultationNotes.trim() || undefined,
        summary: consultationSummary.trim() || undefined,
        recordingUrl,
        durationSeconds: consultationSeconds,
      })

      applyLeadSnapshot(saved, { hydrateForm: true })
      setConsultationNotes('')
      setConsultationSummary('')
      setConsultationSeconds(0)
      setConsultationActive(false)
      consultationRecorderRef.current = null
      consultationStreamRef.current = null
      consultationChunksRef.current = []
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setConsultationSaving(false)
    }
  }

  async function removeLead() {
    if (!lead) return
    if (!canDeleteCurrentLead) {
      setError('Only a manager or the owner can delete a lead.')
      return
    }
    if (!await showConfirm(
      `Delete ${lead.name || 'lead'}?`,
      'Remove from the active queue. You can restore it later from the Deleted leads view.',
      { confirmLabel: 'Delete', destructive: true }
    )) return

    try {
      setDeleteBusy(true)
      await deleteSalesLead(lead.id)
      router.push('/sales/leads')
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setDeleteBusy(false)
    }
  }

  function formatSeconds(seconds: number) {
    const minutes = Math.floor(seconds / 60)
    const remainder = String(seconds % 60).padStart(2, '0')
    return `${minutes}:${remainder}`
  }

  function kindLabel(kind: string) {
    if (kind === 'sms') return 'SMS'
    if (kind === 'email') return 'Email'
    if (kind === 'view') return 'Quote Viewed'
    if (kind === 'accept') return 'Quote Accepted'
    if (kind === 'decline') return 'Quote Declined'
    if (kind === 'consultation') return 'Consultation'
    return kind.replace(/_/g, ' ')
  }

  async function generateInventoryFromPhotos(forceAnalyze = false) {
    if (!lead?.supabaseListing?.address) return
    if (!ensureLeadEditable()) return
    try {
      setAnalysisBusy(true)
      const result = await enrichSalesAddress(lead.supabaseListing.address, true, forceAnalyze)
      if (!result.scan) {
        throw new Error('No inventory draft was returned from MLS photo analysis.')
      }

      const nextInventory = filterRemovedInventoryItems(result.scan.inventory || [])
      const nextMetrics = deriveInventoryMetrics(nextInventory)
      setInventory(nextMetrics.inventory)

      const saved = await updateSalesLead(lead.id, {
        inventory: nextMetrics.inventory,
        totalItems: nextMetrics.totalItems,
        totalCubicFeet: nextMetrics.totalCubicFeet,
        totalWeightLbs: nextMetrics.totalWeightLbs,
        roomBreakdown: buildRoomBreakdown(nextMetrics.inventory),
        removedInventoryItemKeys: Array.from(removedInventoryKeysRef.current),
      })

      applyLeadSnapshot(saved, { hydrateForm: false })
      setError(null)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setAnalysisBusy(false)
    }
  }

  if (!params?.id) {
    return <div className="crm-shell"><h1 className="sr-only">Lead record</h1><div role="status" className="crm-panel p-16 text-center text-sm text-stone-500">Loading lead...</div></div>
  }

  if (!lead) {
    return <div className="crm-shell"><h1 className="sr-only">Lead record</h1><div role="alert" className="crm-panel p-16 text-center text-sm text-stone-500">{error ? 'The lead could not be loaded. Your saved record has not been changed.' : 'Loading lead…'}<button type="button" className="crm-button mx-auto mt-4 block" onClick={() => { setError(null); void refresh(params.id!) }}>Retry loading</button></div></div>
  }

  const displayLeadName =
    lead.leadKind === 'realtor_opportunity' && lead.primaryContactRole !== 'customer'
      ? getListingSideContactDisplayName(lead)
      : lead.name
  const operatingStage = deriveOperatingStage(lead, quote)
  const operatingStageMeta = OPERATING_STAGE_META[operatingStage]
  const operatingExceptions = deriveOperatingExceptions(lead, quote)
  const jobReadiness = deriveJobReadiness(lead, quote)
  const moveDateIsCurrent = !lead.moveDate || lead.moveDate.slice(0, 10) >= new Date().toISOString().slice(0, 10)
  const showJobReadiness = moveDateIsCurrent && ['booked', 'confirmed', 'prepared', 'dispatched', 'in_progress'].includes(operatingStage)

  return (
    <div className="crm-shell space-y-4">
      {lead.parentLeadId && <div className="rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm">
        <strong>{lead.additionalJobLabel || 'Additional work'} · {lead.additionalJobKind === 'supplement' ? 'Same move, additional scope' : 'Separate booking'}</strong>
        <p>This job has its own inventory, quote and payments. The original agreement and deposit are unchanged. {lead.additionalJobKind === 'supplement' && 'Coordinate the added stop with the original crew after customer acceptance.'}</p>
        <Link href={`/sales/leads/${lead.parentLeadId}`} className="font-semibold underline">Open original booking</Link>
      </div>}
      <section className="border border-[var(--app-line)] bg-white">
        <div className="grid gap-0 xl:grid-cols-[minmax(0,1fr)_320px]">
          <div className="p-5 md:px-7 md:py-6">
            <div className="flex flex-wrap items-start justify-between gap-5">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#8a6800]">Authoritative job file</div>
                <h1 className="mt-1.5 font-display text-3xl font-semibold tracking-tight text-[#071421]">{displayLeadName}</h1>
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-[var(--app-muted)]">
                  <span>{lead.moveDate ? formatDate(lead.moveDate) : 'Move date not confirmed'}</span>
                  <span>·</span>
                  <span>{lead.originCity || quote?.originCity || 'Origin TBD'} → {lead.destCity || quote?.destCity || 'Destination TBD'}</span>
                  <span>·</span>
                  <span>{getSalesBranchLabel(lead.branch) || 'Branch not assigned'}</span>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Link href={`/sales/tasks?relatedId=${encodeURIComponent(lead.id)}&relatedLabel=${encodeURIComponent(displayLeadName)}`} className="rounded-full border border-[#d9c36a] bg-[#fff9df] px-3 py-1 text-xs font-semibold text-[#725600] hover:bg-[#fff3bd]">View tasks</Link>
                <span className="rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-800">{operatingStageMeta.label}</span>
                <span className="rounded-full border border-[var(--app-line)] bg-[var(--app-bg)] px-3 py-1 text-xs font-semibold text-[#344054]">Owner: {leadOwnerName}</span>
                {quote && <span className="rounded-full border border-[var(--app-line)] bg-white px-3 py-1 text-xs font-semibold tabular-nums text-[#344054]">{formatMoney(quote.total)}</span>}
                <span className={`rounded-full border px-3 py-1 text-xs font-semibold ${lead.paymentStatus === 'paid_in_full' ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : lead.paymentStatus === 'deposit_received' || quote?.depositPaidAt ? 'border-blue-200 bg-blue-50 text-blue-800' : 'border-amber-200 bg-amber-50 text-amber-800'}`}>{lead.paymentStatus === 'paid_in_full' ? 'Paid in full' : lead.paymentStatus === 'deposit_received' || quote?.depositPaidAt ? 'Deposit received' : 'Payment pending'}</span>
              </div>
            </div>

            <div className="mt-5 grid gap-px border border-[var(--app-line)] bg-[var(--app-line)] sm:grid-cols-4">
              <div className="bg-white p-3"><div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--app-muted)]">Environment</div><div className="mt-1 text-sm font-semibold text-[#071421]">{operatingStageMeta.environment}</div></div>
              <div className="bg-white p-3"><div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--app-muted)]">Last meaningful contact</div><div className="mt-1 text-sm font-semibold text-[#071421]">{leadGuidance?.latestActivity.at ? formatRelativeTime(leadGuidance.latestActivity.at) : 'No activity recorded'}</div></div>
              <div className="bg-white p-3"><div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--app-muted)]">Source</div><div className="mt-1 text-sm font-semibold text-[#071421]">{lead.source || 'Not recorded'}</div></div>
              <div className="bg-white p-3"><div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--app-muted)]">Risk</div><div className={`mt-1 text-sm font-semibold ${operatingExceptions.some(item => item.severity === 'urgent') ? 'text-rose-700' : operatingExceptions.length ? 'text-amber-700' : 'text-emerald-700'}`}>{operatingExceptions.some(item => item.severity === 'urgent') ? 'Intervention required' : operatingExceptions.length ? `${operatingExceptions.length} exception${operatingExceptions.length === 1 ? '' : 's'}` : 'No clear exception'}</div></div>
            </div>
          </div>

          <aside className="border-t border-[var(--app-line)] bg-[#fbfaf6] p-5 xl:border-l xl:border-t-0">
            <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#8a6800]">What must happen next</div>
            <div className="mt-3 text-base font-semibold leading-6 text-[#071421]">{operatingExceptions[0]?.action || leadGuidance?.action.nextAction || 'Keep the operational record current'}</div>
            <p className="mt-2 text-sm leading-5 text-[var(--app-muted)]">{operatingExceptions[0]?.detail || leadGuidance?.salesLanguage || 'No blocking exception is visible from the current record.'}</p>
            {leadGuidance ? <div className="mt-5 space-y-2">
              <button type="button" onClick={() => void handleLeadCommandAction(leadGuidance.action.primaryCta.key)} className="crm-button-dark w-full">{leadGuidance.action.primaryCta.label}</button>
              {leadGuidance.ownerLabel === 'Unassigned' ? <button type="button" onClick={() => void handleLeadCommandAction('assign_to_me')} className="crm-button w-full border-amber-300 bg-amber-50 text-amber-900">Assign to me</button> : null}
              <button type="button" onClick={() => void handleLeadCommandAction('move_to_nurture')} className="crm-button w-full border-violet-200 text-violet-700">{lead.stage === 'nurture' ? 'Nurture settings & check-in' : 'Move to Nurture'}</button>
              <details className="pt-1">
                <summary className="min-h-11 cursor-pointer rounded-[4px] px-3 py-3 text-center text-sm font-medium text-[var(--app-muted)] hover:bg-white">More actions</summary>
                <div className="mt-2 grid gap-2">
                  {leadGuidance.action.secondaryCtas.slice(0, 2).map(cta => <button type="button" key={cta.key} onClick={() => void handleLeadCommandAction(cta.key)} className="crm-button w-full">{cta.label}</button>)}
                  <button type="button" onClick={() => void handleLeadCommandAction('mark_lost')} className="crm-button w-full border-rose-200 text-rose-700">Mark lost</button>
                  {canDeleteCurrentLead ? <button type="button" onClick={() => void removeLead()} disabled={deleteBusy} className="crm-button w-full border-rose-200 text-rose-700">{deleteBusy ? 'Deleting…' : 'Delete lead'}</button> : null}
                </div>
              </details>
            </div> : null}
            {showJobReadiness && <div className="mt-5 border-t border-[var(--app-line)] pt-4"><div className="flex items-center justify-between gap-3"><span className="text-xs font-semibold text-[#344054]">Job readiness</span><span className={`text-xs font-semibold ${jobReadiness.status === 'fully_ready' ? 'text-emerald-700' : jobReadiness.status === 'at_risk' ? 'text-rose-700' : 'text-amber-700'}`}>{jobReadiness.label}</span></div><div className="mt-2 h-1.5 overflow-hidden rounded-full bg-stone-200"><div className={`h-full ${jobReadiness.status === 'fully_ready' ? 'bg-emerald-600' : jobReadiness.status === 'at_risk' ? 'bg-rose-600' : 'bg-amber-500'}`} style={{ width: `${jobReadiness.percent}%` }} /></div><div className="mt-2 text-xs text-[var(--app-muted)]">{jobReadiness.completed} of {jobReadiness.total} requirements complete</div></div>}
          </aside>
        </div>
      </section>

      {lead.relationshipContactId ? (
        <section className="border border-[var(--app-line)] bg-[var(--app-panel-strong)] px-5 py-4">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <div className="crm-label">Existing Saturn Star relationship</div>
              <p className="mt-1 text-sm font-semibold text-[var(--app-ink)]">
                {lead.relationshipContactName || lead.name} is both a partnership contact and a moving customer.
              </p>
              <p className="mt-1 text-xs leading-5 text-[var(--app-muted)]">
                {lead.relationshipContactCompany ? `${lead.relationshipContactCompany} · ` : ''}
                This Sales record owns the move; the Partnership record keeps the professional relationship history. Messages remain one continuous conversation because both roles use the same phone number.
              </p>
            </div>
            <Link
              href={`/marketing/partners?tab=phone&contact=${encodeURIComponent(lead.relationshipContactId)}`}
              className="crm-button shrink-0 text-center"
            >
              Open partnership record
            </Link>
          </div>
        </section>
      ) : null}

      <PromiseTracker lead={lead} onUpdated={nextLead => applyLeadSnapshot(nextLead, { hydrateForm: false })} />

      <div id="section-opportunity-network" className="scroll-mt-16">
      <OpportunityNetworkWorkspace
        key={`${lead.id}:${lead.opportunityContext?.updatedAt || 'new'}`}
        lead={lead}
        disabled={!canEditCurrentLead}
        onUpdated={nextLead => applyLeadSnapshot(nextLead, { hydrateForm: false })}
      />
      </div>

      {/* ── Sticky jump nav ─────────────────────────────────────────── */}
      <div className="sticky top-0 z-30 hidden overflow-x-auto border-y border-[var(--app-line)] bg-[var(--app-panel-strong)] px-3 md:block">
        <div className="flex items-center gap-1 py-2">
          <button type="button" onClick={handleBackNavigation} className="mr-2 min-h-11 shrink-0 rounded-[4px] border border-[var(--app-line)] bg-white px-3 text-xs font-semibold text-[var(--app-ink)]">← Back</button>
          {[
            { label: 'Opportunity & network', id: 'section-opportunity-network' },
            { label: 'Details', id: 'section-details' },
            { label: 'Inventory', id: 'section-inventory' },
            { label: 'Quote', id: 'section-quote' },
            { label: 'Media', id: 'section-media' },
            { label: 'Timeline', id: 'section-timeline' },
          ].map(s => (
            <button
              key={s.id}
              onClick={() => document.getElementById(s.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
              className="shrink-0 rounded-full border border-transparent px-3 py-1 text-xs font-medium text-[var(--app-muted)] transition hover:border-[var(--app-line)] hover:bg-white hover:text-[var(--app-ink)]"
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      {inventoryMetrics.measurementsComplete === false ? (
        <div role="status" className="border-l-2 border-amber-500 bg-amber-50 px-5 py-3 text-sm text-amber-900">
          Inventory size and weight are incomplete. Current figures are known subtotals. Confirm the unresolved item details before choosing a truck or relying on the estimate.
        </div>
      ) : null}
      {textParsedInventoryReviewItems.length > 0 ? (
        <div className="border-l-2 border-[#C99700] bg-white px-5 py-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#8a6800]">Inventory parsed from customer text · review required</div>
              <p className="mt-1 text-sm text-[var(--app-muted)]">
                {textParsedInventoryReviewItems.length} automatically captured item{textParsedInventoryReviewItems.length === 1 ? '' : 's'} must be checked before the inventory is treated as confirmed.
              </p>
            </div>
            <button type="button" onClick={() => setQuoteModalOpen(true)} className="crm-button-dark">
              Review parsed inventory
            </button>
          </div>
        </div>
      ) : null}

      {error && <div className="rounded-[8px] border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-700">{typeof error === 'string' ? error : JSON.stringify(error)}</div>}
      {scanProgress && (
        <div className="rounded-[8px] border border-emerald-200 bg-emerald-50 px-5 py-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-sm font-medium text-emerald-800">📷 Scanning photos…</span>
            <span className="text-xs text-emerald-700">
              {scanProgress.totalBatches > 0 ? `Room ${scanProgress.batch} of ${scanProgress.totalBatches}` : 'Starting…'}
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-emerald-200">
            <div
              className="h-full rounded-full bg-emerald-500 transition-all duration-500"
              style={{ width: scanProgress.totalBatches > 0 ? `${Math.round((scanProgress.batch / scanProgress.totalBatches) * 100)}%` : '5%' }}
            />
          </div>
          <div className="mt-1.5 text-xs text-emerald-700">{scanProgress.status}</div>
        </div>
      )}
      {scanResult && !scanProgress && (
        <div className="rounded-[8px] border border-emerald-200 bg-emerald-50 px-5 py-3">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-emerald-800">✅ Scan complete — {scanResult.totalItems} items</span>
            <span className="text-xs font-semibold text-emerald-700">🚛 {scanResult.truckLabel} ({scanResult.cubicFeet} cu ft +10% buffer)</span>
          </div>
          {scanResult.flags.length > 0 && (
            <div className="mt-2 space-y-0.5">
              {scanResult.flags.map((f, i) => <div key={i} className="text-xs text-amber-700">{f}</div>)}
            </div>
          )}
        </div>
      )}
      {opportunityNotice ? (
        <div className="rounded-[8px] border border-sky-200 bg-sky-50 px-5 py-4 text-sm text-sky-800">
          {opportunityNotice}
        </div>
      ) : null}
      {leadReadOnlyReason ? (
        <div className="rounded-[8px] border border-amber-200 bg-amber-50 px-5 py-4 text-sm text-amber-800">
          {leadReadOnlyReason}
        </div>
      ) : null}

      {leadGuidance ? (
        <section className="hidden" aria-hidden="true">
          <div className={`${guidancePanelCollapsed ? '' : 'border-b border-[var(--app-line)]'} ${guidancePanelCollapsed ? 'px-4 py-2.5' : leadCommandBarCompact ? 'px-4 py-3' : 'px-5 py-4'}`}>
            {guidancePanelCollapsed ? (
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-sm font-semibold text-[var(--app-ink)] truncate">
                  <span className="truncate">{displayLeadName}</span>
                  <span className="rounded-full bg-[var(--app-bg)] px-2 py-0.5 text-[11px] uppercase tracking-[0.14em] text-[var(--app-muted)] shrink-0">{leadGuidance.stageLabel}</span>
                  <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold shrink-0 ${leadGuidance.heat.tone === 'risk' ? 'border-rose-200 bg-rose-50 text-rose-700' : leadGuidance.heat.tone === 'hot' ? 'border-orange-200 bg-orange-50 text-orange-700' : 'border-slate-200 bg-slate-50 text-slate-600'}`}>{leadGuidance.heat.label} · {leadGuidance.heat.score}</span>
                  {spamSignal.isSpam && <span className="rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold shrink-0 text-amber-700" title={spamSignal.reason}>Possible Spam</span>}
                  <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold shrink-0 ${autoSaveMeta.tone}`}>{autoSaveMeta.label}</span>
                </div>
                <button onClick={toggleGuidancePanel} className="shrink-0 rounded-[6px] border border-[var(--app-line)] bg-[var(--app-bg)] px-2.5 py-1 text-xs font-medium text-[var(--app-muted)] hover:border-[var(--app-ink)] hover:text-[var(--app-ink)]">▼ Expand</button>
              </div>
            ) : (
            <div className={`flex flex-col ${leadCommandBarCompact ? 'gap-2 xl:flex-row xl:items-center xl:justify-between' : 'gap-3 xl:flex-row xl:items-start xl:justify-between'}`}>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-[var(--app-ink)]">
                  <span className={`truncate ${leadCommandBarCompact ? 'text-sm' : 'text-base'}`}>{displayLeadName}</span>
                  <span className="rounded-full bg-[var(--app-bg)] px-2 py-0.5 text-[11px] uppercase tracking-[0.14em] text-[var(--app-muted)]">{leadGuidance.stageLabel}</span>
                  <span className="rounded-full bg-[var(--app-bg)] px-2 py-0.5 text-[11px] font-medium text-[var(--app-muted)]">{leadGuidance.branchLabel}</span>
                  <span className="rounded-full bg-[var(--app-bg)] px-2 py-0.5 text-[11px] font-medium text-[var(--app-muted)]">Owner: {leadGuidance.ownerLabel}</span>
                  <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                    leadGuidance.heat.tone === 'risk' ? 'border-rose-200 bg-rose-50 text-rose-700' :
                    leadGuidance.heat.tone === 'hot' ? 'border-orange-200 bg-orange-50 text-orange-700' :
                    leadGuidance.heat.tone === 'warm' ? 'border-amber-200 bg-amber-50 text-amber-700' :
                    leadGuidance.heat.tone === 'dormant' ? 'border-fuchsia-200 bg-fuchsia-50 text-fuchsia-700' :
                    'border-slate-200 bg-slate-50 text-slate-600'
                  }`}>
                    {leadGuidance.heat.label} · {leadGuidance.heat.score}
                  </span>
                  <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${autoSaveMeta.tone}`}>{autoSaveMeta.label}</span>
                  {leadGuidance.action.goldenMoment ? (
                    <span className="rounded-full border border-orange-200 bg-orange-100 px-2 py-0.5 text-[11px] font-semibold text-orange-800">QUOTE VIEWED NOW</span>
                  ) : null}
                  {leadCommandBarCompact && leadGuidance.ownerLabel === 'Unassigned' ? (
                    <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">No owner</span>
                  ) : null}
                </div>

                <div className={`flex flex-wrap gap-2 text-[var(--app-muted)] ${leadCommandBarCompact ? 'mt-1 text-xs' : 'mt-2 text-sm'}`}>
                  <span>{leadGuidance.quoteStatusLine}</span>
                  {lead.moveDate ? <span>Move date {formatDate(lead.moveDate)}</span> : null}
                  <span>Last activity {leadGuidance.latestActivity.at ? formatRelativeTime(leadGuidance.latestActivity.at) : '—'}</span>
                  {leadCommandBarCompact && leadGuidance.missingInfo.length > 0 ? (
                    <span className="text-amber-700">Missing: {leadGuidance.missingInfo.slice(0, 2).join(', ')}</span>
                  ) : null}
                </div>

                {!leadCommandBarCompact && leadGuidance.personaBadges.length > 0 ? (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {leadGuidance.personaBadges.map(badge => (
                      <span key={badge.label} className="rounded-full border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-medium text-sky-800">
                        {badge.label} · {badge.confidence}%
                      </span>
                    ))}
                  </div>
                ) : null}

                {!leadCommandBarCompact && leadGuidance.missingInfo.length > 0 ? (
                  <div className="mt-3 text-sm text-amber-700">
                    Missing: {leadGuidance.missingInfo.join(', ')}
                  </div>
                ) : null}

                <div className={`rounded-[10px] bg-[#071421]/5 ${leadCommandBarCompact ? 'mt-2 px-3 py-2' : 'mt-3 px-4 py-3'}`}>
                  <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#071421]/60">Next Action</div>
                  <div className={`mt-1 font-semibold text-[#071421] ${leadCommandBarCompact ? 'text-xs' : 'text-sm'}`}>{leadGuidance.action.nextAction}</div>
                  {!leadCommandBarCompact ? (
                    <div className="mt-1 text-sm text-[#071421]/70">{leadGuidance.salesLanguage}</div>
                  ) : null}
                </div>

                {!leadCommandBarCompact && leadGuidance.ownerLabel === 'Unassigned' ? (
                  <div className="mt-3 rounded-[8px] border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                    No owner assigned. This lead may be missed.
                  </div>
                ) : null}
              </div>

              <div className={`flex shrink-0 flex-wrap gap-2 xl:justify-end ${leadCommandBarCompact ? 'xl:max-w-[460px]' : 'xl:max-w-[360px]'}`}>
                <button
                  onClick={toggleGuidancePanel}
                  title={guidancePanelCollapsed ? 'Expand guidance panel' : 'Collapse guidance panel'}
                  className={`rounded-[8px] border border-[var(--app-line)] bg-[var(--app-bg)] font-medium text-[var(--app-muted)] hover:border-[var(--app-ink)] hover:text-[var(--app-ink)] ${leadCommandBarCompact ? 'px-2 py-1.5 text-xs' : 'px-3 py-2 text-sm'}`}
                >
                  {guidancePanelCollapsed ? '▼ Expand' : '▲ Collapse'}
                </button>
                <button
                  onClick={() => void handleLeadCommandAction(leadGuidance.action.primaryCta.key)}
                  className={`rounded-[8px] bg-[var(--app-ink)] font-semibold text-white hover:bg-[#071421] ${leadCommandBarCompact ? 'px-3 py-1.5 text-xs' : 'px-4 py-2 text-sm'}`}
                >
                  {leadGuidance.action.primaryCta.label}
                </button>
                {leadGuidance.action.secondaryCtas.slice(0, leadCommandBarCompact ? 2 : 3).map(cta => (
                  <button
                    key={cta.key}
                    onClick={() => void handleLeadCommandAction(cta.key)}
                    className={`rounded-[8px] border border-[var(--app-line)] bg-white font-semibold text-[var(--app-ink)] hover:border-[var(--app-ink)] ${leadCommandBarCompact ? 'px-3 py-1.5 text-xs' : 'px-4 py-2 text-sm'}`}
                  >
                    {cta.label}
                  </button>
                ))}
                {leadGuidance.ownerLabel === 'Unassigned' ? (
                  <button
                    onClick={() => void handleLeadCommandAction('assign_to_me')}
                    className={`rounded-[8px] border border-amber-300 bg-amber-50 font-semibold text-amber-800 hover:bg-amber-100 ${leadCommandBarCompact ? 'px-3 py-1.5 text-xs' : 'px-4 py-2 text-sm'}`}
                  >
                    Assign to me
                  </button>
                ) : null}
                <button
                  onClick={() => void handleLeadCommandAction('mark_lost')}
                  className={`rounded-[8px] border border-rose-200 bg-rose-50 font-semibold text-rose-700 hover:bg-rose-100 ${leadCommandBarCompact ? 'px-3 py-1.5 text-xs' : 'px-4 py-2 text-sm'}`}
                >
                  Mark Lost
                </button>
                <button
                  onClick={() => void handleLeadCommandAction('move_to_nurture')}
                  className={`rounded-[8px] border border-violet-200 bg-violet-50 font-semibold text-violet-700 hover:bg-violet-100 ${leadCommandBarCompact ? 'px-3 py-1.5 text-xs' : 'px-4 py-2 text-sm'}`}
                >
                  {lead.stage === 'nurture' ? 'Nurture settings & check-in' : 'Move to Nurture'}
                </button>
                {canDeleteCurrentLead ? (
                  <button
                    onClick={() => void removeLead()}
                    disabled={deleteBusy}
                    className={`rounded-[8px] border border-rose-200 bg-white font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-60 ${leadCommandBarCompact ? 'px-3 py-1.5 text-xs' : 'px-4 py-2 text-sm'}`}
                  >
                    {deleteBusy ? 'Deleting...' : 'Delete Lead'}
                  </button>
                ) : null}
              </div>
            </div>
            )}
          </div>
        </section>
      ) : null}

      {showNurture && lead && <NurtureDialog lead={lead} onClose={() => setShowNurture(false)} onSaved={saved => { applyLeadSnapshot(saved, { hydrateForm: true }); markLeadPersisted() }} />}
      <div className="overflow-hidden rounded-[8px] border border-[var(--app-line)] bg-[var(--app-panel)]">
        {/* Lead header bar */}
        <div className="flex flex-wrap items-center gap-3 border-b border-[var(--app-line)] bg-white px-5 py-3 md:hidden">
          <button
            type="button"
            onClick={handleBackNavigation}
            className="inline-flex items-center gap-1 rounded-[8px] border border-[var(--app-line)] bg-[var(--app-bg)] px-3 py-1.5 text-xs font-semibold text-[var(--app-ink)] transition hover:border-[var(--app-ink)]"
          >
            ← Back
          </button>
          <h1 className="font-display text-base font-semibold text-[var(--app-ink)]">{displayLeadName}</h1>
          <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-[0.14em] ${
            lead.stage === 'customer_success' ? 'bg-sky-100 text-sky-700' :
            lead.stage === 'completed' ? 'bg-indigo-100 text-indigo-700' :
            lead.stage === 'booked' ? 'bg-emerald-100 text-emerald-700' :
            lead.stage === 'lost' ? 'bg-rose-100 text-rose-600' :
            lead.stage === 'tentative' ? 'bg-orange-100 text-orange-700' :
            lead.stage === 'quoted' || lead.stage === 'pricing' ? 'bg-amber-100 text-amber-700' :
            lead.stage === 'estimate_scheduled' || lead.stage === 'estimate_completed' ? 'bg-violet-100 text-violet-700' :
            'bg-stone-100 text-stone-600'
          }`}>
            {SALES_LEAD_STAGES.find(s => s.id === lead.stage)?.label || lead.stage}
          </span>
          {lead.contextFlag ? (
            <span className="rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-[11px] font-semibold text-sky-700">
              {LEAD_CONTEXT_FLAGS.find(f => f.id === lead.contextFlag)?.label || lead.contextFlag}
            </span>
          ) : null}
          {lead.leadKind === 'realtor_opportunity' ? (
            <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-700">
              Listing Opportunity
            </span>
          ) : null}
          {lead.leadKind === 'partner_opportunity' ? (
            <span className="rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-[11px] font-semibold text-sky-700">
              Partner Sales Handoff
            </span>
          ) : null}
          {lead.branch ? (
            <span className="rounded-full border border-stone-200 bg-stone-50 px-2.5 py-0.5 text-[11px] font-semibold text-stone-700">
              {getSalesBranchLabel(lead.branch)}
            </span>
          ) : null}
          {lead.leadKind === 'realtor_opportunity' ? (
            <span className="rounded-full border border-[var(--app-line)] bg-[var(--app-bg)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--app-ink)]">
              Active contact: {lead.primaryContactRole === 'customer' ? 'Client' : getListingSideContactRoleLabel(lead.realtorContactKind)}
            </span>
          ) : null}
          <button
            type="button"
            onClick={toggleSimpleLeadView}
            className="ml-auto rounded-[8px] border border-[var(--app-line)] bg-[var(--app-bg)] px-3 py-1.5 text-xs font-semibold text-[var(--app-ink)] transition hover:border-[var(--app-ink)]"
          >
            {simpleLeadView ? 'Show Advanced' : 'Simple View'}
          </button>
          <span className="text-xs text-[var(--app-muted)]">
            Owner: {leadOwnerName}
          </span>
          {!canEditCurrentLead ? (
            <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-700">
              View only
            </span>
          ) : null}
          {lead.leadKind === 'partner_opportunity' && !lead.partnerHandoff ? (
            <div className="mt-3 w-full rounded-[12px] border border-sky-200 bg-sky-50 p-4 text-sm text-sky-950">
              <div className="font-semibold">This is a partner event, not a normal customer intake</div>
              <p className="mt-1">{lead.partnerLeadSummary || 'Call the referring partner first, review the source conversation, and collect the referred customer details before estimating.'}</p>
              <div className="mt-2 flex flex-wrap gap-2 text-xs font-medium"><span>Partner: {lead.partnerReferralName || lead.name}</span>{lead.partnerReferralCompany ? <span>Business: {lead.partnerReferralCompany}</span> : null}{lead.originCity ? <span>City: {lead.originCity}</span> : null}{lead.partnerLeadPriority ? <span>Priority: {lead.partnerLeadPriority}</span> : null}</div>
              {lead.inboundMessage ? <blockquote className="mt-3 border-l-2 border-sky-300 pl-3 text-xs italic">{lead.inboundMessage}</blockquote> : null}
            </div>
          ) : null}
          {lead.stage === 'estimate_scheduled' && lead.estimateDate ? (
            <span className="rounded-full bg-violet-50 px-2.5 py-0.5 text-[11px] font-semibold text-violet-700">
              {lead.consultationTriggerReason ? '🏠 Consultation' : 'Estimate'}: {formatDate(lead.estimateDate)}{lead.estimateTime ? ` @ ${lead.estimateTime}` : ''}
              {lead.consultationAssignedManagerName ? ` — ${lead.consultationAssignedManagerName}` : ''}
            </span>
          ) : null}
        </div>

        {lead.partnerReferralContactId && <PartnerHandoffPanel leadId={lead.id} />}
        {canEditCurrentLead && <CustomerFeedbackPanel key={lead.id} leadId={lead.id} onDraft={text => { setComposerChannel(lead.phone ? 'sms' : 'email'); setComposerSubject('Your feedback'); setComposerBody(text); setComposerOpen(true) }} />}

        {/* Pre-visit brief — shows when consultation is booked */}
        {lead.consultationPreVisitBrief && lead.stage === 'estimate_scheduled' && (
          <div className="mx-3 mb-3 rounded-[12px] border border-violet-200 bg-violet-50 md:mx-8">
            <div className="flex items-center justify-between px-4 py-3 border-b border-violet-200">
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-violet-700">🏠 In-Home Move Consultation</div>
                <div className="mt-0.5 text-xs text-violet-600">
                  {lead.estimateDate ? formatDate(lead.estimateDate) : 'Date TBD'}
                  {lead.estimateTime ? ` at ${lead.estimateTime}` : ''}
                  {lead.consultationAssignedManagerName ? ` · ${lead.consultationAssignedManagerName}` : ''}
                </div>
              </div>
              <button
                onClick={async () => {
                  if (!lead?.id) return
                  const msg = `🏠 LIVE ESTIMATE REQUEST\n${lead.name} | ${lead.phone || 'no phone'}\n${lead.consultationAssignedManagerName || 'Manager'} is onsite and ready for live quote handoff. Open CRM: ${window.location.href}`
                  await sendSalesMessage({ leadId: lead.id, channel: 'sms', body: msg, to: '+12267241730' }).catch(() => {})
                  setError(null) // clear any previous error, use toast pattern
                  void showConfirm('Alert sent ✅', 'Live estimate request sent to the office.', { confirmLabel: 'OK' })
                }}
                className="rounded-[8px] bg-[#C99700] px-3 py-1.5 text-xs font-bold text-[#071421] hover:bg-[#e09420] transition-colors"
                title="Alert central sales — manager is onsite and ready for live handoff"
              >
                📞 Request Live Estimate
              </button>
            </div>
            <div className="px-4 py-3">
              {lead.consultationTriggerReason && (
                <div className="mb-2 text-xs text-violet-700"><strong>Visit reason:</strong> {lead.consultationTriggerReason}</div>
              )}
              {lead.consultationCustomerConcern && (
                <div className="mb-2 text-xs text-violet-700"><strong>Customer concern:</strong> {lead.consultationCustomerConcern}</div>
              )}
              <details>
                <summary className="cursor-pointer text-xs font-semibold text-violet-700 hover:text-violet-900">View Pre-Visit Brief ▾</summary>
                <pre className="mt-2 whitespace-pre-wrap rounded-[8px] bg-white border border-violet-200 px-3 py-2 text-[11px] text-slate-700 font-mono">{lead.consultationPreVisitBrief}</pre>
              </details>
            </div>
          </div>
        )}

        <CRMRecordLayout id="section-details">
          <CRMRecordContext>
          <LeadBasicsPanel
            lead={lead}
            leadName={leadName}
            leadPhone={leadPhone}
            leadEmail={leadEmail}
            leadSource={leadSource}
            referralCustomerName={referralCustomerName}
            partnerReferral={partnerReferral}
            moveDate={moveDate}
            branch={branch}
            moveDateFlexible={moveDateFlexible}
            moveDateFlexibleReason={moveDateFlexibleReason}
            moveType={moveType}
            propertyBedrooms={propertyBedrooms}
            propertyType={propertyType}
            originStairFlights={originStairFlights}
            destStairFlights={destStairFlights}
            originElevatorAccess={originElevatorAccess}
            destElevatorAccess={destElevatorAccess}
            originAddress={originAddress}
            originCity={originCity}
            originAccess={originAccess}
            destAddress={destAddress}
            destCity={destCity}
            destAccess={destAccess}
            parkingNotes={parkingNotes}
            moveReason={moveReason}
            customerPriority={customerPriority}
            totalCubicFeet={inventoryMetrics.totalCubicFeet}
            disabled={!canEditCurrentLead}
            onLeadNameChange={setLeadName}
            onLeadPhoneChange={setLeadPhone}
            onLeadEmailChange={setLeadEmail}
            onLeadSourceChange={value => {
              setLeadSource(value)
              if (value !== 'customer_referral') setReferralCustomerName('')
              if (value !== 'partner_referral') setPartnerReferral(null)
            }}
            onReferralCustomerNameChange={setReferralCustomerName}
            onPartnerReferralChange={setPartnerReferral}
            onCustomerPriorityChange={setCustomerPriority}
            onMoveDateChange={setMoveDate}
            onMoveDateFlexibleChange={v => {
              setMoveDateFlexible(v)
              // Auto-set 3-day follow-up when Date TBD is toggled on
              if (v && !followUpDate) {
                const d = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000)
                setFollowUpDate(d.toISOString().slice(0, 10))
                if (!followUpStatus) setFollowUpStatus('pending')
              }
            }}
            onMoveDateFlexibleReasonChange={setMoveDateFlexibleReason}
            onMoveTypeChange={setMoveType}
            onBranchChange={setBranch}
            onPropertyBedroomsChange={setPropertyBedrooms}
            onPropertyTypeChange={setPropertyType}
            onOriginStairFlightsChange={value => {
              setOriginStairFlights(value)
              setJobFactors(prev => ({ ...prev, originFloors: Math.max(1, value + 1) }))
            }}
            onDestStairFlightsChange={value => {
              setDestStairFlights(value)
              setJobFactors(prev => ({ ...prev, destFloors: Math.max(1, value + 1) }))
            }}
            onOriginElevatorAccessChange={value => {
              setOriginElevatorAccess(value)
              setJobFactors(prev => ({ ...prev, originHasElevator: value }))
            }}
            onDestElevatorAccessChange={value => {
              setDestElevatorAccess(value)
              setJobFactors(prev => ({ ...prev, destHasElevator: value }))
            }}
            onOriginAddressChange={setOriginAddress}
            onOriginCityChange={setOriginCity}
            onOriginAccessChange={setOriginAccess}
            onDestAddressChange={setDestAddress}
            onDestCityChange={setDestCity}
            onDestAccessChange={setDestAccess}
            onParkingNotesChange={setParkingNotes}
            onApartmentDetected={(field, info) => {
              setJobFactors(prev => ({
                ...prev,
                ...(field === 'origin'
                  ? { originFloors: info.floor, originHasElevator: info.hasElevator }
                  : { destFloors: info.floor, destHasElevator: info.hasElevator }),
              }))
            }}
            onPropertyIntelligenceDetected={(field, info) => {
              setJobFactors(prev => ({
                ...prev,
                ...(field === 'origin'
                  ? {
                      originFloors: info.floor ?? prev.originFloors,
                      originHasElevator: info.hasElevator ?? prev.originHasElevator,
                      originElevatorReserved: info.elevatorReserved,
                      originParkingOk: info.parkingOk,
                    }
                  : {
                      destFloors: info.floor ?? prev.destFloors,
                      destHasElevator: info.hasElevator ?? prev.destHasElevator,
                      destElevatorReserved: info.elevatorReserved,
                      destParkingOk: info.parkingOk,
                    }),
              }))
            }}
            listingLookupBusy={listingLookupBusy}
            hasListing={!!lead.supabaseListing}
            onScanListing={() => {
              // Always re-fetch listing so supabaseListing.carouselphotos is fresh,
              // then stream the photo scan. Needed because stored carouselphotos may be stale.
              void lookupListingForLead()
            }}
            onOverrideListing={addr => void overrideListingAddress(addr)}
            onClearListing={() => void clearListing()}
          />
          </CRMRecordContext>

          {listingDecision && (
            <CRMRecordWidget>
              <div className="p-5">
                <ListingMatchPicker
                  status={listingDecision.status}
                  candidates={listingDecision.candidates}
                  requestedUnit={listingDecision.requestedUnit}
                  busy={listingLookupBusy}
                  onSelect={candidate => void chooseListingForLead(candidate)}
                  onResolveLink={url => void resolveListingLinkForLead(url)}
                />
              </div>
            </CRMRecordWidget>
          )}

          <CRMRecordWidget>
            {lead.leadKind === 'realtor_opportunity' ? (
              <div className="border-b border-[var(--app-line)] p-5">
                <div className="crm-label">Listing Opportunity</div>
                <div className="mt-3 rounded-[10px] border border-amber-200 bg-amber-50/70 p-4">
                  <div className="text-sm font-semibold text-amber-900">
                    {lead.opportunityAddress || lead.originAddress || 'Address pending'}
                  </div>
                  <div className="mt-1 text-xs leading-5 text-amber-800">
                    {lead.sourceLeadName ? `Generated from ${lead.sourceLeadName}.` : 'Auto-generated from another move.'}
                    {lead.sourceLeadMoveDate ? ` Source move date: ${formatDate(lead.sourceLeadMoveDate)}.` : ''}
                  </div>
                  {lead.sourceLeadId ? (
                    <Link
                      href={`/sales/leads/${lead.sourceLeadId}`}
                      className="mt-3 inline-flex text-xs font-semibold text-amber-900 underline decoration-amber-300 underline-offset-4"
                    >
                      Open source lead
                    </Link>
                  ) : null}
                  <div className="mt-3 space-y-2 text-xs text-amber-900">
                    <div>Branch: {lead.branch ? getSalesBranchLabel(lead.branch) : 'Auto-detect pending'}</div>
                    <div>Lookup: {getRealtorLookupStatusLabel(lead)}</div>
                    <div>Contact type: {getRealtorContactKindLabel(lead)}</div>
                    <div>Confidence: {lead.realtorLookupConfidence || 'Not scored yet'}</div>
                    <div>Brokerage: {lead.realtorBrokerage || lead.supabaseListing?.brokername || 'Not captured yet'}</div>
                    <div>Listing-side name: {lead.realtorName || 'Not captured yet'}</div>
                    <div>Listing-side email: {lead.realtorEmail || 'Not captured yet'}</div>
                    <div>Listing-side phone: {lead.realtorPhone || 'Not captured yet'}</div>
                  </div>
                  <div className="mt-3 space-y-3 rounded-xl bg-white p-3 text-xs text-amber-950">
                    <p>Research: {lead.realtorResearch?.status || 'Needs property verification'}. Review the listing evidence before contacting anyone.</p>
                    {lead.realtorResearch?.error && <p>{lead.realtorResearch.error}</p>}
                    {lead.realtorResearch?.relationship && <div>
                      <strong>Existing partner: {lead.realtorResearch.relationship.name}</strong>
                      <p>{lead.realtorResearch.relationship.nextAction}</p>
                      <Link className="underline" href={`/marketing/partners?contactId=${lead.realtorResearch.relationship.contactId}`}>Open partnership conversation</Link>
                      <details className="mt-2"><summary>Recent conversation, cards and meeting context</summary>
                        {lead.realtorResearch.relationship.history.map(t => <p key={t.id} className="mt-2 whitespace-pre-wrap">{t.at.slice(0,10)} · {t.direction}: {t.text}</p>)}
                      </details>
                    </div>}
                    {lead.realtorResearch?.candidates.map((candidate, index) => <div key={`${candidate.name}-${index}`} className="border-t pt-2">
                      <strong>{candidate.name}</strong> · {candidate.role.replaceAll('_',' ')}
                      <p>{[candidate.brokerage,candidate.phone,candidate.email].filter(Boolean).join(' · ')}</p>
                      <p>{candidate.evidence}</p>
                      {candidate.sources.map(source => <a key={source.url} href={source.url} target="_blank" rel="noreferrer" className="mr-3 underline">{source.title}</a>)}
                      {canEditCurrentLead && lead.realtorResearch?.status === 'review' && candidate.role === 'listing_agent' && <button disabled={saving} className="crm-button-secondary mt-2"
                        onClick={() => void (async () => {
                          setSaving(true)
                          try {
                            const res = await fetch(`/api/sales/leads/${lead.id}/realtor-lookup`, {method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'confirm',index,checkedAt:lead.realtorResearch?.checkedAt})})
                            const data = await res.json()
                            if (!res.ok) throw new Error(data.error || 'Could not confirm agent')
                            applyLeadSnapshot(data.lead,{hydrateForm:true})
                            setOpportunityNotice('Listing agent confirmed. Review the relationship before sending.')
                          } catch(err) { setError((err as Error).message) } finally { setSaving(false) }
                        })()}>Confirm agent and link partnership</button>}
                    </div>)}
                    {canEditCurrentLead && <button disabled={saving} className="crm-button-secondary" onClick={() => void (async () => {
                      setSaving(true)
                      try {
                        const res = await fetch(`/api/sales/leads/${lead.id}/realtor-lookup`,{method:'POST',credentials:'include'})
                        const data = await res.json()
                        if (!res.ok) throw new Error(data.error || 'Research failed')
                        applyLeadSnapshot(data.lead,{hydrateForm:true})
                        setOpportunityNotice('Research saved. No message was sent.')
                      } catch(err) { setError((err as Error).message) } finally { setSaving(false) }
                    })()}>Research listing agent / refresh relationship</button>}
                  </div>
                  {/* Outreach status */}
                  {lead.realtorOutreachStartedAt && (
                    <div className="mt-2 flex items-center gap-2 rounded-[6px] border border-emerald-200 bg-emerald-50 px-2.5 py-2">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 shrink-0" />
                      <div className="text-[11px] text-emerald-800">
                        <span className="font-semibold">Pitched</span>
                        {lead.realtorLastTouchAt
                          ? ` · last touch ${formatRelativeTime(lead.realtorLastTouchAt)}`
                          : ` · ${formatRelativeTime(lead.realtorOutreachStartedAt)}`}
                      </div>
                    </div>
                  )}
                  {canHandleCurrentLeadCommunication && lead.primaryContactRole === 'realtor' && lead.realtorPhone && (
                    <button
                      onClick={() => openRealtorPitchSms()}
                      className="mt-2 w-full rounded-[6px] border border-amber-400 bg-amber-200 px-3 py-1.5 text-[11px] font-semibold text-amber-900 hover:bg-amber-300 transition-colors"
                    >
                      {lead.realtorOutreachStartedAt ? '📱 Follow Up — Send SMS' : `📱 Pitch ${getListingSideContactRoleLabel(lead.realtorContactKind)} — Send SMS`}
                    </button>
                  )}
                </div>

                {lead.primaryContactRole === 'realtor' ? (
                  <div className="mt-4 space-y-3 rounded-[10px] border border-[var(--app-line)] bg-white p-4">
                    <div>
                      <div className="text-sm font-semibold text-[var(--app-ink)]">Client Handoff</div>
                      <div className="mt-1 text-xs leading-5 text-[var(--app-muted)]">
                        When the listing-side contact gives you the actual client, switch this lead to the client contact so quote, booking, receipt, and reminder messages go to the right person.
                      </div>
                    </div>
                    <input
                      value={handoffName}
                      onChange={event => setHandoffName(event.target.value)}
                      className="crm-input"
                      placeholder="Client name"
                    />
                    <input
                      value={handoffPhone}
                      onChange={event => setHandoffPhone(event.target.value)}
                      className="crm-input"
                      placeholder="Client phone"
                    />
                    <input
                      value={handoffEmail}
                      onChange={event => setHandoffEmail(event.target.value)}
                      className="crm-input"
                      placeholder="Client email"
                    />
                    <button
                      onClick={() => void handleClientHandoff()}
                      disabled={!canEditCurrentLead || handoffBusy || !handoffName.trim() || (!handoffPhone.trim() && !handoffEmail.trim())}
                      className="crm-button w-full justify-center disabled:opacity-60"
                    >
                      {handoffBusy ? 'Switching Contact...' : 'Switch Active Contact To Client'}
                    </button>
                  </div>
                ) : (
                  <div className="mt-4 rounded-[10px] border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs leading-5 text-emerald-800">
                    Client contact is now active on this lead. Realtor details stay here for reference and follow-up.
                  </div>
                )}
              </div>
            ) : (
              (lead.destinationOpportunityStatus || lead.destinationOpportunityLeadId) ? (
                <div className="border-b border-[var(--app-line)] p-5">
                  <div className="crm-label">Destination Opportunity</div>
                  <div className="mt-3 rounded-[10px] border border-sky-200 bg-sky-50/70 p-4">
                    <div className="text-sm font-semibold text-sky-900">
                      {getDestinationOpportunityStatusLabel(lead)}
                    </div>
                    <div className="mt-1 text-xs leading-5 text-sky-800">
                      Destination saved as {lead.destAddress || lead.destCity || 'pending destination'}.
                      {lead.destinationOpportunityLastCheckedAt ? ` Last checked ${formatDateTime(lead.destinationOpportunityLastCheckedAt)}.` : ''}
                    </div>
                    {lead.destinationOpportunityLeadId ? (
                      <Link
                        href={`/sales/leads/${lead.destinationOpportunityLeadId}`}
                        className="mt-3 inline-flex text-xs font-semibold text-sky-900 underline decoration-sky-300 underline-offset-4"
                      >
                        Open generated realtor lead
                      </Link>
                    ) : null}
                  </div>
                </div>
              ) : null
            )}

            {/* Confirm Job CTA — prominent when lead has a quote and isn't booked yet */}
            {quote && !isClosedLeadStage(lead.stage) && !(lead.leadKind === 'realtor_opportunity' && lead.primaryContactRole === 'realtor') ? (
              <div className="border-b border-[var(--app-line)] bg-[#f0faf5] p-5">
                <div className="crm-label text-[var(--app-accent)]">Ready to close?</div>
                <button
                  onClick={() => openConfirmJobModal()}
                  disabled={!canEditCurrentLead}
                  className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-[10px] bg-[var(--app-accent)] text-sm font-semibold text-white transition hover:bg-[#0a5b47]"
                >
                  Confirm Job + Send Booking
                </button>
              </div>
            ) : quote && lead.leadKind === 'realtor_opportunity' && lead.primaryContactRole === 'realtor' ? (
              <div className="border-b border-[var(--app-line)] bg-amber-50 p-5">
                <div className="crm-label text-amber-700">Waiting on client handoff</div>
                <div className="mt-2 text-sm leading-6 text-amber-900">
                  Quote work can continue, but booking stays locked until the realtor hands over the actual client contact.
                </div>
              </div>
            ) : isBookedLikeStage(lead.stage) ? (
              <div className="border-b border-[var(--app-line)] bg-[#f0faf5] p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
                    lead.stage === 'customer_success'
                      ? 'bg-sky-100 text-sky-700'
                      : lead.stage === 'completed'
                        ? 'bg-indigo-100 text-indigo-700'
                        : 'bg-emerald-100 text-emerald-700'
                  }`}>
                    <span className={`h-1.5 w-1.5 rounded-full ${
                      lead.stage === 'customer_success'
                        ? 'bg-sky-500'
                        : lead.stage === 'completed'
                          ? 'bg-indigo-500'
                          : 'bg-emerald-500'
                    }`} />
                    {lead.stage === 'customer_success' ? 'Customer Success' : lead.stage === 'completed' ? 'Move Completed' : 'Job Confirmed'}
                  </span>
                </div>
                {/* On-site change flag */}
                <button
                  onClick={() => setOnsiteChangeOpen(o => !o)}
                  className="w-full rounded-[8px] bg-rose-600 px-3 py-2 text-xs font-semibold text-white hover:bg-rose-700 transition-colors"
                >
                  Report Scope Change
                </button>
                {onsiteChangeOpen && (
                  <div className="rounded-[10px] border border-rose-200 bg-rose-50 p-4 space-y-3">
                    <div className="crm-label text-rose-800">Change Order</div>
                    {quote?.billingModel === 'binding' && (
                      <div className="rounded-[6px] border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] leading-5 text-amber-900">
                        The accepted flat rate stays in force. Record the additional scope and proposed flat-rate adjustment; do not perform extra work until the customer approves it.
                      </div>
                    )}
                    <select
                      value={onsiteChangeType}
                      onChange={e => setOnsiteChangeType(e.target.value as typeof onsiteChangeType)}
                      className="crm-input w-full text-xs"
                    >
                      <option value="onsite_addition">More items / inventory than quoted</option>
                      <option value="scope_change">Scope changed (extra floor, no elevator, etc.)</option>
                      <option value="customer_request">Customer added a service</option>
                      <option value="correction">Correction to original estimate</option>
                    </select>
                    <input
                      value={onsiteReason}
                      onChange={e => setOnsiteReason(e.target.value)}
                      className="crm-input w-full text-xs"
                      placeholder="What changed? (e.g. 3 extra boxes, additional bedroom discovered)"
                    />
                    <input
                      value={onsiteNote}
                      onChange={e => setOnsiteNote(e.target.value)}
                      className="crm-input w-full text-xs"
                      placeholder="Extra detail for the office (optional)"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-rose-700">Internal Time Impact</label>
                        <input type="number" min="0" step="0.5" value={onsiteDeltaHours} onChange={e => setOnsiteDeltaHours(e.target.value)} className="crm-input w-full text-xs" placeholder="e.g. 1.5" />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-rose-700">Flat-Rate Adjustment ($)</label>
                        <input type="number" min="0" value={onsiteExtraCost} onChange={e => setOnsiteExtraCost(e.target.value)} className="crm-input w-full text-xs" placeholder="e.g. 250" />
                      </div>
                    </div>
                    <label className="flex items-center gap-2 text-xs text-rose-800 cursor-pointer">
                      <input type="checkbox" checked={onsiteNotifyCustomer} onChange={e => setOnsiteNotifyCustomer(e.target.checked)} className="rounded" />
                      Send customer a change-order notice by SMS
                    </label>
                    <button
                      onClick={() => void submitOnsiteChange()}
                      disabled={onsiteBusy || !onsiteReason.trim()}
                      className="w-full rounded-[6px] bg-rose-700 px-3 py-2 text-xs font-semibold text-white hover:bg-rose-800 disabled:opacity-50"
                    >
                      {onsiteDone ? '✓ Change Order Recorded' : onsiteBusy ? 'Recording…' : 'Create Pending Change Order'}
                    </button>
                  </div>
                )}

                {/* Change log */}
                {quote?.changeLog && quote.changeLog.length > 0 && (
                  <div className="rounded-[10px] border border-amber-200 bg-amber-50 p-3 space-y-2">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-amber-700">Quote Revisions ({quote.changeLog.length})</div>
                    {quote.changeLog.map(entry => (
                      <div key={entry.id} className="text-[11px] text-amber-900 border-t border-amber-200 pt-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold">{entry.reason}</span>
                          <span className="text-amber-600 shrink-0">{new Date(entry.changedAt).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span>
                        </div>
                        {entry.note && <div className="text-amber-700 mt-0.5">{entry.note}</div>}
                        <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-amber-600 text-[11px]">
                          {entry.previousTotal !== undefined && entry.newTotal !== undefined && (
                            <span>{formatMoney(entry.previousTotal)} → {formatMoney(entry.newTotal)}</span>
                          )}
                          {entry.deltaHours && <span>+{entry.deltaHours}h</span>}
                          {entry.approvalStatus === 'pending' && <span>Awaiting customer approval</span>}
                          {entry.approvalStatus === 'approved' && <span>Approved ✓</span>}
                          {entry.approvalStatus === 'declined' && <span>Declined</span>}
                          {entry.customerNotified && <span>Customer notified ✓</span>}
                          {entry.changedBy && <span>By {entry.changedBy}</span>}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Crew Dispatch Brief */}
                <button
                  onClick={() => void generateDispatchBrief()}
                  disabled={dispatchBriefBusy}
                  className="w-full rounded-[8px] bg-[#071421] px-3 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-60"
                >
                  {dispatchBriefBusy ? '⏳ Generating…' : '📋 Generate Crew Briefing'}
                </button>
                {/* Post-job review request */}
                {(lead.email || lead.phone) && (
                  <button
                    onClick={() => void openReviewRequestPreview()}
                    disabled={!canEditCurrentLead || reviewSentBusy || reviewPreviewBusy}
                    className="w-full rounded-[8px] bg-[#C99700] px-3 py-2 text-xs font-semibold text-[#071421] hover:opacity-90 disabled:opacity-60"
                  >
                    {reviewSentBusy || reviewPreviewBusy ? 'Preparing...' : (reviewSent || lead.reviewSentAt) ? '⭐ Preview / Send Again' : '⭐ Preview Review Request'}
                  </button>
                )}
                <button
                  onClick={() => setOutcomeOpen(o => !o)}
                  disabled={!canEditCurrentLead}
                  className="w-full rounded-[8px] border border-[var(--app-line)] bg-white px-3 py-2 text-xs font-medium text-[var(--app-ink)] hover:border-[var(--app-ink)]"
                >
                  {outcomeSaved ? '✓ Outcome Logged' : '📋 Log Job Outcome'}
                </button>
                {outcomeOpen && (
                  <div className="space-y-3 rounded-[10px] border border-[var(--app-line)] bg-[var(--app-bg)] p-4">
                    <div className="crm-label">Post-Job Outcome</div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-[var(--app-muted)]">Actual Hours</label>
                        <input type="number" min="0" step="0.5" value={outcomeActualHours} onChange={e => setOutcomeActualHours(e.target.value)} className="crm-input w-full text-xs" placeholder="e.g. 4.5" />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-[var(--app-muted)]">Actual Crew</label>
                        <input type="number" min="1" max="10" value={outcomeActualCrew} onChange={e => setOutcomeActualCrew(e.target.value)} className="crm-input w-full text-xs" placeholder="e.g. 3" />
                      </div>
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-[var(--app-muted)]">Customer Rating</label>
                      <div className="flex gap-1">
                        {[1, 2, 3, 4, 5].map(star => (
                          <button key={star} type="button" disabled={!canEditCurrentLead} onClick={() => setOutcomeRating(star)} className={`text-xl transition ${outcomeRating >= star ? 'text-amber-400' : 'text-stone-300'}`}>★</button>
                        ))}
                      </div>
                    </div>
                    <div className="space-y-2">
                      <label className="flex items-center gap-2 text-xs text-[var(--app-ink)]">
                        <input type="checkbox" checked={outcomeDamage} onChange={e => setOutcomeDamage(e.target.checked)} className="rounded" />
                        Damage / Incident reported
                      </label>
                      <label className="flex items-center gap-2 text-xs text-[var(--app-ink)]">
                        <input type="checkbox" checked={outcomeReview} onChange={e => setOutcomeReview(e.target.checked)} className="rounded" />
                        Google/Yelp review left
                      </label>
                      <label className="flex items-center gap-2 text-xs text-[var(--app-ink)]">
                        <input type="checkbox" checked={outcomeReferral} onChange={e => setOutcomeReferral(e.target.checked)} className="rounded" />
                        Referral generated
                      </label>
                    </div>
                    <textarea value={outcomeNotes} onChange={e => setOutcomeNotes(e.target.value)} disabled={!canEditCurrentLead} className="crm-input w-full resize-none text-xs" rows={2} placeholder="Any notes about the job..." />
                    <button onClick={() => void saveOutcome()} disabled={!canEditCurrentLead || outcomeBusy} className="w-full rounded-[8px] bg-[#071421] px-3 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-60">
                      {outcomeBusy ? 'Saving...' : 'Save Outcome'}
                    </button>
                  </div>
                )}

                {quote && (
                  <PaymentReceiptCenter
                    lead={lead}
                    quote={quote}
                    canEdit={canHandleCurrentLeadPayments}
                    onUpdated={(nextLead, nextQuote) => {
                      setLead(nextLead)
                      setQuote(nextQuote)
                      setReceiptEmail(nextLead.email || '')
                    }}
                  />
                )}

                {/* DEPOSIT STATUS */}
                {lead.paymentStatus === 'paid_in_full' ? (
                  <div className="rounded-[8px] bg-emerald-600 px-3 py-2.5 text-center text-xs font-bold text-white">
                    ✓ Paid in Full
                  </div>
                ) : lead.paymentStatus === 'deposit_received' ? (
                  <div className="space-y-2">
                    <div className="rounded-[8px] border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700">
                      ✓ Deposit Received — {lead.depositMethod || 'On file'}
                    </div>
                    {/(debit|prepaid)/i.test(lead.depositMethod || '') && (
                      <div className="rounded-[8px] border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
                        ⚠ Internal payment review — booking accepted; verify the final-balance collection plan before move day.
                      </div>
                    )}
                    {quote && (
                      <div className="space-y-2">
                        <div className="rounded-[8px] border border-emerald-200 bg-white p-3 text-xs">
                          <div className="mb-2 font-semibold text-[var(--app-ink)]">Deposit receipt</div>
                          <input
                            type="email"
                            value={receiptEmail}
                            onChange={event => setReceiptEmail(event.target.value)}
                            disabled={!canEditCurrentLead || receiptBusy}
                            className="crm-input w-full text-xs"
                            placeholder="customer@email.com"
                          />
                          <label className="mt-2 flex items-center gap-2 rounded-[8px] border border-slate-200 bg-slate-50 px-2 py-2 text-[11px] font-semibold text-[var(--app-ink)]">
                            <input
                              type="checkbox"
                              checked={receiptSendSms}
                              onChange={event => setReceiptSendSms(event.target.checked)}
                              disabled={!canEditCurrentLead || receiptBusy || !lead.phone}
                              className="h-3.5 w-3.5 accent-emerald-600"
                            />
                            <span>
                              Text receipt too{lead.phone ? ` to ${lead.phone}` : ' after a phone is added'}
                            </span>
                          </label>
                          <button
                            type="button"
                            onClick={() => void resendDepositReceipt()}
                            disabled={!canEditCurrentLead || receiptBusy || !receiptEmail.trim()}
                            className="mt-2 w-full rounded-[8px] bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
                          >
                            {receiptBusy ? 'Sending...' : 'Resend Deposit Receipt'}
                          </button>
                          {receiptNotice ? (
                            <div className="mt-2 rounded-[6px] bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-700">
                              {receiptNotice}
                            </div>
                          ) : null}
                        </div>
                        <div className={`rounded-[8px] border px-3 py-2 text-xs ${
                          hasStoredPaymentCard
                            ? 'border-slate-200 bg-slate-50 text-[var(--app-ink)]'
                            : 'border-amber-200 bg-amber-50 text-amber-800'
                        }`}>
                          <div className="font-semibold">
                            {hasStoredPaymentCard ? `Balance card on file — ${storedPaymentCardLabel}` : 'No saved card on file for automatic balance charging'}
                          </div>
                          <div className="mt-1 text-[11px] opacity-80">
                            {hasStoredPaymentCard
                              ? 'Use the balance action below to charge without opening Stripe Dashboard.'
                              : 'If this deposit was cash, e-transfer, or cheque, take a card by phone now if you want to charge the balance later.'}
                          </div>
                        </div>
                        {!hasStoredPaymentCard ? (
                          <button
                            onClick={() => setCollectCardOpen(true)}
                            disabled={!canHandleCurrentLeadPayments}
                            className="w-full rounded-[8px] bg-[#C99700] px-3 py-2 text-xs font-bold text-[#071421] hover:opacity-90 disabled:opacity-60"
                          >
                            💳 Take Card By Phone
                          </button>
                        ) : null}
                        <PaymentRecoveryPanel quoteId={quote.id} onReconciled={(nextLead, nextQuote) => { setLead(nextLead); setQuote(nextQuote) }} />
                        {/* Balance override input */}
                        <div className="rounded-[8px] border border-[var(--app-line)] bg-[var(--app-bg)] p-3 space-y-2">
                          <div className="text-xs font-semibold text-[var(--app-ink)]">Adjust &amp; charge balance</div>

                          {/* Charged-so-far summary */}
                          {(() => {
                            const { depositPaid, balancePaid, totalPaid } = (() => {
                              const dep = Math.max(Number(quote.depositPaidAmount || 0), Number(lead.depositAmount || 0))
                              const bal = Math.max(Number(quote.balancePaidAmount || 0), 0)
                              return { depositPaid: dep, balancePaid: bal, totalPaid: dep + bal }
                            })()
                            if (totalPaid <= 0) return null
                            return (
                              <div className="rounded-[6px] bg-slate-50 border border-slate-200 px-3 py-2 text-[11px] space-y-0.5">
                                <div className="flex justify-between text-[var(--app-muted)]">
                                  <span>Deposit charged</span>
                                  <span className="font-semibold text-[var(--app-ink)]">{formatMoney(depositPaid)}</span>
                                </div>
                                {balancePaid > 0 && (
                                  <div className="flex justify-between text-[var(--app-muted)]">
                                    <span>Balance charged</span>
                                    <span className="font-semibold text-[var(--app-ink)]">{formatMoney(balancePaid)}</span>
                                  </div>
                                )}
                                <div className="flex justify-between border-t border-slate-200 pt-0.5 mt-0.5">
                                  <span className="font-semibold text-[var(--app-ink)]">Total collected</span>
                                  <span className="font-bold text-emerald-700">{formatMoney(totalPaid)}</span>
                                </div>
                                <div className="flex justify-between">
                                  <span className="text-[var(--app-muted)]">Still owing</span>
                                  <span className="font-bold text-[var(--app-ink)]">{formatMoney(Math.max(0, quote.total - totalPaid))}</span>
                                </div>
                              </div>
                            )
                          })()}

                          {/* Success flash */}
                          {chargeBalanceFlash && (
                            <div className="rounded-[6px] bg-emerald-50 border border-emerald-300 px-3 py-2 text-xs font-semibold text-emerald-800">
                              ✓ Charged {formatMoney(chargeBalanceFlash.amount)}.{' '}
                              {chargeBalanceFlash.remaining > 0
                                ? `Remaining balance: ${formatMoney(chargeBalanceFlash.remaining)}`
                                : 'Paid in full!'}
                            </div>
                          )}

                          <div className="flex items-center gap-2">
                            <span className="text-xs text-[var(--app-muted)]">$</span>
                            <input
                              type="number"
                              min={0}
                              step={10}
                              value={balanceOverrideAmount}
                              onChange={e => setBalanceOverrideAmount(e.target.value)}
                              placeholder={String(quote.balance)}
                              className="crm-input flex-1 text-sm font-semibold"
                            />
                          </div>
                          <input
                            value={balanceOverrideNote}
                            onChange={e => setBalanceOverrideNote(e.target.value)}
                            className="crm-input w-full text-xs"
                            placeholder="Reason (e.g. 8 hrs actual vs 9 hrs quoted)"
                          />
                          <div className="flex gap-2">
                            <button
                              onClick={() => void chargeBalance(Number(balanceOverrideAmount) || quote.balance)}
                              disabled={!canHandleCurrentLeadPayments || chargeBalanceBusy || !hasStoredPaymentCard || !!chargeBalanceFlash}
                              className="flex-1 rounded-[8px] bg-[var(--app-accent)] px-3 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-60"
                            >
                              {chargeBalanceBusy ? 'Charging...' : `Charge Card — ${formatMoney(Number(balanceOverrideAmount) || quote.balance)}`}
                            </button>
                            <button
                              onClick={() => void sendBalanceInvoice()}
                              disabled={!canHandleCurrentLeadPayments || sendInvoiceBusy || !lead.email}
                              className="flex-1 rounded-[8px] border border-[var(--app-line)] bg-white px-3 py-2 text-xs font-semibold text-[var(--app-ink)] hover:border-[var(--app-ink)] disabled:opacity-60"
                            >
                              {sendInvoiceBusy ? '...' : 'Send Invoice'}
                            </button>
                          </div>
                          <div className="text-[11px] text-[var(--app-muted)]">
                            Quoted balance: {formatMoney(quote.balance)} — adjust if actual hours differ
                          </div>
                        </div>
                        {quote.depositPaidMethod !== 'stripe' && !quote.depositStripePaymentIntentId && !quote.depositStripeSessionId ? (
                          <button
                            onClick={() => void clearManualDepositMark()}
                            disabled={!canEditCurrentLead || logDepositBusy}
                            className="w-full rounded-[8px] border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-60"
                          >
                            {logDepositBusy ? 'Clearing...' : 'Clear Deposit Mark'}
                          </button>
                        ) : null}
                      </div>
                    )}
                  </div>
                ) : (
                  /* No deposit yet — collection required */
                  <div className="rounded-[8px] border border-[#071421]/20 bg-[#071421]/5 p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-widest text-[#071421]">Deposit Required</span>
                      {quote && <span className="text-xs font-semibold text-[#071421]">{formatMoney(quote.deposit)}</span>}
                    </div>
                    <p className="text-[11px] text-[var(--app-muted)]">{quote ? 'Needed to confirm this job.' : 'Required before this job moves to operations.'}</p>
                    {quote && (
                      <>
                        {hasStoredPaymentCard ? (
                          <div className="rounded-[8px] border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                            <div className="font-semibold">Saved card on file — {storedPaymentCardLabel}</div>
                            <div className="mt-1 text-[11px] text-emerald-700">You can charge the deposit now without sending the customer back to the payment link.</div>
                          </div>
                        ) : null}
                        <button
                          onClick={() => setCollectCardOpen(true)}
                          disabled={!canHandleCurrentLeadPayments}
                          className="w-full rounded-[8px] bg-[#C99700] px-3 py-2 text-xs font-bold text-[#071421] hover:opacity-90 disabled:opacity-60"
                        >
                          💳 Take Card By Phone
                        </button>
                        {hasStoredPaymentCard ? (
                          <button
                            onClick={() => void chargeSavedDeposit()}
                            disabled={!canHandleCurrentLeadPayments || chargeDepositBusy}
                            className="w-full rounded-[8px] border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-60"
                          >
                            {chargeDepositBusy ? 'Charging deposit...' : `Charge Saved Deposit — ${formatMoney(quote.deposit)}`}
                          </button>
                        ) : null}
                        <button
                          onClick={() => void sendDepositLink()}
                          disabled={!canHandleCurrentLeadPayments || depositLinkBusy}
                          className="w-full rounded-[8px] bg-[#071421] px-3 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-60"
                        >
                          {depositLinkBusy ? 'Sending...' : '🔗 Send Payment Link'}
                        </button>
                      </>
                    )}
                    <button
                      onClick={() => { setLogDepositOpen(open => !open); setLogDepositAmount('') }}
                      disabled={!canEditCurrentLead}
                      className="w-full rounded-[8px] border border-[#071421]/20 bg-white px-3 py-2 text-xs font-medium text-[#071421] hover:bg-[#071421]/5"
                    >
                      Log Cash / E-Transfer / Cheque
                    </button>
                    {logDepositOpen && (
                      <div className="space-y-2 pt-1">
                        <input
                          type="number"
                          min="0.01"
                          step="0.01"
                          className="crm-input w-full text-xs"
                          placeholder="Actual amount received"
                          value={logDepositAmount}
                          onChange={e => setLogDepositAmount(e.target.value)}
                        />
                        <select
                          value={logDepositMethod}
                          onChange={e => setLogDepositMethod(e.target.value as 'cash' | 'etransfer' | 'cheque')}
                          className="crm-input w-full text-xs"
                        >
                          <option value="cash">Cash</option>
                          <option value="etransfer">Interac E-Transfer</option>
                          <option value="cheque">Cheque</option>
                        </select>
                        <input
                          className="crm-input w-full text-xs"
                          placeholder="Note (optional — ref number, who collected...)"
                          value={logDepositNote}
                          onChange={e => setLogDepositNote(e.target.value)}
                        />
                        <button
                          onClick={() => void logManualDeposit()}
                          disabled={!canEditCurrentLead || logDepositBusy || !Number.isFinite(Number(logDepositAmount)) || Number(logDepositAmount) <= 0}
                          className="w-full rounded-[8px] bg-[#071421] px-3 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-60"
                        >
                          {logDepositBusy ? 'Saving...' : Number(logDepositAmount) > 0 ? `Record ${formatMoney(Number(logDepositAmount))} Received` : 'Enter Actual Amount Received'}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : null}

            <div className="space-y-2 border-b border-[var(--app-line)] p-4">
              <div className="grid grid-cols-3 gap-2">
                {lead.phone ? <button onClick={openDialer} disabled={!canHandleCurrentLeadCommunication} className="crm-button-dark justify-center px-2 disabled:opacity-60">Call</button> : <div />}
                {lead.phone ? <button onClick={() => openComposer('sms')} disabled={!canHandleCurrentLeadCommunication} className="crm-button justify-center px-2 disabled:opacity-60">SMS</button> : <div />}
                {lead.email ? <button onClick={() => openComposer('email')} disabled={!canHandleCurrentLeadCommunication} className="crm-button justify-center px-2 disabled:opacity-60">Email</button> : <div />}
              </div>
              {!quote ? (
                <button onClick={() => void openQuoteBuilder()} disabled={!canEditCurrentLead || creatingQuote} className="crm-button w-full justify-center border-[rgba(34,72,56,0.2)] bg-[rgba(34,72,56,0.08)] text-[var(--app-accent)] disabled:opacity-60">
                  {creatingQuote ? 'Building...' : 'Build Estimate'}
                </button>
              ) : null}
              <details open className="group rounded-xl border border-[var(--app-line)] bg-white">
                <summary className="cursor-pointer list-none px-4 py-3 text-sm font-semibold text-[var(--app-ink)]">
                  <span className="flex items-center justify-between">More sales actions <span className="text-[var(--app-muted)] group-open:rotate-180">⌄</span></span>
                </summary>
                <div className="space-y-2 border-t border-[var(--app-line)] p-3">
                  {!isClosedLeadStage(lead.stage) && (
                    <details className="rounded-[8px] border border-[var(--app-line)] bg-[var(--app-bg)]">
                      <summary className="cursor-pointer list-none px-3 py-2 text-xs font-semibold text-[var(--app-ink)]">
                        <span className="flex items-center justify-between">
                          {lead.tentativeReservationStatus === 'active' ? 'Tentative reservation active' : 'Create tentative reservation'}
                          <span>⌄</span>
                        </span>
                      </summary>
                      <div className="space-y-2 border-t border-[var(--app-line)] p-3">
                        <label className="block">
                          <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-[var(--app-muted)]">Decision / check-in date</span>
                          <input type="date" min={new Date().toISOString().slice(0, 10)} value={tentativeDecisionDate} onChange={event => setTentativeDecisionDate(event.target.value)} className="crm-input bg-white text-xs" />
                        </label>
                        <label className="block">
                          <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-[var(--app-muted)]">Why tentative?</span>
                          <select value={tentativeReason} onChange={event => setTentativeReason(event.target.value as typeof tentativeReason)} className="crm-input bg-white text-xs">
                            {Object.entries(TENTATIVE_REASON_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                          </select>
                        </label>
                        <textarea value={tentativeNotes} onChange={event => setTentativeNotes(event.target.value)} rows={2} className="crm-input resize-none bg-white text-xs" placeholder="What needs to be true before they can confirm?" />
                        <label className="flex items-start gap-2 text-[11px] leading-4 text-[var(--app-muted)]">
                          <input type="checkbox" checked={tentativeSendSms} onChange={event => setTentativeSendSms(event.target.checked)} disabled={!lead.phone} className="mt-0.5" />
                          Send a clear courtesy-hold SMS. It explains that this is not a confirmed booking or deposit.
                        </label>
                        <button onClick={() => void createTentativeReservation()} disabled={tentativeSaving || !tentativeDecisionDate || !canEditCurrentLead} className="crm-button w-full justify-center disabled:opacity-60">
                          {tentativeSaving ? 'Saving...' : lead.tentativeReservationStatus === 'active' ? 'Update tentative reservation' : 'Hold tentatively + schedule follow-up'}
                        </button>
                      </div>
                    </details>
                  )}
                  <button
                    onClick={() => void startConsultation()}
                    disabled={!canHandleCurrentLeadCommunication || consultationActive || consultationSaving}
                    className="crm-button w-full justify-center"
                  >
                    {consultationActive ? `Recording • ${formatSeconds(consultationSeconds)}` : consultationSaving ? 'Saving Consultation...' : 'Record Consultation'}
                  </button>
                  {lead.phone ? (
                    <details className="rounded-[8px] border border-[var(--app-line)] bg-[var(--app-bg)]">
                      <summary className="cursor-pointer list-none px-3 py-2 text-[11px] font-semibold text-[var(--app-muted)]">
                        Safety &amp; abuse controls
                      </summary>
                      <div className="border-t border-[var(--app-line)] p-3">
                        <p className="mb-2 text-[11px] leading-4 text-[var(--app-muted)]">
                          Only use this for abusive, fraudulent, or unwanted callers.
                        </p>
                      <button
                        type="button"
                        onClick={() => void blockCurrentLeadNumber()}
                        disabled={blockLeadBusy || !canEditCurrentLead}
                        className="text-xs font-semibold text-[var(--app-ink)] underline decoration-[var(--app-line)] underline-offset-4 disabled:opacity-50"
                      >
                        {blockLeadBusy ? 'Blocking number…' : 'Block this number'}
                      </button>
                      {blockLeadNotice ? <p className="mt-2 text-[11px] text-[var(--app-muted)]">{blockLeadNotice}</p> : null}
                      </div>
                    </details>
                  ) : null}
                  <VideoSurveyPanel
                    leadId={lead.id}
                    leadName={lead.name}
                    phone={lead.phone}
                    email={lead.email}
                    canEdit={canEditCurrentLead}
                  />
                  <button
                    onClick={() => void openFastLaneQuote()}
                    disabled={saving || !canEditCurrentLead || (!lead.phone && !lead.email)}
                    className="crm-button w-full justify-center disabled:opacity-60"
                    title="Send a quick quote by SMS or email — no inventory scan needed"
                  >
                    {saving ? 'Saving lead…' : 'Fast Lane Quote'}
                  </button>
                  {!isClosedLeadStage(lead.stage) && canEditCurrentLead && (
                    <button onClick={() => setShowConsultationModal(true)} className="crm-button w-full justify-center">
                      Book In-Home Consultation
                    </button>
                  )}
                  {quote ? (
                    <button onClick={() => void openQuoteBuilder()} disabled={!canEditCurrentLead} className="crm-button w-full justify-center disabled:opacity-60">
                      Edit Estimate
                    </button>
                  ) : null}
              {quote && <AdditionalJobsPanel lead={lead} canEdit={canEditCurrentLead} />}
                </div>
              </details>
              {/* Linked jobs panel */}
              {additionalQuotes.length > 0 && (
                <div className="rounded-[8px] border border-[var(--app-line)] bg-[var(--app-bg)] p-3 space-y-1.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--app-muted)]">All Linked Jobs</div>
                  {quote && (
                    <Link href={`/sales/quotes/${quote.id}`} className="flex items-center justify-between rounded-[6px] bg-white px-3 py-2 text-xs hover:bg-[var(--app-panel)]">
                      <span className="min-w-0 font-medium text-[var(--app-ink)]">
                        <span className="block truncate">{getQuoteOptionLabel(quote)}</span>
                        <span className="block text-[11px] text-[var(--app-muted)]">{quote.number}</span>
                      </span>
                      <span className="text-[var(--app-muted)] capitalize">{quote.moveType || 'residential'} · {quote.status}</span>
                    </Link>
                  )}
                  {additionalQuotes.map(aq => (
                    <div key={aq.id} className="flex items-center gap-2 rounded-[6px] bg-white px-3 py-2 text-xs">
                      <Link href={`/sales/quotes/${aq.id}`} className="min-w-0 flex-1 hover:underline">
                        <span className="block truncate font-medium text-[var(--app-ink)]">{getQuoteOptionLabel(aq)}</span>
                        <span className="block text-[11px] text-[var(--app-muted)] capitalize">{aq.number} · {aq.moveType || 'residential'} · {aq.status}</span>
                      </Link>
                      {aq.status === 'draft' && !aq.acceptedAt && !aq.depositPaidAt ? (
                        <button
                          type="button"
                          onClick={() => void removeLinkedQuote(aq)}
                          disabled={!canEditCurrentLead || creatingQuote}
                          className="rounded-[6px] bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-700 disabled:opacity-50"
                          title="Remove this unused draft linked job"
                        >
                          Remove
                        </button>
                      ) : (
                        <span className="rounded-[6px] bg-slate-100 px-2 py-1 text-[11px] font-semibold text-slate-500">Locked</span>
                      )}
                    </div>
                  ))}
                </div>
              )}
              <div id="section-quote" className="scroll-mt-16">
              <OperatingPlanPanel lead={lead} quote={quote} onSaved={next => {
                inventoryPersistRevisionRef.current += 1
                if (inventoryPersistTimerRef.current) clearTimeout(inventoryPersistTimerRef.current)
                setLead(next)
                setInventory(next.inventory || [])
                setJobFactors(next.jobFactors || {})
                setOriginAccess(next.originAccess || '')
                setDestAccess(next.destAccess || '')
                setParkingNotes(next.parkingNotes || '')
                setQuoteMoveTime(next.moveTime || quote?.moveTime || '')
              }} />
              </div>
              <div id="section-inventory" className="scroll-mt-16">
              <InventoryVerificationPanel
                lead={lead}
                canEditCurrentLead={canEditCurrentLead}
                surveyBusy={surveyBusy}
                surveyUrl={surveyUrl}
                onRequestVerification={() => void requestPhotoSurvey()}
                onScanCustomerMedia={() => void handleScanSurveyMedia()}
                onGenerateLinkOnly={() => void generateSurveyLinkOnly()}
                onRemoveMedia={handleRemoveMedia}
              />
              </div>
              <details id="section-media" className="group scroll-mt-16 rounded-[8px] border border-[var(--app-line)] bg-[var(--app-bg)]">
                <summary className="cursor-pointer list-none p-3">
                  <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--app-muted)]">Rep Media Upload</div>
                    <div className="mt-1 text-xs text-[var(--app-muted)]">
                      Upload customer photos, videos, or receipts directly into this lead so inventory proof and job expenses stay with the same timeline.
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-[var(--app-muted)]">
                      {(lead.mediaAssets || []).length} file{(lead.mediaAssets || []).length === 1 ? '' : 's'}
                    </div>
                    <div className="rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-[var(--app-muted)]">
                      {(lead.mediaAssets || []).filter(asset => asset.category === 'receipt' || asset.source === 'receipt_upload').length} receipt{(lead.mediaAssets || []).filter(asset => asset.category === 'receipt' || asset.source === 'receipt_upload').length === 1 ? '' : 's'}
                    </div>
                    <span className="text-[var(--app-muted)] transition group-open:rotate-180">⌄</span>
                  </div>
                </div>
                </summary>
                <div className="grid gap-2 border-t border-[var(--app-line)] p-3">
                  <select
                    value={mediaUploadPurpose}
                    onChange={event => setMediaUploadPurpose(event.target.value === 'receipt' ? 'receipt' : 'customer_media')}
                    disabled={!canEditCurrentLead}
                    className="crm-input"
                  >
                    <option value="customer_media">Customer photos / videos</option>
                    <option value="receipt">Receipt / invoice upload</option>
                  </select>
                  {mediaUploadPurpose === 'customer_media' ? (
                    <select
                      value={mediaUploadRoom}
                      onChange={event => setMediaUploadRoom(event.target.value)}
                      disabled={!canEditCurrentLead}
                      className="crm-input"
                    >
                      {DEFAULT_ROOM_OPTIONS.map(option => (
                        <option key={option} value={option}>{option}</option>
                      ))}
                    </select>
                  ) : null}
                  <input
                    ref={mediaUploadInputRef}
                    type="file"
                    accept={mediaUploadPurpose === 'receipt' ? 'image/*,application/pdf' : 'image/*,video/*'}
                    multiple
                    className="hidden"
                    onChange={event => setMediaUploadFiles(Array.from(event.target.files || []))}
                  />
                  <button
                    type="button"
                    disabled={!canEditCurrentLead}
                    onClick={() => mediaUploadInputRef.current?.click()}
                    className="crm-button justify-center disabled:opacity-60"
                  >
                    {mediaUploadFiles.length > 0
                      ? `Selected ${mediaUploadFiles.length} file${mediaUploadFiles.length === 1 ? '' : 's'}`
                      : mediaUploadPurpose === 'receipt'
                        ? 'Choose Receipts Or PDFs'
                        : 'Choose Photos Or Videos'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleRepMediaUpload()}
                    disabled={!canEditCurrentLead || mediaUploadBusy || mediaUploadFiles.length === 0}
                    className="crm-button w-full justify-center disabled:opacity-60"
                  >
                    {mediaUploadBusy
                      ? mediaUploadPurpose === 'receipt' ? 'Uploading receipts…' : 'Scanning upload…'
                      : mediaUploadPurpose === 'receipt' ? 'Upload Receipt Files' : 'Upload And Scan Inventory'}
                  </button>
                  {mediaUploadPurpose === 'receipt' ? (
                    <div className="rounded-[6px] border border-[var(--app-line)] bg-white px-3 py-2 text-[11px] text-[var(--app-muted)]">
                      Store fuel receipts, truck invoices, dump tickets, or any move expense directly on the lead so ops and finance can trace the job without leaving the CRM.
                    </div>
                  ) : null}
                  {mediaUploadNotice ? (
                    <div className="rounded-[6px] border border-[var(--app-line)] bg-white px-3 py-2 text-[11px] text-[var(--app-muted)]">
                      {mediaUploadNotice}
                    </div>
                  ) : null}
                </div>
              </details>
            </div>

            <div className="border-b border-[var(--app-line)] p-5">
              <div className="flex items-center justify-between">
                <div className="crm-label">Next Up</div>
                <span className="text-xs text-[var(--app-muted)]">{simpleLeadView ? 'Core workflow' : 'AI + follow-up'}</span>
              </div>
              <div className="mt-4 space-y-3 text-sm">
                {aiNudge ? (
                  <div className={`rounded-[8px] border px-3 py-3 ${aiNudge.urgency === 'high' ? 'border-amber-200 bg-amber-50' : aiNudge.urgency === 'medium' ? 'border-sky-200 bg-sky-50' : 'border-[var(--app-line)] bg-[var(--app-bg)]'}`}>
                    <div className={`flex items-start gap-2 text-sm font-medium ${aiNudge.urgency === 'high' ? 'text-amber-800' : aiNudge.urgency === 'medium' ? 'text-sky-800' : 'text-[var(--app-ink)]'}`}>
                      <span>{aiNudge.icon}</span>
                      <span>{aiNudge.text}</span>
                    </div>
                    <div className={`mt-1.5 text-xs ${aiNudge.urgency === 'high' ? 'text-amber-700' : aiNudge.urgency === 'medium' ? 'text-sky-700' : 'text-[var(--app-muted)]'}`}>
                      {aiNudge.action}
                    </div>
                    {(aiNudge.urgency === 'high' || aiNudge.urgency === 'medium') && (lead.phone || lead.email) ? (
                      <div className="mt-3 flex gap-2">
                        {lead.phone ? <button onClick={() => openComposer('sms')} disabled={!canHandleCurrentLeadCommunication} className="rounded-[6px] bg-white px-3 py-1.5 text-xs font-medium text-[var(--app-ink)] shadow-sm ring-1 ring-inset ring-[var(--app-line)] hover:bg-[var(--app-bg)] disabled:opacity-60">Send SMS</button> : null}
                        {lead.email ? <button onClick={() => { setActiveTab('emails'); setComposerChannel('email') }} disabled={!canHandleCurrentLeadCommunication} className="rounded-[6px] bg-white px-3 py-1.5 text-xs font-medium text-[var(--app-ink)] shadow-sm ring-1 ring-inset ring-[var(--app-line)] hover:bg-[var(--app-bg)] disabled:opacity-60">Email</button> : null}
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <div className="rounded-[8px] border border-[var(--app-line)] bg-[var(--app-bg)] px-3 py-3">
                    <div className="text-sm font-medium text-[var(--app-ink)]">
                      {coreWorkflowNote || (quote ? 'Follow up on the open estimate.' : 'No active task yet')}
                    </div>
                    <div className="mt-2 text-xs leading-5 text-[var(--app-muted)]">
                      {lead.followUpDate ? `Follow up on ${formatDate(lead.followUpDate)}.` : 'Set a follow-up date below.'}
                    </div>
                  </div>
                )}

                {!simpleLeadView ? (
                <div className="rounded-[8px] border border-[var(--app-line)] bg-white px-3 py-3">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--app-muted)]">Auto-Nudges</div>
                      <div className="mt-1 text-xs text-[var(--app-muted)]">
                        Business-hours only. Never more than one per lead per day. Suppressed after a recent rep touch or customer reply.
                      </div>
                    </div>
                    <div className="rounded-full bg-[var(--app-bg)] px-2.5 py-1 text-[11px] font-semibold text-[var(--app-muted)]">
                      {automationLoading ? 'Refreshing…' : `${automationJobs.length} scheduled`}
                    </div>
                  </div>

                  <div className="mt-3 grid gap-2">
                    {[
                      {
                        key: 'nudgeIfQuoteNotOpened' as const,
                        label: 'Nudge if quote not opened',
                        detail: 'After 3 business hours if the estimate has not been opened.',
                      },
                      {
                        key: 'nudgeIfSurveyNotCompleted' as const,
                        label: 'Nudge if survey not completed',
                        detail: 'Reminds the customer to finish the photo survey.',
                      },
                      {
                        key: 'nudgeIfQuoteViewedNoResponse' as const,
                        label: 'Nudge if quote viewed but no response',
                        detail: 'After 30 minutes if the quote was reviewed but no deposit or reply came in.',
                      },
                      {
                        key: 'nudgeBeforeQuoteExpires' as const,
                        label: 'Nudge before quote expires',
                        detail: 'Sends 48 hours before the estimate validity window runs out.',
                      },
                    ].map(item => {
                      const enabled = automationSettings[item.key]
                      const disabled = !canControlLeadAutomation || automationSavingKey === item.key

                      return (
                        <div key={item.key} className="flex items-center justify-between gap-3 rounded-[8px] border border-[var(--app-line)] bg-[var(--app-bg)] px-3 py-2.5">
                          <div>
                            <div className="text-sm font-medium text-[var(--app-ink)]">{item.label}</div>
                            <div className="mt-1 text-[11px] leading-5 text-[var(--app-muted)]">{item.detail}</div>
                          </div>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={enabled}
                            disabled={disabled}
                            onClick={() => void updateLeadAutomationSettings({ [item.key]: !enabled } as Partial<LeadAutomationSettings>, item.key)}
                            className={`min-w-[64px] rounded-full px-3 py-1.5 text-[11px] font-semibold transition ${
                              enabled
                                ? 'bg-[var(--app-ink)] text-white'
                                : 'border border-[var(--app-line)] bg-white text-[var(--app-muted)]'
                            } disabled:opacity-50`}
                          >
                            {automationSavingKey === item.key ? 'Saving…' : enabled ? 'On' : 'Off'}
                          </button>
                        </div>
                      )
                    })}
                  </div>

                  {!canControlLeadAutomation ? (
                    <div className="mt-3 rounded-[8px] border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
                      Assign this lead to yourself or ask a manager to take ownership before changing auto-nudge rules.
                    </div>
                  ) : null}

                  <div className="mt-3">
                    <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--app-muted)]">Scheduled Nudges</div>
                    <div className="space-y-2">
                      {automationJobs.length > 0 ? (
                        automationJobs.map(job => (
                          <div key={job.id} className="flex items-center justify-between gap-3 rounded-[8px] border border-[var(--app-line)] bg-white px-3 py-2.5">
                            <div>
                              <div className="text-sm font-medium text-[var(--app-ink)]">{automationJobLabel(job)}</div>
                              <div className="mt-1 text-[11px] leading-5 text-[var(--app-muted)]">
                                Due {formatDateTime(job.dueAt)}{job.channel ? ` · ${job.channel.toUpperCase()}` : ''}
                              </div>
                            </div>
                            <button
                              type="button"
                              disabled={!canControlLeadAutomation || automationSavingKey === job.id}
                              onClick={() => void cancelLeadAutomationJob(job.id)}
                              className="rounded-[6px] border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                            >
                              {automationSavingKey === job.id ? 'Cancelling…' : 'Cancel'}
                            </button>
                          </div>
                        ))
                      ) : (
                        <div className="rounded-[8px] border border-dashed border-[var(--app-line)] bg-[var(--app-bg)] px-3 py-3 text-[11px] text-[var(--app-muted)]">
                          {automationLoading ? 'Loading scheduled nudges…' : 'No nudges are scheduled on this lead right now.'}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
                ) : null}

                {/* Follow-up date quick setter */}
                <div className="rounded-[8px] border border-[var(--app-line)] bg-white px-3 py-3">
                  <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--app-muted)]">
                    Follow-up {followUpDate ? `— ${formatDate(followUpDate)}` : '— not set'}
                  </div>
                  <div className="flex flex-wrap gap-1.5 mb-2">
                    {[
                      { label: 'Tomorrow', days: 1 },
                      { label: '+3 days', days: 3 },
                      { label: 'Next week', days: 7 },
                    ].map(({ label, days }) => (
                      <button
                        key={label}
                        disabled={!canHandleCurrentLeadCommunication}
                        onClick={() => {
                          const d = new Date(); d.setDate(d.getDate() + days)
                          setFollowUpDate(d.toISOString().slice(0, 10))
                          if (!followUpStatus) setFollowUpStatus('pending')
                        }}
                        className="rounded-[6px] border border-[var(--app-line)] bg-[var(--app-bg)] px-2.5 py-1 text-[11px] font-medium text-[var(--app-ink)] hover:border-[var(--app-accent)] hover:text-[var(--app-accent)] disabled:opacity-50"
                      >
                        {label}
                      </button>
                    ))}
                    {followUpDate && (
                      <button
                        disabled={!canHandleCurrentLeadCommunication}
                        onClick={() => {
                          setFollowUpDate('')
                          if (followUpStatus === 'pending') setFollowUpStatus('')
                        }}
                        className="rounded-[6px] border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-medium text-rose-600 hover:bg-rose-100 disabled:opacity-50"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  <input
                    type="date"
                    value={followUpDate}
                    disabled={!canHandleCurrentLeadCommunication}
                    onChange={e => {
                      setFollowUpDate(e.target.value)
                      if (e.target.value && !followUpStatus) setFollowUpStatus('pending')
                    }}
                    className="crm-input text-xs w-full"
                  />
                </div>
                {simpleLeadView ? (
                  <div className="rounded-[8px] border border-slate-200 bg-slate-50 px-3 py-3 text-[11px] leading-5 text-slate-600">
                    Advanced automation, assignment, and incident controls are hidden in simple view. Use <span className="font-semibold text-slate-800">Show Advanced</span> only when you need them.
                  </div>
                ) : null}
              </div>
            </div>

            {!simpleLeadView ? (
            <div className="border-b border-[var(--app-line)] p-5">
              <div className="crm-label">Estimate Engagement</div>
              <div className="relative mt-5 pl-4 before:absolute before:bottom-0 before:left-[7px] before:top-1 before:w-px before:border-l before:border-dashed before:border-[rgba(228,226,220,1)]">
                {quoteEngagement.map((item, index) => (
                  <div key={item.label} className={`relative pl-4 text-sm ${index < quoteEngagement.length - 1 ? 'mb-5' : ''}`}>
                    <div className={`absolute left-[-3px] top-1 h-2 w-2 rounded-full ring-4 ring-white ${item.complete ? 'bg-[var(--app-accent)]' : 'bg-[rgba(228,226,220,1)]'}`} />
                    <div className="font-medium text-[var(--app-ink)]">{item.label}</div>
                    <div className="mt-1 text-[var(--app-muted)]">{item.value}</div>
                  </div>
                ))}
              </div>
            </div>
            ) : null}

            <div className="space-y-4 p-5">
              <fieldset disabled={!canEditCurrentLead} className="space-y-4">
                <label className="block">
                  <span className="crm-label">Stage</span>
                  <select
                    value={stage}
                    onChange={event => {
                      const nextStage = event.target.value as CRMLead['stage']
                      setStage(nextStage)
                      if (!lead || nextStage === (lead.stage || 'new')) return
                      void saveLead({ pendingStageName: nextStage })
                    }}
                    disabled={!canEditCurrentLead || saving}
                    className="crm-input mt-2"
                  >
                    {SALES_LEAD_STAGES.map(item => (
                      <option key={item.id} value={item.id}>{item.label}</option>
                    ))}
                  </select>
                </label>

                {!simpleLeadView ? (
                  <label className="block">
                    <span className="crm-label">Lead Context</span>
                    <select value={contextFlag} onChange={event => setContextFlag(event.target.value)} className="crm-input mt-2">
                      <option value="">— No flag —</option>
                      {LEAD_CONTEXT_FLAGS.map(item => (
                        <option key={item.id} value={item.id}>{item.label}</option>
                      ))}
                    </select>
                  </label>
                ) : null}

                {(stage === 'estimate_scheduled' || stage === 'estimate_completed') && (
                  <div>
                    <span className="crm-label">Estimate Appointment</span>
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      <input type="date" value={estimateDate} onChange={e => setEstimateDate(e.target.value)} className="crm-input" placeholder="Date" />
                      <input type="time" value={estimateTime} onChange={e => setEstimateTime(e.target.value)} className="crm-input" placeholder="Time" />
                    </div>
                  </div>
                )}

                <label className="block">
                  <span className="crm-label">Follow-Up Date</span>
                  <input
                    type="date"
                    value={followUpDate}
                    onChange={event => {
                      setFollowUpDate(event.target.value)
                      if (event.target.value && !followUpStatus) setFollowUpStatus('pending')
                    }}
                    className="crm-input mt-2"
                  />
                </label>

                <label className="block">
                  <span className="crm-label">Follow-Up Status</span>
                  <select
                    value={followUpStatus}
                    onChange={event => setFollowUpStatus((event.target.value || '') as CRMLead['followUpStatus'] | '')}
                    className="crm-input mt-2"
                  >
                    <option value="">Auto</option>
                    {FOLLOW_UP_STATUSES.map(option => (
                      <option key={option.id} value={option.id}>{option.label}</option>
                    ))}
                  </select>
                </label>

                {!simpleLeadView ? (
                  <label className="block">
                    <span className="crm-label">Assigned Rep</span>
                    <select
                      value={assignedRepSelectValue}
                      disabled={!canReassignCurrentLead}
                      onChange={event => {
                        const nextUserId = event.target.value
                        const selected = assignmentOptions.find(user => user.id === nextUserId)
                        setAssignedRepUserId(nextUserId.startsWith('legacy:') ? '' : nextUserId)
                        setAssignedRep(selected?.name || '')
                      }}
                      className="crm-input mt-2"
                    >
                      <option value="">— Unassigned —</option>
                      {assignmentOptions.map(user => (
                        <option key={user.id} value={user.id}>{user.name}</option>
                      ))}
                    </select>
                  </label>
                ) : null}

                {/* Deposit section — visible when booked */}
                {isBookedLikeStage(lead.stage) && (
                  <div className="rounded-[10px] border border-[var(--app-line)] bg-[var(--app-bg)] px-3 py-3">
                    <span className="crm-label">Payment Status</span>
                    <div className="mt-2 text-sm font-semibold text-[var(--app-ink)]">
                      {lead.paymentStatus === 'paid_in_full'
                        ? 'Paid in full'
                        : lead.paymentStatus === 'deposit_received'
                          ? 'Deposit received'
                          : 'Deposit still required'}
                    </div>
                    <div className="mt-1 text-xs text-[var(--app-muted)]">
                      {lead.depositAmount
                        ? `${formatMoney(lead.depositAmount)}${lead.depositMethod ? ` via ${lead.depositMethod}` : ''}`
                        : 'Use the payment actions above to collect or log deposit activity.'}
                    </div>
                  </div>
                )}
              </fieldset>

              <div className={`rounded-[10px] border px-3 py-3 ${autoSaveMeta.tone}`}>
                <div className="text-[11px] font-semibold uppercase tracking-[0.12em]">Lead Sync</div>
                <div className="mt-1 text-sm font-semibold">{autoSaveMeta.label}</div>
                <div className="mt-1 text-[11px] leading-5">{autoSaveMeta.detail}</div>
                {autoSaveState === 'error' ? (
                  <button
                    onClick={() => void saveLead()}
                    disabled={!canEditCurrentLead || saving}
                    className="crm-button mt-3 w-full justify-center border-rose-300 bg-white text-rose-700 hover:bg-rose-50 disabled:opacity-60"
                  >
                    {saving ? 'Saving...' : 'Retry Save'}
                  </button>
                ) : null}
              </div>
              {!simpleLeadView && canDeleteCurrentLead ? (
                <button onClick={() => void removeLead()} disabled={deleteBusy} className="crm-button w-full justify-center border-rose-200 text-rose-700 hover:bg-rose-50 disabled:opacity-60">
                  {deleteBusy ? 'Deleting...' : 'Delete Lead'}
                </button>
              ) : null}
              {!simpleLeadView ? (
                <button
                  onClick={() => setIncidentOpen(true)}
                  disabled={!canEditCurrentLead}
                  className="crm-button w-full justify-center border-red-200 text-red-600 bg-white hover:bg-red-50"
                >
                  ⚠ Log Incident
                </button>
              ) : null}
            </div>
          </CRMRecordWidget>

          <CRMRecordMain id="section-timeline">
            <CustomerCommunicationStatus lead={lead} canEdit={canHandleCurrentLeadCommunication} onSaved={saved => applyLeadSnapshot(saved, { hydrateForm: false })} />
            <LeadAttentionEvidence leadId={lead.id} role={currentUser?.role} />
            <VerificationPanel lead={lead} readOnly={!canEditCurrentLead} onSaved={saved => applyLeadSnapshot(saved, { hydrateForm: false })} />
            <LeadCommunicationsPanel
              lead={lead}
              activeTab={activeTab}
              canHandleCommunication={canHandleCurrentLeadCommunication}
              timeline={(
                <LeadTimeline
                  lead={lead}
                  quote={quote}
                  timeline={timeline}
                  readOnly={!canHandleCurrentLeadCommunication}
                  inventoryCubicFeet={inventoryMetrics.totalCubicFeet}
                  activityType={activityType}
                  activityNotes={activityNotes}
                  loggingActivity={loggingActivity}
                  consultationActive={consultationActive}
                  consultationSaving={consultationSaving}
                  consultationNotes={consultationNotes}
                  consultationSummary={consultationSummary}
                  consultationSeconds={consultationSeconds}
                  onActivityTypeChange={setActivityType}
                  onActivityNotesChange={setActivityNotes}
                  onLogActivity={() => void logActivity()}
                  onOpenQuoteBuilder={() => void openQuoteBuilder()}
                  onStartConsultation={() => void startConsultation()}
                  onConsultationNotesChange={setConsultationNotes}
                  onConsultationSummaryChange={setConsultationSummary}
                  onStopConsultation={() => void stopConsultation()}
                  onLeadUpdate={setLead}
                  onNoteAdded={mergeFollowUpLog}
                />
              )}
              emailThread={{
                messages: emailMessages,
                loading: emailsLoading,
              }}
              smsThread={{
                messages: smsMessages,
                loading: smsLoading,
                sending: smsSending,
                sendError: smsSendError,
                input: smsInput,
                channel: smsChannel,
                preferredBranchLabel: leadPreferredBranchLabel,
                areaRef: smsAreaRef,
                hasNewMessage: hasNewSms,
              }}
              composer={{
                open: composerOpen,
                channel: composerChannel,
                subject: composerSubject,
                body: composerBody,
                busy: composerBusy,
                smartComposeBusy: scBusy,
              }}
              onTabChange={handleCommunicationsTabChange}
              onOpenComposer={openComposer}
              onComposerChannelChange={setComposerChannel}
              onComposerSubjectChange={setComposerSubject}
              onComposerBodyChange={handleComposerBodyChange}
              onRequestSmartCompose={handleComposerRegenerate}
              onSendComposer={() => void sendComposerMessage()}
              onCloseComposer={() => setComposerOpen(false)}
              onSmsSync={() => {
                if (lead.phone) void fetchLeadSms(lead.phone, true, lead.id)
              }}
              onSmsInputChange={setSmsInput}
              onSmsChannelChange={setSmsChannel}
              onSmsSend={() => void handleInlineSmsSend()}
            />
          </CRMRecordMain>
        </CRMRecordLayout>
      </div>

      {showUnsavedLeaveModal ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm">
          <div role="dialog" aria-modal="true" aria-labelledby="lead-loss-title" className="w-full max-w-md rounded-[16px] border border-[var(--app-line)] bg-white p-6 shadow-none">
            <h2 className="font-display text-lg font-semibold text-[var(--app-ink)]">Leave before changes finish syncing?</h2>
            <p className="mt-2 text-sm leading-6 text-[var(--app-muted)]">
              <strong className="text-[var(--app-ink)]">{lead?.name || 'This lead'}</strong> still has edits waiting to sync. Save once now, or leave without the latest changes.
            </p>
            <div className="mt-5 flex flex-col gap-3">
              <button
                onClick={() => void handleSaveAndLeave()}
                disabled={unsavedLeaveBusy}
                className="crm-button-dark w-full justify-center disabled:opacity-60"
              >
                {unsavedLeaveBusy ? 'Saving...' : 'Save Now And Leave'}
              </button>
              <button
                onClick={handleDiscardAndLeave}
                disabled={unsavedLeaveBusy}
                className="crm-button w-full justify-center border-amber-200 text-amber-700 hover:bg-amber-50 disabled:opacity-60"
              >
                Leave Without Saving
              </button>
              <button
                onClick={handleStayOnLead}
                disabled={unsavedLeaveBusy}
                className="text-sm font-medium text-[var(--app-muted)] hover:text-[var(--app-ink)] disabled:opacity-60"
              >
                Stay Here
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {reviewPreviewOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-[16px] border border-[var(--app-line)] bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="font-display text-lg font-semibold text-[var(--app-ink)]">Preview review request</h2>
                <p className="mt-1 text-xs text-[var(--app-muted)]">Nothing is sent until you confirm below.</p>
              </div>
              <button onClick={() => setReviewPreviewOpen(false)} className="rounded-lg px-2 py-1 text-[var(--app-muted)] hover:bg-[var(--app-bg)]">✕</button>
            </div>
            {reviewPreviewBusy ? (
              <div className="py-12 text-center text-sm text-[var(--app-muted)]">Matching the origin address to the closest Google profile…</div>
            ) : reviewPreview ? (
              <div className="mt-5 space-y-4">
                <div className="rounded-[10px] border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
                  <div className="font-semibold">Closest profile: {reviewPreview.profileLabel}</div>
                  <div className="mt-1 text-xs text-emerald-800">Based on {reviewPreview.originAddress} · Sending as {reviewPreview.brandName}</div>
                </div>
                {lead?.phone ? (
                  <div>
                    <div className="crm-label mb-2">SMS to {lead.phone}</div>
                    <div className="whitespace-pre-wrap rounded-[10px] border border-[var(--app-line)] bg-[var(--app-bg)] p-4 text-sm leading-6 text-[var(--app-ink)]">{reviewPreview.smsBody}</div>
                  </div>
                ) : null}
                {lead?.email ? (
                  <div>
                    <div className="crm-label mb-2">Email to {lead.email}</div>
                    <div className="rounded-[10px] border border-[var(--app-line)] bg-[var(--app-bg)] p-4">
                      <div className="border-b border-[var(--app-line)] pb-2 text-sm font-semibold text-[var(--app-ink)]">{reviewPreview.emailSubject}</div>
                      <div className="mt-3 whitespace-pre-wrap text-sm leading-6 text-[var(--app-ink)]">{reviewPreview.emailBody}</div>
                    </div>
                  </div>
                ) : null}
                <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                  <button onClick={() => setReviewPreviewOpen(false)} disabled={reviewSentBusy} className="crm-button justify-center">Cancel</button>
                  <button onClick={() => void sendReviewRequest()} disabled={reviewSentBusy} className="crm-button-dark justify-center disabled:opacity-60">
                    {reviewSentBusy ? 'Sending…' : (reviewSent || lead?.reviewSentAt) ? 'Send Again' : 'Send Review Request'}
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* ── Lost Reason Modal ────────────────────────────────────── */}
      {showLostModal ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm">
          <div role="dialog" aria-modal="true" aria-labelledby="lead-loss-title" className="w-full max-w-md rounded-[16px] border border-[var(--app-line)] bg-white p-6 shadow-none">
            <div className="flex items-start justify-between gap-3">
              <h2 id="lead-loss-title" className="font-display text-lg font-semibold text-[var(--app-ink)]">Why was this lead lost?</h2>
              {aiLossLoading && <span className="mt-0.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-violet-500 animate-pulse">AI reading…</span>}
              {!aiLossLoading && aiLossSuggested && <span className="mt-0.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-violet-600">AI pre-filled</span>}
            </div>
            <p className="mt-1 text-xs text-[var(--app-muted)]">Select a reason below — the lead won&apos;t be moved until you click &quot;Mark as Lost&quot;.</p>
            <p className="mt-1 text-sm text-[var(--app-muted)]">Waiting for a house sale or an expected response stays in Nurture. If repeated contact attempts are exhausted, choose “Contact Attempts Exhausted” and record the attempts. This ends outreach without claiming the customer chose another mover.</p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              {LOST_REASONS.map(reason => (
                <button
                  key={reason.id}
                  onClick={() => { setLostReason(reason.id); setAiLossSuggested(false) }}
                  className={`rounded-[10px] border px-3 py-2.5 text-sm font-medium text-left transition ${lostReason === reason.id ? 'border-rose-400 bg-rose-50 text-rose-700' : 'border-[var(--app-line)] bg-[var(--app-bg)] text-[var(--app-ink)] hover:border-rose-300'}`}
                >
                  {reason.label}
                </button>
              ))}
            </div>
            <textarea
              value={lostNotes}
              onChange={e => setLostNotes(e.target.value)}
              className="mt-3 min-h-[72px] w-full resize-none rounded-[10px] border border-[var(--app-line)] bg-[var(--app-bg)] px-3 py-2.5 text-sm outline-none"
              placeholder="Required for Lost: what confirms the loss? Include the message, call date, or other evidence."
            />
            <div className="mt-4 flex items-center justify-end gap-3">
              {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
              <button disabled={saving} onClick={() => { setShowLostModal(false); setStage(lead?.stage || 'new') }} className="crm-button text-sm">Cancel</button>
              <button
                onClick={() => void handleConfirmLost()}
                disabled={saving || !lostReason || (!['timing', 'no_response'].includes(lostReason) && !lostNotes.trim())}
                className="crm-button-dark text-sm disabled:opacity-50"
              >
                {['timing', 'no_response'].includes(lostReason) ? 'Keep active — move to Nurture' : 'Mark as Lost'}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* ── Photo Request Dialog ──────────────────────────────────── */}
      {/* ── In-UI Confirm Dialog ────────────────────────────────────── */}
      <ConfirmDialog
        open={confirmDialog.open}
        title={confirmDialog.title}
        message={confirmDialog.message}
        confirmLabel={confirmDialog.confirmLabel}
        destructive={confirmDialog.destructive}
        onConfirm={() => dismissConfirm(true)}
        onCancel={() => dismissConfirm(false)}
      />

      {/* ── Undo toast for media removal ─────────────────────────── */}
      {removedMediaUndo && (
        <div className="fixed bottom-6 left-1/2 z-[60] -translate-x-1/2 flex items-center gap-3 rounded-[10px] bg-[#071421] px-4 py-3 text-sm text-white shadow-none">
          <span>Removed <span className="font-semibold">{removedMediaUndo.label}</span></span>
          <button
            type="button"
            onClick={handleUndoRemoveMedia}
            className="rounded-[6px] border border-white/30 px-2.5 py-1 text-xs font-semibold hover:bg-white/10 transition"
          >
            Undo
          </button>
        </div>
      )}

      <PhotoRequestDialog
        open={!!showPhotoRequestDialog && !!photoRequestData}
        surveyUrl={photoRequestData?.surveyUrl || ''}
        smsBody={photoRequestSmsBody}
        phone={lead?.phone}
        sending={photoRequestSending}
        onSmsBodyChange={setPhotoRequestSmsBody}
        onSkip={() => setShowPhotoRequestDialog(false)}
        onSend={() => void sendPhotoRequestSms()}
        conjointMode={!!(lead?.jobFactors?.conjointMove)}
        partyB={lead?.jobFactors?.personBLabel ? { label: lead.jobFactors.personBLabel, phone: lead.jobFactors.personBPhone } : undefined}
        onSendToPartyB={(phone, body) => void handleSendToPartyB(phone, body)}
      />

      {/* ── Dispatch Brief Modal ───────────────────────────────────── */}
      {dispatchBriefOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm">
          <div className="flex w-full max-w-2xl flex-col rounded-[16px] border border-[var(--app-line)] bg-white shadow-none" style={{ maxHeight: '85vh' }}>
            <div className="flex items-center justify-between border-b border-[var(--app-line)] px-5 py-4">
              <div>
                <h2 className="font-display text-base font-semibold text-[var(--app-ink)]">📋 Crew Briefing</h2>
                <p className="text-xs text-[var(--app-muted)]">Generated from calls, quote, and notes. Share with crew before dispatch.</p>
              </div>
              <div className="flex items-center gap-2">
                {!dispatchBriefBusy && dispatchBriefText && (
                  <button
                    onClick={() => void navigator.clipboard.writeText(dispatchBriefText)}
                    className="crm-button text-xs"
                  >
                    Copy
                  </button>
                )}
                <button onClick={() => setDispatchBriefOpen(false)} className="crm-button text-xs">Close</button>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto px-5 py-4">
              {dispatchBriefBusy ? (
                <div className="flex items-center gap-3 py-8 text-sm text-[var(--app-muted)]">
                  <span className="block h-4 w-4 animate-spin rounded-full border-2 border-[var(--app-accent)] border-t-transparent" />
                  Generating crew briefing from all available context…
                </div>
              ) : (
                <pre className="whitespace-pre-wrap font-sans text-sm leading-7 text-[var(--app-ink)]">{dispatchBriefText}</pre>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── Appointment SMS Confirm Modal ─────────────────────────── */}
      {showConsultationModal && lead && (
        <ConsultationBookingModal
          lead={lead}
          salesUsers={salesUsers}
          onClose={() => setShowConsultationModal(false)}
          onConfirm={data => void handleBookConsultation(data)}
        />
      )}

      {showApptSmsModal ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-[16px] border border-[var(--app-line)] bg-white p-6 shadow-none">
            <h2 className="font-display text-base font-semibold text-[var(--app-ink)]">Send appointment confirmation SMS?</h2>
            <p className="mt-2 text-sm text-[var(--app-muted)]">
              {`"Hi ${lead?.name?.split(' ')[0] || 'there'}! This is Saturn Star Moving — just confirming your in-home estimate${lead?.estimateDate ? ` for ${new Date(lead.estimateDate + 'T12:00:00').toLocaleDateString('en-CA', { weekday: 'long', month: 'long', day: 'numeric' })}` : ''}. We'll take a look at your items and put together your personalized quote on the spot. Any questions, call or text us at 226-773-2993. See you soon! 🌟"`}
            </p>
            <div className="mt-5 flex items-center justify-end gap-3">
              <button onClick={() => void handleApptSmsConfirm(false)} className="crm-button text-sm">Skip SMS</button>
              <button onClick={() => void handleApptSmsConfirm(true)} className="crm-button-dark text-sm">Send SMS</button>
            </div>
          </div>
        </div>
      ) : null}

      {/* ── Confirm Job Modal ─────────────────────────────────────── */}
      {showConfirmJobModal ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(15,27,56,0.55)', backdropFilter: 'blur(2px)' }}>
          <div className="w-full max-w-md overflow-hidden rounded-xl bg-white shadow-none">
            {/* Navy header */}
            <div className="relative bg-[#071421] px-6 py-5">
              <div className="absolute inset-x-0 bottom-0 h-[2px] bg-[#C99700]" />
              <div className="flex items-start justify-between">
                <div>
                  <h2 className="text-base font-bold text-white">Confirm Job — {lead?.name}</h2>
                  <p className="mt-0.5 text-xs text-slate-300">Deposit required to lock in this booking.</p>
                </div>
                <button onClick={closeConfirmJobModal} className="ml-4 flex h-7 w-7 shrink-0 items-center justify-center rounded-xl text-slate-500 hover:bg-white/10 hover:text-white transition-colors">✕</button>
              </div>
            </div>

            <div className="space-y-4 px-6 py-5">
              {/* Deposit already received — skip form */}
              {lead?.paymentStatus === 'deposit_received' || lead?.paymentStatus === 'paid_in_full' ? (
                <div className="flex items-center gap-3 rounded-xl bg-emerald-50 p-4 ring-1 ring-emerald-200">
                  <span className="text-2xl">✅</span>
                  <div>
                    <div className="text-sm font-semibold text-emerald-800">Deposit already received</div>
                    <div className="text-xs text-emerald-600 mt-0.5">{formatMoney(lead.depositAmount || 0)} via {lead.depositMethod}</div>
                  </div>
                </div>
              ) : (
                <>
                  {/* Deposit gate notice */}
                  <div className="flex items-start gap-3 rounded-xl bg-amber-50 p-4 ring-1 ring-amber-200">
                    <span className="text-lg mt-0.5">⚠️</span>
                    <div className="text-sm text-amber-800">
                      <strong>Deposit required.</strong> No job moves to Booked without a confirmed deposit. Take the card by phone here, charge the saved deposit, or send a payment link.
                    </div>
                  </div>
                  {quote ? (
                    <div className="grid gap-2 sm:grid-cols-2">
                      <button
                        type="button"
                        onClick={() => setCollectCardOpen(true)}
                        disabled={!canHandleCurrentLeadPayments}
                        className="rounded-xl bg-[#C99700] px-3 py-2 text-sm font-semibold text-[#071421] hover:opacity-90 disabled:opacity-60"
                      >
                        💳 Take Card By Phone
                      </button>
                      {hasStoredPaymentCard ? (
                        <button
                          type="button"
                          onClick={() => void chargeSavedDeposit()}
                          disabled={!canHandleCurrentLeadPayments || chargeDepositBusy}
                          className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-60"
                        >
                          {chargeDepositBusy ? 'Charging deposit...' : `Charge Saved Deposit — ${formatMoney(quote.deposit)}`}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void sendDepositLink()}
                          disabled={!canHandleCurrentLeadPayments || depositLinkBusy}
                          className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-[#071421] hover:bg-slate-50 disabled:opacity-60"
                        >
                          {depositLinkBusy ? 'Sending link...' : '🔗 Send Payment Link'}
                        </button>
                      )}
                    </div>
                  ) : null}
                  <label className="block">
                    <span className="text-[11px] font-semibold uppercase tracking-widest text-slate-500">Deposit Amount</span>
                    <input
                      type="number"
                      value={confirmJobDeposit}
                      onChange={e => setConfirmJobDeposit(e.target.value)}
                      className="crm-input mt-1.5 w-full"
                      placeholder="Enter the exact amount that cleared"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[11px] font-semibold uppercase tracking-widest text-slate-500">Payment Method</span>
                    <select value={confirmJobDepositMethod} onChange={e => setConfirmJobDepositMethod(e.target.value)} className="crm-input mt-1.5 w-full">
                      {DEPOSIT_METHODS.map(m => <option key={m} value={m}>{m}</option>)}
                    </select>
                  </label>
                </>
              )}

              {/* Confirmation recipients */}
              <div className="rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-600 ring-1 ring-slate-100">
                Booking confirmation → {lead?.phone ? <strong className="text-[#071421]">{lead.phone}</strong> : null}
                {lead?.phone && lead?.email ? ' & ' : null}
                {lead?.email ? <strong className="text-[#071421]">{lead.email}</strong> : null}
                {!lead?.phone && !lead?.email ? <span className="text-red-500">No contact info — add phone or email first</span> : null}
              </div>
            </div>

            <div className="flex gap-2.5 border-t border-slate-100 px-6 py-4">
              <button onClick={closeConfirmJobModal} className="flex-1 rounded-xl border border-slate-200 bg-white py-2.5 text-sm font-medium text-slate-500 hover:bg-slate-50 transition-colors">Cancel</button>
              <button
                onClick={() => void handleConfirmJob()}
                disabled={
                  confirmJobBusy ||
                  (lead?.paymentStatus !== 'deposit_received' && lead?.paymentStatus !== 'paid_in_full' && !confirmJobDeposit)
                }
                className="flex-1 rounded-xl bg-[#071421] py-2.5 text-sm font-semibold text-white hover:bg-[#243460] disabled:opacity-40 transition-colors"
              >
                {confirmJobBusy ? 'Confirming…' : 'Confirm Booking'}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* ── Incident Modal ────────────────────────────────────────── */}
      {incidentOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md overflow-hidden rounded-[16px] border border-[var(--app-line)] bg-white shadow-none">
            <div className="border-b border-[var(--app-line)] bg-[#071421] px-6 py-4">
              <h2 className="font-display text-base font-semibold text-white">Log Incident</h2>
              <div className="mt-1 h-0.5 w-10 bg-[#C99700]" />
            </div>
            <div className="space-y-4 px-6 py-5">
              <div>
                <div className="crm-label mb-2">Incident Type</div>
                <div className="flex flex-wrap gap-2">
                  {([
                    { id: 'damage', label: 'Damage' },
                    { id: 'lost_item', label: 'Lost Item' },
                    { id: 'complaint', label: 'Customer Complaint' },
                    { id: 'delay', label: 'Delay' },
                    { id: 'other', label: 'Other' },
                  ] as const).map(opt => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setIncidentType(opt.id)}
                      className={incidentType === opt.id
                        ? 'rounded-full bg-[#071421] px-3 py-1 text-xs font-semibold text-white'
                        : 'rounded-full border border-slate-200 px-3 py-1 text-xs text-slate-600 hover:border-[#071421] transition'}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
              <label className="block">
                <span className="crm-label">Description</span>
                <textarea
                  value={incidentDesc}
                  onChange={e => setIncidentDesc(e.target.value)}
                  className="crm-input mt-2 min-h-24 w-full resize-none"
                  placeholder="Describe what happened in detail..."
                />
              </label>
            </div>
            <div className="flex items-center justify-end gap-3 border-t border-[var(--app-line)] px-6 py-4">
              <button onClick={() => { setIncidentOpen(false); setIncidentDesc('') }} className="crm-button text-sm">Cancel</button>
              <button
                onClick={() => void logIncident()}
                disabled={incidentBusy || !incidentDesc.trim()}
                className="rounded-[10px] bg-red-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-red-700 disabled:opacity-60"
              >
                {incidentBusy ? 'Logging...' : 'Log Incident'}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <FastLaneModal
        open={fastLaneOpen}
        lead={lead}
        onClose={() => setFastLaneOpen(false)}
        onBooked={updatedLead => { applyLeadSnapshot(updatedLead, { hydrateForm: true }); setFastLaneOpen(false) }}
      />

      {quoteModalOpen ? (
      <EstimateDraftModal
        open={quoteModalOpen}
        quote={quote}
        lead={lead}
        inventory={inventory}
        branch={branch}
        propertyBedrooms={propertyBedrooms}
        propertyType={propertyType}
        originAddress={originAddress}
        originCity={originCity}
        originAccess={originAccess}
        destCity={destCity}
        destAddress={destAddress}
        destAccess={destAccess}
        parkingNotes={parkingNotes}
        recalculateBusy={recalculateBusy}
        legs={quoteLegs}
        onLegsChange={legs => {
          setQuoteLegs(legs)
          setQuoteModalDirty(true)
        }}
        onUhaulPriceChange={price => { pricingMetaRef.current.longDistanceTruckCost = price }}
        onOperationalPlanChange={plan => {
          pricingMetaRef.current = { ...pricingMetaRef.current, ...plan }
        }}
        mlsScanControls={
          <div className="mt-3 space-y-3 rounded-lg border border-slate-200 bg-white p-3">
            <div className="text-sm font-semibold">MLS listing photos</div>
            <p className="text-xs text-slate-600">Origin: {originAddress || 'Add an origin address in the lead details.'}</p>
            {lead.supabaseListing ? <p className="text-xs text-slate-600">Matched listing: {lead.supabaseListing.address} · {listingPhotos.length} photos available</p> : null}
            <p className="text-xs text-slate-600">Scan the origin listing to build inventory, then review the items with the customer.</p>
            <button type="button" disabled={listingLookupBusy} onClick={() => void lookupListingForLead()}
              className="rounded-md bg-[#071421] px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">
              {listingLookupBusy ? 'Scanning MLS…' : 'Scan from MLS'}
            </button>
            {scanProgress ? <p role="status" className="text-xs">{scanProgress.status}</p> : null}
            {error ? <p role="alert" className="text-xs text-red-700">{error}</p> : null}
            {listingDecision ? <ListingMatchPicker {...listingDecision} busy={listingLookupBusy}
              onSelect={candidate => void chooseListingForLead(candidate)}
              onResolveLink={url => void resolveListingLinkForLead(url)} /> : null}
          </div>
        }
        listingPhotos={listingPhotos}
        mediaAssets={lead.mediaAssets || []}
        customerPhotos={(lead.mediaAssets || [])
          .filter((a: import('@/lib/types').LeadMediaAsset) => a.kind === 'image')
          .map((a: import('@/lib/types').LeadMediaAsset) => a.url)}
        activePhotoIndex={activePhotoIndex}
        inventoryMetrics={inventoryMetrics}
        groupedInventory={groupedInventory}
        presetMatches={presetMatches}
        quoteLineItems={quoteLineItems}
        quoteDiscountAmount={quoteDiscountAmount}
        quoteDiscountLabel={quoteDiscountLabel}
        quoteModalTotals={quoteModalTotals}
        quoteModalBusy={quoteModalBusy}
        saveError={error || undefined}
        saveNotice={quoteSaveNotice}
        onDismissSaveError={() => setError(null)}
        jobFactors={jobFactors}
        moveDescription={quoteMoveDescription}
        internalNotes={quoteInternalNotes}
        moveTime={quoteMoveTime}
        onMoveTimeChange={v => { setQuoteMoveTime(v); setQuoteModalDirty(true) }}
        onMoveDescriptionChange={v => { setQuoteMoveDescription(v); setQuoteModalDirty(true) }}
        onInternalNotesChange={v => { setQuoteInternalNotes(v); setQuoteModalDirty(true) }}
        onClose={() => void closeQuoteModal()}
        onRecalculate={handleModalRecalculate}
        onAddLineItem={addQuoteLineItem}
        onSetActivePhotoIndex={setActivePhotoIndex}
        onAddPreset={addPresetItem}
        onQuoteDiscountAmountChange={value => { setQuoteDiscountAmount(value); setQuoteModalDirty(true) }}
        onQuoteDiscountLabelChange={value => { setQuoteDiscountLabel(value); setQuoteModalDirty(true) }}
        onUpdateLineItem={updateQuoteLineItem}
        onRemoveLineItem={removeQuoteLineItem}
        onSetLineItems={setQuoteLineItems}
        onQuoteApprovalUpdated={setQuote}
        onSaveDraft={options => void saveQuoteDraft({ ...options, allowPricingRevision: true })}
        onSaveAndPreview={options => void saveAndPreviewQuote(options)}
        onLeadMediaSynced={updatedLead => {
          setQuoteModalDirty(true)
          ;(updatedLead.removedInventoryItemKeys || []).forEach(key => removedInventoryKeysRef.current.add(key))
          setInventory(current => {
            const incoming = (updatedLead.inventory || []).filter(item => !isRemovedInventoryItem(item))
            const merged = current.filter(item => !isRemovedInventoryItem(item))
            const keys = new Set(merged.map(item => String(item.id || `${item.owner || 'person_a'}:${item.room || ''}:${item.name || item.item || ''}`).toLowerCase()))
            incoming.forEach(item => {
              if (isRemovedInventoryItem(item)) return
              const key = String(item.id || `${item.owner || 'person_a'}:${item.room || ''}:${item.name || item.item || ''}`).toLowerCase()
              if (!keys.has(key)) {
                keys.add(key)
                merged.push(item)
              }
            })
            const metrics = deriveInventoryMetrics(merged)
            setLead({
              ...updatedLead,
              inventory: metrics.inventory,
              totalItems: metrics.totalItems,
              totalCubicFeet: metrics.totalCubicFeet,
              totalWeightLbs: metrics.totalWeightLbs,
              roomBreakdown: buildRoomBreakdown(metrics.inventory),
              removedInventoryItemKeys: Array.from(removedInventoryKeysRef.current),
            })
            return metrics.inventory
          })
        }}
        onBranchChange={setBranch}
        onJobFactorsChange={value => {
          setJobFactors(value)
          setQuoteModalDirty(true)
        }}
        onOriginAddressChange={value => {
          setOriginAddress(value)
          setQuoteModalDirty(true)
        }}
        onOriginCityChange={value => {
          setOriginCity(value)
          setQuoteModalDirty(true)
        }}
        onDestAddressChange={value => {
          setDestAddress(value)
          setQuoteModalDirty(true)
        }}
        onDestCityChange={value => {
          setDestCity(value)
          setQuoteModalDirty(true)
        }}
        onAddInventoryItems={items => setInventory(current => {
          const merged = [...current]
          const keys = new Set(merged.map(item => inventoryItemKey(item)))
          items.forEach(item => {
            const key = inventoryItemKey(item)
            forgetRemovedInventoryItem(item)
            if (!keys.has(key)) {
              keys.add(key)
              merged.push(item)
            }
          })
          persistInventorySnapshot(merged, { immediate: true })
          return deriveInventoryMetrics(merged).inventory
        })}
        onApplyStarterInventory={applyStarterInventory}
        onUpdateInventoryItem={updateInventoryItem}
        onConfirmInventory={confirmCustomerInventory}
        onToggleInventoryItem={toggleInventoryItem}
        onRemoveInventoryItem={removeInventoryItem}
      />
      ) : null}

      <CollectCardModal
        open={collectCardOpen}
        lead={lead}
        quote={quote}
        onClose={() => setCollectCardOpen(false)}
        onSuccess={({ lead: updatedLead, quote: updatedQuote, depositCharged, cardLast4, cardBrand }) => {
          setLead(updatedLead)
          if (updatedQuote) setQuote(updatedQuote)
          setCollectCardOpen(false)
          if (depositCharged) {
            setError(null)
            // Send from the server-recorded transaction. Never build a receipt
            // amount from client-side quote fields.
            const receiptQuote = updatedQuote || quote
            if (updatedLead.email && receiptQuote) {
              void fetch(`/api/sales/quotes/${encodeURIComponent(receiptQuote.id)}/deposit-receipt`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                body: JSON.stringify({
                  toEmail: updatedLead.email,
                  sendEmail: true,
                  sendSms: false,
                }),
              }).catch(() => null)
            }
          }
        }}
      />
    </div>
  )
}
