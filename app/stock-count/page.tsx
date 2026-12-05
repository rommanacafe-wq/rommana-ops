'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { createClient } from '@/utils/supabase/client'
import StaffNav from '@/components/StaffNav'
import { useStaff } from '@/lib/useStaff'
import { fmtQty } from '@/lib/ops'

type Item = {
  id: string
  name: string
  category: string
  unit: string
  current_quantity: number
  par_level: number
  reorder_level: number
  storage_location: string | null
  suppliers: { name: string } | null
}

type Levels = { par: string; reorder: string; location: string }

const categoryLabels: Record<string, string> = {
  'raw ingredient': 'Ingredients',
  prep_batch: 'Prep (made in house)',
  syrups: 'Syrups & sauces',
  'packaging supply': 'Packaging',
  'retail service item': 'Cups, lids & counter',
  'cleaning supply': 'Cleaning',
}

export default function StockCountPage() {
  const supabase = useMemo(() => createClient(), [])
  const { isManager, loading: staffLoading } = useStaff()

  const [items, setItems] = useState<Item[]>([])
  const [loading, setLoading] = useState(true)
  const [tab, setTab] = useState<'count' | 'order'>('count')
  const [groupBy, setGroupBy] = useState<'location' | 'category'>('category')
  const [search, setSearch] = useState('')
  const [counts, setCounts] = useState<Record<string, string>>({})
  const [editLevels, setEditLevels] = useState(false)
  const [levels, setLevels] = useState<Record<string, Levels>>({})
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState('')

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from('inventory_items')
      .select('id, name, category, unit, current_quantity, par_level, reorder_level, storage_location, suppliers(name)')
      .eq('is_active', true)
      .order('name')
    if (error) setMsg(error.message)
    const rows = ((data as any[]) ?? [])
      .filter((r) => r.name !== 'Water')
      .map((r) => ({ ...r, suppliers: Array.isArray(r.suppliers) ? r.suppliers[0] ?? null : r.suppliers }))
    setItems(rows)
    setLoading(false)
  }, [supabase])

  useEffect(() => {
    if (!staffLoading) load()
  }, [staffLoading, load])

  const isLow = (i: Item) => Number(i.reorder_level) > 0 && Number(i.current_quantity) <= Number(i.reorder_level)
  const noLevels = items.filter((i) => !Number(i.reorder_level)).length

  const filtered = items.filter((i) => i.name.toLowerCase().includes(search.trim().toLowerCase()))
  const groups = filtered.reduce<Record<string, Item[]>>((acc, i) => {
    const key =
      groupBy === 'location' ? i.storage_location?.trim() || 'No location set' : categoryLabels[i.category] || i.category
    ;(acc[key] ||= []).push(i)
    return acc
  }, {})

  const entered = Object.entries(counts).filter(([, v]) => v.trim() !== '' && !Number.isNaN(Number(v)))

  async function saveCount() {
    if (entered.length === 0) return setMsg('Type a number next to at least one item first.')
    setSaving(true)
    setMsg('')
    const { data, error } = await supabase.rpc('record_stock_count', {
      p_counts: entered.map(([item_id, v]) => ({ item_id, counted: Number(v) })),
    })
    setSaving(false)
    if (error) return setMsg(error.message)
    setMsg(`Saved. ${data?.changed ?? 0} item${data?.changed === 1 ? '' : 's'} updated.`)
    setCounts({})
    load()
  }

  function startEditLevels() {
    const l: Record<string, Levels> = {}
    items.forEach((i) => {
      l[i.id] = {
        par: String(Number(i.par_level ?? 0)),
        reorder: String(Number(i.reorder_level ?? 0)),
        location: i.storage_location ?? '',
      }
    })
    setLevels(l)
    setEditLevels(true)
  }

  async function saveLevels() {
    setSaving(true)
    setMsg('')
    const changed = items.filter((i) => {
      const l = levels[i.id]
      return (
        l &&
        (toNum(l.par) !== Number(i.par_level ?? 0) ||
          toNum(l.reorder) !== Number(i.reorder_level ?? 0) ||
          (l.location.trim() || null) !== (i.storage_location || null))
      )
    })
    for (const i of changed) {
      const l = levels[i.id]
      const { error } = await supabase
        .from('inventory_items')
        .update({ par_level: toNum(l.par), reorder_level: toNum(l.reorder), storage_location: l.location.trim() || null })
        .eq('id', i.id)
      if (error) {
        setSaving(false)
        return setMsg(`${i.name}: ${error.message}`)
      }
    }
    setSaving(false)
    setEditLevels(false)
    setMsg(`Saved levels for ${changed.length} item${changed.length === 1 ? '' : 's'}.`)
    load()
  }

  // ---- order list
  const toOrder = items
    .filter(isLow)
    .map((i) => {
      const par = Number(i.par_level) || Number(i.reorder_level) * 2
      return { ...i, suggest: Math.max(par - Number(i.current_quantity), 0) }
    })
  const bySupplier = toOrder.reduce<Record<string, typeof toOrder>>((acc, i) => {
    const k = i.suppliers?.name || 'No supplier set'
    ;(acc[k] ||= []).push(i)
    return acc
  }, {})

  async function copyOrder() {
    const text = Object.entries(bySupplier)
      .map(
        ([sup, rows]) =>
          `${sup}\n` + rows.map((r) => `- ${r.name}: ${fmtQty(r.suggest)} ${r.unit} (have ${fmtQty(r.current_quantity)})`).join('\n')
      )
      .join('\n\n')
    try {
      await navigator.clipboard.writeText(`Rommana order list – ${new Date().toLocaleDateString()}\n\n${text}`)
      setMsg('Order list copied — paste it into WhatsApp or email.')
    } catch {
      setMsg('Could not copy automatically — select the list and copy it.')
    }
  }

  const input = 'rounded-xl border border-[#d9cbbd] bg-white px-3 py-2 outline-none focus:border-[#620b0b]'

  return (
    <main className="min-h-screen bg-[#f7f1e8] p-4 md:p-6">
      <div className="mx-auto max-w-5xl pb-28">
        <StaffNav />
        <h1 className="text-3xl font-semibold text-[#2a1a1a]">Stock</h1>
        <p className="mb-4 text-sm text-[#6b5a52]">
          Count what’s on the shelf, type the number, press Save. Only items you type a number for are changed.
        </p>

        <div className="mb-4 flex flex-wrap gap-2">
          <button
            onClick={() => setTab('count')}
            className={`rounded-full px-5 py-2 font-semibold ${tab === 'count' ? 'bg-[#620b0b] text-white' : 'bg-white shadow-sm'}`}
          >
            Count
          </button>
          <button
            onClick={() => setTab('order')}
            className={`rounded-full px-5 py-2 font-semibold ${tab === 'order' ? 'bg-[#620b0b] text-white' : 'bg-white shadow-sm'}`}
          >
            Need to order {toOrder.length > 0 && <span className="ml-1 rounded-full bg-red-600 px-2 text-xs text-white">{toOrder.length}</span>}
          </button>
        </div>

        {msg && <p className="mb-4 rounded-xl bg-white p-3 text-sm font-semibold text-[#620b0b] shadow-sm">{msg}</p>}

        {isManager && noLevels > 0 && !editLevels && (
          <div className="mb-4 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
            {noLevels} items have a reorder level of 0, so they’ll never show as low. That’s fine for things you don’t
            track (like water) — set a number for everything you order.{' '}
            <button onClick={startEditLevels} className="font-bold underline">
              Set levels now
            </button>
          </div>
        )}

        {loading || staffLoading ? (
          <p>Loading…</p>
        ) : tab === 'order' ? (
          <section className="rounded-3xl border border-[#e7ddd1] bg-white p-5 shadow-sm">
            {toOrder.length === 0 ? (
              <p className="text-[#6b5a52]">
                Nothing is at or below its reorder level.
                {noLevels > 0 && ' (Items without a reorder level are never flagged — set them in Count → Set levels.)'}
              </p>
            ) : (
              <>
                <div className="mb-3 flex justify-end">
                  <button onClick={copyOrder} className="rounded-xl bg-[#620b0b] px-4 py-2 text-sm font-bold text-white">
                    Copy list
                  </button>
                </div>
                {Object.entries(bySupplier).map(([sup, rows]) => (
                  <div key={sup} className="mb-5">
                    <h2 className="mb-2 font-semibold text-[#620b0b]">{sup}</h2>
                    <ul className="divide-y divide-[#f1e9df]">
                      {rows.map((r) => (
                        <li key={r.id} className="flex items-center justify-between py-2">
                          <span>
                            <span className="font-medium">{r.name}</span>
                            <span className="block text-xs text-[#6b5a52]">
                              have {fmtQty(r.current_quantity)} {r.unit} · reorder at {fmtQty(r.reorder_level)}
                              {Number(r.par_level) ? ` · full = ${fmtQty(r.par_level)}` : ''}
                            </span>
                          </span>
                          <span className="font-semibold">
                            order {fmtQty(r.suggest)} {r.unit}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </>
            )}
          </section>
        ) : (
          <>
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Find an item…" className={`${input} flex-1`} />
              <select value={groupBy} onChange={(e) => setGroupBy(e.target.value as any)} className={input}>
                <option value="category">Group by type</option>
                <option value="location">Group by where it’s kept</option>
              </select>
              {isManager &&
                (editLevels ? (
                  <>
                    <button onClick={saveLevels} disabled={saving} className="rounded-xl bg-[#620b0b] px-4 py-2 font-bold text-white">
                      Save levels
                    </button>
                    <button onClick={() => setEditLevels(false)} className="rounded-xl border border-[#d9cbbd] px-4 py-2">
                      Cancel
                    </button>
                  </>
                ) : (
                  <button onClick={startEditLevels} className="rounded-xl border border-[#620b0b] px-4 py-2 font-semibold text-[#620b0b]">
                    Set levels
                  </button>
                ))}
            </div>

            {editLevels && (
              <p className="mb-3 rounded-xl bg-white p-3 text-xs text-[#6b5a52]">
                <b>Reorder at</b> = when stock drops to this (0 = don’t flag this item), it shows on “Need to order”. <b>Full</b> = how much you want after an
                order arrives (the app suggests ordering the difference). <b>Kept in</b> = e.g. “Bar fridge”, “Back shelf” so the
                count can be done shelf by shelf. All numbers are in the item’s own unit.
              </p>
            )}

            {Object.entries(groups)
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([g, rows]) => (
                <section key={g} className="mb-5 rounded-3xl border border-[#e7ddd1] bg-white p-4 shadow-sm">
                  <h2 className="mb-2 text-lg font-semibold text-[#2a1a1a]">{g}</h2>
                  <ul className="divide-y divide-[#f1e9df]">
                    {rows.map((i) => (
                      <li key={i.id} className="flex flex-wrap items-center gap-3 py-2">
                        <div className="min-w-[160px] flex-1">
                          <p className="font-medium">
                            {i.name}
                            {isLow(i) && (
                              <span className="ml-2 rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-700">LOW</span>
                            )}
                          </p>
                          <p className="text-xs text-[#6b5a52]">
                            on record: {fmtQty(i.current_quantity)} {i.unit}
                          </p>
                        </div>
                        {editLevels ? (
                          <div className="flex flex-wrap gap-2 text-xs">
                            <label>
                              Reorder at
                              <input
                                className={`${input} block w-20`}
                                inputMode="decimal"
                                onFocus={(e) => e.target.select()}
                                value={levels[i.id]?.reorder ?? ''}
                                onChange={(e) => setLevels((l) => ({ ...l, [i.id]: { ...l[i.id], reorder: e.target.value } }))}
                              />
                            </label>
                            <label>
                              Full
                              <input
                                className={`${input} block w-20`}
                                inputMode="decimal"
                                onFocus={(e) => e.target.select()}
                                value={levels[i.id]?.par ?? ''}
                                onChange={(e) => setLevels((l) => ({ ...l, [i.id]: { ...l[i.id], par: e.target.value } }))}
                              />
                            </label>
                            <label>
                              Kept in
                              <input
                                className={`${input} block w-32`}
                                value={levels[i.id]?.location ?? ''}
                                onChange={(e) => setLevels((l) => ({ ...l, [i.id]: { ...l[i.id], location: e.target.value } }))}
                              />
                            </label>
                          </div>
                        ) : (
                          <div className="flex items-center gap-2">
                            <input
                              className={`${input} w-28 text-right text-lg`}
                              inputMode="decimal"
                              placeholder="count"
                              value={counts[i.id] ?? ''}
                              onChange={(e) => setCounts((c) => ({ ...c, [i.id]: e.target.value }))}
                            />
                            <span className="w-14 text-sm text-[#6b5a52]">{i.unit}</span>
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
          </>
        )}
      </div>

      {tab === 'count' && !editLevels && entered.length > 0 && (
        <div className="fixed bottom-0 left-0 right-0 z-40 border-t border-[#e7ddd1] bg-white p-4 shadow-lg">
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-3">
            <span className="font-semibold">{entered.length} counted</span>
            <button onClick={saveCount} disabled={saving} className="rounded-2xl bg-[#620b0b] px-8 py-3 text-lg font-bold text-white disabled:opacity-60">
              {saving ? 'Saving…' : 'Save count'}
            </button>
          </div>
        </div>
      )}
    </main>
  )
}

// Blank or invalid input counts as 0.
function toNum(v: string) {
  const n = Number(String(v ?? '').trim())
  return Number.isFinite(n) && n >= 0 ? n : 0
}
