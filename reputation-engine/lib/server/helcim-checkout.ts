import { createHash, timingSafeEqual } from 'node:crypto'
import { requireEnv } from './runtime'

type Deposit = { invoiceNumber: string; customerCode: string; amountMinor: number }

function validateDeposit(deposit: Deposit) {
  if (!deposit.invoiceNumber.trim() || !deposit.customerCode.trim() ||
      !Number.isSafeInteger(deposit.amountMinor) || deposit.amountMinor <= 0) {
    throw new Error('Missing Helcim invoice, customer or deposit amount')
  }
}

// Requires a Helcim invoice and customer already bound to the quote.
// Persist secretToken server-side with the reservation. Only checkoutToken goes to the browser.
export async function initializeHelcimDeposit(deposit: Deposit) {
  validateDeposit(deposit)
  const response = await fetch('https://api.helcim.com/v2/helcim-pay/initialize', {
    method: 'POST',
    cache: 'no-store',
    redirect: 'error',
    headers: { 'api-token': requireEnv('HELCIM_API_TOKEN'), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      paymentType: 'purchase',
      paymentMethod: 'cc',
      amount: deposit.amountMinor / 100,
      currency: 'CAD',
      invoiceNumber: deposit.invoiceNumber,
      customerCode: deposit.customerCode,
    }),
  })
  if (!response.ok) throw new Error('Helcim checkout unavailable (' + response.status + ')')
  const { checkoutToken, secretToken } = await response.json()
  if (typeof checkoutToken !== 'string' || !checkoutToken || typeof secretToken !== 'string' || !secretToken) {
    throw new Error('Incomplete Helcim checkout session')
  }
  return { checkoutToken, secretToken }
}

export function verifyHelcimDeposit(
  deposit: Deposit,
  secretToken: string,
  receipt: { hash: string; data: Record<string, unknown> },
) {
  validateDeposit(deposit)
  const { hash, data } = receipt
  if (!secretToken || !data || typeof hash !== 'string' || !/^[a-f0-9]{64}$/i.test(hash)) {
    throw new Error('Invalid Helcim receipt')
  }
  const encoded = JSON.stringify(data).replace(/[^\x00-\x7f]/g,
    char => '\\u' + char.charCodeAt(0).toString(16).padStart(4, '0'))
  const expected = createHash('sha256').update(encoded).update(secretToken).digest()
  if (!timingSafeEqual(expected, Buffer.from(hash, 'hex'))) throw new Error('Invalid Helcim signature')
  const amount = String(data.amount)
  const transactionId = String(data.transactionId)
  if (data.status !== 'APPROVED' || data.type !== 'purchase' || data.currency !== 'CAD' ||
      data.invoiceNumber !== deposit.invoiceNumber || data.customerCode !== deposit.customerCode ||
      !/^[1-9]\d*$/.test(transactionId) || !/^\d+(\.\d{1,2})?$/.test(amount) ||
      Math.round(Number(amount) * 100) !== deposit.amountMinor) {
    throw new Error('Helcim payment does not match the reserved deposit')
  }
  return { transactionId, amountMinor: deposit.amountMinor }
}
