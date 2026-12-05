import { createClient } from '@/utils/supabase/server'

// Puts the ingredients back, removes the prep-batch output and marks the batch
// as reversed — all in one database transaction (reverse_production).
export async function POST(req: Request) {
  try {
    const supabase = await createClient()
    const body = await req.json()

    const productionLogId = String(body.production_log_id ?? '').trim()
    const reversalNote = String(body.reversal_note ?? '').trim()

    if (!productionLogId) {
      return Response.json({ error: 'Production log ID is required.' }, { status: 400 })
    }

    const { error } = await supabase.rpc('reverse_production', {
      p_log_id: productionLogId,
      p_note: reversalNote || null,
    })

    if (error) {
      return Response.json({ error: error.message }, { status: 400 })
    }

    return Response.json({ message: 'Production reversed successfully.' })
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : 'Error' },
      { status: 500 }
    )
  }
}
