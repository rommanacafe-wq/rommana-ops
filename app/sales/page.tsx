'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { createClient } from '@/utils/supabase/client'
import StaffNav from '@/components/StaffNav'
import { useStaff } from '@/lib/useStaff'

type Summary = {
  total: number
  tax: number
  orders: number
  days: { day: string; net: number; orders: number }[]
  locations: { name: string; net: number }[]
  items: { name: string; qty: number; net: number; matched: boolean }[]
  matched_share: number
}
type Unmatched = { item_name: string; variation_name: string; modifiers: string; qty: number; net: number; last_sold: string }
type Recipe = { id: string; name: string; category: string | null; recipe_type: string; sizes: string[] | null }
type MapRow = {
  id: string
  item_name: string
  variation_name: string
  modifier_name: string
  recipe_id: string | null
  size_label: string | null
  ignore: boolean
}
type Draft = { recipe: string; size: string; modifier: string }

const money = (n: number, d = 2) =>
  `$${Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d })}`
const iso = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'America/Toronto' })
const SIZE_WORDS = ['iced', 'medium', 'large', 'small', 'oat', 'almond', 'milk', 'cream', 'cold foam', 'sweet', 'non sweet', 'soft']
const isSizeWord = (m: string) => SIZE_WORDS.some((w) => m.toLowerCase().startsWith(w))
const keyOf = (u: Unmatched) => `${u.item_name}|${u.variation_name}|${u.modifiers}`

const RANGES = [
  { id: 'today', label: 'Today' },
  { id: '7', label: 'Last 7 days' },
  { id: '30', label: 'Last 30 days' },
  { id: 'month', label: 'This month' },
  { id: 'lastmonth', label: 'Last month' },
] as const
type RangeId = (typeof RANGES)[number]['id']

function rangeDates(id: RangeId): [string, string] {
  const now = new Date()
  const today = iso(now)
  if (id === 'today') return [today, today]
  if (id === '7') return [iso(new Date(Date.now() - 6 * 86400_000)), today]
  if (id === '30') return [iso(new Date(Date.now() - 29 * 86400_000)), today]
  const [y, m] = today.split('-').map(Number)
  if (id === 'month') return [`${today.slice(0, 7)}-01`, today]
  const py = m === 1 ? y - 1 : y
  const pm = m === 1 ? 12 : m - 1
  const last = new Date(py, pm, 0).getDate()
  const mm = String(pm).padStart(2, '0')
  return [`${py}-${mm}-01`, `${py}-${mm}-${last}`]
}

