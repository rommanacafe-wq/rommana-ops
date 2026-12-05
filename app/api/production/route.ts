import { createClient } from '@/utils/supabase/server'

// Production is handled by the produce_recipe database function so that every
// ingredient deduction, the prep-batch output and the history row are saved
// together, with the same unit rules used by the bar and the stock count.
export async function POST(req: Request) {
  try {
    const supabase = await createClient()
    const body = await req.json()

    const recipeId = String(body.recipe_id ?? '').trim()
    const productionQuantity = Number(body.production_quantity ?? 0)
    const notes = String(body.notes ?? '').trim()

    if (!recipeId || Number.isNaN(productionQuantity) || productionQuantity <= 0) {
      return Response.json(
        { error: 'Recipe ID and a valid production quantity are required.' },
        { status: 400 }
      )
    }

    const { data, error } = await supabase.rpc('produce_recipe', {
      p_recipe_id: recipeId,
      p_quantity: productionQuantity,
      p_notes: notes || null,
    })

    if (error) {
      return Response.json({ error: error.message }, { status: 400 })
    }

    return Response.json({
      message: 'Production successful',
      log_id: data?.log_id ?? null,
      warnings: data?.warnings ?? [],
    })
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : 'Error' },
      { status: 500 }
    )
  }
}
