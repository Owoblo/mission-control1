import { formatMoney } from './sales'

export function buildQuoteEmailHtml({
  brandName,
  customerName,
  moveDate,
  originCity,
  destCity,
  total,
  deposit,
  acceptUrl,
  validUntilText,
  moveDescription,
  scopeNotes,
  isRevision,
}: {
  brandName: string
  customerName: string
  moveDate?: string
  originCity?: string
  destCity?: string
  total: number
  deposit: number
  acceptUrl: string
  validUntilText: string
  moveDescription?: string
  scopeNotes?: string[]
  isRevision?: boolean
}) {
  const heading = isRevision ? 'Your quote has been updated.' : 'Your quote is ready.'
  const intro = isRevision
    ? `Hi ${customerName}, we updated your moving estimate and kept everything on the same quote link for easy review.`
    : `Hi ${customerName}, we prepared your moving estimate and linked everything below for quick review.`
  const summary = isRevision
    ? 'Open the same quote link to review the latest date, pricing, and job details, then accept or decline it when ready.'
    : 'Review the full quote online, accept or decline it, and print or save a PDF from the quote page if you need a document copy.'
  const footer = isRevision
    ? 'This pricing reflects the latest inventory and access details currently on file. Reply to this email if you want any further adjustments before booking.'
    : 'This pricing is based on the inventory and access details currently on file. Reply to this email if you want any adjustments before booking.'
  return `
  <div style="background:#f7f4ee;padding:32px 16px;font-family:ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#171717;">
    <div style="max-width:640px;margin:0 auto;background:#ffffff;border:1px solid #e9e4d9;border-radius:18px;overflow:hidden;">
      <div style="padding:28px 32px;border-bottom:1px solid #eee7da;">
        <div style="font-size:12px;letter-spacing:.18em;text-transform:uppercase;color:#7c766a;font-weight:700;">${brandName}</div>
        <h1 style="margin:14px 0 8px;font-size:30px;line-height:1.1;color:#171717;">${heading}</h1>
        <p style="margin:0;font-size:15px;line-height:1.7;color:#4b5563;">${intro}</p>
      </div>
      <div style="padding:28px 32px;">
        <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;margin-bottom:24px;">
          <div style="padding:16px;border:1px solid #eee7da;border-radius:14px;background:#fcfbf8;">
            <div style="font-size:11px;letter-spacing:.16em;text-transform:uppercase;color:#8a8478;font-weight:700;">Your Move</div>
            <div style="margin-top:8px;font-size:18px;font-weight:700;color:#171717;">Moving estimate</div>
            <div style="margin-top:4px;font-size:14px;color:#57534e;">${originCity || 'Origin TBD'} to ${destCity || 'Destination TBD'}</div>
          </div>
          <div style="padding:16px;border:1px solid #eee7da;border-radius:14px;background:#fcfbf8;">
            <div style="font-size:11px;letter-spacing:.16em;text-transform:uppercase;color:#8a8478;font-weight:700;">Move Date</div>
            <div style="margin-top:8px;font-size:18px;font-weight:700;color:#171717;">${moveDate || 'To be confirmed'}</div>
            <div style="margin-top:4px;font-size:14px;color:#57534e;">Valid until ${validUntilText}</div>
          </div>
        </div>
        <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;margin-bottom:28px;">
          <div style="padding:18px;border-radius:14px;background:#0f6a53;color:#ffffff;">
            <div style="font-size:11px;letter-spacing:.16em;text-transform:uppercase;opacity:.74;font-weight:700;">Estimated (excl. HST)</div>
            <div style="margin-top:8px;font-size:30px;font-weight:700;">${formatMoney(total)}</div>
            <div style="margin-top:4px;font-size:11px;opacity:.65;">+ 13% HST — full breakdown on quote</div>
          </div>
          <div style="padding:18px;border-radius:14px;background:#f4efe4;border:1px solid #eee7da;">
            <div style="font-size:11px;letter-spacing:.16em;text-transform:uppercase;color:#8a8478;font-weight:700;">Deposit To Book</div>
            <div style="margin-top:8px;font-size:30px;font-weight:700;color:#171717;">${formatMoney(deposit)}</div>
          </div>
        </div>
        ${moveDescription ? `<div style="margin-bottom:18px;padding:14px 18px;border-radius:12px;background:#f4efe4;border:1px solid #eee7da;font-size:14px;line-height:1.7;color:#374151;">${moveDescription}</div>` : ''}
        ${scopeNotes && scopeNotes.length > 0 ? `<div style="margin-bottom:18px;padding:14px 18px;border-radius:12px;background:#fcfbf8;border:1px solid #eee7da;"><div style="font-size:11px;letter-spacing:.16em;text-transform:uppercase;color:#8a8478;font-weight:700;margin-bottom:8px;">Move-specific notes</div>${scopeNotes.map(note => `<div style="font-size:13px;line-height:1.7;color:#4b5563;">• ${note}</div>`).join('')}</div>` : ''}
        <div style="margin-bottom:18px;font-size:15px;line-height:1.7;color:#374151;">${summary}</div>
        <div style="margin-bottom:28px;">
          <a href="${acceptUrl}" style="display:inline-block;padding:14px 22px;border-radius:999px;background:#0f6a53;color:#ffffff;text-decoration:none;font-weight:700;">Open Quote</a>
        </div>
        <div style="padding-top:18px;border-top:1px solid #eee7da;font-size:13px;line-height:1.8;color:#6b7280;">
          ${footer}
        </div>
      </div>
    </div>
  </div>`
}
