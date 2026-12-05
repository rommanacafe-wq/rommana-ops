'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/utils/supabase/client'
import StaffNav from '@/components/StaffNav'
import { useStaff } from '@/lib/useStaff'
import { fmtQty } from '@/lib/ops'

type Ingredient = {
  id: string
  quantity: number
  unit: string
  size_label: string | null
  is_optional: boolean
  notes: string | null
  display_amount: string | null
  inventory_items: { name: string } | null
}

type Step = {
  id: string
  step_number: number
  step_title: string | null
  instruction: string
  quality_note: string | null
}

type Drink = {
  id: string
  name: string
  category: string | null
  sizes: string[]
  bar_notes: string | null
  show_on_bar: boolean
  display_order: number
  image_url: string | null
  recipe_ingredients: Ingredient[]
  recipe_steps: Step[]
}

// Shown when a drink has no photo yet
const categoryLook: Record<string, { emoji: string; bg: string }> = {
  'Signature Coffee': { emoji: '☕', bg: 'bg-[#efe3d3]' },
  Lattes: { emoji: '🥛', bg: 'bg-[#f3e6d8]' },
  'Arabi Lattes': { emoji: '🌿', bg: 'bg-[#e8eddc]' },
  Matchas: { emoji: '🍵', bg: 'bg-[#e1edd9]' },
  Refreshers: { emoji: '🍹', bg: 'bg-[#fbe0e0]' },
  'Tea Selection': { emoji: '🫖', bg: 'bg-[#f2e5d0]' },
}
const look = (c: string | null) => categoryLook[c || ''] || { emoji: '☕', bg: 'bg-[#f1e9df]' }

