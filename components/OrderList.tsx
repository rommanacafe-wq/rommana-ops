'use client'

import { useEffect, useMemo, useState } from 'react'
import { createClient } from '@/utils/supabase/client'
import { fmtQty } from '@/lib/ops'
import { isPackUnit } from '@/lib/units'

export type OrderItem = {
  id: string
  name: string
  unit: string
  current_quantity: number
  par_level: number
  reorder_level: number
  storage_location: string | null
  cost_per_unit?: number | null
  suppliers: { name: string } | null
}

type Pack = { id: string; buy_amount: number | null; price_paid: number | null; price_qty: number | null; price_unit: string | null }

const SOURCE_ORDER = ['A1', 'Costco Business', 'Wholesale Club', 'Ammar']
const NO_SOURCE = 'No source set'
const GOT_KEY = 'rommana-order-got'

const money = (n: number) => `$${n.toFixed(2)}`
const plural = (n: number, w: string) => (n === 1 || /s$/.test(w) ? w : `${w}s`)

export default function OrderList<T extends OrderItem>({
  items,
  isLow,
  noLevels,
  onMsg,
}: {
  items: T[]
  isLow: (i: T) => boolean
  noLevels: number
  onMsg: (m: string) => void
}) {
  const supabase = useMemo(() => createClient(), [])
  const [packs, setPacks] = useState<Record<string, Pack>>({})
  const [buyEdit, setBuyEdit] = useState<Record<string, string>>({})
  const [extra, setExtra] = useState<string[]>([])
  const [adding, setAdding] = useState('')
  const [got, setGot] = useState<Set<string>>(new Set())
  const [view, setView] = useState<string>('all')

  useEffect(() => {
    supabase.rpc('item_buy_packs').then(({ data }) => {
      const map: Record<string, Pack> = {}
      ;((data as Pack[]) ?? []).forEach((p) => (map[p.id] = p))
      setPacks(map)
    })
    try {
      const saved = JSON.parse(localStorage.getItem(GOT_KEY) || '{}')
      if (saved.day === new Date().toDateString()) setGot(new Set(saved.ids))
    } catch {}
  }, [supabase])

  function toggleGot(id: string) {
    setGot((g) => {
      const n = new Set(g)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      try {
        localStorage.setItem(GOT_KEY, JSON.stringify({ day: new Date().toDateString(), ids: [...n] }))
      } catch {}
      return n
    })
  }

  // ---- build the list
  const rows = items
    .filter((i) => isLow(i) || extra.includes(i.id))
    .map((i) => {
      const par = Number(i.par_level) || Number(i.reorder_level) * 2
      const need = Math.max(par - Number(i.current_quantity), 0)
      const p = packs[i.id]
      const packAmt = p?.buy_amount && p.buy_amount > 0 ? Number(p.buy_amount) : null
      // how many of the thing you actually buy (a case, a bag, a jug…)
      let buyCount: number
      let buyLabel: string
      let est: number | null
      if (packAmt && p?.price_qty && p.price_unit) {
        const suggested = Math.max(Math.ceil(need / packAmt - 1e-9), extra.includes(i.id) && need === 0 ? 1 : 0)
        buyCount = buyEdit[i.id] !== undefined ? Number(buyEdit[i.id]) || 0 : suggested
        const what = `${fmtQty(Number(p.price_qty))} ${p.price_unit}`
        buyLabel =
          Math.abs(packAmt - 1) < 1e-9
            ? plural(buyCount, i.unit)
            : Number(p.price_qty) === 1
              ? plural(buyCount, p.price_unit)
              : `× ${what}`
        est = p.price_paid != null ? buyCount * Number(p.price_paid) : null
      } else {
        const whole = isPackUnit(i.unit) || ['pc', 'piece', 'can', 'bottle'].includes(i.unit)
        const suggested = whole ? Math.ceil(need - 1e-9) : Math.round(need * 100) / 100
        buyCount = buyEdit[i.id] !== undefined ? Number(buyEdit[i.id]) || 0 : Math.max(suggested, extra.includes(i.id) && need === 0 ? 1 : 0)
        buyLabel = i.unit
        est = i.cost_per_unit ? buyCount * Number(i.cost_per_unit) : null
      }
      return { ...i, need, buyCount, buyLabel, est, packAmt, source: i.suppliers?.name || NO_SOURCE }
    })

  type Row = (typeof rows)[number]
  const bySource = rows.reduce<Record<string, Row[]>>((acc, r) => {
    ;(acc[r.source] ||= []).push(r)
    return acc
  }, {})
  const rank = (s: string) => (s === NO_SOURCE ? 999 : SOURCE_ORDER.indexOf(s) === -1 ? 100 : SOURCE_ORDER.indexOf(s))
  const sources = Object.keys(bySource).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
  const shownSources = view === 'all' ? sources : sources.filter((s) => s === view)
  const total = rows.reduce((s, r) => s + (r.est ?? 0), 0)

  const lineText = (r: Row) =>
    `${got.has(r.id) ? '✅' : '☐'} ${r.name} — ${fmtQty(r.buyCount)} ${r.buyLabel}${r.est != null ? ` (~${money(r.est)})` : ''}`

  async function copy(list: string[]) {
    const text = list
      .map((s) => {
        const rs = bySource[s]
        const t = rs.reduce((a, r) => a + (r.est ?? 0), 0)
        return `*${s}*${t ? ` — about ${money(t)}` : ''}\n${rs.map(lineText).join('\n')}`
      })
      .join('\n\n')
    try {
      await navigator.clipboard.writeText(`Rommana shopping list – ${new Date().toLocaleDateString()}\n\n${text}`)
      onMsg('Copied — paste it into WhatsApp or notes.')
    } catch {
      onMsg('Could not copy automatically on this device.')
    }
  }

  const notListed = items.filter((i) => !isLow(i) && !extra.includes(i.id))

  return (
    <section className="space-y-4">
      {/* summary */}
      <div className="flex flex-wrap items-center gap-2 rounded-3xl border border-[#e7ddd1] bg-white p-4 shadow-sm">
        <div className="mr-auto">
          <p className="text-lg font-semibold text-[#2a1a1a]">
            {rows.length} {rows.length === 1 ? 'item' : 'items'} to buy
            {total > 0 && <span className="text-[#6b5a52]"> · about {money(total)}</span>}
          </p>
          <p className="text-xs text-[#6b5a52]">
            Amounts fill items back up to “Full”. Change any amount, tick items off as you shop.
          </p>
        </div>
        <select value={view} onChange={(e) => setView(e.target.value)} className="rounded-xl border border-[#d9cbbd] bg-white px-3 py-2 text-sm">
          <option value="all">All stores</option>
          {sources.map((s) => (
            <option key={s} value={s}>
              {s} ({bySource[s].length})
            </option>
          ))}
        </select>
        <button onClick={() => copy(shownSources)} className="rounded-xl bg-[#620b0b] px-4 py-2 text-sm font-bold text-white">
          Copy list
        </button>
      </div>

      {rows.length === 0 && (
        <p className="rounded-3xl bg-white p-5 text-[#6b5a52] shadow-sm">
          Nothing is at or below its reorder level.
          {noLevels > 0 && ' (Items without a reorder level are never flagged — set them in Count → Set levels.)'}
        </p>
      )}

      {/* one card per store */}
      {shownSources.map((s) => {
        const rs = bySource[s]
        const t = rs.reduce((a, r) => a + (r.est ?? 0), 0)
        const done = rs.filter((r) => got.has(r.id)).length
        return (
          <div key={s} className="overflow-hidden rounded-3xl border border-[#e7ddd1] bg-white shadow-sm">
            <div className="flex flex-wrap items-center gap-3 border-b border-[#f1e9df] bg-[#faf7f2] px-5 py-3">
              <h2 className="text-xl font-semibold text-[#620b0b]">{s}</h2>
              <span className="text-sm text-[#6b5a52]">
                {rs.length} items{t ? ` · about ${money(t)}` : ''}
                {done ? ` · ${done} got` : ''}
              </span>
              <button onClick={() => copy([s])} className="ml-auto rounded-xl border border-[#d9cbbd] bg-white px-3 py-1.5 text-sm">
                Copy {s === NO_SOURCE ? 'these' : s}
              </button>
            </div>
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase tracking-wide text-[#6b5a52]">
                <tr>
                  <th className="w-10 px-3 py-2"></th>
                  <th className="px-2 py-2">Item</th>
                  <th className="px-2 py-2">Have</th>
                  <th className="px-2 py-2">Buy</th>
                  <th className="px-3 py-2 text-right">Est.</th>
                </tr>
              </thead>
              <tbody>
                {rs.map((r) => {
                  const isGot = got.has(r.id)
                  return (
                    <tr key={r.id} className={`border-t border-[#f1e9df] ${isGot ? 'bg-green-50 text-[#6b5a52]' : ''}`}>
                      <td className="px-3 py-3">
                        <input
                          type="checkbox"
                          checked={isGot}
                          onChange={() => toggleGot(r.id)}
                          className="h-5 w-5 accent-[#620b0b]"
                          aria-label={`Got ${r.name}`}
                        />
                      </td>
                      <td className="px-2 py-3">
                        <p className={`font-semibold ${isGot ? 'line-through' : ''}`}>{r.name}</p>
                        {r.storage_location && <p className="text-xs text-[#6b5a52]">{r.storage_location}</p>}
                      </td>
                      <td className="px-2 py-3 text-[#6b5a52]">
                        {fmtQty(r.current_quantity)} {r.unit}
                        <span className="block text-xs">full = {fmtQty(Number(r.par_level) || Number(r.reorder_level) * 2)}</span>
                      </td>
                      <td className="px-2 py-3">
                        <div className="flex items-center gap-2">
                          <input
                            inputMode="decimal"
                            value={buyEdit[r.id] ?? String(r.buyCount)}
                            onChange={(e) => setBuyEdit((b) => ({ ...b, [r.id]: e.target.value }))}
                            className="w-16 rounded-xl border border-[#d9cbbd] px-2 py-1.5 text-center text-base font-bold"
                          />
                          <span className="font-medium">{r.buyLabel}</span>
                        </div>
                        {r.packAmt && Math.abs(r.packAmt - 1) > 1e-9 && (
                          <p className="mt-0.5 text-xs text-[#6b5a52]">
                            = {fmtQty(r.buyCount * r.packAmt)} {r.unit}
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-3 text-right font-semibold">{r.est != null ? money(r.est) : '—'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )
      })}

      {/* add something that isn't low */}
      <div className="flex flex-wrap items-center gap-2 rounded-3xl border border-dashed border-[#d9cbbd] bg-white/60 p-4">
        <span className="text-sm text-[#6b5a52]">Need something else?</span>
        <select value={adding} onChange={(e) => setAdding(e.target.value)} className="min-w-[220px] flex-1 rounded-xl border border-[#d9cbbd] bg-white px-3 py-2 text-sm">
          <option value="">Add an item to the list…</option>
          {notListed.map((i) => (
            <option key={i.id} value={i.id}>
              {i.name} ({i.suppliers?.name || 'no source'})
            </option>
          ))}
        </select>
        <button
          disabled={!adding}
          onClick={() => {
            setExtra((x) => [...x, adding])
            setAdding('')
          }}
          className="rounded-xl bg-[#2a1a1a] px-4 py-2 text-sm font-bold text-white disabled:opacity-30"
        >
          Add
        </button>
      </div>
      <p className="text-xs text-[#6b5a52]">
        Est. uses the prices in Costs → Item prices. The store comes from each item’s Source — change it there or in Stock items.
      </p>
    </section>
  )
}
