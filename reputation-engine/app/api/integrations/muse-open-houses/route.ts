import { createHash, timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import { readEnv, requireSupabaseEnv } from '@/lib/server/runtime'

const bucket = 'partnership-feed-inbox'
const prefix = 'muse/open-houses'
const runPattern = /^\d{4}-\d{2}-\d{2}-(morning|evening|weekly)$/
const digestPattern = /^[0-9a-f]{64}$/

export async function POST(request: Request) {
  const secret = readEnv('MUSE_OPEN_HOUSE_UPLOAD_SECRET')
  const supplied = request.headers.get('authorization') || ''
  const digest = (value: string) => createHash('sha256').update(value).digest()
  if (!secret || !timingSafeEqual(digest(supplied), digest('Bearer ' + secret))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const input = await request.json().catch(() => null)
  if (typeof input?.run_id !== 'string' || !runPattern.test(input.run_id) ||
      typeof input?.sha256 !== 'string' || !digestPattern.test(input.sha256)) {
    return NextResponse.json({ error: 'Expected dated run ID and SHA-256 of the ZIP' }, { status: 400 })
  }
  const object = prefix + '/partnership-feed-' + input.run_id + '-' + input.sha256 + '.zip'
  try {
    const { url, headers } = requireSupabaseEnv()
    const storage = new URL('/storage/v1/', url)
    const existing = await fetch(new URL('object/authenticated/' + bucket + '/' + object, storage), {
      method: 'HEAD', headers, cache: 'no-store', signal: AbortSignal.timeout(10000),
    })
    if (existing.ok) return NextResponse.json({ state: 'already_exists', object })
    if (existing.status !== 404 && existing.status !== 400) throw Error('Storage object check failed')
    const path = 'object/upload/sign/' + bucket + '/' + object
    const signed = await fetch(new URL(path, storage), {
      method: 'POST', headers, body: '{}', cache: 'no-store', signal: AbortSignal.timeout(10000),
    })
    if (!signed.ok) throw Error('Storage signing failed')
    const { url: signedPath } = await signed.json()
    const upload = new URL(signedPath, storage.origin)
    if (upload.origin !== storage.origin ||
        !['/storage/v1/' + path, '/' + path].includes(upload.pathname) || !upload.searchParams.get('token')) {
      throw Error('Unexpected signed path')
    }
    return NextResponse.json({
      state: 'ready_for_upload',
      object,
      upload_url: new URL(path + upload.search, storage).toString(),
    }, { headers: { 'Cache-Control': 'no-store' } })
  } catch {
    return NextResponse.json({ error: 'Open-house upload unavailable' }, { status: 503 })
  }
}