// Recipe cards for the bar. Read-only: nothing here changes stock.
export default function BarPage() {
  const supabase = useMemo(() => createClient(), [])
  const { isManager, loading: staffLoading } = useStaff()

  const [drinks, setDrinks] = useState<Drink[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [category, setCategory] = useState('All')
  const [search, setSearch] = useState('')
  const [showDrafts, setShowDrafts] = useState(false)
  const [selected, setSelected] = useState<Drink | null>(null)
  const [size, setSize] = useState<string | null>(null)

  const loadDrinks = useCallback(async () => {
    const { data, error } = await supabase
      .from('recipes')
      .select(
        `id, name, category, sizes, bar_notes, show_on_bar, display_order, image_url,
         recipe_ingredients ( id, quantity, unit, size_label, is_optional, notes, display_amount,
           inventory_items ( name ) ),
         recipe_steps ( id, step_number, step_title, instruction, quality_note )`
      )
      .eq('recipe_type', 'drink')
      .eq('is_active', true)
      .order('display_order', { ascending: true })
      .order('name', { ascending: true })
    if (error) setError(error.message)
    setDrinks(
      ((data as any[]) ?? []).map((d) => ({
        ...d,
        sizes: d.sizes ?? [],
        recipe_ingredients: (d.recipe_ingredients ?? []).map((i: any) => ({
          ...i,
          inventory_items: Array.isArray(i.inventory_items) ? i.inventory_items[0] ?? null : i.inventory_items,
        })),
        recipe_steps: [...(d.recipe_steps ?? [])].sort((a: Step, b: Step) => a.step_number - b.step_number),
      }))
    )
    setLoading(false)
  }, [supabase])

  useEffect(() => {
    if (!staffLoading) loadDrinks()
  }, [staffLoading, loadDrinks])

  const visible = drinks.filter((d) => d.show_on_bar || (isManager && showDrafts))
  const categories = ['All', ...Array.from(new Set(visible.map((d) => d.category || 'Other')))]
  const filtered = visible.filter(
    (d) =>
      (category === 'All' || (d.category || 'Other') === category) &&
      d.name.toLowerCase().includes(search.trim().toLowerCase())
  )
  const draftCount = drinks.filter((d) => !d.show_on_bar).length

  function open(d: Drink) {
    setSelected(d)
    setSize(d.sizes.length ? d.sizes[0] : null)
  }

  // Cups and lids don't need to be on the barista's card
  const isPackaging = (name?: string) => !!name && /cups?\b|lids?\b/i.test(name)
  const ingredientsForSize = (selected?.recipe_ingredients ?? []).filter(
    (i) => (!i.size_label || !size || i.size_label === size) && !isPackaging(i.inventory_items?.name)
  )

  return (
    <main className="min-h-screen bg-[#f7f1e8] p-4 md:p-6">
      <div className="mx-auto max-w-6xl">
        <StaffNav />

        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-3xl font-semibold text-[#2a1a1a]">Bar</h1>
            <p className="text-sm text-[#6b5a52]">Tap a drink, pick the size, follow the steps.</p>
          </div>
          {isManager && (
            <Link href="/bar/manage" className="rounded-xl bg-[#620b0b] px-4 py-2 text-sm font-bold text-white">
              Edit drinks & photos
            </Link>
          )}
        </div>

        {isManager && draftCount > 0 && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
            <span>
              {draftCount} drink{draftCount === 1 ? ' is' : 's are'} hidden from baristas (switch on “Show on bar” in Edit drinks).
            </span>
            <label className="flex items-center gap-2 font-semibold">
              <input type="checkbox" checked={showDrafts} onChange={(e) => setShowDrafts(e.target.checked)} />
              Preview hidden drinks
            </label>
          </div>
        )}

        {error && <p className="mb-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}

        <div className="mb-4 flex flex-wrap gap-2">
          {categories.map((c) => (
            <button
              key={c}
              onClick={() => setCategory(c)}
              className={`rounded-full px-5 py-2 text-base font-semibold ${
                category === c ? 'bg-[#620b0b] text-white' : 'bg-white text-[#2a1a1a] shadow-sm'
              }`}
            >
              {c}
            </button>
          ))}
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search drinks…"
            className="ml-auto min-w-[180px] rounded-full border border-[#d9cbbd] bg-white px-4 py-2"
          />
        </div>

        {loading || staffLoading ? (
          <p className="text-[#6b5a52]">Loading drinks…</p>
        ) : filtered.length === 0 ? (
          <div className="rounded-3xl bg-white p-8 text-center text-[#6b5a52] shadow-sm">
            {visible.length === 0 ? 'No drinks set up yet — ask a manager.' : 'No drinks match.'}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {filtered.map((d) => {
              const lk = look(d.category)
              return (
                <button
                  key={d.id}
                  onClick={() => open(d)}
                  className="relative overflow-hidden rounded-3xl border border-[#e7ddd1] bg-white text-left shadow-sm transition active:scale-[0.98] hover:shadow-md"
                >
                  {d.image_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={d.image_url} alt={d.name} className="aspect-square w-full object-cover" loading="lazy" />
                  ) : (
                    <div className={`flex aspect-square w-full items-center justify-center text-6xl ${lk.bg}`}>{lk.emoji}</div>
                  )}
                  <div className="p-3">
                    <p className="text-[11px] uppercase tracking-[0.15em] text-[#620b0b]">{d.category || 'Drink'}</p>
                    <p className="text-lg font-semibold leading-tight text-[#2a1a1a]">{d.name}</p>
                  </div>
                  {!d.show_on_bar && (
                    <span className="absolute right-2 top-2 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                      HIDDEN
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        )}
      </div>

      {selected && (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/40 md:items-center" onClick={() => setSelected(null)}>
          <div
            className="max-h-[94vh] w-full max-w-2xl overflow-y-auto rounded-t-3xl bg-white shadow-xl md:rounded-3xl"
            onClick={(e) => e.stopPropagation()}
          >
            {selected.image_url && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={selected.image_url} alt={selected.name} className="h-56 w-full object-cover md:h-72" />
            )}
            <div className="p-6">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs uppercase tracking-[0.2em] text-[#620b0b]">{selected.category || 'Drink'}</p>
                  <h2 className="text-3xl font-semibold text-[#2a1a1a]">{selected.name}</h2>
                </div>
                <button onClick={() => setSelected(null)} className="rounded-full bg-[#f7f1e8] px-4 py-2 text-lg">
                  ✕
                </button>
              </div>

              {selected.sizes.length > 0 && (
                <div className="mt-4 flex flex-wrap gap-2">
                  {selected.sizes.map((s) => (
                    <button
                      key={s}
                      onClick={() => setSize(s)}
                      className={`rounded-2xl px-5 py-3 text-lg font-semibold ${
                        size === s ? 'bg-[#620b0b] text-white' : 'bg-[#f7f1e8] text-[#2a1a1a]'
                      }`}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              )}

              {selected.bar_notes && <p className="mt-4 rounded-2xl bg-amber-50 p-3 text-sm text-amber-900">{selected.bar_notes}</p>}

              <h3 className="mt-5 text-sm font-bold uppercase tracking-[0.15em] text-[#6b5a52]">What goes in</h3>
              <ul className="mt-2 divide-y divide-[#f1e9df] rounded-2xl border border-[#eee6df]">
                {ingredientsForSize.length === 0 && <li className="p-3 text-sm text-[#6b5a52]">No ingredients listed yet.</li>}
                {ingredientsForSize.map((i) => (
                  <li key={i.id} className="flex items-center justify-between gap-3 p-3 text-lg">
                    <span>
                      {i.inventory_items?.name?.replace(/ \(house-made\)/i, '') ?? 'Item'}
                      {i.is_optional && <span className="ml-2 text-xs text-[#6b5a52]">(optional)</span>}
                      {i.notes && <span className="block text-xs text-[#6b5a52]">{i.notes}</span>}
                    </span>
                    <span className="text-right font-semibold text-[#620b0b]">
                      {i.display_amount || `${fmtQty(i.quantity)} ${i.unit}`}
                    </span>
                  </li>
                ))}
              </ul>

              <h3 className="mt-5 text-sm font-bold uppercase tracking-[0.15em] text-[#6b5a52]">How to make it</h3>
              <ol className="mt-2 space-y-3 pb-2">
                {selected.recipe_steps.length === 0 && <li className="text-sm text-[#6b5a52]">No steps yet.</li>}
                {selected.recipe_steps.map((s) => (
                  <li key={s.id} className="flex gap-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#620b0b] text-sm font-bold text-white">
                      {s.step_number}
                    </span>
                    <div>
                      {s.step_title && <p className="font-semibold text-[#2a1a1a]">{s.step_title}</p>}
                      <p className="text-lg leading-snug text-[#2a1a1a]">{s.instruction}</p>
                      {s.quality_note && <p className="text-sm text-[#6b5a52]">{s.quality_note}</p>}
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </div>
      )}
    </main>
  )
}
