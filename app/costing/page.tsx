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
  supplier_id: string | null
}

type Expense = { id: string; name: string; amount: number; kind: 'wages' | 'overhead' | 'ingredients'; sort_order: number }

type PriceDraft = { paid: string; qty: string; unit: string }

type MenuItem = { recipe_id: string; name: string; category: string; recipe_type: string; sizes: CostRow[] }

// Validated chart colours (colour-blind safe, 3:1 on white) — order is fixed.
const SEG = {
  ingredients: { color: '#c2410c', label: 'Ingredients + card fee' },
  wages: { color: '#0d9488', label: 'Wages' },
  overhead: { color: '#7c3aed', label: 'Rent & overhead' },
  profit: { color: '#a16207', label: 'Profit' },
} as const

const money = (n: number | null | undefined, digits = 2) =>
  n === null || n === undefined || Number.isNaN(Number(n)) ? '—' : `$${Number(n).toFixed(digits)}`

const range = (vals: number[], fmt: (n: number) => string) => {
  if (!vals.length) return '—'
  const lo = Math.min(...vals)
  const hi = Math.max(...vals)
  return fmt(lo) === fmt(hi) ? fmt(lo) : `${fmt(lo)}–${fmt(hi)}`
}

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
  { key: 'catering', label: 'Catering' },
  { key: 'prep', label: 'Prep batches' },
] as const

const kindLabels: Record<Expense['kind'], string> = {
  wages: 'Wages',
  overhead: 'Rent & overhead',
  ingredients: 'Stock / ingredients',
}

