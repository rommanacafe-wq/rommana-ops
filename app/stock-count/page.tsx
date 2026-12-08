'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { createClient } from '@/utils/supabase/client'
import StaffNav from '@/components/StaffNav'
import { useStaff } from '@/lib/useStaff'
import { fmtQty } from '@/lib/ops'
import { packText } from '@/lib/units'

type Item = {
  id: string
  name: string
  category: string
  unit: string
  current_quantity: number
  par_level: number
  reorder_level: number
  storage_location: string | null
  container_id: string | null
  package_size: number | null
  package_size_unit: string | null
  stock_group: string | null
  suppliers: { name: string } | null
}

type Levels = { par: string; reorder: string; location: string; container: string; section: string }
type Container = { id: string; name: string; empty_weight_g: number }
type Weigh = { scale: string; tubs: string; container: string }

// Items counted by weight can be weighed in their tub; the tub's weight is taken off.
const isWeight = (unit: string) => ['g', 'kg'].includes((unit || '').trim().toLowerCase())

// Order of sections on the Stock page (roughly bar → kitchen → supplies)
const SECTIONS = [
  'Coffee & Tea',
  'Syrups & Sauces',
  'Dairy & Eggs',
  'Drinks & Cans',
  'Produce',
  'Meat',
  'Prep (made in house)',
  'Frozen & Bought-in Bakery',
  'Baking & Dry Goods',
  'Spices, Nuts & Seeds',
  'Oils, Spreads & Jars',
  'Cups & Lids',
  'Counter Supplies',
  'Takeout & Wrapping',
  'Cleaning & Paper',
]
const UNSORTED = 'Not sorted yet'
const sectionRank = (g: string) => {
  const i = SECTIONS.indexOf(g)
  return i === -1 ? 999 : i
}

