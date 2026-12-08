'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import { createClient } from '@/utils/supabase/client'
import StaffNav from '@/components/StaffNav'
import { useStaff } from '@/lib/useStaff'
import { BUY_UNITS, PURCHASE_CATEGORIES } from '@/lib/purchases'

type Header = {
  id: string
  supplier_id: string | null
  store_name: string | null
  purchase_date: string
  subtotal: number | null
  tax: number | null
  total: number | null
  payment_method: string | null
  receipt_path: string | null
  status: 'draft' | 'saved'
  notes: string | null
  hst_number: string | null
}
type Line = {
  key: string
  description: string
  inventory_item_id: string | null
  category: string
  quantity: string
  unit: string
  line_total: string
  update_price: boolean
  add_to_stock: boolean
}
type Item = { id: string; name: string; unit: string; stock_group: string | null }

const num = (s: string) => (s.trim() === '' ? null : Number(s))
const money = (n: number) => `$${n.toFixed(2)}`
const field = 'w-full rounded-xl border border-[#d9cbbd] bg-white px-3 py-2 outline-none focus:border-[#620b0b]'

export default function PurchasePage() {
  const { id } = useParams<{ id: string }>()
  const router = useRouter()
  const supabase = useMemo(() => createClient(), [])
  const { isManager, loading: staffLoading } = useStaff()

  const [h, setH] = useState<Header | null>(null)
  const [lines, setLines] = useState<Line[]>([])
  const [items, setItems] = useState<Item[]>([])
  const [sups, setSups] = useState<{ id: string; name: string; charges_hst: boolean; hst_number: string | null }[]>([])
  const [photo, setPhoto] = useState<string | null>(null)
  const [showPhoto, setShowPhoto] = useState(false)
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState('')

  const load = useCallback(async () => {
    const [{ data: p, error }, { data: ls }, { data: it }, { data: sp }] = await Promise.all([
      supabase.from('purchases').select('*').eq('id', id).single(),
      supabase.from('purchase_lines').select('*').eq('purchase_id', id).order('line_no'),
      supabase.from('inventory_items').select('id, name, unit, stock_group').eq('is_active', true).neq('category', 'prep_batch').order('name'),
      supabase.from('suppliers').select('id, name, charges_hst, hst_number').order('name'),
    ])
    if (error) return setMsg(error.message)
    setH(p as Header)
    setLines(
      ((ls as any[]) ?? []).map((l) => ({
        key: l.id,
        description: l.description ?? '',
        inventory_item_id: l.inventory_item_id,
        category: l.category,
        quantity: l.quantity != null ? String(Number(l.quantity)) : '',
        unit: l.unit ?? '',
        line_total: l.line_total != null ? String(Number(l.line_total)) : '',
        update_price: l.update_price,
        add_to_stock: l.add_to_stock,
      }))
    )
    setItems(((it as Item[]) ?? []).filter((i) => i.name !== 'Water'))
    const main = ['A1', 'Costco Business', 'Wholesale Club', 'Ammar']
    setSups(
      ((sp as { id: string; name: string; charges_hst: boolean; hst_number: string | null }[]) ?? []).sort(
        (a, b) => (main.indexOf(a.name) + 1 || 99) - (main.indexOf(b.name) + 1 || 99) || a.name.localeCompare(b.name)
      )
    )
    if ((p as Header)?.receipt_path) {
      const { data: signed } = await supabase.storage.from('receipts').createSignedUrl((p as Header).receipt_path!, 3600)
      setPhoto(signed?.signedUrl ?? null)
    }
  }, [supabase, id])

  useEffect(() => {
    if (!staffLoading && isManager) load()
    const scanErr = new URLSearchParams(window.location.search).get('scan')
    if (scanErr) setMsg(`Couldn’t read the receipt automatically: ${scanErr}`)
  }, [staffLoading, isManager, load])

  const itemById = (iid: string | null) => items.find((i) => i.id === iid)
  const setLine = (key: string, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)))
  const linesTotal = lines.reduce((s, l) => s + (Number(l.line_total) || 0), 0)
  const locked = h?.status === 'saved'

  async function writeAll() {
    if (!h) return false
    const { error } = await supabase
      .from('purchases')
      .update({
        supplier_id: h.supplier_id,
        store_name: h.store_name,
        purchase_date: h.purchase_date,
        subtotal: h.subtotal,
        tax: h.tax,
        total: h.total,
        payment_method: h.payment_method,
        hst_number: h.hst_number,
        notes: h.notes,
      })
      .eq('id', h.id)
    if (error) {
      setMsg(error.message)
      return false
    }
    await supabase.from('purchase_lines').delete().eq('purchase_id', h.id)
    const rows = lines
      .filter((l) => l.description.trim() || l.inventory_item_id || l.line_total)
      .map((l, n) => ({
        purchase_id: h.id,
        line_no: n + 1,
        description: l.description.trim() || itemById(l.inventory_item_id)?.name || '',
        inventory_item_id: l.inventory_item_id,
        category: l.category,
        quantity: num(l.quantity),
        unit: l.unit || null,
        line_total: num(l.line_total),
        update_price: l.update_price && !!l.inventory_item_id,
        add_to_stock: l.add_to_stock && !!l.inventory_item_id,
      }))
    if (rows.length) {
      const { error: e2 } = await supabase.from('purchase_lines').insert(rows)
      if (e2) {
        setMsg(e2.message)
        return false
      }
    }
    return true
  }

  async function saveDraft() {
    setBusy('Saving…')
    if (await writeAll()) setMsg(locked ? 'Changes saved.' : 'Saved as draft — finish it any time.')
    setBusy('')
  }

  async function finish() {
    if (!h) return
    if (!h.total && !linesTotal) return setMsg('Add the receipt total or at least one line first.')
    setBusy('Saving purchase…')
    if (!(await writeAll())) return setBusy('')
    const { data, error } = await supabase.rpc('save_purchase', { p_id: h.id })
    setBusy('')
    if (error) return setMsg(error.message)
    const notes = (data?.notes as string[]) ?? []
    setMsg(notes.length ? `Saved. Note: ${notes.join(' · ')}` : 'Saved to the purchase log.')
    load()
  }

  async function rescan() {
    if (!h) return
    setBusy('Reading the receipt again…')
    const res = await fetch('/api/receipts/scan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ purchase_id: h.id }),
    })
    const out = await res.json().catch(() => ({}))
    setBusy('')
    if (!res.ok) return setMsg(out.error || 'Could not read it.')
    setMsg(`Read ${out.lines} lines.`)
    load()
  }

  async function remove() {
    if (!h || !window.confirm('Delete this receipt and its lines? Stock and prices already updated stay as they are.')) return
    if (h.receipt_path) await supabase.storage.from('receipts').remove([h.receipt_path])
    await supabase.from('purchases').delete().eq('id', h.id)
    router.push('/purchases')
  }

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
  if (!h) {
    return (
      <main className="min-h-screen bg-[#f7f1e8] p-6">
        <div className="mx-auto max-w-5xl">
          <StaffNav />
          <p>{msg || 'Loading…'}</p>
        </div>
      </main>
    )
  }

  const groups = items.reduce<Record<string, Item[]>>((acc, i) => {
    ;(acc[i.stock_group || 'Other'] ||= []).push(i)
    return acc
  }, {})

  return (
    <main className="min-h-screen bg-[#f7f1e8] p-4 md:p-6">
      <div className="mx-auto max-w-6xl pb-28">
        <StaffNav />
        <Link href="/purchases" className="text-sm text-[#620b0b] underline">
          ← All purchases
        </Link>
        <div className="mt-2 mb-4 flex flex-wrap items-center gap-3">
          <h1 className="mr-auto text-3xl font-semibold text-[#2a1a1a]">
            {sups.find((s) => s.id === h.supplier_id)?.name || h.store_name || 'New purchase'}
          </h1>
          {locked ? (
            <span className="rounded-full bg-green-100 px-3 py-1 text-sm font-bold text-green-800">Saved</span>
          ) : (
            <span className="rounded-full bg-amber-100 px-3 py-1 text-sm font-bold text-amber-800">Check, then save</span>
          )}
        </div>

        {busy && <p className="mb-4 animate-pulse rounded-xl bg-white p-4 font-semibold text-[#620b0b] shadow-sm">{busy}</p>}
        {msg && (
          <p className="mb-4 rounded-xl bg-white p-3 text-sm font-semibold text-[#620b0b] shadow-sm" onClick={() => setMsg('')}>
            {msg}
          </p>
        )}

        <div className={`grid gap-4 ${photo && showPhoto ? 'lg:grid-cols-[1fr_360px]' : ''}`}>
          <div className="space-y-4">
            {/* header */}
            <section className="grid gap-3 rounded-3xl border border-[#e7ddd1] bg-white p-5 shadow-sm sm:grid-cols-2 lg:grid-cols-4">
              <label className="text-sm">
                Store
                <select
                  className={field}
                  value={h.supplier_id ?? ''}
                  onChange={(e) => {
                    const sp = sups.find((s) => s.id === e.target.value)
                    setH({
                      ...h,
                      supplier_id: e.target.value || null,
                      tax: sp && !sp.charges_hst ? 0 : h.tax,
                      hst_number: h.hst_number || sp?.hst_number || null,
                    })
                  }}
                >
                  <option value="">— {h.store_name || 'pick a store'} —</option>
                  {sups.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-sm">
                Date
                <input type="date" className={field} value={h.purchase_date} onChange={(e) => setH({ ...h, purchase_date: e.target.value })} />
              </label>
              <label className="text-sm">
                Paid with
                <input
                  className={field}
                  value={h.payment_method ?? ''}
                  placeholder="Visa, debit, cash…"
                  onChange={(e) => setH({ ...h, payment_method: e.target.value || null })}
                />
              </label>
              <label className="text-sm">
                Store’s HST #
                <input
                  className={field}
                  value={h.hst_number ?? ''}
                  placeholder="on the receipt, e.g. 12345 6789 RT0001"
                  onChange={(e) => setH({ ...h, hst_number: e.target.value || null })}
                />
              </label>
              <div className="flex items-end gap-2">
                {photo && (
                  <button onClick={() => setShowPhoto((v) => !v)} className="rounded-xl border border-[#d9cbbd] px-3 py-2 text-sm">
                    {showPhoto ? 'Hide photo' : '🧾 Show photo'}
                  </button>
                )}
                {photo && !locked && (
                  <button onClick={rescan} className="rounded-xl border border-[#d9cbbd] px-3 py-2 text-sm">
                    Read again
                  </button>
                )}
              </div>
              {(['subtotal', 'tax', 'total'] as const).map((k) => (
                <label key={k} className="text-sm capitalize">
                  {k}
                  <input
                    className={`${field} text-right`}
                    inputMode="decimal"
                    value={h[k] ?? ''}
                    onChange={(e) => setH({ ...h, [k]: e.target.value === '' ? null : (e.target.value as unknown as number) })}
                  />
                </label>
              ))}
              <div className="self-end text-sm text-[#6b5a52]">
                {sups.find((s) => s.id === h.supplier_id)?.charges_hst === false && (
                  <span className="mb-1 block font-semibold text-green-800">This store doesn’t charge HST.</span>
                )}
                Lines add up to <b>{money(linesTotal)}</b>
                {h.subtotal != null && Math.abs(Number(h.subtotal) - linesTotal) > 0.05 && (
                  <span className="block font-semibold text-amber-700">
                    {money(Math.abs(Number(h.subtotal) - linesTotal))} {Number(h.subtotal) > linesTotal ? 'missing' : 'over'} vs subtotal
                  </span>
                )}
              </div>
            </section>

            {/* lines */}
            <section className="overflow-x-auto rounded-3xl border border-[#e7ddd1] bg-white shadow-sm">
              <table className="w-full min-w-[980px] text-sm">
                <thead className="text-left text-xs uppercase tracking-wide text-[#6b5a52]">
                  <tr>
                    <th className="px-3 py-2">What</th>
                    <th className="px-2 py-2">Stock item</th>
                    <th className="px-2 py-2">Category</th>
                    <th className="px-2 py-2">Qty</th>
                    <th className="px-2 py-2">Unit</th>
                    <th className="px-2 py-2 text-right">Paid (before tax)</th>
                    <th className="px-2 py-2 text-center" title="Use this as the item's price in Costs">
                      New price
                    </th>
                    <th className="px-2 py-2 text-center" title="Add this amount to stock on hand">
                      Add to stock
                    </th>
                    <th className="px-2 py-2"></th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((l) => {
                    const it = itemById(l.inventory_item_id)
                    const units = Array.from(new Set([...(it ? [it.unit] : []), ...BUY_UNITS, l.unit].filter(Boolean)))
                    return (
                      <tr key={l.key} className="border-t border-[#f1e9df] align-top">
                        <td className="px-3 py-2">
                          <input className={field} value={l.description} onChange={(e) => setLine(l.key, { description: e.target.value })} />
                        </td>
                        <td className="px-2 py-2">
                          <select
                            className={`${field} ${it ? '' : 'text-[#6b5a52]'}`}
                            value={l.inventory_item_id ?? ''}
                            onChange={(e) => setLine(l.key, { inventory_item_id: e.target.value || null, update_price: !!e.target.value })}
                          >
                            <option value="">— not a stock item —</option>
                            {Object.entries(groups).map(([g, list]) => (
                              <optgroup key={g} label={g}>
                                {list.map((i) => (
                                  <option key={i.id} value={i.id}>
                                    {i.name}
                                  </option>
                                ))}
                              </optgroup>
                            ))}
                          </select>
                        </td>
                        <td className="px-2 py-2">
                          <select className={field} value={l.category} onChange={(e) => setLine(l.key, { category: e.target.value })}>
                            {PURCHASE_CATEGORIES.map((c) => (
                              <option key={c}>{c}</option>
                            ))}
                          </select>
                        </td>
                        <td className="w-20 px-2 py-2">
                          <input className={`${field} text-right`} inputMode="decimal" value={l.quantity} onChange={(e) => setLine(l.key, { quantity: e.target.value })} />
                        </td>
                        <td className="w-24 px-2 py-2">
                          <select className={field} value={l.unit} onChange={(e) => setLine(l.key, { unit: e.target.value })}>
                            <option value="">—</option>
                            {units.map((u) => (
                              <option key={u}>{u}</option>
                            ))}
                          </select>
                        </td>
                        <td className="w-24 px-2 py-2">
                          <input className={`${field} text-right`} inputMode="decimal" value={l.line_total} onChange={(e) => setLine(l.key, { line_total: e.target.value })} />
                        </td>
                        <td className="px-2 py-2 text-center">
                          <input
                            type="checkbox"
                            className="mt-2 h-5 w-5 accent-[#620b0b]"
                            disabled={!it || locked}
                            checked={l.update_price && !!it}
                            onChange={(e) => setLine(l.key, { update_price: e.target.checked })}
                          />
                        </td>
                        <td className="px-2 py-2 text-center">
                          <input
                            type="checkbox"
                            className="mt-2 h-5 w-5 accent-[#620b0b]"
                            disabled={!it || locked}
                            checked={l.add_to_stock && !!it}
                            onChange={(e) => setLine(l.key, { add_to_stock: e.target.checked })}
                          />
                        </td>
                        <td className="px-2 py-2">
                          <button onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} className="mt-1 px-2 text-[#6b5a52]" title="Remove line">
                            ✕
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              <div className="border-t border-[#f1e9df] p-3">
                <button
                  onClick={() =>
                    setLines((ls) => [
                      ...ls,
                      {
                        key: crypto.randomUUID(),
                        description: '',
                        inventory_item_id: null,
                        category: 'Ingredients',
                        quantity: '',
                        unit: '',
                        line_total: '',
                        update_price: false,
                        add_to_stock: false,
                      },
                    ])
                  }
                  className="rounded-xl border border-[#d9cbbd] px-4 py-2 text-sm font-semibold"
                >
                  + Add a line
                </button>
              </div>
            </section>

            <label className="block text-sm">
              Notes
              <textarea className={field} rows={2} value={h.notes ?? ''} onChange={(e) => setH({ ...h, notes: e.target.value || null })} />
            </label>
            <p className="text-xs text-[#6b5a52]">
              <b>New price</b> updates the item’s price in Costs (and sets its source to this store). <b>Add to stock</b> adds the
              amount to stock on hand — leave it off if you’ll count stock anyway. Qty + unit should be what you bought, e.g. 1000 pc
              for a case of 20×50 cups, or 20 kg for a bag of sugar.
            </p>
          </div>

          {photo && showPhoto && (
            <div className="lg:sticky lg:top-24 lg:self-start">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={photo} alt="Receipt" className="w-full rounded-2xl border border-[#e7ddd1] bg-white" />
            </div>
          )}
        </div>
      </div>

      {/* action bar */}
      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-[#e7ddd1] bg-white/95 p-3 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-2">
          <button onClick={remove} className="rounded-xl px-3 py-2 text-sm text-red-700">
            Delete
          </button>
          <span className="ml-auto text-sm text-[#6b5a52]">
            Total {h.total != null && h.total !== ('' as unknown) ? money(Number(h.total)) : money(linesTotal)}
          </span>
          <button onClick={saveDraft} disabled={!!busy} className="rounded-xl border border-[#d9cbbd] px-4 py-3 font-semibold">
            {locked ? 'Save changes' : 'Save for later'}
          </button>
          {!locked && (
            <button onClick={finish} disabled={!!busy} className="rounded-xl bg-[#620b0b] px-5 py-3 font-bold text-white">
              Save purchase ✓
            </button>
          )}
        </div>
      </div>
    </main>
  )
}
