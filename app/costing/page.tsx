'use client'

import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import { createClient } from '@/utils/supabase/client'
import StaffNav from '@/components/StaffNav'
import { useStaff } from '@/lib/useStaff'

type CostRow = {
  recipe_id: string
  name: string
  recipe_type: string
  category: string | null
  size_label: string | null
  yield_quantity: number
  yield_unit: string
  batch_cost: number
  unit_cost: number
  price: number | null
  missing: string[]
}

type Line = {
  item: string
  amount: string
  line_cost: number | null
  unit_cost: number | null
  item_unit: string
  is_prep: boolean
}

type PriceItem = {
  id: string
  name: string
  unit: string
  stock_group: string | null
  category: string
  package_size: number | null
  package_size_unit: string | null
  cost_per_unit: number | null
  price_paid: number | null
  price_qty: number | null
  price_unit: string | null
  price_updated_at: string | null
}

type PriceDraft = { paid: string; qty: string; unit: string }

const money = (n: number | null | undefined, digits = 2) =>
  n === null || n === undefined || Number.isNaN(Number(n)) ? '—' : `$${Number(n).toFixed(digits)}`

// Industry rule of thumb: drinks ~20–30%, food ~28–35%
function pctStyle(p: number | null) {
  if (p === null) return 'text-[#6b5a52]'
  if (p <= 30) return 'bg-green-100 text-green-800'
  if (p <= 38) return 'bg-amber-100 text-amber-800'
  return 'bg-red-100 text-red-700'
}

const typeTabs = [
  { key: 'drink', label: 'Drinks' },
  { key: 'food', label: 'Food & desserts' },
  { key: 'prep', label: 'Prep batches' },
] as const

