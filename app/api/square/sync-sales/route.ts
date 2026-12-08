import { createClient } from '@/utils/supabase/server'
import { syncInfo, syncSales } from '@/lib/squareSync'

export const maxDuration = 60

// Hourly trigger (Supabase pg_cron) and the daily Vercel cron call this.
// It only ever pulls from Square, so it's safe to trigger; it skips if it ran in the last 10 minutes.
export async function GET() {
  try {
    const info = await syncInfo()
    if (info.last_run_at && Date.now() - new Date(info.last_run_at).getTime() < 10 * 60_000) {
      return Response.json({ skipped: 'ran recently' })
    }
    return Response.json(await syncSales())
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : 'Sync failed' }, { status: 500 })
  }
}

// "Sync now" button – managers only. Optional { days } re-pulls that many days.
export async function POST(req: Request) {
  const supabase = await createClient()
  const { data: isManager } = await supabase.rpc('is_manager_or_admin')
  if (!isManager) return Response.json({ error: 'Managers only' }, { status: 403 })
  try {
    const body = await req.json().catch(() => ({}))
    const days = Number(body?.days)
    const from = days > 0 ? new Date(Date.now() - Math.min(days, 400) * 86400_000) : undefined
    return Response.json(await syncSales({ from }))
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : 'Sync failed' }, { status: 500 })
  }
}
