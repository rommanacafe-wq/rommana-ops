'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/utils/supabase/client'
import StaffNav from '@/components/StaffNav'
import { useStaff } from '@/lib/useStaff'
import { fmtQty } from '@/lib/ops'

type Recipe = {
  id: string
  name: string
  recipe_type: string
  category: string | null
  yield_quantity: number
  yield_unit: string
  prep_time_minutes: number | null
  shelf_life_days: number | null
  internal_notes: string | null
  recipe_ingredients: { id: string; quantity: number; unit: string; notes: string | null; is_optional: boolean; inventory_items: { name: string } | null }[]
  recipe_steps: { id: string; step_number: number; step_title: string | null; instruction: string; time_minutes: number | null; quality_note: string | null }[]
}

const typeLabel: Record<string, string> = {
  prep_batch: 'Prep batch',
  food: 'Food',
  dessert: 'Dessert',
  catering_tray: 'Catering tray',
  event_prep_item: 'Event prep',
}

// Read-only, tablet-friendly view of the back-of-house recipes (replaces the notes app).
export default function KitchenPage() {
  const supabase = useMemo(() => createClient(), [])
  const { isManager, loading: staffLoading } = useStaff()
  const [recipes, setRecipes] = useState<Recipe[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState<Recipe | null>(null)
  const [mult, setMult] = useState(1)

  useEffect(() => {
    if (staffLoading) return
    ;(async () => {
      const { data } = await supabase
        .from('recipes')
        .select(
          `id, name, recipe_type, category, yield_quantity, yield_unit, prep_time_minutes, shelf_life_days, internal_notes,
           recipe_ingredients ( id, quantity, unit, notes, is_optional, inventory_items ( name ) ),
           recipe_steps ( id, step_number, step_title, instruction, time_minutes, quality_note )`
        )
        .neq('recipe_type', 'drink')
        .eq('is_active', true)
        .order('name')
      setRecipes(
        ((data as any[]) ?? []).map((r) => ({
          ...r,
          recipe_ingredients: (r.recipe_ingredients ?? []).map((i: any) => ({
            ...i,
            inventory_items: Array.isArray(i.inventory_items) ? i.inventory_items[0] ?? null : i.inventory_items,
          })),
          recipe_steps: [...(r.recipe_steps ?? [])].sort((a: any, b: any) => a.step_number - b.step_number),
        }))
      )
      setLoading(false)
    })()
  }, [staffLoading, supabase])

  const filtered = recipes.filter((r) => r.name.toLowerCase().includes(search.trim().toLowerCase()))
  const groups = filtered.reduce<Record<string, Recipe[]>>((acc, r) => {
    const k = `${typeLabel[r.recipe_type] || r.recipe_type}${r.category ? ` · ${r.category}` : ''}`
    ;(acc[k] ||= []).push(r)
    return acc
  }, {})

  return (
    <main className="min-h-screen bg-[#f7f1e8] p-4 md:p-6">
      <div className="mx-auto max-w-5xl">
        <StaffNav />
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-3xl font-semibold text-[#2a1a1a]">Kitchen recipes</h1>
            <p className="text-sm text-[#6b5a52]">Tap a recipe. Use ×½, ×2… to scale the amounts for the batch you’re making.</p>
          </div>
          <div className="flex gap-2">
            <Link href="/production" className="rounded-xl bg-[#620b0b] px-4 py-2 text-sm font-bold text-white">
              Log a batch
            </Link>
            {isManager && (
              <Link href="/recipes" className="rounded-xl border border-[#620b0b] px-4 py-2 text-sm font-bold text-[#620b0b]">
                Edit recipes
              </Link>
            )}
          </div>
        </div>
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Find a recipe…"
          className="mb-4 w-full rounded-2xl border border-[#d9cbbd] bg-white px-4 py-3"
        />

        {loading ? (
          <p>Loading…</p>
        ) : (
          Object.entries(groups).map(([g, rows]) => (
            <section key={g} className="mb-5">
              <h2 className="mb-2 text-sm font-bold uppercase tracking-[0.15em] text-[#6b5a52]">{g}</h2>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
                {rows.map((r) => (
                  <button
                    key={r.id}
                    onClick={() => {
                      setSelected(r)
                      setMult(1)
                    }}
                    className="rounded-3xl border border-[#e7ddd1] bg-white p-4 text-left shadow-sm hover:shadow-md"
                  >
                    <p className="text-lg font-semibold leading-tight">{r.name}</p>
                    <p className="mt-1 text-xs text-[#6b5a52]">
                      Makes {fmtQty(r.yield_quantity)} {r.yield_unit}
                      {r.recipe_steps.length === 0 && ' · no steps yet'}
                    </p>
                  </button>
                ))}
              </div>
            </section>
          ))
        )}
      </div>

      {selected && (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/40 md:items-center" onClick={() => setSelected(null)}>
          <div className="max-h-[94vh] w-full max-w-3xl overflow-y-auto rounded-t-3xl bg-white p-6 md:rounded-3xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs uppercase tracking-[0.2em] text-[#620b0b]">{typeLabel[selected.recipe_type] || selected.recipe_type}</p>
                <h2 className="text-3xl font-semibold">{selected.name}</h2>
                <p className="text-sm text-[#6b5a52]">
                  Makes {fmtQty(selected.yield_quantity * mult)} {selected.yield_unit}
                  {selected.prep_time_minutes ? ` · ${selected.prep_time_minutes} min` : ''}
                  {selected.shelf_life_days ? ` · keeps ${selected.shelf_life_days} day${selected.shelf_life_days === 1 ? '' : 's'}` : ''}
                </p>
              </div>
              <button onClick={() => setSelected(null)} className="rounded-full bg-[#f7f1e8] px-4 py-2 text-lg">
                ✕
              </button>
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              {[0.5, 1, 2, 3, 4].map((m) => (
                <button
                  key={m}
                  onClick={() => setMult(m)}
                  className={`rounded-2xl px-5 py-2 text-lg font-semibold ${mult === m ? 'bg-[#620b0b] text-white' : 'bg-[#f7f1e8]'}`}
                >
                  ×{m === 0.5 ? '½' : m}
                </button>
              ))}
            </div>

            {selected.internal_notes && <p className="mt-4 rounded-2xl bg-amber-50 p-3 text-sm text-amber-900">{selected.internal_notes}</p>}

            <h3 className="mt-5 text-sm font-bold uppercase tracking-[0.15em] text-[#6b5a52]">Ingredients</h3>
            <ul className="mt-2 divide-y divide-[#f1e9df] rounded-2xl border border-[#eee6df]">
              {selected.recipe_ingredients.map((i) => (
                <li key={i.id} className="flex justify-between gap-3 p-3 text-lg">
                  <span>
                    {i.inventory_items?.name ?? 'Item'}
                    {i.is_optional && <span className="ml-2 text-xs text-[#6b5a52]">(optional)</span>}
                    {i.notes && <span className="block text-xs text-[#6b5a52]">{i.notes}</span>}
                  </span>
                  <span className="font-semibold text-[#620b0b]">
                    {fmtQty(i.quantity * mult)} {i.unit}
                  </span>
                </li>
              ))}
            </ul>

            <h3 className="mt-5 text-sm font-bold uppercase tracking-[0.15em] text-[#6b5a52]">Method</h3>
            {selected.recipe_steps.length === 0 ? (
              <p className="mt-2 text-sm text-[#6b5a52]">
                No steps written yet.{isManager && ' Add them in Recipes → Edit so the team doesn’t need the tablet notes.'}
              </p>
            ) : (
              <ol className="mt-2 space-y-3">
                {selected.recipe_steps.map((s) => (
                  <li key={s.id} className="flex gap-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#620b0b] text-sm font-bold text-white">
                      {s.step_number}
                    </span>
                    <div>
                      {s.step_title && <p className="font-semibold">{s.step_title}</p>}
                      <p className="text-lg leading-snug">{s.instruction}</p>
                      {(s.time_minutes || s.quality_note) && (
                        <p className="text-sm text-[#6b5a52]">
                          {s.time_minutes ? `${s.time_minutes} min. ` : ''}
                          {s.quality_note}
                        </p>
                      )}
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>
      )}
    </main>
  )
}
