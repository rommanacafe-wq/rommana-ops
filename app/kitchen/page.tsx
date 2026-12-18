'use client'

import { useEffect, useMemo, useState } from 'react'
import { createClient } from '@/utils/supabase/client'
import StaffNav from '@/components/StaffNav'
import { useStaff } from '@/lib/useStaff'
import { fmtQty } from '@/lib/ops'
import { amountInItemUnits } from '@/lib/units'
import { PANS, PIECE_SIZES, panByKey, niceNumber, piecesPerPan, cutPlan } from '@/lib/pans'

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
  pan_size: string | null
  output_inventory_item_id: string | null
  recipe_ingredients: Ingredient[]
  recipe_steps: { id: string; step_number: number; step_title: string | null; instruction: string; time_minutes: number | null; quality_note: string | null }[]
}

type Ingredient = {
  id: string
  inventory_item_id: string | null
  quantity: number
  unit: string
  notes: string | null
  is_optional: boolean
  display_amount: string | null
  size_label: string | null
  inventory_items: { name: string } | null
}

// Amount text for a scaled ingredient: whole grams/ml once it's big, kitchen fractions for counts.
function amountText(q: number, unit: string) {
  const u = unit.toLowerCase()
  if ((u === 'g' || u === 'ml') && q >= 20) return `${Math.round(q)} ${unit}`
  if (u === 'kg' || u === 'l') return `${Math.round(q * 100) / 100} ${unit}`
  return `${niceNumber(q)} ${unit}`
}

