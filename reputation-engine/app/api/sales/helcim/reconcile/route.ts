import { isAuthorizedCronRequest } from '@/lib/server/cron-auth'
import { reconcilePending } from '@/lib/server/helcim-pilot'

export const dynamic='force-dynamic'
export const maxDuration=60
export async function GET(request:Request) {
  if (!isAuthorizedCronRequest(request)) return new Response(null,{status:401})
  const result=await reconcilePending()
  return Response.json(result,{status:result.errors?503:200})
}
