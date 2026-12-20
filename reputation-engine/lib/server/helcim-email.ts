import type { DepositReceiptPayload } from './deposit-receipts'

export function helcimEmail(data:DepositReceiptPayload,booking:boolean) {
  const esc=(value:string)=>value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;')
  const money=(n:number)=>'CAD $'+n.toFixed(2)
  const brand=data.brand!
  const first=data.toName?.trim().split(/\s+/)[0]||'there'
  const route=[data.originCity,data.destCity].filter(Boolean).join(' → ')||'To be confirmed'
  const day=data.moveDate?.slice(0,10)
  const date=day?new Date(day+'T12:00:00Z'):null
  const when=date && Number.isFinite(date.valueOf())?date.toLocaleDateString('en-CA',{weekday:'long',month:'long',day:'numeric',year:'numeric',timeZone:'UTC'}):'To be confirmed'
  const title=booking?'Your move is confirmed':'Payment receipt'
  const intro=booking?'We received your deposit and reserved your move.':'Thank you for your payment through Helcim.'
  const details=[['Move date',when],['Route',route],['Quote',data.quoteNumber],['Receipt',data.receiptNumber||'']]
  if (!booking) details.push(['Payment method','Helcim'],['Reference',data.reference||''],['Quote total',money(data.totalAmount)])
  const rows=details.filter(row=>row[1])
  const next=booking?'Our team will reach out 48 hours before your move with crew details.':'Keep this receipt for your records.'
  const subject=booking?'Your Move is Confirmed — '+brand.fullName:'Payment receipt '+data.receiptNumber+' — '+brand.name
  const text=[title,'Hi '+first+', '+intro,...rows.map(row=>row.join(': ')),'Deposit paid: '+money(data.depositAmount),'Balance due: '+money(data.balanceAmount),next,'View receipt: '+data.receiptUrl,'Questions? '+brand.phone,brand.fullName].join('\n')
  const html=`<div style="background:#f7f4ee;padding:28px 12px;color:#171717;font:16px/1.5 Arial,sans-serif">
  <div style="max-width:640px;margin:auto;background:#fff;border:1px solid #e9e4d9;border-radius:18px;overflow:hidden">
    <div style="padding:26px 24px;border-bottom:1px solid #eee7da">
      ${brand.logoPath?'<img width="160" style="display:block;margin-bottom:20px" alt="'+esc(brand.fullName)+'" src="https://go.quote2move.com'+esc(brand.logoPath)+'">':esc(brand.fullName)}
      <div style="font-size:12px;letter-spacing:2px;color:#0f6a53;font-weight:bold">DEPOSIT RECEIVED</div>
      <h1 style="font-size:28px;line-height:1.2;margin:10px 0">${title}</h1>
      Hi ${esc(first)}, ${intro.charAt(0).toLowerCase()+intro.slice(1)}
    </div>
    <div style="padding:24px">
      <table role="presentation" width="100%" cellspacing="0" style="font-size:15px">
        <tr><td style="padding:14px;background:#0f6a53;color:white;border-radius:12px 0 0 12px">Deposit paid<br><strong>${money(data.depositAmount)}</strong></td>
        <td style="padding:14px;background:#f4efe4;border-radius:0 12px 12px 0">Balance due<br><strong>${money(data.balanceAmount)}</strong></td></tr>
        ${rows.map(([key,val])=>'<tr><td style="padding:10px 0;border-bottom:1px solid #eee7da;color:#57534e">'+key+'</td><td style="padding:10px 0;border-bottom:1px solid #eee7da;text-align:right">'+esc(val)+'</td></tr>').join('')}
      </table>
      <p>${next}</p>
      <a style="background:#0f6a53;border-radius:10px;padding:12px 20px;display:inline-block;color:white;text-decoration:none;font-weight:bold" href="${esc(data.receiptUrl||'')}">View receipt →</a>
      <p style="font-size:14px;color:#57534e;margin:22px 0 0">Questions? Call <a style="color:#0f6a53" href="${esc(brand.phoneHref||'')}">${esc(brand.phone||'')}</a> or reply to this email.</p>
    </div>
  </div></div>`
  return {subject,html,text,plain:text}
}