export default function StockCountPage() {
  const supabase = useMemo(() => createClient(), [])
  const { isManager, loading: staffLoading } = useStaff()

  const [items, setItems] = useState<Item[]>([])
  const [loading, setLoading] = useState(true)
  const [tab, setTab] = useState<'count' | 'order' | 'containers'>('count')
  const [containers, setContainers] = useState<Container[]>([])
  const [weigh, setWeigh] = useState<Record<string, Weigh>>({})
  const [newBox, setNewBox] = useState({ name: '', weight: '' })
  const [groupBy, setGroupBy] = useState<'section' | 'location'>('section')
  const [selected, setSelected] = useState<string | null>(null)
  const [lowOnly, setLowOnly] = useState(false)
  const [search, setSearch] = useState('')
  const [counts, setCounts] = useState<Record<string, string>>({})
  const [editLevels, setEditLevels] = useState(false)
  const [levels, setLevels] = useState<Record<string, Levels>>({})
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState('')

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from('inventory_items')
      .select('id, name, category, unit, current_quantity, par_level, reorder_level, storage_location, container_id, stock_group, package_size, package_size_unit, suppliers(name)')
      .eq('is_active', true)
      .order('name')
    if (error) setMsg(error.message)
    const rows = ((data as any[]) ?? [])
      .filter((r) => r.name !== 'Water' && r.stock_group !== 'Not counted')
      .map((r) => ({ ...r, suppliers: Array.isArray(r.suppliers) ? r.suppliers[0] ?? null : r.suppliers }))
    setItems(rows)
    // items with a container start in "weigh in tub" mode
    setWeigh((w) => {
      const next = { ...w }
      rows.forEach((r: Item) => {
        if (r.container_id && isWeight(r.unit) && !next[r.id]) next[r.id] = { scale: '', tubs: '1', container: r.container_id }
      })
      return next
    })
    const { data: boxes } = await supabase
      .from('stock_containers')
      .select('id, name, empty_weight_g')
      .eq('is_active', true)
      .order('name')
    setContainers((boxes as Container[]) ?? [])
    setLoading(false)
  }, [supabase])

  useEffect(() => {
    if (!staffLoading) load()
  }, [staffLoading, load])

  const isLow = (i: Item) => Number(i.reorder_level) > 0 && Number(i.current_quantity) <= Number(i.reorder_level)
  const noLevels = items.filter((i) => !Number(i.reorder_level)).length

  const searching = search.trim() !== ''
  const filtered = items.filter(
    (i) => i.name.toLowerCase().includes(search.trim().toLowerCase()) && (!lowOnly || isLow(i))
  )
  const groups = filtered.reduce<Record<string, Item[]>>((acc, i) => {
    const key = groupBy === 'location' ? i.storage_location?.trim() || 'No location set' : i.stock_group || UNSORTED
    ;(acc[key] ||= []).push(i)
    return acc
  }, {})
  const groupNames = Object.keys(groups).sort((a, b) =>
    groupBy === 'section' ? sectionRank(a) - sectionRank(b) || a.localeCompare(b) : a.localeCompare(b)
  )
  // Sections start closed so the page is short; searching or "low only" opens everything that matches
  // Section buttons first; tap one to see its items. Searching or "Low only" lists matches straight away.
  const showTiles = !searching && !lowOnly && !selected
  const visibleGroups = searching || lowOnly ? groupNames : selected ? groupNames.filter((g) => g === selected) : []

  const boxFor = (id: string | null | undefined) => containers.find((c) => c.id === id)

  // Net weight in the item's own unit, or null if nothing typed yet
  function netFromScale(i: Item): { net: number; negative: boolean } | null {
    const w = weigh[i.id]
    if (!w || w.scale.trim() === '' || Number.isNaN(Number(w.scale))) return null
    const tare = (boxFor(w.container)?.empty_weight_g ?? 0) * Math.max(0, Number(w.tubs || 1))
    const grams = Number(w.scale) - tare
    const inUnit = i.unit.trim().toLowerCase() === 'kg' ? grams / 1000 : grams
    return { net: Math.max(0, Math.round(inUnit * 1000) / 1000), negative: grams < 0 }
  }

  const weighedEntries: [string, string][] = items
    .filter((i) => weigh[i.id]?.container)
    .map((i) => [i.id, netFromScale(i)] as const)
    .filter(([, r]) => r !== null)
    .map(([id, r]) => [id, String(r!.net)])
  const entered = [
    ...Object.entries(counts).filter(
      ([id, v]) => !weigh[id]?.container && v.trim() !== '' && !Number.isNaN(Number(v))
    ),
    ...weighedEntries,
  ]

  function startWeigh(i: Item, container: string) {
    setWeigh((w) => ({ ...w, [i.id]: { scale: w[i.id]?.scale ?? '', tubs: w[i.id]?.tubs ?? '1', container } }))
  }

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
    setWeigh({})
    load()
  }

  function startEditLevels() {
    const l: Record<string, Levels> = {}
    items.forEach((i) => {
      l[i.id] = {
        par: String(Number(i.par_level ?? 0)),
        reorder: String(Number(i.reorder_level ?? 0)),
        location: i.storage_location ?? '',
        container: i.container_id ?? '',
        section: i.stock_group ?? '',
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
          (l.location.trim() || null) !== (i.storage_location || null) ||
          (l.container || null) !== (i.container_id || null) ||
          (l.section || null) !== (i.stock_group || null))
      )
    })
    for (const i of changed) {
      const l = levels[i.id]
      const { error } = await supabase
        .from('inventory_items')
        .update({
          par_level: toNum(l.par),
          reorder_level: toNum(l.reorder),
          storage_location: l.location.trim() || null,
          container_id: l.container || null,
          stock_group: l.section || null,
        })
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

  // ---- containers (managers)
  async function addContainer() {
    const w = Number(newBox.weight)
    if (!newBox.name.trim() || !newBox.weight.trim() || Number.isNaN(w) || w < 0)
      return setMsg('Give the container a name and its empty weight in grams.')
    const { error } = await supabase.from('stock_containers').insert({ name: newBox.name.trim(), empty_weight_g: w })
    if (error) return setMsg(error.message)
    setNewBox({ name: '', weight: '' })
    setMsg('Container added. Now set which items are kept in it (Count → Set levels).')
    load()
  }
  async function updateContainer(c: Container, patch: Partial<Container>) {
    const { error } = await supabase.from('stock_containers').update(patch).eq('id', c.id)
    if (error) return setMsg(error.message)
    load()
  }
  async function removeContainer(c: Container) {
    if (!window.confirm(`Remove “${c.name}”? Items kept in it will go back to a plain count.`)) return
    await supabase.from('inventory_items').update({ container_id: null }).eq('container_id', c.id)
    await supabase.from('stock_containers').update({ is_active: false }).eq('id', c.id)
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
          Pick a section, count what’s on the shelf, type the number. You can do several sections and press Save once at
          the end — only items you type a number for are changed. For things kept in a tub, tap <b>⚖️ Weigh in tub</b>.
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
          {isManager && (
            <button
              onClick={() => setTab('containers')}
              className={`rounded-full px-5 py-2 font-semibold ${tab === 'containers' ? 'bg-[#620b0b] text-white' : 'bg-white shadow-sm'}`}
            >
              Containers
            </button>
          )}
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
        ) : tab === 'containers' ? (
          <section className="rounded-3xl border border-[#e7ddd1] bg-white p-5 shadow-sm">
            <h2 className="text-lg font-semibold">Containers</h2>
            <p className="mb-4 text-sm text-[#6b5a52]">
              Weigh each <b>empty</b> tub or container once and add it here. Then, in Count → Set levels, choose which
              container each item is kept in. When staff count, they weigh the full tub and the app takes the container’s
              weight off.
            </p>
            <div className="mb-5 flex flex-wrap items-end gap-2">
              <label className="text-sm">
                Name
                <input
                  className={`${input} block w-56`}
                  placeholder="e.g. White 2L deli tub"
                  value={newBox.name}
                  onChange={(e) => setNewBox((b) => ({ ...b, name: e.target.value }))}
                />
              </label>
              <label className="text-sm">
                Empty weight (g)
                <input
                  className={`${input} block w-32`}
                  inputMode="decimal"
                  value={newBox.weight}
                  onChange={(e) => setNewBox((b) => ({ ...b, weight: e.target.value }))}
                />
              </label>
              <button onClick={addContainer} className="rounded-xl bg-[#620b0b] px-4 py-2 font-bold text-white">
                Add
              </button>
            </div>
            {containers.length === 0 ? (
              <p className="text-sm text-[#6b5a52]">No containers yet.</p>
            ) : (
              <ul className="divide-y divide-[#f1e9df]">
                {containers.map((c) => {
                  const used = items.filter((i) => i.container_id === c.id)
                  return (
                    <li key={c.id} className="flex flex-wrap items-center gap-3 py-3">
                      <input
                        className={`${input} w-56`}
                        defaultValue={c.name}
                        onBlur={(e) => e.target.value.trim() && e.target.value !== c.name && updateContainer(c, { name: e.target.value.trim() })}
                      />
                      <label className="flex items-center gap-1 text-sm">
                        <input
                          className={`${input} w-24 text-right`}
                          inputMode="decimal"
                          defaultValue={String(c.empty_weight_g)}
                          onBlur={(e) => {
                            const w = Number(e.target.value)
                            if (!Number.isNaN(w) && w >= 0 && w !== Number(c.empty_weight_g)) updateContainer(c, { empty_weight_g: w })
                          }}
                        />
                        g empty
                      </label>
                      <span className="flex-1 text-xs text-[#6b5a52]">
                        {used.length ? `Used for: ${used.map((u) => u.name).join(', ')}` : 'Not used by any item yet'}
                      </span>
                      <button onClick={() => removeContainer(c)} className="text-sm text-red-700 underline">
                        Remove
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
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
              <select
                value={groupBy}
                onChange={(e) => {
                  setGroupBy(e.target.value as any)
                  setSelected(null)
                }}
                className={input}
              >
                <option value="section">By section</option>
                <option value="location">By where it’s kept</option>
              </select>
              <button
                onClick={() => setLowOnly((v) => !v)}
                className={`rounded-xl px-4 py-2 font-semibold ${lowOnly ? 'bg-red-600 text-white' : 'border border-[#d9cbbd] bg-white'}`}
              >
                Low only
              </button>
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

            {filtered.length === 0 && (
              <p className="rounded-2xl bg-white p-4 text-[#6b5a52]">{lowOnly ? 'Nothing is low right now.' : 'No items match.'}</p>
            )}
            {showTiles && (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {groupNames.map((g) => {
                  const rows = groups[g]
                  const lowCount = rows.filter(isLow).length
                  const countedHere = rows.filter((r) => entered.some(([id]) => id === r.id)).length
                  return (
                    <button
                      key={g}
                      onClick={() => setSelected(g)}
                      className="flex min-h-[110px] flex-col justify-between rounded-3xl border border-[#e7ddd1] bg-white p-4 text-left shadow-sm transition active:scale-[0.98] hover:shadow-md"
                    >
                      <span className="text-lg font-semibold leading-tight text-[#2a1a1a]">{g}</span>
                      <span className="mt-2 flex flex-wrap items-center gap-1 text-xs text-[#6b5a52]">
                        <span>{rows.length} items</span>
                        {lowCount > 0 && (
                          <span className="rounded-full bg-red-100 px-2 py-0.5 font-bold text-red-700">{lowCount} low</span>
                        )}
                        {countedHere > 0 && (
                          <span className="rounded-full bg-green-100 px-2 py-0.5 font-bold text-green-800">{countedHere} counted</span>
                        )}
                      </span>
                    </button>
                  )
                })}
              </div>
            )}

            {selected && !searching && !lowOnly && (
              <button onClick={() => setSelected(null)} className="mb-3 rounded-xl bg-white px-4 py-2 font-semibold shadow-sm">
                ← All sections
              </button>
            )}

            {visibleGroups.map((g) => {
              const rows = groups[g]
              return (
                <section key={g} className="mb-3 overflow-hidden rounded-3xl border border-[#e7ddd1] bg-white shadow-sm">
                  <h2 className="px-5 pt-4 text-lg font-semibold text-[#2a1a1a]">{g}</h2>
                  {(
                  <ul className="divide-y divide-[#f1e9df] px-4">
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
                            {packText(i.unit, i.package_size, i.package_size_unit) ? ` · ${packText(i.unit, i.package_size, i.package_size_unit)}` : ''}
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
                            <label>
                              Section
                              <select
                                className={`${input} block w-44`}
                                value={levels[i.id]?.section ?? ''}
                                onChange={(e) => setLevels((l) => ({ ...l, [i.id]: { ...l[i.id], section: e.target.value } }))}
                              >
                                <option value="">{UNSORTED}</option>
                                {SECTIONS.map((sct) => (
                                  <option key={sct} value={sct}>
                                    {sct}
                                  </option>
                                ))}
                              </select>
                            </label>
                            {isWeight(i.unit) && (
                              <label>
                                Container
                                <select
                                  className={`${input} block w-40`}
                                  value={levels[i.id]?.container ?? ''}
                                  onChange={(e) => setLevels((l) => ({ ...l, [i.id]: { ...l[i.id], container: e.target.value } }))}
                                >
                                  <option value="">None</option>
                                  {containers.map((c) => (
                                    <option key={c.id} value={c.id}>
                                      {c.name} ({fmtQty(c.empty_weight_g)} g)
                                    </option>
                                  ))}
                                </select>
                              </label>
                            )}
                          </div>
                        ) : (
                          <CountCell
                            item={i}
                            containers={containers}
                            count={counts[i.id] ?? ''}
                            onCount={(v) => setCounts((c) => ({ ...c, [i.id]: v }))}
                            weigh={weigh[i.id]}
                            onWeigh={(patch) =>
                              setWeigh((w) => ({ ...w, [i.id]: { ...(w[i.id] ?? { scale: '', tubs: '1', container: '' }), ...patch } }))
                            }
                            onStartWeigh={(container) => startWeigh(i, container)}
                            onStopWeigh={() =>
                              setWeigh((w) => {
                                const n = { ...w }
                                delete n[i.id]
                                return n
                              })
                            }
                            net={netFromScale(i)}
                            inputClass={input}
                          />
                        )}
                      </li>
                    ))}
                  </ul>
                  )}
                </section>
              )
            })}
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

function CountCell({
  item,
  containers,
  count,
  onCount,
  weigh,
  onWeigh,
  onStartWeigh,
  onStopWeigh,
  net,
  inputClass,
}: {
  item: Item
  containers: Container[]
  count: string
  onCount: (v: string) => void
  weigh: Weigh | undefined
  onWeigh: (patch: Partial<Weigh>) => void
  onStartWeigh: (container: string) => void
  onStopWeigh: () => void
  net: { net: number; negative: boolean } | null
  inputClass: string
}) {
  const weighable = isWeight(item.unit) && containers.length > 0

  if (weigh?.container) {
    const box = containers.find((c) => c.id === weigh.container)
    return (
      <div className="flex w-full flex-col gap-2 rounded-2xl bg-[#faf7f2] p-3 sm:w-auto">
        <div className="flex flex-wrap items-center gap-2">
          <input
            className={`${inputClass} w-28 text-right text-lg`}
            inputMode="decimal"
            placeholder="scale"
            autoFocus
            value={weigh.scale}
            onChange={(e) => onWeigh({ scale: e.target.value })}
          />
          <span className="text-sm text-[#6b5a52]">g on scale</span>
          <select className={`${inputClass} text-sm`} value={weigh.container} onChange={(e) => onWeigh({ container: e.target.value })}>
            {containers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({fmtQty(c.empty_weight_g)} g)
              </option>
            ))}
          </select>
          <label className="flex items-center gap-1 text-sm">
            ×
            <input
              className={`${inputClass} w-14 text-center`}
              inputMode="numeric"
              value={weigh.tubs}
              onChange={(e) => onWeigh({ tubs: e.target.value })}
            />
            tubs
          </label>
        </div>
        <div className="flex items-center justify-between gap-2 text-sm">
          <span className={net?.negative ? 'font-semibold text-red-700' : 'font-semibold text-[#620b0b]'}>
            {net
              ? net.negative
                ? 'Lighter than the empty tub — check the container or the number of tubs'
                : `= ${fmtQty(net.net)} ${item.unit} of ${item.name.toLowerCase()} (tub${Number(weigh.tubs) > 1 ? 's' : ''} ${fmtQty(
                    (box?.empty_weight_g ?? 0) * Math.max(0, Number(weigh.tubs || 1))
                  )} g taken off)`
              : 'Put the full tub on the scale and type the number'}
          </span>
          <button onClick={onStopWeigh} className="text-xs underline">
            Type a number instead
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <input
        className={`${inputClass} w-28 text-right text-lg`}
        inputMode="decimal"
        placeholder="count"
        value={count}
        onChange={(e) => onCount(e.target.value)}
      />
      <span className="w-14 text-sm text-[#6b5a52]">{item.unit}</span>
      {weighable && (
        <button
          onClick={() => onStartWeigh(item.container_id || containers[0].id)}
          className="rounded-xl border border-[#d9cbbd] bg-white px-3 py-2 text-sm"
        >
          ⚖️ Weigh in tub
        </button>
      )}
    </div>
  )
}
