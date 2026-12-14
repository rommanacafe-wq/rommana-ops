'use client'

import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { createClient } from '@/utils/supabase/client'
import StaffNav from '@/components/StaffNav'
import { useStaff } from '@/lib/useStaff'
import {
  type Customer,
  type Product,
  STATUSES,
  FREQUENCIES,
  statusOf,
  freqLabel,
  costOf,
  priceFor,
  loadProducts,
  money,
  todayISO,
  deliveriesPerMonth,
} from '@/lib/wholesale'

type Sample = { id: string; sent_on: string; items: string; cost: number | null; feedback: string | null }
type QuoteLine = { id?: string; recipe_id: string; qty: number; unit_price: number }
type Quote = {
  id: string
  quote_number: number
  status: 'draft' | 'sent' | 'accepted' | 'declined'
  frequency: string | null
  valid_until: string | null
  notes: string | null
  created_at: string
  wholesale_quote_lines: QuoteLine[]
}
type Standing = { recipe_id: string; qty: number }
type Order = {
  id: string
  delivery_date: string
  status: string
  wholesale_order_lines: { recipe_id: string; qty: number; unit_price: number }[]
}

const input = 'rounded-xl border border-[#d9cbbd] bg-white px-3 py-2 outline-none focus:border-[#620b0b]'
const card = 'rounded-3xl border border-[#e7ddd1] bg-white p-5 shadow-sm'
const btn = 'rounded-xl bg-[#620b0b] px-4 py-2 font-bold text-white disabled:opacity-40'
const btn2 = 'rounded-xl border border-[#d9cbbd] bg-white px-3 py-2 text-sm font-semibold'