export default function CostingPage() {
  const supabase = useMemo(() => createClient(), [])
  const { isManager, loading: staffLoading } = useStaff()

  const [tab, setTab] = useState<'menu' | 'prices'>('menu')
  const [msg, setMsg] = useState('')

  // ---------- menu costs
  const [rows, setRows] = useState<CostRow[]>([])
  const [loadingRows, setLoadingRows] = useState(true)
  const [kind, setKind] = useState<'drink' | 'food' | 'prep'>('drink')
  const [search, setSearch] = useState('')
  const [openKey, setOpenKey] = useState<string | null>(null)
  const [lines, setLines] = useState<Record<string, Line[]>>({})
  const [priceEdits, setPriceEdits] = useState<Record<string, string>>({})

  const loadRows = useCallback(async () => {
    setLoadingRows(true)
    const { data, error } = await supabase.rpc('menu_cost_report')
    if (error) setMsg(error.message)
    setRows(((data as CostRow[]) ?? []).map((r) => ({ ...r, missing: (r.missing as any) ?? [] })))
    setLoadingRows(false)
  }, [supabase])

  // ---------- item prices
  const [items, setItems] = useState<PriceItem[]>([])
  const [usedIds, setUsedIds] = useState<Set<string>>(new Set())
  const [drafts, setDrafts] = useState<Record<string, PriceDraft>>({})
  const [usedOnly, setUsedOnly] = useState(true)
  const [missingOnly, setMissingOnly] = useState(false)
  const [itemSearch, setItemSearch] = useState('')
  const [savingId, setSavingId] = useState<string | null>(null)

  const loadItems = useCallback(async () => {
    const [{ data: it }, { data: used }] = await Promise.all([
      supabase
        .from('inventory_items')
        .select(
          'id, name, unit, stock_group, category, package_size, package_size_unit, cost_per_unit, price_paid, price_qty, price_unit, price_updated_at'
        )
        .eq('is_active', true)
        .order('name'),
      supabase.from('recipe_ingredients').select('inventory_item_id, recipes!inner(is_active)').eq('recipes.is_active', true),
    ])
    setItems(((it as PriceItem[]) ?? []).filter((i) => i.name !== 'Water'))
    setUsedIds(new Set(((used as any[]) ?? []).map((u) => u.inventory_item_id)))
  }, [supabase])

  useEffect(() => {
    if (staffLoading || !isManager) return
    loadRows()
    loadItems()
  }, [staffLoading, isManager, loadRows, loadItems])

  // ---------- menu cost helpers
  const kindOf = (r: CostRow) => (r.recipe_type === 'drink' ? 'drink' : r.recipe_type === 'prep_batch' ? 'prep' : 'food')
  const shown = rows.filter((r) => kindOf(r) === kind && r.name.toLowerCase().includes(search.trim().toLowerCase()))
  const byCategory = shown.reduce<Record<string, CostRow[]>>((acc, r) => {
    ;(acc[r.category || 'Other'] ||= []).push(r)
    return acc
  }, {})
  const keyOf = (r: CostRow) => `${r.recipe_id}|${r.size_label ?? ''}`
  const pct = (r: CostRow) => (r.price && r.price > 0 ? Math.round((r.unit_cost / r.price) * 1000) / 10 : null)

  const priced = rows.filter((r) => kindOf(r) !== 'prep' && r.price && r.price > 0 && r.missing.length === 0)
  const avgPct = (k: string) => {
    const set = priced.filter((r) => kindOf(r) === k)
    if (!set.length) return null
    return Math.round((set.reduce((s, r) => s + r.unit_cost / (r.price as number), 0) / set.length) * 1000) / 10
  }
  const noPrice = rows.filter((r) => kindOf(r) !== 'prep' && !r.price).length
  const withMissing = rows.filter((r) => r.missing.length > 0).length

  async function toggleLines(r: CostRow) {
    const k = keyOf(r)
    if (openKey === k) return setOpenKey(null)
    setOpenKey(k)
    if (!lines[k]) {
      const { data, error } = await supabase.rpc('recipe_cost_lines', { p_recipe_id: r.recipe_id, p_size: r.size_label })
      if (error) return setMsg(error.message)
      setLines((l) => ({ ...l, [k]: (data as Line[]) ?? [] }))
    }
  }

  async function savePrice(r: CostRow) {
    const raw = priceEdits[keyOf(r)]
    if (raw === undefined) return
    const v = raw.trim() === '' ? null : Number(raw)
    if (v !== null && (Number.isNaN(v) || v < 0)) return setMsg('Price must be a number.')
    let error
    if (r.size_label) {
      const { data: cur } = await supabase.from('recipes').select('size_prices').eq('id', r.recipe_id).single()
      const sp = { ...((cur?.size_prices as Record<string, number>) ?? {}) }
      if (v === null) delete sp[r.size_label]
      else sp[r.size_label] = v
      ;({ error } = await supabase.from('recipes').update({ size_prices: sp }).eq('id', r.recipe_id))
    } else {
      ;({ error } = await supabase.from('recipes').update({ selling_price: v }).eq('id', r.recipe_id))
    }
    if (error) return setMsg(error.message)
    setPriceEdits((p) => {
      const n = { ...p }
      delete n[keyOf(r)]
      return n
    })
    loadRows()
  }

  // ---------- item price helpers
  const unitOptions = (i: PriceItem) =>
    Array.from(new Set([i.unit, 'g', 'kg', 'ml', 'L', 'pc', i.package_size_unit || ''].filter(Boolean)))
  const draftFor = (i: PriceItem): PriceDraft =>
    drafts[i.id] ?? {
      paid: i.price_paid != null ? String(i.price_paid) : '',
      qty: i.price_qty != null ? String(i.price_qty) : '',
      unit: i.price_unit || i.unit,
    }
  const hasPrice = (i: PriceItem) => Number(i.cost_per_unit) > 0
  const priceList = items.filter(
    (i) =>
      (!usedOnly || usedIds.has(i.id)) &&
      (!missingOnly || !hasPrice(i)) &&
      i.category !== 'prep_batch' &&
      i.name.toLowerCase().includes(itemSearch.trim().toLowerCase())
  )
  const priceGroups = priceList.reduce<Record<string, PriceItem[]>>((acc, i) => {
    ;(acc[i.stock_group || 'Not sorted yet'] ||= []).push(i)
    return acc
  }, {})
  const missingUsed = items.filter((i) => usedIds.has(i.id) && i.category !== 'prep_batch' && !hasPrice(i)).length

  async function saveItemPrice(i: PriceItem) {
    const d = draftFor(i)
    const paid = Number(d.paid)
    const qty = Number(d.qty)
    if (d.paid.trim() === '' || d.qty.trim() === '' || Number.isNaN(paid) || Number.isNaN(qty) || qty <= 0)
      return setMsg(`${i.name}: enter what you pay and for how much.`)
    setSavingId(i.id)
    const { error } = await supabase
      .from('inventory_items')
      .update({ price_paid: paid, price_qty: qty, price_unit: d.unit })
      .eq('id', i.id)
    setSavingId(null)
    if (error) return setMsg(`${i.name}: ${error.message}`)
    setDrafts((x) => {
      const n = { ...x }
      delete n[i.id]
      return n
    })
    setMsg(`Saved ${i.name}. Menu costs updated.`)
    await loadItems()
    loadRows()
    setLines({})
  }

  const input = 'rounded-xl border border-[#d9cbbd] bg-white px-3 py-2 outline-none focus:border-[#620b0b]'

  if (!staffLoading && !isManager) {
    return (
      <main className="min-h-screen bg-[#f7f1e8] p-6">
        <div className="mx-auto max-w-3xl">
          <StaffNav />
          <p className="rounded-2xl bg-white p-6">Costs are for managers only.</p>
        </div>
      </main>
    )
  }

  return (
    <main className="min-h-screen bg-[#f7f1e8] p-4 md:p-6">
      <div className="mx-auto max-w-6xl">
        <StaffNav />
        <h1 className="text-3xl font-semibold text-[#2a1a1a]">Costs</h1>
        <p className="mb-4 text-sm text-[#6b5a52]">
          What each item costs to make, what you sell it for, and what’s left. Costs come from the recipes and the prices
          in <b>Item prices</b>.
        </p>

        <div className="mb-4 flex flex-wrap gap-2">
          {(
            [
              ['menu', 'Menu costs'],
              ['prices', `Item prices${missingUsed ? ` (${missingUsed} missing)` : ''}`],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              onClick={() => setTab(k)}
              className={`rounded-full px-5 py-2 font-semibold ${tab === k ? 'bg-[#620b0b] text-white' : 'bg-white shadow-sm'}`}
            >
              {label}
            </button>
          ))}
        </div>

        {msg && <p className="mb-4 rounded-xl bg-white p-3 text-sm font-semibold text-[#620b0b] shadow-sm">{msg}</p>}

        {tab === 'menu' ? (
          <>
            <div className="mb-4 grid gap-3 sm:grid-cols-4">
              <Stat label="Avg drink cost" value={avgPct('drink') !== null ? `${avgPct('drink')}%` : '—'} hint="aim ≤ 25%" />
              <Stat label="Avg food cost" value={avgPct('food') !== null ? `${avgPct('food')}%` : '—'} hint="aim ≤ 32%" />
              <Stat label="No menu price" value={String(noPrice)} hint="add a price to see the %" />
              <Stat label="Missing ingredient prices" value={String(withMissing)} hint="cost shown is too low" warn={withMissing > 0} />
            </div>

            <div className="mb-4 flex flex-wrap items-center gap-2">
              {typeTabs.map((t) => (
                <button
                  key={t.key}
                  onClick={() => setKind(t.key)}
                  className={`rounded-full px-4 py-2 text-sm font-semibold ${kind === t.key ? 'bg-[#2a1a1a] text-white' : 'bg-white shadow-sm'}`}
                >
                  {t.label}
                </button>
              ))}
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Find…" className={`${input} ml-auto`} />
            </div>

            {loadingRows ? (
              <p>Working out costs…</p>
            ) : (
              Object.entries(byCategory).map(([cat, list]) => (
                <section key={cat} className="mb-4 overflow-x-auto rounded-3xl border border-[#e7ddd1] bg-white shadow-sm">
                  <h2 className="px-5 pt-4 text-lg font-semibold">{cat}</h2>
                  <table className="w-full min-w-[640px] text-left text-sm">
                    <thead className="text-[#6b5a52]">
                      <tr>
                        <th className="px-5 py-2">Item</th>
                        <th className="px-3 py-2">{kind === 'prep' ? 'Batch' : 'Size'}</th>
                        <th className="px-3 py-2 text-right">{kind === 'prep' ? 'Batch cost' : 'Cost to make'}</th>
                        {kind === 'prep' ? (
                          <th className="px-3 py-2 text-right">Cost per unit</th>
                        ) : (
                          <>
                            <th className="px-3 py-2 text-right">Menu price</th>
                            <th className="px-3 py-2 text-right">Food cost</th>
                            <th className="px-3 py-2 text-right">Profit</th>
                          </>
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {list.map((r) => {
                        const k = keyOf(r)
                        const p = pct(r)
                        return (
                          <Fragment key={k}>
                            <tr className="border-t border-[#f1e9df]">
                              <td className="px-5 py-2">
                                <button onClick={() => toggleLines(r)} className="text-left font-semibold underline-offset-2 hover:underline">
                                  {openKey === k ? '▾' : '▸'} {r.name}
                                </button>
                                {r.missing.length > 0 && (
                                  <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                                    {r.missing.length} without price
                                  </span>
                                )}
                              </td>
                              <td className="px-3 py-2 text-[#6b5a52]">
                                {kind === 'prep' ? `${Number(r.yield_quantity)} ${r.yield_unit}` : r.size_label || '—'}
                              </td>
                              <td className="px-3 py-2 text-right font-semibold">{money(kind === 'prep' ? r.batch_cost : r.unit_cost)}</td>
                              {kind === 'prep' ? (
                                <td className="px-3 py-2 text-right">
                                  {money(r.unit_cost, 4)} / {r.yield_unit}
                                </td>
                              ) : (
                                <>
                                  <td className="px-3 py-2 text-right">
                                    <input
                                      className={`${input} w-24 text-right`}
                                      inputMode="decimal"
                                      placeholder="price"
                                      value={priceEdits[k] ?? (r.price != null ? String(r.price) : '')}
                                      onChange={(e) => setPriceEdits((x) => ({ ...x, [k]: e.target.value }))}
                                      onBlur={() => savePrice(r)}
                                      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                                    />
                                  </td>
                                  <td className="px-3 py-2 text-right">
                                    {p === null ? (
                                      '—'
                                    ) : (
                                      <span className={`rounded-full px-2 py-1 text-xs font-bold ${pctStyle(p)}`}>{p}%</span>
                                    )}
                                  </td>
                                  <td className="px-3 py-2 text-right">{r.price ? money(r.price - r.unit_cost) : '—'}</td>
                                </>
                              )}
                            </tr>
                            {openKey === k && (
                              <tr className="bg-[#faf7f2]">
                                <td colSpan={kind === 'prep' ? 4 : 6} className="px-5 py-3">
                                  <Breakdown lines={lines[k]} total={kind === 'prep' ? r.batch_cost : r.unit_cost} perUnit={kind !== 'prep' && r.recipe_type !== 'drink' ? r.yield_quantity : 1} />
                                </td>
                              </tr>
                            )}
                          </Fragment>
                        )
                      })}
                    </tbody>
                  </table>
                </section>
              ))
            )}
            <p className="text-xs text-[#6b5a52]">
              Food cost % = cost to make ÷ menu price. Green ≤ 30%, amber up to 38%, red above. Costs use the recipe amounts —
              items shown as “a handful” or “a pinch” are rough estimates. Tap an item to see what each ingredient costs.
            </p>
          </>
        ) : (
          <>
            <p className="mb-3 rounded-xl bg-white p-3 text-sm text-[#6b5a52]">
              For each item, type what you pay and how much you get — e.g. <b>$7.68 for 4 L</b> of milk, <b>$30 for 50 pc</b> of
              cups. The app works out the cost per gram / ml / piece and updates every recipe. Prices from receipts or your
              supplier invoices work best.
            </p>
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <input value={itemSearch} onChange={(e) => setItemSearch(e.target.value)} placeholder="Find an item…" className={`${input} flex-1`} />
              <button
                onClick={() => setUsedOnly((v) => !v)}
                className={`rounded-xl px-4 py-2 text-sm font-semibold ${usedOnly ? 'bg-[#2a1a1a] text-white' : 'border border-[#d9cbbd] bg-white'}`}
              >
                Used in recipes
              </button>
              <button
                onClick={() => setMissingOnly((v) => !v)}
                className={`rounded-xl px-4 py-2 text-sm font-semibold ${missingOnly ? 'bg-amber-600 text-white' : 'border border-[#d9cbbd] bg-white'}`}
              >
                Missing price
              </button>
            </div>
            {Object.entries(priceGroups)
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([g, list]) => (
                <section key={g} className="mb-4 rounded-3xl border border-[#e7ddd1] bg-white p-4 shadow-sm">
                  <h2 className="mb-2 text-lg font-semibold">{g}</h2>
                  <ul className="divide-y divide-[#f1e9df]">
                    {list.map((i) => {
                      const d = draftFor(i)
                      const dirty = !!drafts[i.id]
                      return (
                        <li key={i.id} className="flex flex-wrap items-center gap-2 py-2">
                          <div className="min-w-[180px] flex-1">
                            <p className="font-medium">
                              {i.name}
                              {!hasPrice(i) && (
                                <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">NO PRICE</span>
                              )}
                            </p>
                            <p className="text-xs text-[#6b5a52]">
                              {hasPrice(i) ? `${money(i.cost_per_unit, 4)} per ${i.unit}` : `counted in ${i.unit}`}
                              {i.price_updated_at && ` · updated ${new Date(i.price_updated_at).toLocaleDateString()}`}
                            </p>
                          </div>
                          <span className="text-sm">I pay $</span>
                          <input
                            className={`${input} w-24 text-right`}
                            inputMode="decimal"
                            value={d.paid}
                            onChange={(e) => setDrafts((x) => ({ ...x, [i.id]: { ...d, paid: e.target.value } }))}
                          />
                          <span className="text-sm">for</span>
                          <input
                            className={`${input} w-20 text-right`}
                            inputMode="decimal"
                            value={d.qty}
                            onChange={(e) => setDrafts((x) => ({ ...x, [i.id]: { ...d, qty: e.target.value } }))}
                          />
                          <select
                            className={input}
                            value={d.unit}
                            onChange={(e) => setDrafts((x) => ({ ...x, [i.id]: { ...d, unit: e.target.value } }))}
                          >
                            {unitOptions(i).map((u) => (
                              <option key={u} value={u}>
                                {u}
                              </option>
                            ))}
                          </select>
                          <button
                            onClick={() => saveItemPrice(i)}
                            disabled={!dirty || savingId === i.id}
                            className="rounded-xl bg-[#620b0b] px-4 py-2 text-sm font-bold text-white disabled:opacity-30"
                          >
                            {savingId === i.id ? '…' : 'Save'}
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                </section>
              ))}
            {priceList.length === 0 && <p className="rounded-2xl bg-white p-4 text-[#6b5a52]">Nothing to show.</p>}
          </>
        )}
      </div>
    </main>
  )
}

function Stat({ label, value, hint, warn }: { label: string; value: string; hint: string; warn?: boolean }) {
  return (
    <div className={`rounded-3xl p-4 shadow-sm ${warn ? 'bg-amber-50' : 'bg-white'}`}>
      <p className="text-xs uppercase tracking-[0.15em] text-[#6b5a52]">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-[#2a1a1a]">{value}</p>
      <p className="text-xs text-[#6b5a52]">{hint}</p>
    </div>
  )
}

function Breakdown({ lines, total, perUnit }: { lines?: Line[]; total: number; perUnit: number }) {
  if (!lines) return <p className="text-sm text-[#6b5a52]">Loading…</p>
  if (!lines.length) return <p className="text-sm text-[#6b5a52]">No ingredients in this recipe yet.</p>
  const batchTotal = total * perUnit
  return (
    <div>
      {perUnit > 1 && <p className="mb-2 text-xs text-[#6b5a52]">Whole recipe (makes {perUnit}):</p>}
      <table className="w-full text-sm">
        <tbody>
          {lines.map((l, n) => {
            const share = l.line_cost !== null && batchTotal > 0 ? l.line_cost / batchTotal : 0
            return (
              <tr key={n} className={share >= 0.5 && lines.length > 1 ? 'font-semibold text-red-700' : ''}>
                <td className="py-1 pr-3">
                  {l.item}
                  {l.is_prep && <span className="ml-1 text-xs text-[#6b5a52]">(made in house)</span>}
                </td>
                <td className="py-1 pr-3 text-[#6b5a52]">{l.amount}</td>
                <td className="py-1 text-right">
                  {l.line_cost === null ? <span className="text-amber-700">no price</span> : `$${Number(l.line_cost).toFixed(2)}`}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <p className="mt-2 text-xs text-[#6b5a52]">
        Anything in red is more than half the cost — worth checking its price in Item prices.
      </p>
    </div>
  )
}
