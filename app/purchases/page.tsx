'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { createClient } from '@/utils/supabase/client'
import StaffNav from '@/components/StaffNav'
import { useStaff } from '@/lib/useStaff'
import { PURCHASE_CATEGORIES, shrinkImage } from '@/lib/purchases'

type Purchase = {
  id: string
  store_name: string | null
  purchase_date: string
  total: number | null
  status: string
  receipt_path: string | null
  suppliers: { name: string } | null
  purchase_lines: { category: string; line_total: number | null }[]
}

const money = (n: number) => `$${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const monthKey = (d: string) => d.slice(0, 7)
const monthName = (k: string) => new Date(`${k}-15`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })

export default function PurchasesPage() {
  const supabase = useMemo(() => createClient(), [])
  const router = useRouter()
  const { isManager, loading: staffLoading } = useStaff()
  const fileRef = useRef<HTMLInputElement>(null)

  const [rows, setRows] = useState<Purchase[]>([])
  const [loading, setLoading] = useState(true)
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7))
  const [budget, setBudget] = useState<number | null>(null)
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState('')

  const load = useCallback(async () => {
    const [{ data, error }, { data: ex }] = await Promise.all([
      supabase
        .from('purchases')
        .select('id, store_name, purchase_date, total, status, receipt_path, suppliers(name), purchase_lines(category, line_total)')
        .order('purchase_date', { ascending: false })
        .order('created_at', { ascending: false }),
      supabase.from('monthly_expenses').select('amount').eq('kind', 'ingredients'),
    ])
    if (error) setMsg(error.message)
    setRows(((data as any[]) ?? []).map((r) => ({ ...r, suppliers: Array.isArray(r.suppliers) ? r.suppliers[0] ?? null : r.suppliers })))
    setBudget(((ex as { amount: number }[]) ?? []).reduce((s, e) => s + Number(e.amount), 0) || null)
    setLoading(false)
  }, [supabase])

  useEffect(() => {
    if (!staffLoading && isManager) load()
  }, [staffLoading, isManager, load])

  async function scan(file: File) {
    setMsg('')
    try {
      setBusy('Uploading photo…')
      const blob = await shrinkImage(file)
      const path = `${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}.jpg`
      const { error: upErr } = await supabase.storage.from('receipts').upload(path, blob, { contentType: 'image/jpeg' })
      if (upErr) throw upErr
      const { data: p, error } = await supabase.from('purchases').insert({ receipt_path: path }).select('id').single()
      if (error) throw error
      setBusy('Reading the receipt… (10–20 seconds)')
      const res = await fetch('/api/receipts/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ purchase_id: p.id }),
      })
      const out = await res.json().catch(() => ({}))
      router.push(`/purchases/${p.id}${res.ok ? '' : `?scan=${encodeURIComponent(out.error || 'failed')}`}`)
    } catch (e: any) {
      setMsg(e?.message || 'Something went wrong.')
      setBusy('')
    }
  }

  async function addManual() {
    const { data: p, error } = await supabase.from('purchases').insert({}).select('id').single()
    if (error) return setMsg(error.message)
    router.push(`/purchases/${p.id}`)
  }

  // ---- this month
  const months = Array.from(new Set([new Date().toISOString().slice(0, 7), ...rows.map((r) => monthKey(r.purchase_date))])).sort().reverse()
  const inMonth = rows.filter((r) => monthKey(r.purchase_date) === month)
  const saved = inMonth.filter((r) => r.status === 'saved')
  const monthTotal = saved.reduce((s, r) => s + Number(r.total ?? 0), 0)
  const byStore = saved.reduce<Record<string, number>>((acc, r) => {
    const k = r.suppliers?.name || r.store_name || 'Unknown store'
    acc[k] = (acc[k] ?? 0) + Number(r.total ?? 0)
    return acc
  }, {})
  const byCat = saved.reduce<Record<string, number>>((acc, r) => {
    r.purchase_lines.forEach((l) => (acc[l.category] = (acc[l.category] ?? 0) + Number(l.line_total ?? 0)))
    return acc
  }, {})
  const ingredientsSpend = (byCat['Ingredients'] ?? 0) + (byCat['Drinks for resale'] ?? 0)
  const maxStore = Math.max(1, ...Object.values(byStore))
  const maxCat = Math.max(1, ...Object.values(byCat))

  if (!staffLoading && !isManager) {
    return (
      <main className="min-h-screen bg-[#f7f1e8] p-6">
        <div className="mx-auto max-w-3xl">
          <StaffNav />
          <p className="rounded-2xl bg-white p-6">Purchases are for managers only.</p>
        </div>
      </main>
    )
  }

  return (
    <main className="min-h-screen bg-[#f7f1e8] p-4 md:p-6">
      <div className="mx-auto max-w-5xl">
        <StaffNav />
        <div className="mb-4 flex flex-wrap items-end gap-3">
          <div className="mr-auto">
            <h1 className="text-3xl font-semibold text-[#2a1a1a]">Purchases</h1>
            <p className="text-sm text-[#6b5a52]">Snap a receipt — the app reads the items, sorts them and logs the spend.</p>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (f) scan(f)
            }}
          />
          <button
            onClick={() => fileRef.current?.click()}
            disabled={!!busy}
            className="rounded-2xl bg-[#620b0b] px-5 py-3 text-lg font-bold text-white disabled:opacity-50"
          >
            📷 Scan a receipt
          </button>
          <button onClick={addManual} disabled={!!busy} className="rounded-2xl border border-[#d9cbbd] bg-white px-4 py-3 font-semibold">
            Type one in
          </button>
          <Link href="/purchases/tax" className="rounded-2xl border border-[#d9cbbd] bg-white px-4 py-3 font-semibold">
            HST report
          </Link>
        </div>

        {busy && <p className="mb-4 animate-pulse rounded-xl bg-white p-4 font-semibold text-[#620b0b] shadow-sm">{busy}</p>}
        {msg && <p className="mb-4 rounded-xl bg-white p-3 text-sm font-semibold text-[#620b0b] shadow-sm">{msg}</p>}

        <div className="mb-4 flex flex-wrap items-center gap-2">
          <select value={month} onChange={(e) => setMonth(e.target.value)} className="rounded-xl border border-[#d9cbbd] bg-white px-3 py-2 font-semibold">
            {months.map((m) => (
              <option key={m} value={m}>
                {monthName(m)}
              </option>
            ))}
          </select>
        </div>

        <div className="mb-4 grid gap-3 sm:grid-cols-3">
          <Stat label="Spent this month" value={money(monthTotal)} hint={`${saved.length} receipts saved`} />
          <Stat
            label="Ingredients & resale"
            value={money(ingredientsSpend)}
            hint={budget ? `estimate in Costs: ${money(budget)} / month` : 'set an estimate in Costs'}
            warn={!!budget && ingredientsSpend > budget}
          />
          <Stat
            label="Waiting to check"
            value={String(inMonth.filter((r) => r.status === 'draft').length)}
            hint="scanned but not saved yet"
            warn={inMonth.some((r) => r.status === 'draft')}
          />
        </div>

        {saved.length > 0 && (
          <div className="mb-4 grid gap-4 md:grid-cols-2">
            <Bars title="By store" data={byStore} max={maxStore} color="#620b0b" />
            <Bars title="By category" data={byCat} max={maxCat} color="#0d9488" order={[...PURCHASE_CATEGORIES]} />
          </div>
        )}

        <section className="overflow-hidden rounded-3xl border border-[#e7ddd1] bg-white shadow-sm">
          <h2 className="border-b border-[#f1e9df] px-5 py-3 text-lg font-semibold">Receipts — {monthName(month)}</h2>
          {loading ? (
            <p className="p-5 text-[#6b5a52]">Loading…</p>
          ) : inMonth.length === 0 ? (
            <p className="p-5 text-[#6b5a52]">No receipts this month yet.</p>
          ) : (
            <ul className="divide-y divide-[#f1e9df]">
              {inMonth.map((r) => (
                <li key={r.id}>
                  <Link href={`/purchases/${r.id}`} className="flex items-center gap-3 px-5 py-3 hover:bg-[#faf7f2]">
                    <span className="text-2xl">{r.receipt_path ? '🧾' : '✍️'}</span>
                    <span className="flex-1">
                      <span className="block font-semibold">{r.suppliers?.name || r.store_name || 'Unknown store'}</span>
                      <span className="text-xs text-[#6b5a52]">
                        {new Date(`${r.purchase_date}T12:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })} ·{' '}
                        {r.purchase_lines.length} items
                      </span>
                    </span>
                    {r.status === 'draft' && (
                      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800">CHECK & SAVE</span>
                    )}
                    <span className="w-24 text-right font-semibold">{r.total != null ? money(Number(r.total)) : '—'}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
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

function Bars({ title, data, max, color, order }: { title: string; data: Record<string, number>; max: number; color: string; order?: string[] }) {
  const keys = Object.keys(data).sort((a, b) => (order ? order.indexOf(a) - order.indexOf(b) : data[b] - data[a]))
  return (
    <section className="rounded-3xl border border-[#e7ddd1] bg-white p-5 shadow-sm">
      <h2 className="mb-3 font-semibold">{title}</h2>
      <div className="space-y-2">
        {keys.map((k) => (
          <div key={k} className="text-sm">
            <div className="flex justify-between">
              <span>{k}</span>
              <span className="tabular-nums text-[#6b5a52]">{money(data[k])}</span>
            </div>
            <div className="h-3 rounded-r bg-[#f1e9df]">
              <div className="h-3 rounded-r" style={{ width: `${(data[k] / max) * 100}%`, background: color }} />
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}
