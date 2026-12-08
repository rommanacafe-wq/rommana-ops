'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import StaffNav from '@/components/StaffNav'
import { createClient } from '@/utils/supabase/client'
import { useStaff } from '@/lib/useStaff'
import { fmtQty } from '@/lib/ops'
import { isPackUnit } from '@/lib/units'

type Item = {
  id: string
  name: string
  unit: string
  stock_group: string | null
  package_size: number | null
  package_size_unit: string | null
}
type Recent = {
  id: string
  quantity: number
  unit: string | null
  reason: string
  notes: string | null
  created_at: string
  inventory_items: { name: string } | null
}

const reasons = [
  { value: 'expired', label: 'Expired / old', emoji: '📅' },
  { value: 'end_of_day', label: 'End of day', emoji: '🌙' },
  { value: 'damaged', label: 'Dropped / spilled', emoji: '💥' },
  { value: 'made_incorrectly', label: 'Made wrong', emoji: '🔁' },
  { value: 'customer_remake', label: 'Customer remake', emoji: '🙋' },
  { value: 'quality_issue', label: 'Quality issue', emoji: '👎' },
  { value: 'over_prepped', label: 'Made too much', emoji: '📦' },
  { value: 'other', label: 'Other', emoji: '✏️' },
]
const reasonLabel = (v: string) => reasons.find((r) => r.value === v)?.label ?? v

// Units someone might naturally use for this item (e.g. ml of milk even though milk is counted in jugs)
function unitChoices(i: Item) {
  const u = i.unit
  const base = (x: string | null) =>
    !x ? [] : ['g', 'kg'].includes(x) ? ['g', 'kg'] : ['ml', 'L'].includes(x) ? ['ml', 'L'] : [x]
  const list = [u, ...(isPackUnit(u) ? base(i.package_size_unit) : base(u))]
  return Array.from(new Set(list.filter(Boolean)))
}