export default function WholesaleCustomerPage() {
  const { id } = useParams<{ id: string }>()
  const router = useRouter()
  const supabase = useMemo(() => createClient(), [])
  const { isManager, loading: staffLoading } = useStaff()

  const [c, setC] = useState<Customer | null>(null)
  const [form, setForm] = useState<Partial<Customer>>({})
  const [products, setProducts] = useState<Product[]>([])
  const [special, setSpecial] = useState<Record<string, number>>({})
  const [specialEdits, setSpecialEdits] = useState<Record<string, string>>({})
  const [samples, setSamples] = useState<Sample[]>([])
  const [quotes, setQuotes] = useState<Quote[]>([])
  const [standing, setStanding] = useState<Standing[]>([])
  const [orders, setOrders] = useState<Order[]>([])
  const [msg, setMsg] = useState('')

  const [sampleDraft, setSampleDraft] = useState({ sent_on: todayISO(), items: '', cost: '', feedback: '' })
  const [quoteDraft, setQuoteDraft] = useState<{ open: boolean; frequency: string; valid_until: string; notes: string; lines: QuoteLine[] }>({
    open: false,
    frequency: '',
    valid_until: '',
    notes: '',
    lines: [],
  })
  const [deliveryDate, setDeliveryDate] = useState(todayISO())

  const load = useCallback(async () => {
    const [{ data: cu }, prods, { data: sp }, { data: sa }, { data: qu }, { data: st }, { data: or }] = await Promise.all([
      supabase.from('wholesale_customers').select('*').eq('id', id).single(),
      loadProducts(supabase),
      supabase.from('wholesale_customer_prices').select('recipe_id, price').eq('customer_id', id),
      supabase.from('wholesale_samples').select('*').eq('customer_id', id).order('sent_on', { ascending: false }),
      supabase.from('wholesale_quotes').select('*, wholesale_quote_lines(id, recipe_id, qty, unit_price)').eq('customer_id', id).order('created_at', { ascending: false }),
      supabase.from('wholesale_standing_items').select('recipe_id, qty').eq('customer_id', id),
      supabase.from('wholesale_orders').select('id, delivery_date, status, wholesale_order_lines(recipe_id, qty, unit_price)').eq('customer_id', id).order('delivery_date', { ascending: false }),
    ])
    if (!cu) return
    const cust = { ...(cu as Customer), discount_pct: Number(cu.discount_pct) }
    setC(cust)
    setForm(cust)
    setProducts(prods)
    setSpecial(Object.fromEntries(((sp as { recipe_id: string; price: number }[]) ?? []).map((x) => [x.recipe_id, Number(x.price)])))
    setSamples((sa as Sample[]) ?? [])
    setQuotes((qu as Quote[]) ?? [])
    setStanding(((st as Standing[]) ?? []).map((x) => ({ ...x, qty: Number(x.qty) })))
    setOrders((or as Order[]) ?? [])
    if (cust.next_delivery) setDeliveryDate(cust.next_delivery)
  }, [supabase, id])

  useEffect(() => {
    if (!staffLoading && isManager) load()
  }, [staffLoading, isManager, load])

  if (!staffLoading && !isManager) {
    return (
      <main className="min-h-screen bg-[#f7f1e8] p-6">
        <div className="mx-auto max-w-3xl">
          <StaffNav />
          <p className={card}>Wholesale is for managers only.</p>
        </div>
      </main>
    )
  }
  if (!c) {
    return (
      <main className="min-h-screen bg-[#f7f1e8] p-6">
        <div className="mx-auto max-w-3xl">
          <StaffNav />
          <p className={card}>Loading…</p>
        </div>
      </main>
    )
  }

  const prod = (rid: string) => products.find((p) => p.id === rid)
  const theirPrice = (p: Product) => priceFor(p, form.discount_pct ?? c.discount_pct, special[p.id])
  const lineTotals = (lines: { recipe_id: string; qty: number; unit_price: number }[]) => {
    let total = 0
    let cost = 0
    for (const l of lines) {
      total += Number(l.qty) * Number(l.unit_price)
      const p = prod(l.recipe_id)
      if (p) cost += Number(l.qty) * costOf(p)
    }
    return { total, cost, left: total - cost }
  }

  async function saveDetails(patch?: Partial<Customer>) {
    const f = { ...form, ...(patch ?? {}) }
    const { error } = await supabase
      .from('wholesale_customers')
      .update({
        business_name: f.business_name?.trim() || c!.business_name,
        contact_name: f.contact_name || null,
        phone: f.phone || null,
        email: f.email || null,
        address: f.address || null,
        status: f.status,
        frequency: f.frequency || null,
        delivery_day: f.delivery_day || null,
        discount_pct: Number(f.discount_pct) || 0,
        next_follow_up: f.next_follow_up || null,
        next_delivery: f.next_delivery || null,
        notes: f.notes || null,
      })
      .eq('id', c!.id)
    if (error) return setMsg(error.message)
    setMsg('Saved.')
    load()
  }

  async function saveSpecial(p: Product) {
    const raw = specialEdits[p.id]
    if (raw === undefined) return
    const v = raw.trim() === '' ? null : Number(raw.replace('$', ''))
    if (v !== null && (!Number.isFinite(v) || v < 0)) return setMsg('Price must be a number.')
    const { error } =
      v === null
        ? await supabase.from('wholesale_customer_prices').delete().eq('customer_id', c!.id).eq('recipe_id', p.id)
        : await supabase.from('wholesale_customer_prices').upsert({ customer_id: c!.id, recipe_id: p.id, price: v })
    if (error) return setMsg(error.message)
    setSpecialEdits((s) => {
      const n = { ...s }
      delete n[p.id]
      return n
    })
    load()
  }

  async function addSample() {
    if (!sampleDraft.items.trim()) return setMsg('Say what you sent.')
    const { error } = await supabase.from('wholesale_samples').insert({
      customer_id: c!.id,
      sent_on: sampleDraft.sent_on,
      items: sampleDraft.items.trim(),
      cost: sampleDraft.cost ? Number(sampleDraft.cost) : null,
      feedback: sampleDraft.feedback.trim() || null,
    })
    if (error) return setMsg(error.message)
    if (c!.status === 'lead') await supabase.from('wholesale_customers').update({ status: 'sample_sent' }).eq('id', c!.id)
    setSampleDraft({ sent_on: todayISO(), items: '', cost: '', feedback: '' })
    load()
  }

  async function saveFeedback(s: Sample, feedback: string) {
    await supabase.from('wholesale_samples').update({ feedback: feedback || null }).eq('id', s.id)
  }

  function startQuote() {
    const lines = (standing.length ? standing : products.slice(0, 1).map((p) => ({ recipe_id: p.id, qty: 1 }))).map((s) => {
      const p = prod(s.recipe_id)
      return { recipe_id: s.recipe_id, qty: s.qty, unit_price: (p && theirPrice(p)) ?? 0 }
    })
    const valid = new Date(Date.now() + 30 * 86400_000).toISOString().slice(0, 10)
    setQuoteDraft({ open: true, frequency: c!.frequency ?? 'weekly', valid_until: valid, notes: '', lines })
  }

  async function saveQuote() {
    const lines = quoteDraft.lines.filter((l) => l.recipe_id && l.qty > 0)
    if (!lines.length) return setMsg('Add at least one product.')
    const { data: q, error } = await supabase
      .from('wholesale_quotes')
      .insert({
        customer_id: c!.id,
        frequency: quoteDraft.frequency || null,
        valid_until: quoteDraft.valid_until || null,
        notes: quoteDraft.notes.trim() || null,
      })
      .select('id')
      .single()
    if (error) return setMsg(error.message)
    const { error: e2 } = await supabase
      .from('wholesale_quote_lines')
      .insert(lines.map((l) => ({ quote_id: q.id, recipe_id: l.recipe_id, qty: l.qty, unit_price: l.unit_price })))
    if (e2) return setMsg(e2.message)
    setQuoteDraft((d) => ({ ...d, open: false }))
    setMsg('Quote saved. Open it to print or send.')
    load()
  }

  async function quoteStatus(q: Quote, status: Quote['status']) {
    if (status === 'accepted') {
      const { error } = await supabase.rpc('accept_wholesale_quote', { p_quote: q.id })
      if (error) return setMsg(error.message)
      setMsg('Accepted – it’s now their regular order and their prices.')
    } else {
      const { error } = await supabase.from('wholesale_quotes').update({ status }).eq('id', q.id)
      if (error) return setMsg(error.message)
      if (status === 'sent' && ['lead', 'sample_sent'].includes(c!.status)) {
        await supabase.from('wholesale_customers').update({ status: 'quoted' }).eq('id', c!.id)
      }
    }
    load()
  }

  async function deleteQuote(q: Quote) {
    const { error } = await supabase.from('wholesale_quotes').delete().eq('id', q.id)
    if (error) return setMsg(error.message)
    load()
  }

  async function saveStanding(next: Standing[]) {
    setStanding(next)
    await supabase.from('wholesale_standing_items').delete().eq('customer_id', c!.id)
    const rows = next.filter((s) => s.recipe_id && s.qty > 0)
    if (rows.length) {
      const { error } = await supabase.from('wholesale_standing_items').insert(rows.map((s) => ({ customer_id: c!.id, ...s })))
      if (error) return setMsg(error.message)
    }
  }

  async function addDelivery() {
    const { error } = await supabase.rpc('create_wholesale_order', { p_customer: c!.id, p_date: deliveryDate })
    if (error) return setMsg(error.message)
    setMsg(`Delivery on ${deliveryDate} added.`)
    load()
  }

  async function orderStatus(o: Order, status: string) {
    await supabase.from('wholesale_orders').update({ status }).eq('id', o.id)
    load()
  }

  async function removeCustomer() {
    if (!window.confirm(`Delete ${c!.business_name} and everything saved for them?`)) return
    const { error } = await supabase.from('wholesale_customers').delete().eq('id', c!.id)
    if (error) return setMsg(error.message)
    router.push('/wholesale')
  }

  const s = statusOf(c.status)
  const standingLines = standing.map((x) => {
    const p = prod(x.recipe_id)
    return { recipe_id: x.recipe_id, qty: x.qty, unit_price: (p && theirPrice(p)) ?? 0 }
  })
  const st = lineTotals(standingLines)
  const perMonth = deliveriesPerMonth(c.frequency)
  const qd = lineTotals(quoteDraft.lines)
  const set = (k: keyof Customer, v: string | number | null) => setForm((f) => ({ ...f, [k]: v }))

  return (
    <main className="min-h-screen bg-[#f7f1e8] p-4 md:p-6">
      <div className="mx-auto max-w-5xl">
        <StaffNav />
        <Link href="/wholesale" className="text-sm font-semibold text-[#620b0b] underline">
          ← All wholesale customers
        </Link>
        <div className="mb-4 mt-2 flex flex-wrap items-center gap-3">
          <h1 className="text-3xl font-semibold text-[#2a1a1a]">{c.business_name}</h1>
          <span className={`rounded-full px-3 py-1 text-sm font-bold ${s.style}`}>{s.label}</span>
        </div>
        {msg && <p className="mb-4 rounded-xl bg-white p-3 text-sm font-semibold text-[#620b0b] shadow-sm">{msg}</p>}

        {/* Details */}
        <section className={`${card} mb-4`}>
          <h2 className="mb-3 text-lg font-semibold">Details</h2>
          <div className="grid gap-3 md:grid-cols-3">
            <label className="text-sm">
              Business
              <input className={`${input} w-full`} value={form.business_name ?? ''} onChange={(e) => set('business_name', e.target.value)} />
            </label>
            <label className="text-sm">
              Contact person
              <input className={`${input} w-full`} value={form.contact_name ?? ''} onChange={(e) => set('contact_name', e.target.value)} />
            </label>
            <label className="text-sm">
              Stage
              <select className={`${input} w-full`} value={form.status} onChange={(e) => set('status', e.target.value)}>
                {STATUSES.map((x) => (
                  <option key={x.key} value={x.key}>
                    {x.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm">
              Phone
              <input className={`${input} w-full`} value={form.phone ?? ''} onChange={(e) => set('phone', e.target.value)} />
            </label>
            <label className="text-sm">
              Email
              <input className={`${input} w-full`} value={form.email ?? ''} onChange={(e) => set('email', e.target.value)} />
            </label>
            <label className="text-sm">
              Address
              <input className={`${input} w-full`} value={form.address ?? ''} onChange={(e) => set('address', e.target.value)} />
            </label>
            <label className="text-sm">
              How often they order
              <select
                className={`${input} w-full`}
                value={form.frequency ?? ''}
                onChange={(e) => {
                  const f = FREQUENCIES.find((x) => x.key === e.target.value)
                  setForm((x) => ({
                    ...x,
                    frequency: (e.target.value || null) as Customer['frequency'],
                    // suggest the usual discount if none set yet
                    discount_pct: !x.discount_pct && f ? f.suggestedDiscount : x.discount_pct,
                  }))
                }}
              >
                <option value="">Not decided</option>
                {FREQUENCIES.map((f) => (
                  <option key={f.key} value={f.key}>
                    {f.label}
                    {f.suggestedDiscount ? ` (usually −${f.suggestedDiscount}%)` : ''}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm">
              Discount off list price (%)
              <input className={`${input} w-full`} inputMode="decimal" value={form.discount_pct ?? 0} onChange={(e) => set('discount_pct', e.target.value as unknown as number)} />
            </label>
            <label className="text-sm">
              Delivery day
              <input className={`${input} w-full`} placeholder="e.g. Thursday morning" value={form.delivery_day ?? ''} onChange={(e) => set('delivery_day', e.target.value)} />
            </label>
            <label className="text-sm">
              Follow up on
              <input type="date" className={`${input} w-full`} value={form.next_follow_up ?? ''} onChange={(e) => set('next_follow_up', e.target.value)} />
            </label>
            <label className="text-sm">
              Next delivery
              <input type="date" className={`${input} w-full`} value={form.next_delivery ?? ''} onChange={(e) => set('next_delivery', e.target.value)} />
            </label>
            <label className="text-sm md:col-span-3">
              Notes
              <textarea className={`${input} w-full`} rows={2} value={form.notes ?? ''} onChange={(e) => set('notes', e.target.value)} />
            </label>
          </div>
          <div className="mt-3 flex gap-2">
            <button onClick={() => saveDetails()} className={btn}>
              Save details
            </button>
            <button onClick={removeCustomer} className="ml-auto px-2 text-xs text-[#6b5a52] underline">
              Delete customer
            </button>
          </div>
        </section>

        {/* Prices */}
        <section className={`${card} mb-4`}>
          <h2 className="text-lg font-semibold">Their prices</h2>
          <p className="mb-3 text-sm text-[#6b5a52]">
            List price minus their {c.discount_pct}% discount. Type a special price to override one product; clear it to go
            back.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead className="text-left text-xs uppercase text-[#6b5a52]">
                <tr>
                  <th className="py-2">Product</th>
                  <th className="py-2 text-right">List</th>
                  <th className="py-2 text-right">Their price</th>
                  <th className="py-2 text-right">Left after cost</th>
                </tr>
              </thead>
              <tbody>
                {products.map((p) => {
                  const tp = theirPrice(p)
                  const left = tp == null ? null : tp - costOf(p)
                  return (
                    <tr key={p.id} className="border-t border-[#f1e9df]">
                      <td className="py-2">{p.name}</td>
                      <td className="py-2 text-right text-[#6b5a52]">{money(p.listPrice)}</td>
                      <td className="py-2 text-right">
                        <input
                          className={`${input} w-24 text-right ${special[p.id] != null ? 'border-[#620b0b] font-bold' : ''}`}
                          inputMode="decimal"
                          placeholder={tp != null ? tp.toFixed(2) : ''}
                          value={specialEdits[p.id] ?? (special[p.id] != null ? String(special[p.id]) : '')}
                          onChange={(e) => setSpecialEdits((x) => ({ ...x, [p.id]: e.target.value }))}
                          onBlur={() => saveSpecial(p)}
                          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                        />
                      </td>
                      <td className={`py-2 text-right font-semibold ${left != null && left < 10 ? 'text-amber-700' : 'text-emerald-700'}`}>{money(left)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* Samples */}
        <section className={`${card} mb-4`}>
          <h2 className="mb-3 text-lg font-semibold">Samples</h2>
          {samples.length > 0 && (
            <ul className="mb-3 divide-y divide-[#f1e9df] text-sm">
              {samples.map((x) => (
                <li key={x.id} className="py-2">
                  <div>
                    <b>{x.sent_on}</b> · {x.items}
                    {x.cost != null && <span className="text-[#6b5a52]"> · cost {money(Number(x.cost))}</span>}
                  </div>
                  <input
                    className={`${input} mt-1 w-full text-sm`}
                    placeholder="What did they think?"
                    defaultValue={x.feedback ?? ''}
                    onBlur={(e) => saveFeedback(x, e.target.value)}
                  />
                </li>
              ))}
            </ul>
          )}
          <div className="grid gap-2 md:grid-cols-[150px_1fr_100px_auto]">
            <input type="date" className={input} value={sampleDraft.sent_on} onChange={(e) => setSampleDraft({ ...sampleDraft, sent_on: e.target.value })} />
            <input className={input} placeholder="What you sent, e.g. 2 milk cake, 2 basboosa" value={sampleDraft.items} onChange={(e) => setSampleDraft({ ...sampleDraft, items: e.target.value })} />
            <input className={input} placeholder="Cost $" inputMode="decimal" value={sampleDraft.cost} onChange={(e) => setSampleDraft({ ...sampleDraft, cost: e.target.value })} />
            <button onClick={addSample} className={btn}>
              Add sample
            </button>
          </div>
        </section>

        {/* Quotes */}
        <section className={`${card} mb-4`}>
          <div className="mb-3 flex items-center gap-2">
            <h2 className="flex-1 text-lg font-semibold">Quotes</h2>
            {!quoteDraft.open && (
              <button onClick={startQuote} className={btn}>
                + New quote
              </button>
            )}
          </div>

          {quoteDraft.open && (
            <div className="mb-4 rounded-2xl bg-[#f7f1e8] p-4">
              <div className="mb-3 grid gap-2 md:grid-cols-3">
                <label className="text-sm">
                  Order frequency
                  <select className={`${input} w-full`} value={quoteDraft.frequency} onChange={(e) => setQuoteDraft({ ...quoteDraft, frequency: e.target.value })}>
                    {FREQUENCIES.map((f) => (
                      <option key={f.key} value={f.key}>
                        {f.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-sm">
                  Valid until
                  <input type="date" className={`${input} w-full`} value={quoteDraft.valid_until} onChange={(e) => setQuoteDraft({ ...quoteDraft, valid_until: e.target.value })} />
                </label>
                <label className="text-sm">
                  Note on the quote
                  <input className={`${input} w-full`} placeholder="e.g. Free delivery in Kitchener" value={quoteDraft.notes} onChange={(e) => setQuoteDraft({ ...quoteDraft, notes: e.target.value })} />
                </label>
              </div>
              <table className="w-full text-sm">
                <thead className="text-left text-xs uppercase text-[#6b5a52]">
                  <tr>
                    <th className="py-1">Product</th>
                    <th className="py-1 text-right">Qty</th>
                    <th className="py-1 text-right">Price each</th>
                    <th className="py-1 text-right">Total</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {quoteDraft.lines.map((l, i) => {
                    const upd = (patch: Partial<QuoteLine>) =>
                      setQuoteDraft((d) => ({ ...d, lines: d.lines.map((x, j) => (j === i ? { ...x, ...patch } : x)) }))
                    return (
                      <tr key={i}>
                        <td className="py-1">
                          <select
                            className={`${input} w-full`}
                            value={l.recipe_id}
                            onChange={(e) => {
                              const p = prod(e.target.value)
                              upd({ recipe_id: e.target.value, unit_price: (p && theirPrice(p)) ?? 0 })
                            }}
                          >
                            {products.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-1 text-right">
                          <input className={`${input} w-16 text-right`} inputMode="decimal" value={l.qty} onChange={(e) => upd({ qty: Number(e.target.value) || 0 })} />
                        </td>
                        <td className="py-1 text-right">
                          <input className={`${input} w-24 text-right`} inputMode="decimal" value={l.unit_price} onChange={(e) => upd({ unit_price: Number(e.target.value) || 0 })} />
                        </td>
                        <td className="py-1 text-right font-semibold">{money(l.qty * l.unit_price)}</td>
                        <td className="py-1 text-right">
                          <button onClick={() => setQuoteDraft((d) => ({ ...d, lines: d.lines.filter((_, j) => j !== i) }))} className="px-2 text-[#6b5a52]">
                            ✕
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              <button
                onClick={() => {
                  const p = products[0]
                  if (p) setQuoteDraft((d) => ({ ...d, lines: [...d.lines, { recipe_id: p.id, qty: 1, unit_price: theirPrice(p) ?? 0 }] }))
                }}
                className="mt-2 text-sm font-semibold text-[#620b0b] underline"
              >
                + Add product
              </button>
              <p className="mt-3 text-sm">
                Per delivery: <b>{money(qd.total)}</b> · your cost {money(qd.cost)} ·{' '}
                <b className={qd.left < 0 ? 'text-rose-700' : 'text-emerald-700'}>{money(qd.left)} left</b>
                {deliveriesPerMonth(quoteDraft.frequency) > 0 && (
                  <span className="text-[#6b5a52]"> · about {money(qd.total * deliveriesPerMonth(quoteDraft.frequency), 0)} a month</span>
                )}
              </p>
              <div className="mt-3 flex gap-2">
                <button onClick={saveQuote} className={btn}>
                  Save quote
                </button>
                <button onClick={() => setQuoteDraft((d) => ({ ...d, open: false }))} className={btn2}>
                  Cancel
                </button>
              </div>
            </div>
          )}

          {quotes.length === 0 && !quoteDraft.open ? (
            <p className="text-sm text-[#6b5a52]">No quotes yet.</p>
          ) : (
            <ul className="divide-y divide-[#f1e9df] text-sm">
              {quotes.map((q) => {
                const t = lineTotals(q.wholesale_quote_lines)
                return (
                  <li key={q.id} className="flex flex-wrap items-center gap-2 py-2">
                    <span className="flex-1">
                      <b>Quote #{q.quote_number}</b> · {q.created_at.slice(0, 10)} · {freqLabel(q.frequency)} · {money(t.total)} per delivery
                      <span className="text-[#6b5a52]"> ({money(t.left)} left)</span>
                    </span>
                    <span className="rounded-full bg-[#f7f1e8] px-2 py-0.5 text-xs font-bold">{q.status}</span>
                    <Link href={`/wholesale/quote/${q.id}`} className={btn2}>
                      Open / print
                    </Link>
                    {q.status === 'draft' && (
                      <button onClick={() => quoteStatus(q, 'sent')} className={btn2}>
                        Mark sent
                      </button>
                    )}
                    {(q.status === 'draft' || q.status === 'sent') && (
                      <>
                        <button onClick={() => quoteStatus(q, 'accepted')} className={btn2}>
                          ✓ Accepted
                        </button>
                        <button onClick={() => quoteStatus(q, 'declined')} className="px-2 text-xs underline">
                          declined
                        </button>
                      </>
                    )}
                    {q.status === 'draft' && (
                      <button onClick={() => deleteQuote(q)} className="px-2 text-xs text-[#6b5a52] underline">
                        delete
                      </button>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </section>

        {/* Regular order */}
        <section className={`${card} mb-4`}>
          <h2 className="text-lg font-semibold">Regular order</h2>
          <p className="mb-3 text-sm text-[#6b5a52]">
            What they get every delivery ({freqLabel(c.frequency)}). Accepting a quote fills this in for you.
          </p>
          {standing.map((x, i) => (
            <div key={i} className="mb-2 flex flex-wrap items-center gap-2">
              <select
                className={`${input} min-w-[220px] flex-1`}
                value={x.recipe_id}
                onChange={(e) => saveStanding(standing.map((y, j) => (j === i ? { ...y, recipe_id: e.target.value } : y)))}
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <input
                className={`${input} w-20 text-right`}
                inputMode="decimal"
                defaultValue={x.qty}
                onBlur={(e) => saveStanding(standing.map((y, j) => (j === i ? { ...y, qty: Number(e.target.value) || 0 } : y)))}
              />
              <span className="w-24 text-right text-sm">{money(x.qty * ((prod(x.recipe_id) && theirPrice(prod(x.recipe_id)!)) ?? 0))}</span>
              <button onClick={() => saveStanding(standing.filter((_, j) => j !== i))} className="px-2 text-[#6b5a52]">
                ✕
              </button>
            </div>
          ))}
          <button
            onClick={() => products[0] && saveStanding([...standing, { recipe_id: products[0].id, qty: 1 }])}
            className="text-sm font-semibold text-[#620b0b] underline"
          >
            + Add product
          </button>
          {standing.length > 0 && (
            <>
              <p className="mt-3 text-sm">
                Each delivery: <b>{money(st.total)}</b> · cost {money(st.cost)} · <b className="text-emerald-700">{money(st.left)} left</b>
                {perMonth > 0 && (
                  <span className="text-[#6b5a52]">
                    {' '}
                    · about <b>{money(st.total * perMonth, 0)}</b> sales and <b>{money(st.left * perMonth, 0)}</b> left a month
                  </span>
                )}
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <input type="date" className={input} value={deliveryDate} onChange={(e) => setDeliveryDate(e.target.value)} />
                <button onClick={addDelivery} className={btn}>
                  Add delivery for this date
                </button>
              </div>
            </>
          )}
        </section>

        {/* Orders */}
        <section className={`${card} mb-8`}>
          <h2 className="mb-3 text-lg font-semibold">Deliveries</h2>
          {orders.length === 0 ? (
            <p className="text-sm text-[#6b5a52]">None yet.</p>
          ) : (
            <ul className="divide-y divide-[#f1e9df] text-sm">
              {orders.map((o) => {
                const t = lineTotals(o.wholesale_order_lines)
                return (
                  <li key={o.id} className="flex flex-wrap items-center gap-2 py-2">
                    <span className="w-28 font-semibold">{o.delivery_date}</span>
                    <span className="flex-1 text-[#6b5a52]">
                      {o.wholesale_order_lines.map((l) => `${Number(l.qty)} × ${prod(l.recipe_id)?.name ?? 'item'}`).join(', ')}
                    </span>
                    <span className="font-semibold">{money(t.total)}</span>
                    <span className="rounded-full bg-[#f7f1e8] px-2 py-0.5 text-xs font-bold">{o.status}</span>
                    {o.status === 'planned' && (
                      <button onClick={() => orderStatus(o, 'delivered')} className={btn2}>
                        Delivered
                      </button>
                    )}
                    {o.status === 'delivered' && (
                      <button onClick={() => orderStatus(o, 'paid')} className={btn2}>
                        Mark paid
                      </button>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      </div>
    </main>
  )
}
