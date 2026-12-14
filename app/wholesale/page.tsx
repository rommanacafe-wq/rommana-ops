'use client'

import Link from 'next/link'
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
  loadProducts,
  money,
  todayISO,
} from '@/lib/wholesale'

type Order = {
  id: string
  customer_id: string
  delivery_date: string
  status: 'planned' | 'delivered' | 'paid' | 'cancelled'
  wholesale_order_lines: { qty: number; unit_price: number }[]
}

const input = 'rounded-xl border border-[#d9cbbd] bg-white px-3 py-2 outline-none focus:border-[#620b0b]'
const card = 'rounded-3xl border border-[#e7ddd1] bg-white p-5 shadow-sm'

export default function WholesalePage() {
  const supabase = useMemo(() => createClient(), [])
  const { isManager, loading: staffLoading } = useStaff()
  const [tab, setTab] = useState<'customers' | 'prices' | 'deliveries'>('customers')
  const [customers, setCustomers] = useState<Customer[]>([])
  const [products, setProducts] = useState<Product[]>([])
  const [orders, setOrders] = useState<Order[]>([])
  const [filter, setFilter] = useState<string>('open')
  const [adding, setAdding] = useState(false)
  const [draft, setDraft] = useState({ business_name: '', contact_name: '', phone: '', email: '', notes: '' })
  const [msg, setMsg] = useState('')

  const load = useCallback(async () => {
    const [{ data: c }, prods, { data: o }] = await Promise.all([
      supabase.from('wholesale_customers').select('*').order('business_name'),
      loadProducts(supabase),
      supabase
        .from('wholesale_orders')
        .select('id, customer_id, delivery_date, status, wholesale_order_lines(qty, unit_price)')
        .gte('delivery_date', new Date(Date.now() - 45 * 86400_000).toISOString().slice(0, 10))
        .order('delivery_date'),
    ])
    setCustomers(((c as Customer[]) ?? []).map((x) => ({ ...x, discount_pct: Number(x.discount_pct) })))
    setProducts(prods)
    setOrders((o as Order[]) ?? [])
  }, [supabase])

  useEffect(() => {
    if (!staffLoading && isManager) load()
  }, [staffLoading, isManager, load])

  async function addCustomer() {
    if (!draft.business_name.trim()) return setMsg('Add the business name.')
    const { data, error } = await supabase
      .from('wholesale_customers')
      .insert({
        business_name: draft.business_name.trim(),
        contact_name: draft.contact_name.trim() || null,
        phone: draft.phone.trim() || null,
        email: draft.email.trim() || null,
        notes: draft.notes.trim() || null,
      })
      .select('id')
      .single()
    if (error) return setMsg(error.message)
    window.location.href = `/wholesale/${data.id}`
  }

  async function createOrder(c: Customer) {
    const date = c.next_delivery && c.next_delivery >= todayISO() ? c.next_delivery : todayISO()
    const { error } = await supabase.rpc('create_wholesale_order', { p_customer: c.id, p_date: date })
    if (error) return setMsg(error.message)
    setMsg(`Delivery for ${c.business_name} on ${date} added.`)
    load()
  }

  async function setOrderStatus(o: Order, status: Order['status']) {
    const { error } = await supabase.from('wholesale_orders').update({ status }).eq('id', o.id)
    if (error) return setMsg(error.message)
    load()
  }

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

  const name = (id: string) => customers.find((c) => c.id === id)?.business_name ?? '—'
  const counts = Object.fromEntries(STATUSES.map((s) => [s.key, customers.filter((c) => c.status === s.key).length]))
  const shown = customers.filter((c) =>
    filter === 'all' ? true : filter === 'open' ? !['lost'].includes(c.status) : c.status === filter,
  )
  const orderTotal = (o: Order) => o.wholesale_order_lines.reduce((s, l) => s + Number(l.qty) * Number(l.unit_price), 0)
  const upcoming = orders.filter((o) => o.status === 'planned')
  const recent = orders.filter((o) => o.status !== 'planned').reverse()
  const active = customers.filter((c) => c.status === 'active')
  const due = active.filter(
    (c) =>
      c.frequency !== 'one_off' &&
      !upcoming.some((o) => o.customer_id === c.id) &&
      (!c.next_delivery || c.next_delivery <= new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 10)),
  )
  const today = todayISO()
  const followUps = customers.filter((c) => c.next_follow_up && c.next_follow_up <= today && !['active', 'lost'].includes(c.status))

  return (
    <main className="min-h-screen bg-[#f7f1e8] p-4 md:p-6">
      <div className="mx-auto max-w-5xl">
        <StaffNav />
        <div className="mb-4">
          <h1 className="text-3xl font-semibold text-[#2a1a1a]">Wholesale</h1>
          <p className="text-sm text-[#6b5a52]">Cafés and shops you sell desserts to: samples, quotes, regular orders and prices.</p>
        </div>

        {msg && <p className="mb-4 rounded-xl bg-white p-3 text-sm font-semibold text-[#620b0b] shadow-sm">{msg}</p>}

        <div className="mb-4 flex flex-wrap gap-2">
          {(
            [
              ['customers', `👥 Customers (${customers.length})`],
              ['deliveries', `🚚 Deliveries${upcoming.length ? ` (${upcoming.length})` : ''}`],
              ['prices', '🏷️ Price list'],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              onClick={() => setTab(k)}
              className={`rounded-full px-4 py-2 text-sm font-semibold ${tab === k ? 'bg-[#2a1a1a] text-white' : 'bg-white shadow-sm'}`}
            >
              {label}
            </button>
          ))}
        </div>

        {tab === 'customers' && (
          <>
            {followUps.length > 0 && (
              <div className="mb-4 rounded-2xl bg-amber-50 p-4 text-sm">
                <b>Follow up today:</b>{' '}
                {followUps.map((c, i) => (
                  <span key={c.id}>
                    {i > 0 && ', '}
                    <Link href={`/wholesale/${c.id}`} className="font-semibold text-[#620b0b] underline">
                      {c.business_name}
                    </Link>
                  </span>
                ))}
              </div>
            )}
            <div className="mb-4 flex flex-wrap items-center gap-2">
              {[
                ['open', 'All open'],
                ...STATUSES.map((s) => [s.key, `${s.label} (${counts[s.key] ?? 0})`]),
                ['all', 'Everyone'],
              ].map(([k, label]) => (
                <button
                  key={k}
                  onClick={() => setFilter(k)}
                  className={`rounded-full px-3 py-1.5 text-sm font-semibold ${filter === k ? 'bg-[#620b0b] text-white' : 'bg-white shadow-sm'}`}
                >
                  {label}
                </button>
              ))}
              <button onClick={() => setAdding(!adding)} className="ml-auto rounded-2xl bg-[#620b0b] px-4 py-2 font-bold text-white">
                + Add customer
              </button>
            </div>

            {adding && (
              <div className={`${card} mb-4 grid gap-3 md:grid-cols-2`}>
                <input className={input} placeholder="Business name *" value={draft.business_name} onChange={(e) => setDraft({ ...draft, business_name: e.target.value })} />
                <input className={input} placeholder="Contact person" value={draft.contact_name} onChange={(e) => setDraft({ ...draft, contact_name: e.target.value })} />
                <input className={input} placeholder="Phone" value={draft.phone} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} />
                <input className={input} placeholder="Email" value={draft.email} onChange={(e) => setDraft({ ...draft, email: e.target.value })} />
                <textarea className={`${input} md:col-span-2`} placeholder="Notes (how you met, what they might like…)" value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} />
                <button onClick={addCustomer} className="rounded-2xl bg-[#620b0b] px-4 py-3 font-bold text-white md:col-span-2">
                  Save and open
                </button>
              </div>
            )}

            {shown.length === 0 ? (
              <p className={card}>No customers here yet. Add the cafés and shops you’d like to sell to.</p>
            ) : (
              <div className="grid gap-3 md:grid-cols-2">
                {shown.map((c) => {
                  const s = statusOf(c.status)
                  return (
                    <Link key={c.id} href={`/wholesale/${c.id}`} className={`${card} block hover:border-[#620b0b]`}>
                      <div className="flex items-start gap-2">
                        <div className="flex-1">
                          <div className="text-lg font-semibold">{c.business_name}</div>
                          <div className="text-sm text-[#6b5a52]">{[c.contact_name, c.phone].filter(Boolean).join(' · ') || 'No contact yet'}</div>
                        </div>
                        <span className={`rounded-full px-2 py-1 text-xs font-bold ${s.style}`}>{s.label}</span>
                      </div>
                      <div className="mt-2 flex flex-wrap gap-3 text-xs text-[#6b5a52]">
                        {c.frequency && <span>🔁 {freqLabel(c.frequency)}</span>}
                        {c.discount_pct > 0 && <span>−{c.discount_pct}% off list</span>}
                        {c.status === 'active' && c.next_delivery && <span>🚚 next {c.next_delivery}</span>}
                        {c.next_follow_up && c.status !== 'active' && (
                          <span className={c.next_follow_up <= today ? 'font-bold text-amber-700' : ''}>📞 follow up {c.next_follow_up}</span>
                        )}
                      </div>
                    </Link>
                  )
                })}
              </div>
            )}
          </>
        )}

        {tab === 'deliveries' && (
          <div className="space-y-4">
            {due.length > 0 && (
              <section className={card}>
                <h2 className="mb-2 text-lg font-semibold">Due soon – no delivery planned yet</h2>
                <ul className="divide-y divide-[#f1e9df]">
                  {due.map((c) => (
                    <li key={c.id} className="flex flex-wrap items-center gap-2 py-2">
                      <span className="flex-1">
                        <b>{c.business_name}</b> · {freqLabel(c.frequency)}
                        {c.next_delivery ? ` · due ${c.next_delivery}` : ''}
                      </span>
                      <button onClick={() => createOrder(c)} className="rounded-xl bg-[#620b0b] px-3 py-2 text-sm font-bold text-white">
                        Add their regular order
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <section className={card}>
              <h2 className="mb-2 text-lg font-semibold">Upcoming deliveries</h2>
              {upcoming.length === 0 ? (
                <p className="text-sm text-[#6b5a52]">Nothing planned.</p>
              ) : (
                <ul className="divide-y divide-[#f1e9df]">
                  {upcoming.map((o) => (
                    <li key={o.id} className="flex flex-wrap items-center gap-2 py-2">
                      <span className="w-28 font-semibold">{o.delivery_date}</span>
                      <Link href={`/wholesale/${o.customer_id}`} className="flex-1 underline">
                        {name(o.customer_id)}
                      </Link>
                      <span className="font-semibold">{money(orderTotal(o))}</span>
                      <button onClick={() => setOrderStatus(o, 'delivered')} className="rounded-xl border border-[#d9cbbd] px-3 py-1 text-sm">
                        Delivered
                      </button>
                      <button onClick={() => setOrderStatus(o, 'cancelled')} className="px-2 text-xs text-[#6b5a52] underline">
                        cancel
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section className={card}>
              <h2 className="mb-2 text-lg font-semibold">Last 45 days</h2>
              {recent.length === 0 ? (
                <p className="text-sm text-[#6b5a52]">No deliveries yet.</p>
              ) : (
                <ul className="divide-y divide-[#f1e9df] text-sm">
                  {recent.map((o) => (
                    <li key={o.id} className="flex flex-wrap items-center gap-2 py-2">
                      <span className="w-28">{o.delivery_date}</span>
                      <span className="flex-1">{name(o.customer_id)}</span>
                      <span>{money(orderTotal(o))}</span>
                      <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${o.status === 'paid' ? 'bg-emerald-100 text-emerald-800' : o.status === 'cancelled' ? 'bg-stone-200' : 'bg-amber-100 text-amber-800'}`}>
                        {o.status === 'delivered' ? 'delivered – not paid' : o.status}
                      </span>
                      {o.status === 'delivered' && (
                        <button onClick={() => setOrderStatus(o, 'paid')} className="rounded-xl border border-[#d9cbbd] px-3 py-1">
                          Mark paid
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}

        {tab === 'prices' && (
          <section className={card}>
            <div className="mb-3 flex flex-wrap items-end gap-2">
              <div className="flex-1">
                <h2 className="text-lg font-semibold">Wholesale price list</h2>
                <p className="text-sm text-[#6b5a52]">
                  Cost = ingredients + packaging + hands-on time. No rent share – the café already covers it. Change list
                  prices and minutes in Edit recipes → Catering &amp; wholesale.
                </p>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-sm">
                <thead className="text-left text-xs uppercase text-[#6b5a52]">
                  <tr>
                    <th className="py-2">Product</th>
                    <th className="py-2 text-right">Our cost</th>
                    <th className="py-2 text-right">List price</th>
                    {FREQUENCIES.filter((f) => f.suggestedDiscount > 0).map((f) => (
                      <th key={f.key} className="py-2 text-right">
                        {f.label} (−{f.suggestedDiscount}%)
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {products.map((p) => {
                    const cost = costOf(p)
                    const cell = (price: number | null) =>
                      price == null ? (
                        '—'
                      ) : (
                        <>
                          {money(price)}
                          <span className={`block text-xs ${price - cost < 10 ? 'text-amber-700' : 'text-emerald-700'}`}>
                            {money(price - cost)} left
                          </span>
                        </>
                      )
                    return (
                      <tr key={p.id} className="border-t border-[#f1e9df] align-top">
                        <td className="py-2">
                          <b>{p.name}</b>
                          {p.missing.length > 0 && <span className="ml-2 rounded bg-amber-100 px-1.5 text-xs text-amber-800">missing prices</span>}
                        </td>
                        <td className="py-2 text-right">
                          {money(cost)}
                          <span className="block text-xs text-[#6b5a52]">incl. {p.minutes} min</span>
                        </td>
                        <td className="py-2 text-right">{cell(p.listPrice)}</td>
                        {FREQUENCIES.filter((f) => f.suggestedDiscount > 0).map((f) => (
                          <td key={f.key} className="py-2 text-right">
                            {cell(p.listPrice == null ? null : Math.round(p.listPrice * (1 - f.suggestedDiscount / 100) * 100) / 100)}
                          </td>
                        ))}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-xs text-[#6b5a52]">
              Suggested discounts for regular orders: weekly −10%, every 2 weeks −5%. Each customer can have their own
              discount and special prices on their page.
            </p>
          </section>
        )}
      </div>
    </main>
  )
}
