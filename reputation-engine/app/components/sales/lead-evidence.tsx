'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { fetchSalesLead, fetchSalesLeadFollowUps } from '@/lib/sales-api'
import type { CRMLead, CallLogEntry } from '@/lib/types'
import { RecordingPlayer } from './recording-player'

type Entry = { at: string; label: string; body?: string; call?: CallLogEntry }
type Message = { lead_id?: string; leadId?: string; direction: string; created_at?: string; sentAt?: string; subject?: string; body?: string }

async function messages(url: string, id: string, channel: string, signal: AbortSignal): Promise<Entry[]> {
  const res = await fetch(url, { cache: 'no-store', signal })
  if (!res.ok) throw Error(channel)
  const rows: Message[] = await res.json()
  return rows.filter(m => !(m.lead_id || m.leadId) || (m.lead_id || m.leadId) === id).map(m => ({
    at: m.sentAt || m.created_at || '',
    label: [channel, m.direction, !m.lead_id && !m.leadId ? 'Contact match only' : '', m.subject].filter(Boolean).join(' · '),
    body: m.body || 'No text available',
  }))
}

export function LeadEvidence({ lead, sample, children, close, next }: {
  lead: CRMLead; sample: boolean; children: ReactNode; close: () => void; next?: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [entries, setEntries] = useState<Entry[]>([])
  const [pending, setPending] = useState<string[]>([])
  const [failed, setFailed] = useState<string[]>([])
  const { id, phone, email, name } = lead
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    setEntries([])
    setFailed([])
    const controller = new AbortController()
    const signal = controller.signal
    const jobs: Record<string, Promise<Entry[]>> = {}
    if (sample) {
      const examples: Record<string,string> = {
        'example-0':'Can I get a quote for a two-bedroom move?',
        'example-1':'Hi, I need help moving a piano. Could you call back?',
        'example-3':'Do you need another truck and crew this week?',
        'example-4':'Can we sell you a website package?',
        'example-5':'I have a client who may need movers.',
        'example-6':'I left a box on the truck. Can someone check?',
        'example-7':'Press one to claim a prize.',
      }
      const body = examples[id]
      setEntries(body ? [{ at: lead.createdAt, label: 'Sample message', body }] : [])
    } else {
      jobs['Calls and notes'] = fetchSalesLead(encodeURIComponent(id)).then(full => {
        if (!full || full.id !== id) throw Error('Unavailable')
        const rows: Entry[] = (full.callLogs || []).map(call => ({
          at: call.date, label: [call.isVoicemail ? 'Voicemail' : call.type, call.direction, call.duration].filter(Boolean).join(' · '),
          body: call.notes, call,
        }))
        if (full.inboundMessage) rows.push({ at: full.createdAt, label: 'Original inquiry', body: full.inboundMessage })
        if (full.notes) rows.push({ at: '', label: 'Lead notes', body: full.notes })
        return rows
      })
      jobs['Follow-ups'] = fetchSalesLeadFollowUps(encodeURIComponent(id)).then(rows =>
        rows.filter(r => !r.leadId || r.leadId === id).map(r => ({ at: r.createdAt || r.date, label: r.type, body: r.notes })))
      if (phone) jobs.SMS = messages('/api/sales/sms-threads?' + new URLSearchParams({phone, leadId:id}),id,'SMS',signal)
      if (email) jobs.Email = messages('/api/sales/email-messages?' + new URLSearchParams({email}),id,'Email',signal)
    }
    setPending(Object.keys(jobs))
    for (const [source, job] of Object.entries(jobs)) {
      job.then(rows => {
        if (!signal.aborted) setEntries(old => [...old,...rows].sort((a,b) => (Date.parse(b.at)||0)-(Date.parse(a.at)||0)))
      }).catch(() => {
        if (!signal.aborted) setFailed(old => [...old,source])
      }).finally(() => {
        if (!signal.aborted) setPending(old => old.filter(s => s !== source))
      })
    }
    return () => { controller.abort(); el.close() }
  }, [id, phone, email, sample, lead.createdAt])
  return <dialog ref={dialog} aria-label="Review lead history" onCancel={close}
    className="m-auto w-[min(94vw,680px)] rounded-xl bg-white p-0 text-slate-900 shadow-xl backdrop:bg-slate-900/40">
    <div className="flex max-h-[85dvh] flex-col text-sm">
      <header className="flex justify-between gap-4 border-b p-5">
        <div className="min-w-0 break-words"><h2 className="text-xl font-semibold">{name || 'Unknown caller'}</h2>
          <p>{[phone,email,lead.source,lead.stage].filter(Boolean).join(' · ')}</p>
          <p>{[lead.originCity,lead.destCity,lead.moveDate,lead.followUpNote].filter(Boolean).join(' · ')}</p>
        </div><button onClick={close}>Close</button>
      </header>
      <div className="overflow-y-auto p-5">
        {pending.length > 0 && <p role="status">Loading {pending.join(', ')}…</p>}
        {failed.length > 0 && <p role="alert" className="text-amber-800">Incomplete history. Could not load {failed.join(', ')}.</p>}
        {!pending.length && !entries.length && !failed.length && <p>No history found. Keep this caller unclassified until you know their intent.</p>}
        {entries.map(({at,label,body,call},i) => <article key={at+label+i} className="space-y-2 break-words border-b py-4">
          <h3 className="font-semibold">{label}</h3>
          {at && <time className="text-xs text-slate-500">{new Date(at).toLocaleString()}</time>}
          {body && <p className="whitespace-pre-wrap">{body}</p>}
          {call?.recordingUnavailable ? <p>Recording unavailable</p> : call && (call.recordingUrl || call.recordingSid) ?
            <RecordingPlayer recordingUrl={call.recordingUrl} recordingSid={call.recordingSid}/> : null}
          {call?.aiSummary?.summary && <p>AI summary · {call.aiSummary.summary}</p>}
          {call?.transcript && <details><summary className="cursor-pointer font-semibold">Read transcript</summary><p className="whitespace-pre-wrap">{call.transcript}</p></details>}
        </article>)}
      </div>
      <footer className="flex flex-wrap items-center justify-between gap-3 border-t p-5">{children}
        {next && <button className="crm-button" onClick={next}>Next lead →</button>}
      </footer>
    </div>
  </dialog>
}