export default function WasteLogPage() {
  const supabase = useMemo(() => createClient(), [])
  const { loading: staffLoading } = useStaff()

  const [items, setItems] = useState<Item[]>([])
  const [recent, setRecent] = useState<Recent[]>([])
  const [search, setSearch] = useState('')
  const [item, setItem] = useState<Item | null>(null)
  const [qty, setQty] = useState('')
  const [unit, setUnit] = useState('')
  const [reason, setReason] = useState('')
  const [notes, setNotes] = useState('')
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const loadRecent = useCallback(async () => {
    const since = new Date()
    since.setHours(0, 0, 0, 0)
    since.setDate(since.getDate() - 1)
    const { data } = await supabase
      .from('waste_logs')
      .select('id, quantity, unit, reason, notes, created_at, inventory_items(name)')
      .gte('created_at', since.toISOString())
      .order('created_at', { ascending: false })
      .limit(15)
    setRecent(((data as any[]) ?? []).map((r) => ({ ...r, inventory_items: Array.isArray(r.inventory_items) ? r.inventory_items[0] : r.inventory_items })))
  }, [supabase])

  useEffect(() => {
    if (staffLoading) return
    supabase
      .from('inventory_items')
      .select('id, name, unit, stock_group, package_size, package_size_unit')
      .eq('is_active', true)
      .order('name')
      .then(({ data }) => setItems(((data as Item[]) ?? []).filter((i) => i.name !== 'Water')))
    loadRecent()
  }, [staffLoading, supabase, loadRecent])

  const q = search.trim().toLowerCase()
  const matches = q ? items.filter((i) => i.name.toLowerCase().includes(q)).slice(0, 12) : []

  function pick(i: Item) {
    setItem(i)
    setSearch('')
    setUnit(unitChoices(i)[0])
    setMsg(null)
  }

  async function save() {
    if (!item) return setMsg({ ok: false, text: 'Pick what was wasted first.' })
    if (!(Number(qty) > 0)) return setMsg({ ok: false, text: 'Enter how much was wasted.' })
    if (!reason) return setMsg({ ok: false, text: 'Tap a reason.' })
    setSaving(true)
    const { data, error } = await supabase.rpc('log_waste', {
      p_item: item.id,
      p_qty: Number(qty),
      p_unit: unit,
      p_reason: reason,
      p_notes: notes.trim() || null,
    })
    setSaving(false)
    if (error) return setMsg({ ok: false, text: error.message })
    setMsg({ ok: true, text: `Logged ${qty} ${unit} of ${item.name}. ${data?.left != null ? `Stock now ${fmtQty(data.left)} ${item.unit}.` : ''}` })
    setItem(null)
    setQty('')
    setReason('')
    setNotes('')
    loadRecent()
  }

  const big = 'w-full rounded-2xl border border-[#d9cbbd] bg-white px-4 py-4 text-lg outline-none focus:border-[#620b0b]'

  return (
    <main className="min-h-screen bg-[#f7f1e8] p-4 md:p-6">
      <div className="mx-auto max-w-3xl">
        <StaffNav />
        <h1 className="text-3xl font-semibold text-[#2a1a1a]">Log waste</h1>
        <p className="mb-4 text-sm text-[#6b5a52]">Anything thrown out — it comes off stock and helps us see what we’re losing.</p>

        {msg && (
          <p className={`mb-4 rounded-2xl p-4 font-semibold ${msg.ok ? 'bg-green-100 text-green-800' : 'bg-red-50 text-red-700'}`}>{msg.text}</p>
        )}

        <section className="space-y-5 rounded-3xl bg-white p-5 shadow-sm">
          {/* 1. what */}
          <div>
            <p className="mb-2 font-semibold">1. What was wasted?</p>
            {item ? (
              <div className="flex items-center justify-between rounded-2xl bg-[#faf7f2] px-4 py-3">
                <span className="text-lg font-semibold">{item.name}</span>
                <button onClick={() => setItem(null)} className="text-sm text-[#620b0b] underline">
                  change
                </button>
              </div>
            ) : (
              <>
                <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Type to search, e.g. milk, croissant…" className={big} />
                {matches.length > 0 && (
                  <div className="mt-2 grid gap-2 sm:grid-cols-2">
                    {matches.map((i) => (
                      <button key={i.id} onClick={() => pick(i)} className="rounded-2xl bg-[#faf7f2] px-4 py-3 text-left hover:bg-[#f1e9df]">
                        <span className="block font-semibold">{i.name}</span>
                        <span className="text-xs text-[#6b5a52]">{i.stock_group}</span>
                      </button>
                    ))}
                  </div>
                )}
                {q && matches.length === 0 && <p className="mt-2 text-sm text-[#6b5a52]">Nothing found — try another word.</p>}
              </>
            )}
          </div>

          {/* 2. how much */}
          <div className={item ? '' : 'pointer-events-none opacity-40'}>
            <p className="mb-2 font-semibold">2. How much?</p>
            <div className="flex gap-2">
              <input inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} placeholder="e.g. 2" className={`${big} flex-1`} />
              {item && (
                <div className="flex gap-1">
                  {unitChoices(item).map((u) => (
                    <button
                      key={u}
                      onClick={() => setUnit(u)}
                      className={`rounded-2xl px-4 text-lg font-semibold ${unit === u ? 'bg-[#620b0b] text-white' : 'bg-[#f7f1e8]'}`}
                    >
                      {u}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* 3. why */}
          <div className={item ? '' : 'pointer-events-none opacity-40'}>
            <p className="mb-2 font-semibold">3. Why?</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {reasons.map((r) => (
                <button
                  key={r.value}
                  onClick={() => setReason(r.value)}
                  className={`rounded-2xl px-3 py-3 text-sm font-semibold ${reason === r.value ? 'bg-[#620b0b] text-white' : 'bg-[#f7f1e8]'}`}
                >
                  <span className="block text-xl">{r.emoji}</span>
                  {r.label}
                </button>
              ))}
            </div>
            <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Note (optional)" className={`${big} mt-3 py-3 text-base`} />
          </div>

          <button onClick={save} disabled={saving} className="w-full rounded-2xl bg-[#620b0b] py-4 text-lg font-bold text-white disabled:opacity-40">
            {saving ? 'Saving…' : 'Log waste'}
          </button>
        </section>

        <section className="mt-5 rounded-3xl bg-white p-5 shadow-sm">
          <h2 className="mb-2 font-semibold">Logged since yesterday</h2>
          {recent.length === 0 ? (
            <p className="text-sm text-[#6b5a52]">Nothing yet.</p>
          ) : (
            <ul className="divide-y divide-[#f1e9df] text-sm">
              {recent.map((r) => (
                <li key={r.id} className="flex justify-between gap-3 py-2">
                  <span>
                    <b>{r.inventory_items?.name}</b> · {fmtQty(r.quantity)} {r.unit}
                    <span className="block text-xs text-[#6b5a52]">
                      {reasonLabel(r.reason)}
                      {r.notes ? ` · ${r.notes}` : ''}
                    </span>
                  </span>
                  <span className="whitespace-nowrap text-xs text-[#6b5a52]">
                    {new Date(r.created_at).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </main>
  )
}