function ago(t: string | null) {
  if (!t) return 'never'
  const mins = Math.round((Date.now() - new Date(t).getTime()) / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins} min ago`
  const h = Math.round(mins / 60)
  if (h < 48) return `${h} h ago`
  return `${Math.round(h / 24)} days ago`
}

export default function SalesPage() {
  const supabase = useMemo(() => createClient(), [])
  const { isManager, loading: staffLoading } = useStaff()

  const [range, setRange] = useState<RangeId>('7')
  const [sum, setSum] = useState<Summary | null>(null)
  const [lastRun, setLastRun] = useState<string | null>(null)
  const [unmatched, setUnmatched] = useState<Unmatched[]>([])
  const [recipes, setRecipes] = useState<Recipe[]>([])
  const [maps, setMaps] = useState<MapRow[]>([])
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState('')
  const [showAllItems, setShowAllItems] = useState(false)
  const [showMatched, setShowMatched] = useState(false)

  const load = useCallback(async () => {
    const [from, to] = rangeDates(range)
    const [{ data: s, error }, { data: st }, { data: um }, { data: rc }, { data: mp }] = await Promise.all([
      supabase.rpc('square_sales_summary', { p_from: from, p_to: to }),
      supabase.from('square_sync_state').select('last_run_at').eq('id', 1).maybeSingle(),
      supabase.rpc('square_unmatched', { p_days: 60 }),
      supabase.from('recipes').select('id, name, category, recipe_type, sizes').in('recipe_type', ['drink', 'food', 'dessert']).order('name'),
      supabase.from('square_item_map').select('*').order('item_name'),
    ])
    if (error) setMsg(error.message)
    setSum(s as Summary)
    setLastRun((st as { last_run_at: string | null } | null)?.last_run_at ?? null)
    setUnmatched(((um as Unmatched[]) ?? []).map((u) => ({ ...u, qty: Number(u.qty), net: Number(u.net) })))
    setRecipes((rc as Recipe[]) ?? [])
    setMaps((mp as MapRow[]) ?? [])
  }, [supabase, range])

  useEffect(() => {
    if (!staffLoading && isManager) load()
  }, [staffLoading, isManager, load])

  async function syncNow(days?: number) {
    setBusy(days ? `Pulling the last ${days} days from Square…` : 'Syncing with Square…')
    setMsg('')
    try {
      const res = await fetch('/api/square/sync-sales', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(days ? { days } : {}),
      })
      const j = await res.json()
      if (!res.ok) throw new Error(j.error || 'Sync failed')
      setMsg(
        `Synced ${j.orders} orders.${j.stock_done ? ` ${j.stock_done} sales taken out of stock.` : ''}${
          j.complete ? '' : ' There’s more – press Sync again to keep going.'
        }`,
      )
      await load()
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Sync failed')
    }
    setBusy('')
  }

  function draftFor(u: Unmatched): Draft {
    const d = drafts[keyOf(u)]
    if (d) return d
    const flavours = u.modifiers ? u.modifiers.split(', ').filter((m) => !isSizeWord(m)) : []
    return { recipe: '', size: '', modifier: flavours.length === 1 ? flavours[0] : '' }
  }

  async function saveMatch(u: Unmatched, ignore: boolean) {
    const d = draftFor(u)
    if (!ignore && !d.recipe) {
      setMsg('Pick a recipe first.')
      return
    }
    setBusy('Saving…')
    const { error } = await supabase.rpc('save_square_match', {
      p_item: u.item_name,
      p_variation: u.variation_name,
      p_modifier: d.modifier,
      p_recipe: ignore ? null : d.recipe,
      p_size: d.size,
      p_ignore: ignore,
    })
    setBusy('')
    if (error) return setMsg(error.message)
    setMsg(ignore ? `“${u.item_name}” won’t be asked about again.` : 'Matched.')
    load()
  }

  async function removeMap(m: MapRow) {
    setBusy('Removing…')
    const { error } = await supabase.rpc('save_square_match', {
      p_item: m.item_name,
      p_variation: m.variation_name,
      p_modifier: m.modifier_name,
      p_recipe: null,
      p_size: null,
      p_ignore: false,
    })
    setBusy('')
    if (error) return setMsg(error.message)
    load()
  }

  const byType = useMemo(() => {
    const g: Record<string, Recipe[]> = {}
    for (const r of recipes) (g[r.category || r.recipe_type] ??= []).push(r)
    return Object.entries(g).sort(([a], [b]) => a.localeCompare(b))
  }, [recipes])
  const recipeName = (id: string | null) => recipes.find((r) => r.id === id)?.name ?? '—'

  if (!staffLoading && !isManager) {
    return (
      <main className="min-h-screen bg-[#f7f1e8] p-6">
        <div className="mx-auto max-w-3xl">
          <StaffNav />
          <p className="rounded-2xl bg-white p-6">Sales are for managers only.</p>
        </div>
      </main>
    )
  }

  const days = sum?.days ?? []
  const maxDay = Math.max(1, ...days.map((d) => Number(d.net)))
  const nDays = Math.max(1, days.length)
  const items = sum?.items ?? []
  const shownItems = showAllItems ? items : items.slice(0, 12)

  return (
    <main className="min-h-screen bg-[#f7f1e8] p-4 md:p-6">
      <div className="mx-auto max-w-5xl">
        <StaffNav />
        <div className="mb-4 flex flex-wrap items-end gap-3">
          <div className="mr-auto">
            <h1 className="text-3xl font-semibold text-[#2a1a1a]">Sales</h1>
            <p className="text-sm text-[#6b5a52]">From Square, before tax and tips. Updates by itself every half hour while open.</p>
          </div>
          <span className="text-sm text-[#6b5a52]">Last synced {ago(lastRun)}</span>
          <button
            onClick={() => syncNow()}
            disabled={!!busy}
            className="rounded-2xl bg-[#620b0b] px-5 py-3 font-bold text-white disabled:opacity-50"
          >
            ↻ Sync now
          </button>
        </div>

        {busy && <p className="mb-4 animate-pulse rounded-xl bg-white p-4 font-semibold text-[#620b0b] shadow-sm">{busy}</p>}
        {msg && <p className="mb-4 rounded-xl bg-white p-3 text-sm font-semibold text-[#620b0b] shadow-sm">{msg}</p>}

        <div className="mb-4 flex flex-wrap gap-2">
          {RANGES.map((r) => (
            <button
              key={r.id}
              onClick={() => setRange(r.id)}
              className={`rounded-full px-4 py-2 text-sm font-semibold ${
                range === r.id ? 'bg-[#2a1a1a] text-white' : 'bg-white text-[#2a1a1a] shadow-sm'
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>

        <div className="mb-4 grid gap-3 sm:grid-cols-4">
          <Stat label="Sales" value={money(sum?.total ?? 0, 0)} hint={`+ ${money(sum?.tax ?? 0, 0)} tax collected`} />
          <Stat label="Orders" value={String(sum?.orders ?? 0)} hint="completed sales" />
          <Stat label="Average order" value={money((sum?.total ?? 0) / Math.max(1, sum?.orders ?? 0))} hint="before tax" />
          <Stat label="Per day" value={money((sum?.total ?? 0) / nDays, 0)} hint={`over ${days.length} day${days.length === 1 ? '' : 's'} with sales`} />
        </div>

        {days.length > 1 && (
          <section className="mb-4 rounded-3xl border border-[#e7ddd1] bg-white p-5 shadow-sm">
            <h2 className="mb-3 text-lg font-semibold">By day</h2>
            <div className="flex h-40 items-end gap-1">
              {days.map((d) => (
                <div key={d.day} className="group relative flex h-full flex-1 flex-col justify-end">
                  <div
                    className="rounded-t-md bg-[#620b0b]/80 group-hover:bg-[#620b0b]"
                    style={{ height: `${(Number(d.net) / maxDay) * 100}%` }}
                  />
                  <div className="pointer-events-none absolute -top-8 left-1/2 z-10 hidden -translate-x-1/2 whitespace-nowrap rounded-md bg-[#2a1a1a] px-2 py-1 text-xs text-white group-hover:block">
                    {new Date(`${d.day}T12:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}:{' '}
                    {money(d.net, 0)} · {d.orders} orders
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-1 flex justify-between text-xs text-[#6b5a52]">
              <span>{days[0]?.day}</span>
              <span>{days[days.length - 1]?.day}</span>
            </div>
          </section>
        )}

        <div className="mb-4 grid gap-4 md:grid-cols-3">
          <section className="rounded-3xl border border-[#e7ddd1] bg-white p-5 shadow-sm md:col-span-2">
            <h2 className="mb-3 text-lg font-semibold">What sold</h2>
            {items.length === 0 ? (
              <p className="text-sm text-[#6b5a52]">No sales in this range yet.</p>
            ) : (
              <table className="w-full text-sm">
                <thead className="text-left text-xs uppercase text-[#6b5a52]">
                  <tr>
                    <th className="py-1">Item</th>
                    <th className="py-1 text-right">Sold</th>
                    <th className="py-1 text-right">Sales</th>
                  </tr>
                </thead>
                <tbody>
                  {shownItems.map((it) => (
                    <tr key={it.name} className="border-t border-[#f1e9df]">
                      <td className="py-1.5">
                        {it.name}
                        {!it.matched && <span className="ml-2 rounded bg-amber-100 px-1.5 text-xs text-amber-800">not matched</span>}
                      </td>
                      <td className="py-1.5 text-right">{Number(it.qty)}</td>
                      <td className="py-1.5 text-right">{money(it.net)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {items.length > 12 && (
              <button onClick={() => setShowAllItems(!showAllItems)} className="mt-2 text-sm font-semibold text-[#620b0b] underline">
                {showAllItems ? 'Show top 12' : `Show all ${items.length}`}
              </button>
            )}
          </section>
          <section className="rounded-3xl border border-[#e7ddd1] bg-white p-5 shadow-sm">
            <h2 className="mb-3 text-lg font-semibold">Where</h2>
            <ul className="space-y-2 text-sm">
              {(sum?.locations ?? []).map((l) => (
                <li key={l.name} className="flex justify-between">
                  <span>{l.name}</span>
                  <b>{money(l.net, 0)}</b>
                </li>
              ))}
            </ul>
            <hr className="my-3 border-[#f1e9df]" />
            <p className="text-sm text-[#6b5a52]">
              {Math.round((sum?.matched_share ?? 0) * 100)}% of these sales are matched to a recipe, so stock and costs
              can follow them.
            </p>
          </section>
        </div>

        <section className="mb-4 rounded-3xl border border-[#e7ddd1] bg-white p-5 shadow-sm">
          <h2 className="text-lg font-semibold">Match Square items to recipes</h2>
          <p className="mb-3 text-sm text-[#6b5a52]">
            Once an item is matched, every sale of it takes its ingredients out of stock. Items made in batches (cakes,
            trays) are counted when you log the batch instead. Busiest first, last 60 days.
          </p>
          {unmatched.length === 0 ? (
            <p className="rounded-xl bg-[#eef6ee] p-3 text-sm font-semibold text-[#2f6b2f]">Everything sold is matched 🎉</p>
          ) : (
            <ul className="divide-y divide-[#f1e9df]">
              {unmatched.map((u) => {
                const d = draftFor(u)
                const rec = recipes.find((r) => r.id === d.recipe)
                const mods = u.modifiers ? u.modifiers.split(', ') : []
                const set = (p: Partial<Draft>) => setDrafts((s) => ({ ...s, [keyOf(u)]: { ...d, ...p } }))
                return (
                  <li key={keyOf(u)} className="flex flex-wrap items-center gap-2 py-3">
                    <div className="min-w-[200px] flex-1">
                      <div className="font-semibold">
                        {u.item_name}
                        {u.variation_name && u.variation_name !== 'Regular' ? ` – ${u.variation_name}` : ''}
                      </div>
                      <div className="text-xs text-[#6b5a52]">
                        {u.modifiers ? `${u.modifiers} · ` : ''}
                        {u.qty} sold · {money(u.net, 0)}
                      </div>
                    </div>
                    <select
                      value={d.recipe}
                      onChange={(e) => set({ recipe: e.target.value, size: '' })}
                      className="max-w-[220px] rounded-xl border border-[#d9cbbd] bg-white px-2 py-2 text-sm"
                    >
                      <option value="">Which recipe?</option>
                      {byType.map(([cat, rs]) => (
                        <optgroup key={cat} label={cat}>
                          {rs.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.name}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                    {rec?.sizes && rec.sizes.length > 1 && (
                      <select
                        value={d.size}
                        onChange={(e) => set({ size: e.target.value })}
                        className="rounded-xl border border-[#d9cbbd] bg-white px-2 py-2 text-sm"
                      >
                        <option value="">Size: from the order</option>
                        {rec.sizes.map((s) => (
                          <option key={s} value={s}>
                            Always {s}
                          </option>
                        ))}
                      </select>
                    )}
                    {mods.filter((m) => !isSizeWord(m)).length > 0 && (
                      <select
                        value={d.modifier}
                        onChange={(e) => set({ modifier: e.target.value })}
                        className="rounded-xl border border-[#d9cbbd] bg-white px-2 py-2 text-sm"
                        title="Use this when the option decides the drink, e.g. Tea + London Fog"
                      >
                        <option value="">Any options</option>
                        {mods
                          .filter((m) => !isSizeWord(m))
                          .map((m) => (
                            <option key={m} value={m}>
                              Only with “{m}”
                            </option>
                          ))}
                      </select>
                    )}
                    <button
                      onClick={() => saveMatch(u, false)}
                      disabled={!!busy || !d.recipe}
                      className="rounded-xl bg-[#620b0b] px-3 py-2 text-sm font-bold text-white disabled:opacity-40"
                    >
                      Match
                    </button>
                    <button
                      onClick={() => saveMatch(u, true)}
                      disabled={!!busy}
                      className="rounded-xl border border-[#d9cbbd] px-3 py-2 text-sm font-semibold"
                      title="Merch, donations, add-ons – sales still count, stock isn't touched"
                    >
                      Not a recipe
                    </button>
                  </li>
                )
              })}
            </ul>
          )}

          <button onClick={() => setShowMatched(!showMatched)} className="mt-4 text-sm font-semibold text-[#620b0b] underline">
            {showMatched ? 'Hide' : 'Show'} matched items ({maps.length})
          </button>
          {showMatched && (
            <ul className="mt-2 divide-y divide-[#f1e9df] text-sm">
              {maps.map((m) => (
                <li key={m.id} className="flex flex-wrap items-center gap-2 py-2">
                  <span className="flex-1">
                    <b>{m.item_name}</b>
                    {m.variation_name !== '*' && m.variation_name ? ` – ${m.variation_name}` : ''}
                    {m.modifier_name ? ` + ${m.modifier_name}` : ''}
                  </span>
                  <span className="text-[#6b5a52]">
                    → {m.ignore ? 'not a recipe' : recipeName(m.recipe_id)}
                    {m.size_label ? ` (${m.size_label})` : ''}
                  </span>
                  <button onClick={() => removeMap(m)} disabled={!!busy} className="rounded-lg px-2 py-1 text-xs text-[#620b0b] underline">
                    Undo
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <p className="mb-8 text-xs text-[#6b5a52]">
          Need older history?{' '}
          <button onClick={() => syncNow(365)} disabled={!!busy} className="font-semibold underline">
            Pull the last year from Square
          </button>{' '}
          (older sales are only counted, never taken out of stock).
        </p>
      </div>
    </main>
  )
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-3xl border border-[#e7ddd1] bg-white p-4 shadow-sm">
      <div className="text-sm text-[#6b5a52]">{label}</div>
      <div className="text-2xl font-bold text-[#2a1a1a]">{value}</div>
      {hint && <div className="text-xs text-[#6b5a52]">{hint}</div>}
    </div>
  )
}
