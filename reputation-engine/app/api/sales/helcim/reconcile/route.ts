import { isAuthorizedCronRequest } from '@/lib/server/cron-auth'
import { readEnv } from '@/lib/server/runtime'
import { reconcileHelcimQuote } from '@/lib/server/helcim-pilot'

export const dynamic='force-dynamic'
export const maxDuration=60
export async function GET(request:Request) {
  if (!isAuthorizedCronRequest(request)) return new Response(null,{status:401})
  if (!readEnv('HELCIM_TEST_QUOTE_ID')) return new Response(null,{status:204})
  return Response.json({status:await reconcileHelcimQuote()})
}
