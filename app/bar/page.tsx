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
  inventory_items: { name: string; current_quantity: number; unit: string; reorder_level: number } | null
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
  selling_price: number | null
  recipe_ingredients: Ingredient[]
  recipe_steps: Step[]
}

type DrinkLog = {
  id: string
  recipe_name: string
  size_label: string | null
  quantity: number
  made_by_first_name: string | null
  created_at: string
  undone_at: string | null
}

type Warning = { item?: string; note?: string }

export default function BarPage() {
  const supabase = useMemo(() => createClient(), [])
  const { isManager, loading: staffLoading } = useStaff()

  const [drinks, setDrinks] = useState<Drink[]>([])
  const [logs, setLogs] = useState<DrinkLog[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [category, setCategory] = useState('All')
  const [search, setSearch] = useState('')
  const [showDrafts, setShowDrafts] = useState(false)

  const [selected, setSelected] = useState<Drink | null>(null)
  const [size, setSize] = useState<string | null>(null)
  const [qty, setQty] = useState(1)
  const [saving, setSaving] = useState(false)
  const [toast, setToast] = useState<{ text: string; logId?: string; warnings?: Warning[] } | null>(null)

  const loadDrinks = useCallback(async () => {
    const { data, error } = await supabase
      .from('recipes')
      .select(
        `id, name, category, sizes, bar_notes, show_on_bar, display_order, selling_price,
         recipe_ingredients ( id, quantity, unit, size_label, is_optional, notes, display_amount,
           inventory_items ( name, current_quantity, unit, reorder_level ) ),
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

  const loadLogs = useCallback(async () => {
    const start = new Date()
    start.setHours(0, 0, 0, 0)
    const { data } = await supabase
      .from('drink_logs')
      .select('id, recipe_name, size_label, quantity, made_by_first_name, created_at, undone_at')
      .gte('created_at', start.toISOString())
      .order('created_at', { ascending: false })
      .limit(200)
    setLogs((data as DrinkLog[]) ?? [])
  }, [supabase])

  useEffect(() => {
    if (staffLoading) return
    loadDrinks()
    loadLogs()
  }, [staffLoading, loadDrinks, loadLogs])

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), toast.warnings?.length ? 12000 : 7000)
    return () => clearTimeout(t)
  }, [toast])

  const visible = drinks.filter((d) => d.show_on_bar || (isManager && showDrafts))
  const categories = ['All', ...Array.from(new Set(visible.map((d) => d.category || 'Other')))]
  const filtered = visible.filter(
    (d) =>
      (category === 'All' || (d.category || 'Other') === category) &&
      d.name.toLowerCase().includes(search.trim().toLowerCase())
  )
  const draftCount = drinks.filter((d) => !d.show_on_bar).length

  const todayCount = logs.filter((l) => !l.undone_at).reduce((s, l) => s + l.quantity, 0)

  function open(d: Drink) {
    setSelected(d)
    setSize(d.sizes.length ? d.sizes[0] : null)
    setQty(1)
  }

  const ingredientsForSize = (selected?.recipe_ingredients ?? []).filter(
    (i) => !i.size_label || !size || i.size_label === size
  )

  async function makeIt() {
    if (!selected) return
    setSaving(true)
    const { data, error } = await supabase.rpc('make_drink', {
      p_recipe_id: selected.id,
      p_size: size,
      p_quantity: qty,
    })
    setSaving(false)
    if (error) {
      setToast({ text: `Couldn't save: ${error.message}` })
      return
    }
    const warnings: Warning[] = (data?.warnings ?? []).filter((w: Warning) => w.note)
    setToast({
      text: `✓ ${qty} × ${selected.name}${size ? ` (${size})` : ''} recorded`,
      logId: data?.log_id,
      warnings,
    })
    setSelected(null)
    loadLogs()
    loadDrinks()
  }

  async function undo(logId: string) {
    const { error } = await supabase.rpc('undo_drink', { p_log_id: logId })
    if (error) {
      setToast({ text: `Couldn't undo: ${error.message}` })
      return
    }
    setToast({ text: 'Undone — stock put back.' })
    loadLogs()
    loadDrinks()
  }

  // Tally of today's drinks
  const tally = Object.entries(
    logs
      .filter((l) => !l.undone_at)
      .reduce<Record<string, number>>((acc, l) => {
        const k = `${l.recipe_name}${l.size_label ? ` ${l.size_label}` : ''}`
        acc[k] = (acc[k] || 0) + l.quantity
        return acc
      }, {})
  ).sort((a, b) => b[1] - a[1])

  return (
    <main className="min-h-screen bg-[#f7f1e8] p-4 md:p-6">
      <div className="mx-auto max-w-6xl">
        <StaffNav />

        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-3xl font-semibold text-[#2a1a1a]">Bar</h1>
            <p className="text-sm text-[#6b5a52]">
              Tap a drink to see how to make it. Press <b>Made it</b> after you hand it over — stock updates automatically.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="rounded-full bg-white px-4 py-2 text-sm font-semibold text-[#620b0b] shadow-sm">
              {todayCount} drinks today
            </span>
            {isManager && (
              <Link
                href="/bar/manage"
                className="rounded-xl bg-[#620b0b] px-4 py-2 text-sm font-bold text-white"
              >
                Edit drinks
              </Link>
            )}
          </div>
        </div>

        {isManager && draftCount > 0 && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
            <span>
              {draftCount} drink{draftCount === 1 ? ' is' : 's are'} hidden from baristas until you check the recipe and turn on
              “Show on bar”.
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
            {visible.length === 0
              ? isManager
                ? 'No drinks on the bar yet. Tap “Edit drinks” to check the starter recipes and switch them on.'
                : 'No drinks set up yet — ask a manager.'
              : 'No drinks match.'}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {filtered.map((d) => (
              <button
                key={d.id}
                onClick={() => open(d)}
                className="relative flex min-h-[110px] flex-col justify-between rounded-3xl border border-[#e7ddd1] bg-white p-4 text-left shadow-sm transition active:scale-[0.98] hover:shadow-md"
              >
                <span className="text-xs uppercase tracking-[0.15em] text-[#620b0b]">{d.category || 'Drink'}</span>
                <span className="mt-1 text-xl font-semibold leading-tight text-[#2a1a1a]">{d.name}</span>
                <span className="mt-2 text-xs text-[#6b5a52]">{d.sizes.length ? d.sizes.join(' · ') : 'One size'}</span>
                {!d.show_on_bar && (
                  <span className="absolute right-3 top-3 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                    HIDDEN
                  </span>
                )}
              </button>
            ))}
          </div>
        )}

        {/* Today */}
        <section className="mt-8 grid gap-4 md:grid-cols-2">
          <div className="rounded-3xl border border-[#e7ddd1] bg-white p-5 shadow-sm">
            <h2 className="text-lg font-semibold text-[#2a1a1a]">Made today</h2>
            {tally.length === 0 ? (
              <p className="mt-2 text-sm text-[#6b5a52]">Nothing yet.</p>
            ) : (
              <ul className="mt-3 space-y-1 text-sm">
                {tally.map(([k, n]) => (
                  <li key={k} className="flex justify-between border-b border-[#f1e9df] py-1">
                    <span>{k}</span>
                    <span className="font-semibold">{n}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="rounded-3xl border border-[#e7ddd1] bg-white p-5 shadow-sm">
            <h2 className="text-lg font-semibold text-[#2a1a1a]">Last few</h2>
            <ul className="mt-3 space-y-2 text-sm">
              {logs.slice(0, 8).map((l) => (
                <li key={l.id} className="flex items-center justify-between gap-2">
                  <span className={l.undone_at ? 'text-[#b0a39b] line-through' : ''}>
                    {new Date(l.created_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} · {l.quantity} ×{' '}
                    {l.recipe_name}
                    {l.size_label ? ` (${l.size_label})` : ''} · {l.made_by_first_name || '—'}
                  </span>
                  {!l.undone_at && (
                    <button onClick={() => undo(l.id)} className="rounded-lg border border-[#d9cbbd] px-2 py-1 text-xs">
                      Undo
                    </button>
                  )}
                </li>
              ))}
              {logs.length === 0 && <li className="text-[#6b5a52]">Nothing yet.</li>}
            </ul>
          </div>
        </section>
      </div>

      {/* Drink card */}
      {selected && (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/40 md:items-center" onClick={() => setSelected(null)}>
          <div
            className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-t-3xl bg-white p-6 shadow-xl md:rounded-3xl"
            onClick={(e) => e.stopPropagation()}
          >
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
                    className={`rounded-2xl px-6 py-3 text-lg font-semibold ${
                      size === s ? 'bg-[#620b0b] text-white' : 'bg-[#f7f1e8] text-[#2a1a1a]'
                    }`}
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}

            {selected.bar_notes && (
              <p className="mt-4 rounded-2xl bg-amber-50 p-3 text-sm text-amber-900">{selected.bar_notes}</p>
            )}

            <h3 className="mt-5 text-sm font-bold uppercase tracking-[0.15em] text-[#6b5a52]">What goes in</h3>
            <ul className="mt-2 divide-y divide-[#f1e9df] rounded-2xl border border-[#eee6df]">
              {ingredientsForSize.length === 0 && <li className="p-3 text-sm text-[#6b5a52]">No ingredients listed yet.</li>}
              {ingredientsForSize.map((i) => (
                <li key={i.id} className="flex items-center justify-between p-3 text-lg">
                  <span>
                    {i.inventory_items?.name ?? 'Item'}
                    {i.is_optional && <span className="ml-2 text-xs text-[#6b5a52]">(optional)</span>}
                    {i.notes && <span className="block text-xs text-[#6b5a52]">{i.notes}</span>}
                  </span>
                  <span className="font-semibold text-[#620b0b]">
                    {i.display_amount || `${fmtQty(i.quantity)} ${i.unit}`}
                  </span>
                </li>
              ))}
            </ul>

            <h3 className="mt-5 text-sm font-bold uppercase tracking-[0.15em] text-[#6b5a52]">How to make it</h3>
            <ol className="mt-2 space-y-3">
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

            <div className="sticky bottom-0 mt-6 flex items-center gap-3 bg-white pt-3">
              <div className="flex items-center rounded-2xl border border-[#d9cbbd]">
                <button onClick={() => setQty((q) => Math.max(1, q - 1))} className="px-4 py-3 text-2xl">
                  −
                </button>
                <span className="w-10 text-center text-xl font-semibold">{qty}</span>
                <button onClick={() => setQty((q) => Math.min(50, q + 1))} className="px-4 py-3 text-2xl">
                  +
                </button>
              </div>
              <button
                onClick={makeIt}
                disabled={saving}
                className="flex-1 rounded-2xl bg-[#620b0b] px-6 py-4 text-xl font-bold text-white disabled:opacity-60"
              >
                {saving ? 'Saving…' : `Made it ✓`}
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className="fixed bottom-4 left-1/2 z-50 w-[92%] max-w-lg -translate-x-1/2 rounded-2xl bg-[#2a1a1a] p-4 text-white shadow-xl">
          <div className="flex items-center justify-between gap-3">
            <span className="font-semibold">{toast.text}</span>
            {toast.logId && (
              <button onClick={() => undo(toast.logId!)} className="rounded-lg bg-white px-3 py-1 text-sm font-bold text-[#2a1a1a]">
                Undo
              </button>
            )}
          </div>
          {toast.warnings && toast.warnings.length > 0 && (
            <ul className="mt-2 list-disc pl-5 text-sm text-amber-200">
              {toast.warnings.map((w, i) => (
                <li key={i}>
                  {w.item}: {w.note}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </main>
  )
}