const typeLabel: Record<string, string> = {
  prep_batch: 'Prep batch',
  food: 'Food',
  dessert: 'Dessert',
  catering_tray: 'Catering tray',
  wholesale: 'Wholesale',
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
  // How to scale: by batches, by how many pieces you want, or by tray size
  const [mode, setMode] = useState<'batch' | 'pieces' | 'tray'>('batch')
  const [piecesDraft, setPiecesDraft] = useState('')
  const [pieceSize, setPieceSize] = useState('') // '' = recipe pieces, else inches (e.g. '2' = 2×2)
  const [trayKey, setTrayKey] = useState('')
  const [openSubs, setOpenSubs] = useState<Record<string, boolean>>({})

  useEffect(() => {
    if (staffLoading) return
    ;(async () => {
      const { data } = await supabase
        .from('recipes')
        .select(
          `id, name, recipe_type, category, yield_quantity, yield_unit, prep_time_minutes, shelf_life_days, internal_notes, pan_size, output_inventory_item_id,
           recipe_ingredients ( id, inventory_item_id, quantity, unit, notes, is_optional, display_amount, size_label, inventory_items ( name ) ),
           recipe_steps ( id, step_number, step_title, instruction, time_minutes, quality_note )`
        )
        .neq('recipe_type', 'drink')
        .eq('is_active', true)
        .order('name')
      setRecipes(
        ((data as any[]) ?? []).map((r) => ({
          ...r,
          yield_quantity: Number(r.yield_quantity) || 1,
          recipe_ingredients: (r.recipe_ingredients ?? []).map((i: any) => ({
            ...i,
            quantity: Number(i.quantity),
            inventory_items: Array.isArray(i.inventory_items) ? i.inventory_items[0] ?? null : i.inventory_items,
          })),
          recipe_steps: [...(r.recipe_steps ?? [])].sort((a: any, b: any) => a.step_number - b.step_number),
        }))
      )
      setLoading(false)
    })()
  }, [staffLoading, supabase])

  // links like /kitchen?recipe=<id>&batches=2 (from the "To prep" list on the home page)
  useEffect(() => {
    if (!recipes.length || selected) return
    try {
      const q = new URLSearchParams(window.location.search)
      const r = recipes.find((x) => x.id === q.get('recipe'))
      if (r) {
        open(r)
        const b = Number(q.get('batches'))
        if (b > 0) setMult(b)
      }
    } catch {
      /* ignore */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recipes])

  function open(r: Recipe) {
    setSelected(r)
    setMult(1)
    setMode('batch')
    setPiecesDraft('')
    setPieceSize('')
    setTrayKey('')
    setOpenSubs({})
  }

  // The prep batch that makes a stock item (e.g. Almond Filling for "Almond Filling" stock)
  const madeBy = (itemId: string | null) => (itemId ? recipes.find((x) => x.output_inventory_item_id === itemId) ?? null : null)

  const basePan = panByKey(selected?.pan_size)
  // pieces one batch gives: the recipe's own count, or a set square size cut from its tray
  const sizedPerBatch = basePan && Number(pieceSize) > 0 ? piecesPerPan(basePan, Number(pieceSize)) : 0
  const perBatch = sizedPerBatch || (selected?.yield_quantity ?? 1)
  const factor = !selected
    ? 1
    : mode === 'pieces'
      ? Number(piecesDraft) > 0
        ? Number(piecesDraft) / perBatch
        : 1
      : mode === 'tray'
        ? basePan && panByKey(trayKey)
          ? panByKey(trayKey)!.area / basePan.area
          : 1
        : mult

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
            <p className="text-sm text-[#6b5a52]">Tap a recipe, then scale it by batches, by how many pieces you need, or by tray size.</p>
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
          Object.entries(groups).sort(([a], [b]) => (b.includes("Seasonal") ? 1 : 0) - (a.includes("Seasonal") ? 1 : 0)).map(([g, rows]) => (
            <section key={g} className="mb-5">
              <h2 className="mb-2 text-sm font-bold uppercase tracking-[0.15em] text-[#6b5a52]">{g}</h2>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
                {rows.map((r) => (
                  <button
                    key={r.id}
                    onClick={() => open(r)}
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
                  Makes {niceNumber(selected.yield_quantity * factor)} {selected.yield_unit}
                  {mode === 'tray' && panByKey(trayKey) ? ` · ${panByKey(trayKey)!.label}` : basePan && factor === 1 ? ` · ${basePan.label}` : ''}
                  {selected.prep_time_minutes ? ` · ${selected.prep_time_minutes} min` : ''}
                  {selected.shelf_life_days ? ` · keeps ${selected.shelf_life_days} day${selected.shelf_life_days === 1 ? '' : 's'}` : ''}
                </p>
              </div>
              <button onClick={() => setSelected(null)} className="rounded-full bg-[#f7f1e8] px-4 py-2 text-lg">
                ✕
              </button>
            </div>

            <div className="mt-4 rounded-2xl bg-[#f7f1e8] p-3">
              <div className="mb-2 flex flex-wrap gap-1 text-sm font-semibold">
                {(
                  [
                    ['batch', 'Batches'],
                    ['pieces', `How many ${selected.yield_unit}`],
                    ...(basePan ? [['tray', 'Tray size']] : []),
                  ] as [typeof mode, string][]
                ).map(([k, label]) => (
                  <button
                    key={k}
                    onClick={() => setMode(k)}
                    className={`rounded-full px-3 py-1 ${mode === k ? 'bg-[#2a1a1a] text-white' : 'bg-white'}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {mode === 'batch' && (
                <div className="flex flex-wrap gap-2">
                  {[0.5, 1, 1.5, 2, 3, 4].map((m) => (
                    <button
                      key={m}
                      onClick={() => setMult(m)}
                      className={`rounded-2xl px-5 py-2 text-lg font-semibold ${mult === m ? 'bg-[#620b0b] text-white' : 'bg-white'}`}
                    >
                      ×{niceNumber(m)}
                    </button>
                  ))}
                </div>
              )}
              {mode === 'pieces' && basePan && (
                <div className="mb-2">
                  <div className="flex flex-wrap gap-1 text-sm font-semibold">
                    {PIECE_SIZES.map((ps) => (
                      <button
                        key={ps.key}
                        onClick={() => setPieceSize(ps.key)}
                        className={`rounded-full px-3 py-1 ${pieceSize === ps.key ? 'bg-[#620b0b] text-white' : 'bg-white'}`}
                      >
                        {ps.key ? ps.label : `Recipe pieces (${fmtQty(selected.yield_quantity)})`}
                      </button>
                    ))}
                  </div>
                  {sizedPerBatch > 0 && (
                    <p className="mt-1 text-sm text-[#6b5a52]">
                      A {basePan.label.toLowerCase()} cuts {sizedPerBatch} pieces at {pieceSize}×{pieceSize} in
                      {cutPlan(basePan, Number(pieceSize)) ? ` (${cutPlan(basePan, Number(pieceSize))})` : ''}.
                    </p>
                  )}
                </div>
              )}
              {mode === 'pieces' && (
                <label className="flex flex-wrap items-center gap-2 text-lg">
                  I want to make
                  <input
                    autoFocus
                    inputMode="decimal"
                    value={piecesDraft}
                    onChange={(e) => setPiecesDraft(e.target.value)}
                    placeholder={fmtQty(perBatch)}
                    className="w-28 rounded-xl border border-[#d9cbbd] bg-white px-3 py-2 text-right font-semibold"
                  />
                  {selected.yield_unit}
                  {Number(piecesDraft) > 0 && (
                    <span className="text-sm text-[#6b5a52]">
                      = {niceNumber(factor)} batch{factor === 1 ? '' : 'es'}
                      {sizedPerBatch > 0 ? ` · bake ${Math.ceil(factor - 1e-9)} ${basePan!.label.toLowerCase().replace(/ \(.*\)/, '')}${Math.ceil(factor - 1e-9) === 1 ? '' : 's'}` : ''}
                    </span>
                  )}
                </label>
              )}
              {mode === 'tray' && basePan && (
                <div>
                  <p className="mb-2 text-sm text-[#6b5a52]">1 batch fills a {basePan.label.toLowerCase()}. Make it for:</p>
                  <div className="flex flex-wrap gap-2">
                    {PANS.map((p) => (
                      <button
                        key={p.key}
                        onClick={() => setTrayKey(p.key)}
                        className={`rounded-2xl px-3 py-2 text-sm font-semibold ${trayKey === p.key ? 'bg-[#620b0b] text-white' : 'bg-white'}`}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                  {panByKey(trayKey) && (
                    <p className="mt-2 text-sm text-[#6b5a52]">
                      = {niceNumber(factor)} batch{factor === 1 ? '' : 'es'} · about {niceNumber(selected.yield_quantity * factor)} {selected.yield_unit}
                    </p>
                  )}
                </div>
              )}
              {!basePan && isManager && ['dessert', 'food', 'prep_batch', 'catering_tray'].includes(selected.recipe_type) && (
                <p className="mt-2 text-xs text-[#6b5a52]">Baked in a tray? Set the tray in Edit recipes to scale by tray size.</p>
              )}
            </div>

            {selected.internal_notes && <p className="mt-4 rounded-2xl bg-amber-50 p-3 text-sm text-amber-900">{selected.internal_notes}</p>}

            <h3 className="mt-5 text-sm font-bold uppercase tracking-[0.15em] text-[#6b5a52]">Ingredients</h3>
            <ul className="mt-2 divide-y divide-[#f1e9df] rounded-2xl border border-[#eee6df]">
              {selected.recipe_ingredients.map((i) => {
                const q = i.quantity * factor
                const sub = madeBy(i.inventory_item_id)
                const needInSub = sub ? amountInItemUnits({ unit: sub.yield_unit }, q, i.unit) : null
                const subFactor = sub && needInSub !== null ? needInSub / sub.yield_quantity : null
                const isOpen = openSubs[i.id]
                return (
                  <li key={i.id} className="p-3 text-lg">
                    <div className="flex justify-between gap-3">
                      <span>
                        {i.inventory_items?.name ?? 'Item'}
                        {i.size_label && <span className="ml-2 text-xs text-[#6b5a52]">({i.size_label})</span>}
                        {i.is_optional && <span className="ml-2 text-xs text-[#6b5a52]">(optional)</span>}
                        {i.notes && <span className="block text-xs text-[#6b5a52]">{i.notes}</span>}
                      </span>
                      <span className="text-right font-semibold text-[#620b0b]">
                        {factor === 1 && i.display_amount ? i.display_amount : amountText(q, i.unit)}
                        {factor !== 1 && i.display_amount && (
                          <span className="block text-xs font-normal text-[#6b5a52]">1 batch: {i.display_amount}</span>
                        )}
                      </span>
                    </div>
                    {sub && subFactor !== null && (
                      <div className="mt-2">
                        <button
                          onClick={() => setOpenSubs((o) => ({ ...o, [i.id]: !o[i.id] }))}
                          className="rounded-full bg-[#f7f1e8] px-3 py-1 text-sm font-semibold text-[#620b0b]"
                        >
                          {isOpen ? '▾' : '▸'} Make {niceNumber(subFactor)} batch{subFactor === 1 ? '' : 'es'} of {sub.name}
                        </button>
                        {isOpen && (
                          <ul className="mt-2 space-y-1 rounded-xl border border-[#eee6df] bg-[#fcfaf7] p-3 text-base">
                            {sub.recipe_ingredients.map((si) => (
                              <li key={si.id} className="flex justify-between gap-3">
                                <span>{si.inventory_items?.name ?? 'Item'}</span>
                                <span className="font-semibold">{amountText(si.quantity * subFactor, si.unit)}</span>
                              </li>
                            ))}
                            <li className="pt-1 text-xs text-[#6b5a52]">
                              Makes {amountText(sub.yield_quantity * subFactor, sub.yield_unit)}. Open “{sub.name}” for the method.
                            </li>
                          </ul>
                        )}
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>

            <h3 className="mt-5 text-sm font-bold uppercase tracking-[0.15em] text-[#6b5a52]">Method</h3>
            {factor !== 1 && <p className="mt-1 text-xs text-[#6b5a52]">Any amounts written in the steps are for 1 batch.</p>}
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