export default function CostingPage() {
  const supabase = useMemo(() => createClient(), [])
  const { isManager, loading: staffLoading } = useStaff()

  const [tab, setTab] = useState<'menu' | 'menuprices' | 'charts' | 'overhead' | 'prices'>('menu')
  const [priceSearch, setPriceSearch] = useState('')
  const [msg, setMsg] = useState('')

  // ---------- menu costs
  const [rows, setRows] = useState<CostRow[]>([])
  const [loadingRows, setLoadingRows] = useState(true)
  const [kind, setKind] = useState<'drink' | 'food' | 'catering' | 'wholesale' | 'prep'>('drink')
  const [search, setSearch] = useState('')
  const [openCats, setOpenCats] = useState<Set<string>>(new Set())
  const [openItem, setOpenItem] = useState<string | null>(null)
  const [openKey, setOpenKey] = useState<string | null>(null)
  const [lines, setLines] = useState<Record<string, Line[]>>({})
  const [priceEdits, setPriceEdits] = useState<Record<string, string>>({})

  const loadRows = useCallback(async () => {
    setLoadingRows(true)
    const { data, error } = await supabase.rpc('menu_cost_report')
    if (error) setMsg(error.message)
    setRows(((data as CostRow[]) ?? []).map((r) => ({ ...r, missing: (r.missing as any) ?? [] })))
    const { data: lm } = await supabase.from('recipes').select('id, labour_minutes').in('recipe_type', ['catering_tray', 'wholesale'])
    setLabourMins(Object.fromEntries(((lm as { id: string; labour_minutes: number | null }[]) ?? []).map((x) => [x.id, x.labour_minutes])))
    setLoadingRows(false)
  }, [supabase])

  // ---------- overhead
  const [expenses, setExpenses] = useState<Expense[]>([])
  const [sales, setSales] = useState<number | null>(null)
  const [lowSales, setLowSales] = useState<number | null>(null)
  const [goalSales, setGoalSales] = useState<number | null>(null)
  const [salesDraft, setSalesDraft] = useState('')
  const [lowDraft, setLowDraft] = useState('')
  const [goalDraft, setGoalDraft] = useState('')
  // Show rent & wages per item? off = contribution only (default)
  const [basis, setBasis] = useState<'off' | 'now' | 'goal'>('off')
  // Real sales from Square (last 30 days, before tax) – null until synced
  const [square30, setSquare30] = useState<number | null>(null)
  // Catering & wholesale: labour by time (hands-on minutes × hourly wage), no rent share
  const [hourlyWage, setHourlyWage] = useState(17.95)
  const [wageDraft, setWageDraft] = useState('17.95')
  const [labourMins, setLabourMins] = useState<Record<string, number | null>>({})
  const [minsEdits, setMinsEdits] = useState<Record<string, string>>({})
  const [expDrafts, setExpDrafts] = useState<Record<string, Partial<Expense> & { amountText?: string }>>({})

  const loadOverhead = useCallback(async () => {
    const [{ data: ex }, { data: st }] = await Promise.all([
      supabase.from('monthly_expenses').select('id, name, amount, kind, sort_order').order('sort_order'),
      supabase.from('cost_settings').select('monthly_sales, low_sales, goal_sales, hourly_wage').eq('id', 1).maybeSingle(),
    ])
    setExpenses(((ex as Expense[]) ?? []).map((e) => ({ ...e, amount: Number(e.amount) })))
    const s = st?.monthly_sales != null ? Number(st.monthly_sales) : null
    setSales(s)
    setSalesDraft(s != null ? String(s) : '')
    const lo = st?.low_sales != null ? Number(st.low_sales) : null
    const go = st?.goal_sales != null ? Number(st.goal_sales) : null
    setLowSales(lo)
    setGoalSales(go)
    const hw = st?.hourly_wage != null ? Number(st.hourly_wage) : 17.95
    setHourlyWage(hw)
    setWageDraft(String(hw))
    setLowDraft(lo != null ? String(lo) : '')
    setGoalDraft(go != null ? String(go) : '')
    const to = new Date()
    const from = new Date(Date.now() - 29 * 86400_000)
    const iso = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'America/Toronto' })
    const { data: sq } = await supabase.rpc('square_sales_summary', { p_from: iso(from), p_to: iso(to) })
    const t = Number((sq as { total?: number } | null)?.total ?? 0)
    setSquare30(t > 0 ? Math.round(t) : null)
  }, [supabase])

  // ---------- item prices
  const [items, setItems] = useState<PriceItem[]>([])
  const [usedIds, setUsedIds] = useState<Set<string>>(new Set())
  const [drafts, setDrafts] = useState<Record<string, PriceDraft>>({})
  const [usedOnly, setUsedOnly] = useState(true)
  const [missingOnly, setMissingOnly] = useState(false)
  const [itemSearch, setItemSearch] = useState('')
  const [savingId, setSavingId] = useState<string | null>(null)
  const [sources, setSources] = useState<{ id: string; name: string }[]>([])
  const [sourceFilter, setSourceFilter] = useState('all')

  const loadItems = useCallback(async () => {
    const [{ data: it }, { data: used }] = await Promise.all([
      supabase
        .from('inventory_items')
        .select(
          'id, name, unit, stock_group, category, package_size, package_size_unit, cost_per_unit, price_paid, price_qty, price_unit, price_updated_at, supplier_id'
        )
        .eq('is_active', true)
        .order('name'),
      supabase.from('recipe_ingredients').select('inventory_item_id, recipes!inner(is_active)').eq('recipes.is_active', true),
    ])
    const { data: sup } = await supabase.from('suppliers').select('id, name').order('name')
    const main = ['A1', 'Costco Business', 'Wholesale Club', 'Ammar']
    setSources(
      ((sup as { id: string; name: string }[]) ?? []).sort(
        (a, b) => (main.indexOf(a.name) + 1 || 99) - (main.indexOf(b.name) + 1 || 99) || a.name.localeCompare(b.name)
      )
    )
    setItems(((it as PriceItem[]) ?? []).filter((i) => i.name !== 'Water'))
    setUsedIds(new Set(((used as any[]) ?? []).map((u) => u.inventory_item_id)))
  }, [supabase])

  useEffect(() => {
    if (staffLoading || !isManager) return
    loadRows()
    loadItems()
    loadOverhead()
  }, [staffLoading, isManager, loadRows, loadItems, loadOverhead])

  // ---------- overhead maths
  const wagesTotal = expenses.filter((e) => e.kind === 'wages').reduce((s, e) => s + e.amount, 0)
  const overheadTotal = expenses.filter((e) => e.kind === 'overhead').reduce((s, e) => s + e.amount, 0)
  const stockTotal = expenses.filter((e) => e.kind === 'ingredients').reduce((s, e) => s + e.amount, 0)
  const CARD_FEE = 0.026 // Square, roughly
  const basisSales = basis === 'now' ? sales : basis === 'goal' ? goalSales : null
  const wagesRate = basisSales && basisSales > 0 ? wagesTotal / basisSales : null
  const overheadRate = basisSales && basisSales > 0 ? overheadTotal / basisSales : null
  const hasRates = basis !== 'off' && wagesRate !== null && overheadRate !== null
  const fixedTotal = wagesTotal + overheadTotal

  // ---------- menu cost helpers
  const kindOf = (r: CostRow) =>
    r.recipe_type === 'drink'
      ? 'drink'
      : r.recipe_type === 'prep_batch'
        ? 'prep'
        : r.recipe_type === 'catering_tray'
          ? 'catering'
          : r.recipe_type === 'wholesale'
            ? 'wholesale'
            : 'food'
  // the café menu (drinks + food) drives the break-even maths; catering & wholesale are extra orders
  const isMenu = (r: CostRow) => kindOf(r) === 'drink' || kindOf(r) === 'food'
  const keyOf = (r: CostRow) => `${r.recipe_id}|${r.size_label ?? ''}`
  const pct = (r: CostRow) => (r.price && r.price > 0 ? Math.round((r.unit_cost / r.price) * 1000) / 10 : null)
  const isOrderKind = (r: CostRow) => kindOf(r) === 'catering' || kindOf(r) === 'wholesale'
  const labourCost = (r: CostRow) => ((labourMins[r.recipe_id] ?? 0) / 60) * hourlyWage
  const split = (r: CostRow) => {
    const price = r.price && r.price > 0 ? r.price : null
    if (price === null) return null
    if (isOrderKind(r)) {
      // extra orders: count the hands-on time; rent is already covered by the café. Wholesale is invoiced (no card fee).
      const fee = kindOf(r) === 'catering' ? price * CARD_FEE : 0
      const wages = labourCost(r)
      return { price, ingredients: r.unit_cost + fee, wages, overhead: 0, profit: price - r.unit_cost - fee - wages }
    }
    const wages = hasRates ? price * (wagesRate as number) : 0
    const overhead = hasRates ? price * (overheadRate as number) : 0
    const fee = price * CARD_FEE
    // with basis off this is the contribution: what one more sale adds after ingredients + card fee
    return { price, ingredients: r.unit_cost + fee, wages, overhead, profit: price - r.unit_cost - fee - wages - overhead }
  }

  const groupItems = (list: CostRow[]) => {
    const map = new Map<string, MenuItem>()
    for (const r of list) {
      if (!map.has(r.recipe_id))
        map.set(r.recipe_id, { recipe_id: r.recipe_id, name: r.name, category: r.category || 'Other', recipe_type: r.recipe_type, sizes: [] })
      map.get(r.recipe_id)!.sizes.push(r)
    }
    return Array.from(map.values())
  }

  const q = search.trim().toLowerCase()
  const shownItems = groupItems(rows.filter((r) => kindOf(r) === kind && r.name.toLowerCase().includes(q)))
  const byCategory = shownItems.reduce<Record<string, MenuItem[]>>((acc, it) => {
    ;(acc[it.category] ||= []).push(it)
    return acc
  }, {})
  const catNames = Object.keys(byCategory)

  const priced = rows.filter((r) => isMenu(r) && r.price && r.price > 0 && r.missing.length === 0)
  const avgPct = (k: string) => {
    const set = priced.filter((r) => kindOf(r) === k)
    if (!set.length) return null
    return Math.round((set.reduce((s, r) => s + r.unit_cost / (r.price as number), 0) / set.length) * 1000) / 10
  }
  const avgFoodRatio = priced.length ? priced.reduce((s, r) => s + r.unit_cost / (r.price as number), 0) / priced.length : null
  const varRatio = avgFoodRatio !== null ? avgFoodRatio + CARD_FEE : null
  const breakEven = varRatio !== null && varRatio < 1 ? fixedTotal / (1 - varRatio) : null
  const profitAt = (s: number | null) => (s && varRatio !== null ? s * (1 - varRatio) - fixedTotal : null)
  const noPrice = rows.filter((r) => isMenu(r) && !r.price).length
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

  async function saveWage() {
    const v = Number(wageDraft.replace(/[$,]/g, ''))
    if (!Number.isFinite(v) || v < 0) return setMsg('Hourly wage must be a number.')
    const { error } = await supabase.from('cost_settings').update({ hourly_wage: v }).eq('id', 1)
    if (error) return setMsg(error.message)
    setHourlyWage(v)
  }
  async function saveMinutes(recipeId: string) {
    const raw = minsEdits[recipeId]
    if (raw === undefined) return
    const v = raw.trim() === '' ? null : Math.round(Number(raw))
    if (v !== null && (!Number.isFinite(v) || v < 0)) return setMsg('Minutes must be a number.')
    const { error } = await supabase.from('recipes').update({ labour_minutes: v }).eq('id', recipeId)
    if (error) return setMsg(error.message)
    setLabourMins((m) => ({ ...m, [recipeId]: v }))
    setMinsEdits((m) => {
      const n = { ...m }
      delete n[recipeId]
      return n
    })
  }

  // ---------- overhead editing
  const expFor = (e: Expense) => ({ ...e, ...expDrafts[e.id] })
  async function saveExpense(e: Expense) {
    const d = expDrafts[e.id]
    if (!d) return
    const amount = d.amountText !== undefined ? Number(d.amountText || 0) : e.amount
    if (Number.isNaN(amount) || amount < 0) return setMsg('Amount must be a number.')
    const { error } = await supabase
      .from('monthly_expenses')
      .update({ name: (d.name ?? e.name).trim() || e.name, kind: d.kind ?? e.kind, amount })
      .eq('id', e.id)
    if (error) return setMsg(error.message)
    setExpDrafts((x) => {
      const n = { ...x }
      delete n[e.id]
      return n
    })
    loadOverhead()
  }
  async function addExpense() {
    const { error } = await supabase
      .from('monthly_expenses')
      .insert({ name: 'New expense', amount: 0, kind: 'overhead', sort_order: (expenses.at(-1)?.sort_order ?? 0) + 1 })
    if (error) return setMsg(error.message)
    loadOverhead()
  }
  async function removeExpense(e: Expense) {
    if (!confirm(`Remove “${e.name}”?`)) return
    const { error } = await supabase.from('monthly_expenses').delete().eq('id', e.id)
    if (error) return setMsg(error.message)
    loadOverhead()
  }
  async function saveSales() {
    const parse = (t: string) => (t.trim() === '' ? null : Number(t.replace(/[$,]/g, '')))
    const v = parse(salesDraft)
    const lo = parse(lowDraft)
    const go = parse(goalDraft)
    if ([v, lo, go].some((x) => x !== null && (Number.isNaN(x) || x < 0))) return setMsg('Sales must be numbers.')
    const { error } = await supabase
      .from('cost_settings')
      .update({ monthly_sales: v, low_sales: lo, goal_sales: go, updated_at: new Date().toISOString() })
      .eq('id', 1)
    if (error) return setMsg(error.message)
    setSales(v)
    setLowSales(lo)
    setGoalSales(go)
    setMsg('Saved.')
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
      (sourceFilter === 'all' || (sourceFilter === 'none' ? !i.supplier_id : i.supplier_id === sourceFilter)) &&
      i.category !== 'prep_batch' &&
      i.name.toLowerCase().includes(itemSearch.trim().toLowerCase())
  )
  const priceGroups = priceList.reduce<Record<string, PriceItem[]>>((acc, i) => {
    ;(acc[i.stock_group || 'Not sorted yet'] ||= []).push(i)
    return acc
  }, {})
  const missingUsed = items.filter((i) => usedIds.has(i.id) && i.category !== 'prep_batch' && !hasPrice(i)).length

  async function saveSource(i: PriceItem, supplierId: string) {
    const { error } = await supabase.from('inventory_items').update({ supplier_id: supplierId || null }).eq('id', i.id)
    if (error) return setMsg(`${i.name}: ${error.message}`)
    setItems((xs) => xs.map((x) => (x.id === i.id ? { ...x, supplier_id: supplierId || null } : x)))
  }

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
          What each item costs to make, its share of wages and rent, what you sell it for, and what’s really left.
        </p>

        <div className="mb-4 flex flex-wrap gap-2">
          {(
            [
              ['menu', 'Menu costs'],
              ['menuprices', '✏️ Menu prices'],
              ['charts', '📊 Charts'],
              ['overhead', `Rent, wages & overhead${hasRates ? '' : ' ⚠️'}`],
              ['prices', `Stock prices (what you pay)${missingUsed ? ` (${missingUsed} missing)` : ''}`],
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

        {msg && (
          <p className="mb-4 rounded-xl bg-white p-3 text-sm font-semibold text-[#620b0b] shadow-sm" onClick={() => setMsg('')}>
            {msg}
          </p>
        )}

        {tab !== 'overhead' && tab !== 'prices' && basis !== 'off' && !hasRates && (
          <p className="mb-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
            Wages and rent aren’t included yet — enter your average <b>monthly sales</b> in{' '}
            <button className="font-bold underline" onClick={() => setTab('overhead')}>
              Rent, wages &amp; overhead
            </button>{' '}
            to see the real profit on each item.
          </p>
        )}

        {tab === 'menu' && (
          <>
            <Covering
              fixedTotal={fixedTotal}
              breakEven={breakEven}
              levels={[
                ['Slow month', lowSales],
                ['Typical month', sales],
                ['Goal', goalSales],
              ]}
              profitAt={profitAt}
              onEdit={() => setTab('overhead')}
            />
            <div className="mb-4 grid gap-3 sm:grid-cols-4">
              <Stat label="Avg drink cost" value={avgPct('drink') !== null ? `${avgPct('drink')}%` : '—'} hint="ingredients · aim ≤ 25%" />
              <Stat label="Avg food cost" value={avgPct('food') !== null ? `${avgPct('food')}%` : '—'} hint="ingredients · aim ≤ 32%" />
              <Stat
                label="Break-even"
                value={breakEven ? `${money(breakEven / 30, 0)}/day` : '—'}
                hint={breakEven ? `${money(breakEven, 0)} a month covers rent & wages` : 'add rent, wages & sales'}
              />
              <Stat label="Missing ingredient prices" value={String(withMissing)} hint={`${noPrice} items have no menu price`} warn={withMissing > 0} />
            </div>

            <div className="mb-4 flex flex-wrap items-center gap-2">
              {typeTabs.map((t) => (
                <button
                  key={t.key}
                  onClick={() => {
                    setKind(t.key)
                    setOpenItem(null)
                  }}
                  className={`rounded-full px-4 py-2 text-sm font-semibold ${kind === t.key ? 'bg-[#2a1a1a] text-white' : 'bg-white shadow-sm'}`}
                >
                  {t.label}
                </button>
              ))}
              <button
                className="rounded-full bg-white px-4 py-2 text-sm shadow-sm"
                onClick={() => setOpenCats(openCats.size >= catNames.length ? new Set() : new Set(catNames))}
              >
                {openCats.size >= catNames.length && catNames.length ? 'Close all' : 'Open all'}
              </button>
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Find…" className={`${input} ml-auto`} />
            </div>
            {(kind === 'catering' || kind === 'wholesale') && (
              <div className="mb-4 rounded-2xl bg-white p-4 text-sm shadow-sm">
                <p>
                  <b>Labour is counted by time</b>: hands-on minutes × hourly wage. No rent share – rent is the same whether
                  or not you take the order, and the café already covers it.
                  {kind === 'wholesale' ? ' No card fee (wholesale is invoiced).' : ' Includes the ~2.6% card fee.'}
                </p>
                <label className="mt-2 flex items-center gap-2">
                  Hourly wage
                  <input
                    className={`${input} w-24 text-right`}
                    inputMode="decimal"
                    value={wageDraft}
                    onChange={(e) => setWageDraft(e.target.value)}
                    onBlur={saveWage}
                    onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                  />
                  <span className="text-[#6b5a52]">/ hour · change the minutes on each item below</span>
                </label>
              </div>
            )}
            {kind !== 'prep' && kind !== 'catering' && kind !== 'wholesale' && (
              <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
                <span className="text-[#6b5a52]">Also take off rent &amp; wages per item:</span>
                {(
                  [
                    ['off', 'No'],
                    ['now', `At typical sales${sales ? ` (${money(sales, 0)})` : ''}`],
                    ['goal', `At goal${goalSales ? ` (${money(goalSales, 0)})` : ''}`],
                  ] as const
                ).map(([k, label]) => (
                  <button
                    key={k}
                    onClick={() => setBasis(k)}
                    className={`rounded-full px-3 py-1.5 font-semibold ${basis === k ? 'bg-[#620b0b] text-white' : 'bg-white shadow-sm'}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}

            {loadingRows ? (
              <p>Working out costs…</p>
            ) : (
              catNames.map((cat) => {
                const list = byCategory[cat]
                const isOpen = q !== '' || openCats.has(cat)
                const pcts = list.flatMap((it) => it.sizes.map(pct)).filter((p): p is number => p !== null)
                const avg = pcts.length ? Math.round((pcts.reduce((a, b) => a + b, 0) / pcts.length) * 10) / 10 : null
                const missingCount = list.filter((it) => it.sizes.some((s) => s.missing.length)).length
                const isOrder = kind === 'catering' || kind === 'wholesale'
                const shareCol = hasRates || isOrder
                return (
                  <section key={cat} className="mb-3 overflow-hidden rounded-3xl border border-[#e7ddd1] bg-white shadow-sm">
                    <button
                      onClick={() =>
                        setOpenCats((s) => {
                          const n = new Set(s)
                          if (n.has(cat)) n.delete(cat)
                          else n.add(cat)
                          return n
                        })
                      }
                      className="flex w-full items-center gap-3 px-5 py-4 text-left"
                    >
                      <span className="text-lg">{isOpen ? '▾' : '▸'}</span>
                      <span className="text-lg font-semibold">{cat}</span>
                      <span className="text-sm text-[#6b5a52]">{list.length} items</span>
                      {missingCount > 0 && (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                          {missingCount} missing prices
                        </span>
                      )}
                      {kind !== 'prep' && avg !== null && (
                        <span className={`ml-auto rounded-full px-3 py-1 text-xs font-bold ${pctStyle(avg)}`}>avg {avg}%</span>
                      )}
                    </button>
                    {isOpen && (
                      <div className="overflow-x-auto border-t border-[#f1e9df]">
                        {kind === 'prep' ? (
                          <PrepTable list={list} openKey={openKey} lines={lines} toggleLines={toggleLines} keyOf={keyOf} />
                        ) : (
                          <table className="w-full min-w-[720px] text-left text-sm">
                            <thead className="text-[#6b5a52]">
                              <tr>
                                <th className="px-5 py-2">Item</th>
                                <th className="px-3 py-2 text-right">{isOrder ? 'Ingredients & packaging' : 'Ingredients'}</th>
                                <th className="px-3 py-2 text-right">{isOrder ? 'Price' : 'Menu price'}</th>
                                <th className="px-3 py-2 text-right">Food cost</th>
                                {shareCol && <th className="px-3 py-2 text-right">{isOrder ? 'Labour (time)' : 'Rent & wages share'}</th>}
                                <th className="px-3 py-2 text-right" title="Price minus ingredients and card fee">
                                  {isOrder ? 'Left after labour' : hasRates ? 'Left after everything' : 'Earns per sale'}
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {list.map((it) => {
                                const open = openItem === it.recipe_id
                                const sp = it.sizes.map(split).filter((x): x is NonNullable<ReturnType<typeof split>> => !!x)
                                const ps = it.sizes.map(pct).filter((p): p is number => p !== null)
                                const worst = ps.length ? Math.max(...ps) : null
                                const missing = it.sizes.some((s) => s.missing.length)
                                const sized = it.sizes.length > 1 || !!it.sizes[0].size_label
                                return (
                                  <Fragment key={it.recipe_id}>
                                    <tr
                                      className={`cursor-pointer border-t border-[#f1e9df] hover:bg-[#faf7f2] ${open ? 'bg-[#faf7f2]' : ''}`}
                                      onClick={() => {
                                        setOpenItem(open ? null : it.recipe_id)
                                        if (!sized && !open) toggleLines(it.sizes[0])
                                      }}
                                    >
                                      <td className="px-5 py-3">
                                        <span className="font-semibold">
                                          {open ? '▾' : '▸'} {it.name}
                                        </span>
                                        {sized && (
                                          <span className="ml-2 text-xs text-[#6b5a52]">
                                            {it.sizes.map((s) => s.size_label || 'one size').join(' · ')}
                                          </span>
                                        )}
                                        {missing && (
                                          <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                                            missing prices
                                          </span>
                                        )}
                                      </td>
                                      <td className="px-3 py-3 text-right font-semibold">{range(it.sizes.map((s) => s.unit_cost), (n) => money(n))}</td>
                                      <td className="px-3 py-3 text-right">
                                        {sp.length ? range(sp.map((x) => x.price), (n) => money(n)) : <span className="text-amber-700">add price</span>}
                                      </td>
                                      <td className="px-3 py-3 text-right">
                                        {worst === null ? (
                                          '—'
                                        ) : (
                                          <span className={`rounded-full px-2 py-1 text-xs font-bold ${pctStyle(worst)}`}>
                                            {range(ps, (n) => `${n}`)}%
                                          </span>
                                        )}
                                      </td>
                                      {shareCol && (
                                        <td className="px-3 py-3 text-right text-[#6b5a52]">
                                          {sp.length ? range(sp.map((x) => x.wages + x.overhead), (n) => money(n)) : '—'}
                                          {isOrder && <span className="block text-[10px]">{labourMins[it.recipe_id] ?? 0} min</span>}
                                        </td>
                                      )}
                                      <td className="px-3 py-3 text-right font-semibold">
                                        {sp.length ? <Profit vals={sp.map((x) => x.profit)} /> : '—'}
                                      </td>
                                    </tr>
                                    {open &&
                                      it.sizes.map((r) => {
                                        const k = keyOf(r)
                                        const p = pct(r)
                                        const s = split(r)
                                        return (
                                          <Fragment key={k}>
                                            <tr className="bg-[#faf7f2] text-sm">
                                              <td className="py-2 pl-10 pr-3">
                                                <span className="font-medium">{r.size_label || 'One size'}</span>
                                                {sized && (
                                                  <button
                                                    onClick={() => toggleLines(r)}
                                                    className="ml-3 text-xs font-semibold text-[#620b0b] underline"
                                                  >
                                                    {openKey === k ? 'hide ingredients' : 'ingredients'}
                                                  </button>
                                                )}
                                              </td>
                                              <td className="px-3 py-2 text-right">{money(r.unit_cost)}</td>
                                              <td className="px-3 py-2 text-right" onClick={(e) => e.stopPropagation()}>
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
                                                {p === null ? '—' : <span className={`rounded-full px-2 py-1 text-xs font-bold ${pctStyle(p)}`}>{p}%</span>}
                                              </td>
                                              {shareCol && (
                                                <td className="px-3 py-2 text-right text-[#6b5a52]" onClick={(e) => e.stopPropagation()}>
                                                  {isOrder ? (
                                                    <label className="inline-flex items-center gap-1">
                                                      <input
                                                        className={`${input} w-16 text-right`}
                                                        inputMode="numeric"
                                                        value={minsEdits[r.recipe_id] ?? String(labourMins[r.recipe_id] ?? '')}
                                                        onChange={(e) => setMinsEdits((x) => ({ ...x, [r.recipe_id]: e.target.value }))}
                                                        onBlur={() => saveMinutes(r.recipe_id)}
                                                        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                                                      />
                                                      min
                                                    </label>
                                                  ) : s ? (
                                                    money(s.wages + s.overhead)
                                                  ) : (
                                                    '—'
                                                  )}
                                                </td>
                                              )}
                                              <td className="px-3 py-2 text-right font-semibold">{s ? <Profit vals={[s.profit]} /> : '—'}</td>
                                            </tr>
                                            {openKey === k && (
                                              <tr className="bg-[#faf7f2]">
                                                <td colSpan={shareCol ? 6 : 5} className="px-10 pb-4">
                                                  {s && <SplitBar s={s} />}
                                                  <Breakdown
                                                    lines={lines[k]}
                                                    total={r.unit_cost}
                                                    perUnit={r.recipe_type !== 'drink' ? r.yield_quantity : 1}
                                                  />
                                                </td>
                                              </tr>
                                            )}
                                          </Fragment>
                                        )
                                      })}
                                  </Fragment>
                                )
                              })}
                            </tbody>
                          </table>
                        )}
                      </div>
                    )}
                  </section>
                )
              })
            )}
            <p className="text-xs text-[#6b5a52]">
              Food cost % = ingredients ÷ menu price (green ≤ 30%, amber up to 38%, red above). <b>Earns per sale</b> = price −
              ingredients − ~2.6% card fee: what one more sale adds towards rent, wages and profit. Rent and wages don’t change
              with each sale, so they’re tracked by the break-even box above instead of being charged to each item (you can
              still switch that on). Tap an item to see its sizes and ingredients.
            </p>
          </>
        )}

        {tab === 'menuprices' && (
          <section className="rounded-3xl border border-[#e7ddd1] bg-white p-5 shadow-sm">
            <h2 className="text-lg font-semibold">Menu prices</h2>
            <p className="mb-3 text-sm text-[#6b5a52]">
              What you charge customers, before tax. Type a new price and tap away – it saves by itself. The % is the
              food cost (ingredients ÷ price). Remember to change Square too.
            </p>
            <input
              className={`${input} mb-4 w-full max-w-sm`}
              placeholder="Search, e.g. latte"
              value={priceSearch}
              onChange={(e) => setPriceSearch(e.target.value)}
            />
            {(
              [
                ['drink', 'Drinks'],
                ['food', 'Food & desserts'],
                ['catering', 'Catering'],
                ['wholesale', 'Wholesale'],
              ] as const
            ).map(([k, title]) => {
              const its = Object.values(
                rows
                  .filter((r) => kindOf(r) === k && r.name.toLowerCase().includes(priceSearch.trim().toLowerCase()))
                  .reduce<Record<string, CostRow[]>>((acc, r) => {
                    ;(acc[r.recipe_id] ??= []).push(r)
                    return acc
                  }, {}),
              ).sort((a, b) => (a[0].category ?? '').localeCompare(b[0].category ?? '') || a[0].name.localeCompare(b[0].name))
              if (!its.length) return null
              return (
                <div key={k} className="mb-5">
                  <h3 className="mb-2 text-xs font-bold uppercase tracking-[0.15em] text-[#6b5a52]">{title}</h3>
                  <ul className="divide-y divide-[#f1e9df]">
                    {its.map((sizes) => (
                      <li key={sizes[0].recipe_id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2">
                        <span className="min-w-[180px] flex-1 font-semibold">
                          {sizes[0].name}
                          {sizes[0].category && <span className="ml-2 text-xs font-normal text-[#6b5a52]">{sizes[0].category}</span>}
                        </span>
                        {sizes.map((r) => {
                          const kk = keyOf(r)
                          const p = pct(r)
                          return (
                            <label key={kk} className="flex items-center gap-1 text-sm">
                              {r.size_label && <span className="text-[#6b5a52]">{r.size_label.replace(/ \d+oz$/, '')}</span>}
                              <span>$</span>
                              <input
                                className={`${input} w-20 text-right`}
                                inputMode="decimal"
                                placeholder="price"
                                value={priceEdits[kk] ?? (r.price != null ? String(r.price) : '')}
                                onChange={(e) => setPriceEdits((x) => ({ ...x, [kk]: e.target.value }))}
                                onBlur={() => savePrice(r)}
                                onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                              />
                              {p !== null && <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${pctStyle(p)}`}>{p}%</span>}
                            </label>
                          )
                        })}
                      </li>
                    ))}
                  </ul>
                </div>
              )
            })}
          </section>
        )}

        {tab === 'charts' && (
          <Charts
            rows={rows.filter(isMenu)}
            kindOf={kindOf}
            split={split}
            pct={pct}
            hasRates={hasRates}
          />
        )}

        {tab === 'overhead' && (
          <div className="grid gap-4 lg:grid-cols-[1.3fr_1fr]">
            <section className="rounded-3xl border border-[#e7ddd1] bg-white p-5 shadow-sm">
              <h2 className="text-lg font-semibold">Monthly costs</h2>
              <p className="mb-3 text-sm text-[#6b5a52]">
                Roughly what you spend in an average month. Stock / ingredients is shown for the full picture but isn’t
                added to items again — that’s already in each recipe’s ingredient cost.
              </p>
              <ul className="divide-y divide-[#f1e9df]">
                {expenses.map((e) => {
                  const d = expFor(e)
                  const dirty = !!expDrafts[e.id]
                  return (
                    <li key={e.id} className="flex flex-wrap items-center gap-2 py-2">
                      <input
                        className={`${input} min-w-[160px] flex-1`}
                        value={d.name}
                        onChange={(ev) => setExpDrafts((x) => ({ ...x, [e.id]: { ...x[e.id], name: ev.target.value } }))}
                      />
                      <select
                        className={input}
                        value={d.kind}
                        onChange={(ev) =>
                          setExpDrafts((x) => ({ ...x, [e.id]: { ...x[e.id], kind: ev.target.value as Expense['kind'] } }))
                        }
                      >
                        {(Object.keys(kindLabels) as Expense['kind'][]).map((k) => (
                          <option key={k} value={k}>
                            {kindLabels[k]}
                          </option>
                        ))}
                      </select>
                      <span className="text-sm">$</span>
                      <input
                        className={`${input} w-28 text-right`}
                        inputMode="decimal"
                        value={expDrafts[e.id]?.amountText ?? String(e.amount)}
                        onChange={(ev) => setExpDrafts((x) => ({ ...x, [e.id]: { ...x[e.id], amountText: ev.target.value } }))}
                      />
                      <span className="text-xs text-[#6b5a52]">/mo</span>
                      <button
                        onClick={() => saveExpense(e)}
                        disabled={!dirty}
                        className="rounded-xl bg-[#620b0b] px-3 py-2 text-sm font-bold text-white disabled:opacity-30"
                      >
                        Save
                      </button>
                      <button onClick={() => removeExpense(e)} className="px-2 text-[#6b5a52]" title="Remove">
                        ✕
                      </button>
                    </li>
                  )
                })}
              </ul>
              <button onClick={addExpense} className="mt-3 rounded-xl border border-[#d9cbbd] px-4 py-2 text-sm font-semibold">
                + Add a cost
              </button>
            </section>

            <div className="space-y-4">
              <section className="rounded-3xl border border-[#e7ddd1] bg-white p-5 shadow-sm">
                <h2 className="text-lg font-semibold">Monthly sales</h2>
                <p className="mb-3 text-sm text-[#6b5a52]">Before tax. Used for the break-even box and the per-item view.</p>
                {square30 != null && (
                  <div className="mb-3 flex flex-wrap items-center gap-2 rounded-2xl bg-[#f7f1e8] p-3 text-sm">
                    <span>
                      Square, last 30 days: <b>{money(square30, 0)}</b>
                    </span>
                    <button
                      onClick={() => setSalesDraft(String(square30))}
                      className="rounded-lg border border-[#d9cbbd] bg-white px-3 py-1 font-semibold"
                    >
                      Use as typical month
                    </button>
                    <a href="/sales" className="font-semibold text-[#620b0b] underline">
                      See sales
                    </a>
                  </div>
                )}
                <div className="grid gap-2 sm:grid-cols-3">
                  {(
                    [
                      ['Slow month', lowDraft, setLowDraft],
                      ['Typical month', salesDraft, setSalesDraft],
                      ['Goal', goalDraft, setGoalDraft],
                    ] as const
                  ).map(([label, val, set]) => (
                    <label key={label} className="text-sm">
                      {label}
                      <div className="flex items-center gap-1">
                        <span>$</span>
                        <input
                          className={`${input} w-full text-right`}
                          inputMode="decimal"
                          value={val}
                          onChange={(e) => set(e.target.value)}
                          onKeyDown={(e) => e.key === 'Enter' && saveSales()}
                        />
                      </div>
                    </label>
                  ))}
                </div>
                <button onClick={saveSales} className="mt-3 rounded-xl bg-[#620b0b] px-4 py-2 font-bold text-white">
                  Save
                </button>
              </section>

              <section className="rounded-3xl border border-[#e7ddd1] bg-white p-5 shadow-sm">
                <h2 className="mb-3 text-lg font-semibold">What this means</h2>
                <dl className="space-y-2 text-sm">
                  <Row k="Wages" v={`${money(wagesTotal, 0)} /mo`} />
                  <Row k="Rent & overhead" v={`${money(overheadTotal, 0)} /mo`} />
                  <Row k="Stock / ingredients" v={`${money(stockTotal, 0)} /mo`} />
                  <Row k="Total going out" v={`${money(wagesTotal + overheadTotal + stockTotal, 0)} /mo`} bold />
                  {sales ? (
                    <>
                      <hr className="border-[#f1e9df]" />
                      <Row k="Rent & wages, typical month" v={`${Math.round((fixedTotal / sales) * 1000) / 10}% of sales`} />
                      {goalSales ? <Row k="Rent & wages at goal" v={`${Math.round((fixedTotal / goalSales) * 1000) / 10}% of sales`} /> : null}
                      <Row
                        k="Left over each month"
                        v={money(sales - wagesTotal - overheadTotal - stockTotal, 0)}
                        bold
                      />
                    </>
                  ) : (
                    <p className="rounded-xl bg-amber-50 p-3 text-amber-900">Add your monthly sales to share these out across the menu.</p>
                  )}
                  {breakEven !== null && (
                    <p className="rounded-xl bg-[#faf7f2] p-3">
                      <b>Break-even:</b> at your current average food cost ({Math.round((avgFoodRatio as number) * 100)}%), you
                      need about <b>{money(breakEven, 0)}</b> in sales a month (≈ {money(breakEven / 30, 0)} a day) to cover
                      everything.
                    </p>
                  )}
                </dl>
              </section>

              <section className="rounded-3xl border border-[#e7ddd1] bg-white p-5 shadow-sm">
                <h2 className="mb-3 text-lg font-semibold">Where the money goes each month</h2>
                <ExpenseBars expenses={expenses} />
              </section>
            </div>
          </div>
        )}

        {tab === 'prices' && (
          <>
            <p className="mb-3 rounded-xl bg-white p-3 text-sm text-[#6b5a52]">
              For each item, type what you pay and how much you get — e.g. <b>$7.68 for 4 L</b> of milk, <b>$30 for 50 pc</b> of
              cups. The app works out the cost per gram / ml / piece and updates every recipe. Prices from receipts or your
              supplier invoices work best.
              <span className="mt-2 block rounded-lg bg-amber-50 px-3 py-2 font-semibold text-amber-900">
                Always enter the price <u>before tax</u> (the shelf price, not including HST) — the HST you pay on supplies is
                claimed back, so the before-tax price is the real cost.
              </span>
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
              <select value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)} className={input}>
                <option value="all">All sources</option>
                {sources.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
                <option value="none">No source</option>
              </select>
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
                          <select
                            value={i.supplier_id ?? ''}
                            onChange={(e) => saveSource(i, e.target.value)}
                            className={`${input} w-40 text-sm`}
                            title="Where you buy it"
                          >
                            <option value="">Source…</option>
                            {sources.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name}
                              </option>
                            ))}
                          </select>
                          <span className="text-sm">I pay $</span>
                          <input
                            className={`${input} w-24 text-right`}
                            inputMode="decimal"
                            value={d.paid}
                            onChange={(e) => setDrafts((x) => ({ ...x, [i.id]: { ...d, paid: e.target.value } }))}
                          />
                          <span className="text-xs text-[#6b5a52]">before tax</span>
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

function Covering({
  fixedTotal,
  breakEven,
  levels,
  profitAt,
  onEdit,
}: {
  fixedTotal: number
  breakEven: number | null
  levels: readonly (readonly [string, number | null])[]
  profitAt: (s: number | null) => number | null
  onEdit: () => void
}) {
  const shown = levels.filter(([, v]) => v && v > 0) as [string, number][]
  if (!fixedTotal || !breakEven || !shown.length) {
    return (
      <div className="mb-4 rounded-3xl bg-amber-50 p-4 text-sm text-amber-900">
        Add rent, wages and your monthly sales in{' '}
        <button onClick={onEdit} className="font-bold underline">
          Rent, wages &amp; overhead
        </button>{' '}
        to see if sales cover the costs.
      </div>
    )
  }
  const max = Math.max(breakEven, ...shown.map(([, v]) => v)) * 1.08
  const pos = (v: number) => `${Math.min(100, (v / max) * 100)}%`
  const fmt = (n: number) => `$${Math.round(n).toLocaleString()}`
  return (
    <section className="mb-4 rounded-3xl border border-[#e7ddd1] bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-baseline gap-2">
        <h2 className="text-lg font-semibold">Are we covering our costs?</h2>
        <span className="text-sm text-[#6b5a52]">
          Rent, wages &amp; bills: {fmt(fixedTotal)}/month · need <b>{fmt(breakEven)}</b> in sales (≈ {fmt(breakEven / 30)} a day)
        </span>
      </div>
      <div className="relative mt-6 mb-2 h-4 rounded-full bg-gradient-to-r from-red-100 via-amber-100 to-green-100">
        <div className="absolute -top-5 -translate-x-1/2 text-[11px] font-bold text-[#2a1a1a]" style={{ left: pos(breakEven) }}>
          break-even
        </div>
        <div className="absolute inset-y-[-4px] w-0.5 bg-[#2a1a1a]" style={{ left: pos(breakEven) }} />
        {shown.map(([label, v]) => (
          <div key={label} className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-[#620b0b]" style={{ left: pos(v) }} title={label} />
        ))}
      </div>
      <div className="mt-3 grid gap-2 sm:grid-cols-3">
        {shown.map(([label, v]) => {
          const p = profitAt(v) ?? 0
          return (
            <div key={label} className={`rounded-2xl p-3 ${p >= 0 ? 'bg-green-50' : 'bg-red-50'}`}>
              <p className="text-xs uppercase tracking-wide text-[#6b5a52]">
                {label} · {fmt(v)}
              </p>
              <p className={`text-xl font-semibold ${p >= 0 ? 'text-green-800' : 'text-red-700'}`}>
                {p >= 0 ? `+${fmt(p)}` : `−${fmt(-p)}`} <span className="text-sm font-normal">/ month</span>
              </p>
              <p className="text-xs text-[#6b5a52]">rent &amp; wages = {Math.round((fixedTotal / v) * 100)}% of sales</p>
            </div>
          )
        })}
      </div>
      <p className="mt-2 text-xs text-[#6b5a52]">
        Profit before your own pay and taxes, using your average food cost and ~2.6% card fees. Every sale above break-even is
        mostly profit.
      </p>
    </section>
  )
}

type Split = { price: number; ingredients: number; wages: number; overhead: number; profit: number }

function Stat({ label, value, hint, warn }: { label: string; value: string; hint: string; warn?: boolean }) {
  return (
    <div className={`rounded-3xl p-4 shadow-sm ${warn ? 'bg-amber-50' : 'bg-white'}`}>
      <p className="text-xs uppercase tracking-[0.15em] text-[#6b5a52]">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-[#2a1a1a]">{value}</p>
      <p className="text-xs text-[#6b5a52]">{hint}</p>
    </div>
  )
}

function Row({ k, v, bold }: { k: string; v: string; bold?: boolean }) {
  return (
    <div className={`flex justify-between ${bold ? 'font-semibold' : ''}`}>
      <dt className="text-[#6b5a52]">{k}</dt>
      <dd>{v}</dd>
    </div>
  )
}

function Profit({ vals }: { vals: number[] }) {
  const lo = Math.min(...vals)
  const hi = Math.max(...vals)
  const f = (n: number) => (n < 0 ? `−$${Math.abs(n).toFixed(2)}` : `$${n.toFixed(2)}`)
  return <span className={lo < 0 ? 'text-red-700' : 'text-green-800'}>{f(lo) === f(hi) ? f(lo) : `${f(lo)} to ${f(hi)}`}</span>
}

function Legend() {
  return (
    <div className="mb-3 flex flex-wrap gap-4 text-xs text-[#2a1a1a]">
      {Object.values(SEG).map((s) => (
        <span key={s.label} className="flex items-center gap-1.5">
          <span className="inline-block h-3 w-3 rounded-sm" style={{ background: s.color }} />
          {s.label}
        </span>
      ))}
    </div>
  )
}

/** One horizontal bar, split into ingredients / wages / overhead / profit, scaled to `max` dollars. */
function StackBar({ s, max, height = 'h-4' }: { s: Split; max: number; height?: string }) {
  const parts = [
    ['ingredients', s.ingredients],
    ['wages', s.wages],
    ['overhead', s.overhead],
    ['profit', Math.max(0, s.profit)],
  ] as const
  return (
    <div className={`flex ${height} gap-[2px]`}>
      {parts.map(([k, v]) =>
        v > 0 ? (
          <div
            key={k}
            title={`${SEG[k].label}: $${v.toFixed(2)} (${Math.round((v / s.price) * 100)}% of price)`}
            className="first:rounded-l last:rounded-r"
            style={{ width: `${(v / max) * 100}%`, background: SEG[k].color }}
          />
        ) : null
      )}
    </div>
  )
}

function SplitBar({ s }: { s: Split }) {
  return (
    <div className="mb-3 max-w-xl pt-2">
      <Legend />
      <StackBar s={s} max={Math.max(s.price, s.ingredients + s.wages + s.overhead)} height="h-6" />
      <p className="mt-1 text-xs text-[#6b5a52]">
        Of the {`$${s.price.toFixed(2)}`} price: ingredients ${s.ingredients.toFixed(2)} · wages ${s.wages.toFixed(2)} · overhead $
        {s.overhead.toFixed(2)} · {s.profit >= 0 ? `profit $${s.profit.toFixed(2)}` : `loss $${Math.abs(s.profit).toFixed(2)}`}
      </p>
    </div>
  )
}

function ExpenseBars({ expenses }: { expenses: Expense[] }) {
  const list = expenses.filter((e) => e.amount > 0).sort((a, b) => b.amount - a.amount)
  const total = list.reduce((s, e) => s + e.amount, 0)
  if (!list.length) return <p className="text-sm text-[#6b5a52]">Add some monthly costs first.</p>
  const max = list[0].amount
  const colour = (k: Expense['kind']) => (k === 'wages' ? SEG.wages.color : k === 'overhead' ? SEG.overhead.color : SEG.ingredients.color)
  return (
    <div className="space-y-2">
      {list.map((e) => (
        <div key={e.id} className="text-sm">
          <div className="flex justify-between">
            <span>{e.name}</span>
            <span className="text-[#6b5a52]">
              ${e.amount.toLocaleString()} · {Math.round((e.amount / total) * 100)}%
            </span>
          </div>
          <div className="h-3 rounded-r bg-[#f1e9df]">
            <div className="h-3 rounded-r" style={{ width: `${(e.amount / max) * 100}%`, background: colour(e.kind) }} />
          </div>
        </div>
      ))}
      <p className="pt-1 text-xs text-[#6b5a52]">
        Colour shows the type: <span style={{ color: SEG.wages.color }}>■</span> wages,{' '}
        <span style={{ color: SEG.overhead.color }}>■</span> rent &amp; overhead, <span style={{ color: SEG.ingredients.color }}>■</span>{' '}
        stock.
      </p>
    </div>
  )
}

function PrepTable({
  list,
  openKey,
  lines,
  toggleLines,
  keyOf,
}: {
  list: MenuItem[]
  openKey: string | null
  lines: Record<string, Line[]>
  toggleLines: (r: CostRow) => void
  keyOf: (r: CostRow) => string
}) {
  return (
    <table className="w-full min-w-[560px] text-left text-sm">
      <thead className="text-[#6b5a52]">
        <tr>
          <th className="px-5 py-2">Item</th>
          <th className="px-3 py-2">Batch</th>
          <th className="px-3 py-2 text-right">Batch cost</th>
          <th className="px-3 py-2 text-right">Cost per unit</th>
        </tr>
      </thead>
      <tbody>
        {list.flatMap((it) =>
          it.sizes.map((r) => {
            const k = keyOf(r)
            return (
              <Fragment key={k}>
                <tr className="cursor-pointer border-t border-[#f1e9df] hover:bg-[#faf7f2]" onClick={() => toggleLines(r)}>
                  <td className="px-5 py-3 font-semibold">
                    {openKey === k ? '▾' : '▸'} {r.name}
                    {r.missing.length > 0 && (
                      <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                        {r.missing.length} without price
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-3 text-[#6b5a52]">
                    {Number(r.yield_quantity)} {r.yield_unit}
                  </td>
                  <td className="px-3 py-3 text-right font-semibold">{money(r.batch_cost)}</td>
                  <td className="px-3 py-3 text-right">
                    {money(r.unit_cost, 4)} / {r.yield_unit}
                  </td>
                </tr>
                {openKey === k && (
                  <tr className="bg-[#faf7f2]">
                    <td colSpan={4} className="px-5 py-3">
                      <Breakdown lines={lines[k]} total={r.batch_cost} perUnit={1} />
                    </td>
                  </tr>
                )}
              </Fragment>
            )
          })
        )}
      </tbody>
    </table>
  )
}

function Charts({
  rows,
  kindOf,
  split,
  pct,
  hasRates,
}: {
  rows: CostRow[]
  kindOf: (r: CostRow) => string
  split: (r: CostRow) => Split | null
  pct: (r: CostRow) => number | null
  hasRates: boolean
}) {
  const [kind, setKind] = useState<'drink' | 'food'>('drink')
  const [cat, setCat] = useState('All')
  const [sort, setSort] = useState<'profit' | 'margin' | 'cost'>('margin')

  const ofKind = rows.filter((r) => kindOf(r) === kind)
  const cats = ['All', ...Array.from(new Set(ofKind.map((r) => r.category || 'Other'))).sort()]
  const inCat = ofKind.filter((r) => cat === 'All' || (r.category || 'Other') === cat)
  const data = inCat
    .map((r) => ({ r, s: split(r), p: pct(r) }))
    .filter((d): d is { r: CostRow; s: Split; p: number } => d.s !== null && d.p !== null)
    .sort((a, b) =>
      sort === 'profit' ? b.s.profit - a.s.profit : sort === 'margin' ? b.s.profit / b.s.price - a.s.profit / a.s.price : b.p - a.p
    )
  const max = Math.max(1, ...data.map((d) => Math.max(d.s.price, d.s.ingredients + d.s.wages + d.s.overhead)))

  // average sale, as shares of price
  const avg = data.length
    ? (['ingredients', 'wages', 'overhead', 'profit'] as const).reduce(
        (acc, k) => ({ ...acc, [k]: data.reduce((s, d) => s + d.s[k] / d.s.price, 0) / data.length }),
        { price: 1 } as Split
      )
    : null
  const losses = data.filter((d) => d.s.profit < 0)
  const label = (r: CostRow) => `${r.name}${r.size_label ? ` · ${r.size_label}` : ''}`
  const ranked = [...data].sort((a, b) => b.p - a.p).slice(0, 15)
  const pMax = Math.max(50, ...ranked.map((d) => d.p))

  const sel = 'rounded-xl border border-[#d9cbbd] bg-white px-3 py-2 text-sm'

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {(['drink', 'food'] as const).map((k) => (
          <button
            key={k}
            onClick={() => {
              setKind(k)
              setCat('All')
            }}
            className={`rounded-full px-4 py-2 text-sm font-semibold ${kind === k ? 'bg-[#2a1a1a] text-white' : 'bg-white shadow-sm'}`}
          >
            {k === 'drink' ? 'Drinks' : 'Food & desserts'}
          </button>
        ))}
        <select className={sel} value={cat} onChange={(e) => setCat(e.target.value)}>
          {cats.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <select className={`${sel} ml-auto`} value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
          <option value="margin">Sort: best margin first</option>
          <option value="profit">Sort: most $ profit first</option>
          <option value="cost">Sort: highest food cost first</option>
        </select>
      </div>

      {!data.length ? (
        <p className="rounded-2xl bg-white p-4 text-[#6b5a52]">No items with a menu price here yet — add prices in Menu costs.</p>
      ) : (
        <>
          <section className="rounded-3xl border border-[#e7ddd1] bg-white p-5 shadow-sm">
            <h2 className="text-lg font-semibold">Where an average {kind === 'drink' ? 'drink' : 'food'} sale goes</h2>
            <p className="mb-3 text-sm text-[#6b5a52]">
              Average across {data.length} priced items{cat !== 'All' ? ` in ${cat}` : ''}.
              {!hasRates && ' Rent & wages aren’t taken off here — switch that on in Menu costs to include them.'}
            </p>
            <Legend />
            {avg && (
              <>
                <StackBar s={avg} max={Math.max(1, avg.ingredients + avg.wages + avg.overhead)} height="h-10" />
                <div className="mt-2 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
                  {(['ingredients', 'wages', 'overhead', 'profit'] as const).map((k) => (
                    <div key={k}>
                      <p className="text-xs text-[#6b5a52]">{SEG[k].label}</p>
                      <p className={`text-xl font-semibold ${k === 'profit' && avg.profit < 0 ? 'text-red-700' : ''}`}>
                        {Math.round(avg[k] * 100)}¢
                      </p>
                      <p className="text-xs text-[#6b5a52]">of every $1</p>
                    </div>
                  ))}
                </div>
              </>
            )}
          </section>

          <section className="rounded-3xl border border-[#e7ddd1] bg-white p-5 shadow-sm">
            <h2 className="text-lg font-semibold">Item by item</h2>
            <p className="mb-3 text-sm text-[#6b5a52]">
              Each bar is the menu price, split into what it costs and what’s left. Hover a colour for the amount.
              {losses.length > 0 && (
                <b className="text-red-700"> {losses.length} item{losses.length > 1 ? 's are' : ' is'} losing money.</b>
              )}
            </p>
            <Legend />
            <div className="space-y-1.5">
              {data.map(({ r, s }) => (
                <div key={`${r.recipe_id}|${r.size_label}`} className="grid grid-cols-[minmax(110px,190px)_1fr_auto] items-center gap-3 text-sm">
                  <span className="truncate" title={label(r)}>
                    {label(r)}
                    {r.missing.length > 0 && <span className="text-amber-700"> *</span>}
                  </span>
                  <StackBar s={s} max={max} />
                  <span className={`w-28 text-right tabular-nums ${s.profit < 0 ? 'font-semibold text-red-700' : 'text-[#2a1a1a]'}`}>
                    {s.profit < 0 ? `−$${Math.abs(s.profit).toFixed(2)}` : `$${s.profit.toFixed(2)}`}{' '}
                    <span className="text-xs text-[#6b5a52]">({Math.round((s.profit / s.price) * 100)}%)</span>
                  </span>
                </div>
              ))}
            </div>
            {data.some((d) => d.r.missing.length) && (
              <p className="mt-3 text-xs text-amber-800">* some ingredients have no price yet, so the real cost is higher.</p>
            )}
          </section>

          <section className="rounded-3xl border border-[#e7ddd1] bg-white p-5 shadow-sm">
            <h2 className="text-lg font-semibold">Highest food cost %</h2>
            <p className="mb-3 text-sm text-[#6b5a52]">Ingredients ÷ menu price. The dashed line is the 30% target.</p>
            <div className="relative space-y-1.5">
              {ranked.map(({ r, p }) => (
                <div key={`${r.recipe_id}|${r.size_label}`} className="grid grid-cols-[minmax(110px,190px)_1fr_3.5rem] items-center gap-3 text-sm">
                  <span className="truncate" title={label(r)}>
                    {label(r)}
                  </span>
                  <div className="relative h-4">
                    <div className="h-4 rounded-r" style={{ width: `${(p / pMax) * 100}%`, background: SEG.ingredients.color }} />
                    <div className="absolute inset-y-[-4px] border-l-2 border-dashed border-[#2a1a1a]/50" style={{ left: `${(30 / pMax) * 100}%` }} />
                  </div>
                  <span className={`text-right font-semibold tabular-nums ${p > 38 ? 'text-red-700' : ''}`}>{p}%</span>
                </div>
              ))}
            </div>
          </section>
        </>
      )}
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
        Anything in red is more than half the cost — worth checking its price in Stock prices.
      </p>
    </div>
  )
}
