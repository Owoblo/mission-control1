import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { initializeHelcimDeposit, verifyHelcimDeposit } from '../../lib/server/helcim-checkout'

const deposit = { invoiceNumber: 'INV100', customerCode: 'CST100', amountMinor: 1000 }
const data = {
  transactionId: '44158194', status: 'APPROVED', type: 'purchase', amount: '10.00',
  currency: 'CAD', invoiceNumber: 'INV100', customerCode: 'CST100',
}
function sign(fields: Record<string, unknown>) {
  const hash = createHash('sha256').update(JSON.stringify(fields) + 'fixture').digest('hex')
  return { data: fields, hash }
}

test('CAD 10 quote starts a card purchase with the reserved invoice and customer', async t => {
  const prior = process.env.HELCIM_API_TOKEN
  process.env.HELCIM_API_TOKEN = 'fixture'
  t.after(() => {
    if (prior === undefined) delete process.env.HELCIM_API_TOKEN
    else process.env.HELCIM_API_TOKEN = prior
  })
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    assert.equal(url, 'https://api.helcim.com/v2/helcim-pay/initialize')
    assert.equal(new Headers(options.headers).get('api-token'), 'fixture')
    assert.deepEqual(JSON.parse(String(options.body)), {
      paymentType: 'purchase', paymentMethod: 'cc', amount: 10, currency: 'CAD',
      invoiceNumber: 'INV100', customerCode: 'CST100',
    })
    return Response.json({ checkoutToken: 'checkout', secretToken: 'fixture' })
  })
  assert.equal((await initializeHelcimDeposit(deposit)).checkoutToken, 'checkout')
})

test('signed purchase retains string transaction ID', () => {
  assert.deepEqual(verifyHelcimDeposit(deposit, 'fixture', sign(data)),
    { transactionId: '44158194', amountMinor: 1000 })
})

test('rejects tampered receipts and receipts from another checkout', () => {
  assert.throws(() => verifyHelcimDeposit(deposit, 'other', sign(data)), /signature/)
  assert.throws(() => verifyHelcimDeposit(deposit, 'fixture', {
    ...sign(data), data: { ...data, transactionId: '111' },
  }), /signature/)
})

for (const change of [{ status: 'DECLINED' }, { type: 'preauth' }, { amount: '10.001' },
  { amount: '11' }, { currency: 'USD' }, { invoiceNumber: 'INV101' }, { customerCode: 'CST101' }]) {
  test('rejects signed mismatch ' + JSON.stringify(change), () => {
    assert.throws(() => verifyHelcimDeposit(deposit, 'fixture', sign({ ...data, ...change })), /reserved/)
  })
}

import { prepareHelcimQuotePayment } from '../../lib/server/helcim-quote'
import type { CRMQuote, CRMLead } from '../../lib/types'
test('only a matching accepted quote can advance once to booking', () => {
  const quote = {id:'q',number:'Q100',leadId:'l',deposit:10,total:10,status:'accepted'} as CRMQuote
  const lead = {id:'l',stage:'quoted'} as CRMLead
  const reservation = {...deposit,quoteId:'q',leadId:'l',secretToken:'fixture'}
  const apply = (q: CRMQuote) => prepareHelcimQuotePayment(q,lead,reservation,sign(data))
  const result = apply(quote)!
  assert.equal(result.quote.depositPaidAmount,10)
  assert.equal(result.notificationKey,'helcim:44158194')
  assert.equal(apply(result.quote),null)
  assert.throws(()=>apply({...quote,deposit:20}),/changed/)
  assert.throws(()=>apply({...quote,status:'draft'}),/eligible/)
  assert.throws(()=>apply({...quote,leadId:'other'}),/changed/)
})
