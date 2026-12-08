'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/utils/supabase/client'
import StaffNav from '@/components/StaffNav'
import { useStaff } from '@/lib/useStaff'

type Row = {
  id: string
  purchase_date: string
  store_name: string | null
  subtotal: number | null
  tax: number | null
  total: number | null
  payment_method: string | null
  hst_number: string | null
  receipt_path: string | null
  status: string
  suppliers: { name: string; charges_hst: boolean; hst_number: string | null } | null
}
type Store = { id: string; name: string; charges_hst: boolean; hst_number: string | null }

const money = (n: number) => `$${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const iso = (d: Date) => d.toISOString().slice(0, 10)

function period(kind: string): [string, string] {
  const now = new Date()
  const y = now.getFullYear()
  const m = now.getMonth()
  const q = Math.floor(m / 3)
  switch (kind) {
    case 'month':
      return [iso(new Date(y, m, 1)), iso(new Date(y, m + 1, 0))]
    case 'lastmonth':
      return [iso(new Date(y, m - 1, 1)), iso(new Date(y, m, 0))]
    case 'quarter':
      return [iso(new Date(y, q * 3, 1)), iso(new Date(y, q * 3 + 3, 0))]
    case 'lastquarter':
      return [iso(new Date(y, q * 3 - 3, 1)), iso(new Date(y, q * 3, 0))]
    case 'lastyear':
      return [`${y - 1}-01-01`, `${y - 1}-12-31`]
    default:
      return [`${y}-01-01`, `${y}-12-31`]
  }
}

export default function TaxReportPage() {
  const supabase = useMemo(() => createClient(), [])
  const { isManager, loading: staffLoading } = useStaff()
  const [kind, setKind] = useState('quarter')
  const [[from, to], setRange] = useState<[string, string]>(period('quarter'))
  const [rows, setRows] = useState<Row[]>([])
  const [drafts, setDrafts] = useState(0)
  const [stores, setStores] = useState<Store[]>([])
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState('')

  const load = useCallback(async () => {
    const [{ data, error }, { count }, { data: st }] = await Promise.all([
      supabase
        .from('purchases')
        .select('id, purchase_date, store_name, subtotal, tax, total, payment_method, hst_number, receipt_path, status, suppliers(name, charges_hst, hst_number)')
        .eq('status', 'saved')
        .gte('purchase_date', from)
        .lte('purchase_date', to)
        .order('purchase_date'),
      supabase.from('purchases').select('id', { count: 'exact', head: true }).eq('status', 'draft').gte('purchase_date', from).lte('purchase_date', to),
      supabase.from('suppliers').select('id, name, charges_hst, hst_number').order('name'),
    ])
    if (error) setMsg(error.message)
    setRows(((data as any[]) ?? []).map((r) => ({ ...r, suppliers: Array.isArray(r.suppliers) ? r.suppliers[0] ?? null : r.suppliers })))
    setDrafts(count ?? 0)
    setStores((st as Store[]) ?? [])
  }, [supabase, from, to])

  useEffect(() => {
    if (!staffLoading && isManager) load()
  }, [staffLoading, isManager, load])

  const storeOf = (r: Row) => r.suppliers?.name || r.store_name || 'Unknown store'
  const chargesHst = (r: Row) => r.suppliers?.charges_hst !== false
  const hstNo = (r: Row) => r.hst_number || r.suppliers?.hst_number || ''
  const issues = (r: Row) => {
    const out: string[] = []
    if (!r.receipt_path) out.push('no receipt photo')
    if (chargesHst(r) && r.tax == null) out.push('HST amount missing')
    if (chargesHst(r) && Number(r.tax) > 0 && Number(r.total ?? 0) >= 30 && !hstNo(r)) out.push('store’s HST # missing')
    return out
  }

  const sum = (k: 'subtotal' | 'tax' | 'total') => rows.reduce((s, r) => s + Number(r[k] ?? 0), 0)
  const withIssues = rows.filter((r) => issues(r).length).length

  async function viewPhoto(r: Row) {
    if (!r.receipt_path) return
    const { data } = await supabase.storage.from('receipts').createSignedUrl(r.receipt_path, 600)
    if (data?.signedUrl) window.open(data.signedUrl, '_blank')
  }

  function csv() {
    const head = ['Date', 'Store', 'Store HST #', 'Subtotal', 'HST paid', 'Total', 'Paid with', 'Receipt photo', 'Notes']
    const lines = rows.map((r) =>
      [
        r.purchase_date,
        storeOf(r),
        hstNo(r),
        Number(r.subtotal ?? 0).toFixed(2),
        Number(r.tax ?? 0).toFixed(2),
        Number(r.total ?? 0).toFixed(2),
        r.payment_method ?? '',
        r.receipt_path ? fileName(r) : '',
        [chargesHst(r) ? '' : 'store does not charge HST', ...issues(r)].filter(Boolean).join('; '),
      ]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`)
        .join(',')
    )
    lines.push(['', 'TOTAL', '', sum('subtotal').toFixed(2), sum('tax').toFixed(2), sum('total').toFixed(2), '', '', ''].map((v) => `"${v}"`).join(','))
    return [head.join(','), ...lines].join('\n')
  }
  const fileName = (r: Row) =>
    `${r.purchase_date} ${storeOf(r).replace(/[^\w ]+/g, '')} ${Number(r.total ?? 0).toFixed(2)} ${r.id.slice(0, 4)}.jpg`

  function downloadCsv() {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([csv()], { type: 'text/csv' }))
    a.download = `Rommana purchases HST ${from} to ${to}.csv`
    a.click()
  }

  async function downloadZip() {
    setBusy('Gathering receipt photos…')
    try {
      const { default: JSZip } = await import('jszip')
      const zip = new JSZip()
      zip.file(`Rommana purchases HST ${from} to ${to}.csv`, csv())
      let n = 0
      for (const r of rows.filter((x) => x.receipt_path)) {
        const { data } = await supabase.storage.from('receipts').download(r.receipt_path!)
        if (data) zip.file(`receipts/${fileName(r)}`, data)
        setBusy(`Gathering receipt photos… ${++n}`)
      }
      const blob = await zip.generateAsync({ type: 'blob' })
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = `Rommana receipts ${from} to ${to}.zip`
      a.click()
    } catch (e: any) {
      setMsg(e?.message || 'Could not build the zip.')
    }
    setBusy('')
  }

  async function saveStore(s: Store, patch: Partial<Store>) {
    const { error } = await supabase.from('suppliers').update(patch).eq('id', s.id)
    if (error) return setMsg(error.message)
    setStores((xs) => xs.map((x) => (x.id === s.id ? { ...x, ...patch } : x)))
    load()
  }

  if (!staffLoading && !isManager) {
    return (
      <main className="min-h-screen bg-[#f7f1e8] p-6">
        <div className="mx-auto max-w-3xl">
          <StaffNav />
          <p className="rounded-2xl bg-white p-6">Managers only.</p>
        </div>
      </main>
    )
  }

  const btn = (k: string, label: string) => (
    <button
      key={k}
      onClick={() => {
        setKind(k)
        setRange(period(k))
      }}
      className={`rounded-full px-4 py-2 text-sm font-semibold ${kind === k ? 'bg-[#620b0b] text-white' : 'bg-white shadow-sm'}`}
    >
      {label}
    </button>
  )

  return (
    <main className="min-h-screen bg-[#f7f1e8] p-4 md:p-6">
      <div className="mx-auto max-w-6xl">
        <StaffNav />
        <Link href="/purchases" className="text-sm text-[#620b0b] underline">
          ← Purchases
        </Link>
        <h1 className="mt-2 text-3xl font-semibold text-[#2a1a1a]">HST & receipts report</h1>
        <p className="mb-4 text-sm text-[#6b5a52]">
          Every saved purchase with the HST you paid — for your HST return (input tax credits) and to hand to your accountant.
        </p>

        <div className="mb-4 flex flex-wrap items-center gap-2">
          {btn('month', 'This month')}
          {btn('lastmonth', 'Last month')}
          {btn('quarter', 'This quarter')}
          {btn('lastquarter', 'Last quarter')}
          {btn('year', 'This year')}
          {btn('lastyear', 'Last year')}
          <span className="ml-2 flex items-center gap-1 text-sm">
            <input type="date" value={from} onChange={(e) => (setKind('custom'), setRange([e.target.value, to]))} className="rounded-xl border border-[#d9cbbd] px-2 py-1.5" />
            to
            <input type="date" value={to} onChange={(e) => (setKind('custom'), setRange([from, e.target.value]))} className="rounded-xl border border-[#d9cbbd] px-2 py-1.5" />
          </span>
        </div>

        {busy && <p className="mb-4 animate-pulse rounded-xl bg-white p-3 font-semibold text-[#620b0b] shadow-sm">{busy}</p>}
        {msg && <p className="mb-4 rounded-xl bg-white p-3 text-sm font-semibold text-[#620b0b] shadow-sm">{msg}</p>}

        <div className="mb-4 grid gap-3 sm:grid-cols-4">
          <Stat label="HST paid (to claim back)" value={money(sum('tax'))} big />
          <Stat label="Spent before tax" value={money(sum('subtotal'))} />
          <Stat label="Spent incl. tax" value={money(sum('total'))} hint={`${rows.length} receipts`} />
          <Stat
            label="Need attention"
            value={String(withIssues + drafts)}
            hint={`${withIssues} with gaps · ${drafts} not saved yet`}
            warn={withIssues + drafts > 0}
          />
        </div>

        <div className="mb-4 flex flex-wrap gap-2">
          <button onClick={downloadCsv} disabled={!rows.length} className="rounded-xl bg-[#620b0b] px-4 py-2 font-bold text-white disabled:opacity-40">
            Download spreadsheet (CSV)
          </button>
          <button onClick={downloadZip} disabled={!rows.length || !!busy} className="rounded-xl border border-[#d9cbbd] bg-white px-4 py-2 font-semibold disabled:opacity-40">
            Download all receipts (zip)
          </button>
        </div>

        <section className="mb-6 overflow-x-auto rounded-3xl border border-[#e7ddd1] bg-white shadow-sm">
          <table className="w-full min-w-[860px] text-sm">
            <thead className="text-left text-xs uppercase tracking-wide text-[#6b5a52]">
              <tr>
                <th className="px-4 py-2">Date</th>
                <th className="px-2 py-2">Store</th>
                <th className="px-2 py-2">Store HST #</th>
                <th className="px-2 py-2 text-right">Before tax</th>
                <th className="px-2 py-2 text-right">HST</th>
                <th className="px-2 py-2 text-right">Total</th>
                <th className="px-2 py-2">Receipt</th>
                <th className="px-4 py-2">Check</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const is = issues(r)
                return (
                  <tr key={r.id} className="border-t border-[#f1e9df]">
                    <td className="px-4 py-2 whitespace-nowrap">{r.purchase_date}</td>
                    <td className="px-2 py-2">
                      <Link href={`/purchases/${r.id}`} className="font-semibold underline-offset-2 hover:underline">
                        {storeOf(r)}
                      </Link>
                    </td>
                    <td className="px-2 py-2 text-[#6b5a52]">{chargesHst(r) ? hstNo(r) || '—' : 'no HST charged'}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{money(Number(r.subtotal ?? 0))}</td>
                    <td className="px-2 py-2 text-right font-semibold tabular-nums">{money(Number(r.tax ?? 0))}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{money(Number(r.total ?? 0))}</td>
                    <td className="px-2 py-2">
                      {r.receipt_path ? (
                        <button onClick={() => viewPhoto(r)} className="text-[#620b0b] underline">
                          view
                        </button>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-4 py-2">
                      {is.length ? (
                        <span className="text-xs font-semibold text-amber-800">⚠ {is.join(', ')}</span>
                      ) : (
                        <span className="text-xs text-green-700">✓</span>
                      )}
                    </td>
                  </tr>
                )
              })}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-6 text-[#6b5a52]">
                    No saved purchases in this period.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </section>

        <section className="rounded-3xl border border-[#e7ddd1] bg-white p-5 shadow-sm">
          <h2 className="text-lg font-semibold">Stores</h2>
          <p className="mb-3 text-sm text-[#6b5a52]">
            Untick stores that don’t charge HST (like Hale — coffee beans are zero-rated), so their receipts aren’t flagged. The
            HST # is filled in automatically from scanned receipts.
          </p>
          <ul className="divide-y divide-[#f1e9df]">
            {stores.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-3 py-2">
                <span className="min-w-[160px] flex-1 font-medium">{s.name}</span>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" className="h-4 w-4 accent-[#620b0b]" checked={s.charges_hst} onChange={(e) => saveStore(s, { charges_hst: e.target.checked })} />
                  charges HST
                </label>
                <input
                  defaultValue={s.hst_number ?? ''}
                  placeholder="HST # (optional)"
                  onBlur={(e) => e.target.value !== (s.hst_number ?? '') && saveStore(s, { hst_number: e.target.value || null })}
                  className="w-56 rounded-xl border border-[#d9cbbd] px-3 py-1.5 text-sm"
                />
              </li>
            ))}
          </ul>
        </section>

        <p className="mt-4 text-xs text-[#6b5a52]">
          To claim HST back, keep the receipt for each purchase; for purchases of $30 or more it needs to show the store’s HST number.
          Check the exact rules with your accountant.
        </p>
      </div>
    </main>
  )
}

function Stat({ label, value, hint, warn, big }: { label: string; value: string; hint?: string; warn?: boolean; big?: boolean }) {
  return (
    <div className={`rounded-3xl p-4 shadow-sm ${warn ? 'bg-amber-50' : big ? 'bg-[#620b0b] text-white' : 'bg-white'}`}>
      <p className={`text-xs uppercase tracking-[0.15em] ${big ? 'text-white/80' : 'text-[#6b5a52]'}`}>{label}</p>
      <p className="mt-1 text-2xl font-semibold">{value}</p>
      {hint && <p className={`text-xs ${big ? 'text-white/80' : 'text-[#6b5a52]'}`}>{hint}</p>}
    </div>
  )
}
