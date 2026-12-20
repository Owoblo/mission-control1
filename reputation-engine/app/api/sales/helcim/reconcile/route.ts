import { sendOwnerQuoteOnce } from '@/lib/server/owner-helcim-quote'
import { isAuthorizedCronRequest } from '@/lib/server/cron-auth'
import { reconcilePending } from '@/lib/server/helcim-pilot'

export const dynamic='force-dynamic'
export const maxDuration=60
export async function GET(request:Request) {
  if (!isAuthorizedCronRequest(request)) return new Response(null,{status:401})
  if (process.env.VERCEL_ENV==='production' && Date.now()<Date.parse('2026-12-20T16:00:00Z')) {
    try { await sendOwnerQuoteOnce() } catch { console.error('Owner quote requires review') }
  }
  const result=await reconcilePending()
  return Response.json(result,{status:result.errors?503:200})
}
