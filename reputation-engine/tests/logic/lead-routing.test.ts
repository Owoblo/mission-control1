import { test } from 'node:test'
import assert from 'node:assert/strict'
import { getSalesWorkQueue, protectedReason, salesAutomationExclusion, type RouteChoice } from '../../lib/sales-work-queue'
import type { CRMLead } from '../../lib/types'

function row(choice: RouteChoice, patch: Partial<CRMLead> = {}) {
  return { stage: 'contacted', queueHistory: [{ choice, previous: 'auto', by:'staff', at:'2026-12-23' }], ...patch } as CRMLead
}
test('non-sales choices hold sales automation and restoring original routing preserves exclusions', () => {
  for (const choice of ['wrong','spam','pitch','vendor','hiring','contractors','partners','operations','qualify'] as const) {
    const lead=row(choice)
    assert.equal(getSalesWorkQueue(lead), ['wrong','spam','pitch','vendor','hiring'].includes(choice)?'review':choice)
    assert.ok(salesAutomationExclusion(lead))
  }
  assert.equal(salesAutomationExclusion(row('auto')),null)
  assert.ok(salesAutomationExclusion(row('sales',{ commercialDisposition:'not_a_lead' })))
})
test('new callers get a visible qualification queue and no spam inference', () => {
  const caller=row('auto',{name:'Unknown Caller',source:'twilio_call'})
  assert.equal(getSalesWorkQueue(caller),'qualify')
  assert.equal(salesAutomationExclusion(caller),null)
  assert.equal(getSalesWorkQueue({...caller, followUpDate:'2026-12-23'}),'sales')
  assert.equal(getSalesWorkQueue(row('sales',{source:'missed_call'})),'sales')
})
test('a referral is distinct from the partner relationship', () => {
  assert.equal(getSalesWorkQueue(row('auto',{source:'partner_referral',leadKind:'partner_opportunity'})),'sales')
  assert.equal(getSalesWorkQueue(row('auto',{source:'relationship_contact',leadKind:'partner_opportunity'})),'partners')
})
test('quotes, promises, payments and move details protect the record', () => {
  for (const patch of [{stage:'booked'},{stage:'pricing'},{quoteId:'q'},{paymentStatus:'deposit_received'},{moveDate:'2027-01-02'},{promises:[{status:'open'}]},{callbackCommitment:{status:'open'}},{partnerHandoff:{id:'a'}}]) {
    const lead=row('auto',patch as Partial<CRMLead>)
    assert.ok(protectedReason(lead))
    assert.equal(getSalesWorkQueue(lead),'sales')
  }
})

import { olderFollowUp } from '../../lib/sales-work-queue'
test('older reminders stay actionable for recent activity and commitments', () => {
  const old = { createdAt:'2026-08-01', followUpDate:'2026-09-17' }
  const today = '2026-12-23'
  assert.equal(olderFollowUp(old,today),true)
  assert.equal(olderFollowUp(old,today,['2026-12-21']),false)
  assert.equal(olderFollowUp({...old,lastInboundAt:'2026-12-20'},today),false)
  assert.equal(olderFollowUp({...old,callbackCommitment:{status:'open'}},today),false)
  assert.equal(olderFollowUp({...old,moveDate:'2027-01-01'},today),false)
  assert.equal(olderFollowUp({...old,followUpDate:'invalid'},today),false)
})
