'use client'

import { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/utils/supabase/client'

type ItemRow = { id?: string; item_name: string; quantity: string; unit_price: string; recipe_id: string | null }

const sources = [
  { value: 'phone', label: 'Phone' },
  { value: 'in_person', label: 'In person' },
  { value: 'email', label: 'Email / message' },
  { value: 'square', label: 'Square' },
]
const statuses = ['inquiry', 'quoted', 'confirmed', 'prep', 'packed', 'ready', 'completed', 'cancelled']
const payments = [
  { value: 'unpaid', label: 'Unpaid' },
  { value: 'deposit_paid', label: 'Deposit paid' },
  { value: 'paid', label: 'Paid in full' },
  { value: 'refunded', label: 'Refunded' },
]

const emptyItem = (): ItemRow => ({ item_name: '', quantity: '1', unit_price: '', recipe_id: null })

function toLocalParts(iso: string | null) {
  if (!iso) return { date: '', time: '' }
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return {
    date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    time: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
  }
}

// Used for new phone / in-person orders and for editing any order.
export default function CateringOrderForm({ orderId }: { orderId?: string }) {
  const supabase = useMemo(() => createClient(), [])
  const router = useRouter()

  const [loading, setLoading] = useState(!!orderId)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [menu, setMenu] = useState<{ id: string; name: string; selling_price: number | null }[]>([])

  const [source, setSource] = useState('phone')
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [company, setCompany] = useState('')
  const [date, setDate] = useState('')
  const [time, setTime] = useState('12:00')
  const [fulfillment, setFulfillment] = useState<'pickup' | 'delivery'>('pickup')
  const [address, setAddress] = useState('')
  const [guests, setGuests] = useState('')
  const [allergy, setAllergy] = useState('')
  const [notes, setNotes] = useState('')
  const [internal, setInternal] = useState('')
  const [status, setStatus] = useState('confirmed')
  const [payment, setPayment] = useState('unpaid')
  const [total, setTotal] = useState('')
  const [deposit, setDeposit] = useState('')
  const [items, setItems] = useState<ItemRow[]>([emptyItem()])
  const [originalItemIds, setOriginalItemIds] = useState<string[]>([])

  useEffect(() => {
    ;(async () => {
      const { data: m } = await supabase
        .from('recipes')
        .select('id, name, selling_price')
        .neq('recipe_type', 'drink')
        .eq('is_active', true)
        .order('name')
      setMenu((m as any[]) ?? [])

      if (!orderId) return
      const { data: o, error: oe } = await supabase.from('catering_orders').select('*').eq('id', orderId).single()
      if (oe || !o) {
        setError(oe?.message || 'Order not found')
        setLoading(false)
        return
      }
      const { data: its } = await supabase
        .from('catering_order_items')
        .select('id, item_name, quantity, unit_price, recipe_id')
        .eq('catering_order_id', orderId)
        .order('created_at')
      const parts = toLocalParts(o.event_date)
      setSource(o.source || (o.square_order_id ? 'square' : 'phone'))
      setName(o.customer_name || o.client_name || '')
      setPhone(o.customer_phone || o.phone || '')
      setEmail(o.customer_email || o.email || '')
      setCompany(o.company_name || '')
      setDate(parts.date)
      setTime(parts.time)
      setFulfillment(o.pickup_delivery_type === 'delivery' ? 'delivery' : 'pickup')
      setAddress(o.delivery_address || '')
      setGuests(o.guest_count != null ? String(o.guest_count) : '')
      setAllergy(o.allergy_notes || o.dietary_notes || '')
      setNotes(o.notes || o.general_notes || '')
      setInternal(o.internal_notes || '')
      setStatus(o.status || 'confirmed')
      setPayment(o.payment_status || 'unpaid')
      setTotal(o.total_amount != null ? String(o.total_amount) : '')
      setDeposit(o.deposit_amount != null ? String(o.deposit_amount) : '')
      const rows = ((its as any[]) ?? []).map((i) => ({
        id: i.id,
        item_name: i.item_name,
        quantity: String(i.quantity),
        unit_price: i.unit_price != null ? String(i.unit_price) : '',
        recipe_id: i.recipe_id,
      }))
      setItems(rows.length ? rows : [emptyItem()])
      setOriginalItemIds(rows.map((r) => r.id!))
      setLoading(false)
    })()
  }, [orderId, supabase])

  const itemsTotal = items.reduce((s, i) => s + (Number(i.quantity) || 0) * (Number(i.unit_price) || 0), 0)

  function setItem(n: number, patch: Partial<ItemRow>) {
    setItems((rows) => rows.map((r, i) => (i === n ? { ...r, ...patch } : r)))
  }

  function pickName(n: number, value: string) {
    const match = menu.find((m) => m.name.toLowerCase() === value.trim().toLowerCase())
    setItem(n, {
      item_name: value,
      recipe_id: match?.id ?? null,
      ...(match?.selling_price != null && !items[n].unit_price ? { unit_price: String(match.selling_price) } : {}),
    })
  }

  async function save() {
    setError('')
    if (!name.trim()) return setError('Customer name is required.')
    if (!date) return setError('Pick the date of the order.')
    const cleanItems = items.filter((i) => i.item_name.trim() && Number(i.quantity) > 0)
    if (cleanItems.length === 0) return setError('Add at least one item.')

    setSaving(true)
    try {
      const { data: auth } = await supabase.auth.getUser()
      const fields = {
        source,
        customer_name: name.trim(),
        client_name: name.trim(),
        customer_phone: phone.trim() || null,
        phone: phone.trim() || null,
        customer_email: email.trim() || null,
        email: email.trim() || null,
        company_name: company.trim() || null,
        event_date: new Date(`${date}T${time || '12:00'}`).toISOString(),
        pickup_delivery_time: time || null,
        fulfillment_type: fulfillment,
        pickup_delivery_type: fulfillment,
        delivery_address: fulfillment === 'delivery' ? address.trim() || null : null,
        guest_count: guests ? Number(guests) : null,
        allergy_notes: allergy.trim() || null,
        notes: notes.trim() || null,
        internal_notes: internal.trim() || null,
        status,
        payment_status: payment,
        total_amount: total !== '' ? Number(total) : itemsTotal || null,
        deposit_amount: deposit !== '' ? Number(deposit) : null,
      }

      let id = orderId
      if (!id) {
        const { data, error } = await supabase
          .from('catering_orders')
          .insert({ ...fields, created_by: auth.user?.id ?? null })
          .select('id')
          .single()
        if (error) throw error
        id = data.id
      } else {
        const { error } = await supabase.from('catering_orders').update(fields).eq('id', id)
        if (error) throw error
      }

      // items: update kept rows (keeps their production progress), add new, remove deleted
      const keptIds = cleanItems.filter((i) => i.id).map((i) => i.id!)
      const removed = originalItemIds.filter((x) => !keptIds.includes(x))
      if (removed.length) {
        const { error } = await supabase.from('catering_order_items').delete().in('id', removed)
        if (error) throw error
      }
      for (const i of cleanItems) {
        const row = {
          item_name: i.item_name.trim(),
          quantity: Number(i.quantity),
          unit_price: i.unit_price !== '' ? Number(i.unit_price) : null,
          recipe_id: i.recipe_id,
        }
        if (i.id) {
          const { error } = await supabase.from('catering_order_items').update(row).eq('id', i.id)
          if (error) throw error
        } else {
          const { error } = await supabase
            .from('catering_order_items')
            .insert({ ...row, catering_order_id: id, production_status: 'not_started', produced_quantity: 0 })
          if (error) throw error
        }
      }

      router.push(`/catering-orders/${id}`)
    } catch (e: any) {
      setError(e?.message || 'Could not save the order.')
      setSaving(false)
    }
  }

  const input = 'w-full rounded-2xl border border-[#d9cbbd] bg-white px-4 py-3 outline-none focus:border-[#620b0b]'
  const label = 'text-sm font-medium text-[#2a1a1a]'

  if (loading) return <p className="text-[#6b5a52]">Loading order…</p>

  return (
    <div className="space-y-5">
      {error && <p className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}

      <section className="rounded-3xl border border-[#e7ddd1] bg-white p-5 shadow-sm">
        <h2 className="mb-3 text-lg font-semibold">Customer</h2>
        <div className="mb-4 flex flex-wrap gap-2">
          {sources.map((s) => (
            <button
              key={s.value}
              type="button"
              onClick={() => setSource(s.value)}
              className={`rounded-full px-4 py-2 text-sm font-semibold ${source === s.value ? 'bg-[#620b0b] text-white' : 'bg-[#f7f1e8]'}`}
            >
              {s.label}
            </button>
          ))}
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <label className={label}>
            Name *
            <input className={input} value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className={label}>
            Phone
            <input className={input} value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" />
          </label>
          <label className={label}>
            Email
            <input className={input} value={email} onChange={(e) => setEmail(e.target.value)} inputMode="email" />
          </label>
          <label className={label}>
            Company / organisation
            <input className={input} value={company} onChange={(e) => setCompany(e.target.value)} />
          </label>
        </div>
      </section>

      <section className="rounded-3xl border border-[#e7ddd1] bg-white p-5 shadow-sm">
        <h2 className="mb-3 text-lg font-semibold">When & how</h2>
        <div className="grid gap-3 md:grid-cols-3">
          <label className={label}>
            Date *
            <input type="date" className={input} value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label className={label}>
            {fulfillment === 'delivery' ? 'Delivery time' : 'Pickup time'}
            <input type="time" className={input} value={time} onChange={(e) => setTime(e.target.value)} />
          </label>
          <label className={label}>
            Guests
            <input className={input} value={guests} onChange={(e) => setGuests(e.target.value)} inputMode="numeric" />
          </label>
        </div>
        <div className="mt-3 flex gap-2">
          {(['pickup', 'delivery'] as const).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFulfillment(f)}
              className={`rounded-2xl px-6 py-3 font-semibold ${fulfillment === f ? 'bg-[#620b0b] text-white' : 'bg-[#f7f1e8]'}`}
            >
              {f === 'pickup' ? 'Pickup' : 'Delivery'}
            </button>
          ))}
        </div>
        {fulfillment === 'delivery' && (
          <label className={`${label} mt-3 block`}>
            Delivery address
            <input className={input} value={address} onChange={(e) => setAddress(e.target.value)} />
          </label>
        )}
      </section>

      <section className="rounded-3xl border border-[#e7ddd1] bg-white p-5 shadow-sm">
        <h2 className="mb-1 text-lg font-semibold">Items</h2>
        <p className="mb-3 text-xs text-[#6b5a52]">Start typing to pick from your recipes, or type anything (e.g. “Mixed manaeesh tray”).</p>
        <datalist id="catering-menu">
          {menu.map((m) => (
            <option key={m.id} value={m.name} />
          ))}
        </datalist>
        <div className="space-y-2">
          {items.map((it, n) => (
            <div key={n} className="grid grid-cols-12 gap-2">
              <input
                list="catering-menu"
                className={`${input} col-span-12 md:col-span-6`}
                placeholder="Item"
                value={it.item_name}
                onChange={(e) => pickName(n, e.target.value)}
              />
              <input
                className={`${input} col-span-4 md:col-span-2`}
                placeholder="Qty"
                inputMode="decimal"
                value={it.quantity}
                onChange={(e) => setItem(n, { quantity: e.target.value })}
              />
              <input
                className={`${input} col-span-5 md:col-span-3`}
                placeholder="Price each $"
                inputMode="decimal"
                value={it.unit_price}
                onChange={(e) => setItem(n, { unit_price: e.target.value })}
              />
              <button
                type="button"
                onClick={() => setItems((r) => (r.length > 1 ? r.filter((_, i) => i !== n) : [emptyItem()]))}
                className="col-span-3 rounded-2xl border border-[#d9cbbd] text-sm md:col-span-1"
              >
                ✕
              </button>
            </div>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setItems((r) => [...r, emptyItem()])}
          className="mt-3 rounded-2xl border border-[#620b0b] px-4 py-2 text-sm font-semibold text-[#620b0b]"
        >
          + Add item
        </button>
      </section>

      <section className="rounded-3xl border border-[#e7ddd1] bg-white p-5 shadow-sm">
        <h2 className="mb-3 text-lg font-semibold">Notes</h2>
        <div className="grid gap-3">
          <label className={label}>
            Allergies / dietary (shows in red on the order)
            <input className={input} value={allergy} onChange={(e) => setAllergy(e.target.value)} placeholder="e.g. 2 guests nut allergy, 5 vegetarian" />
          </label>
          <label className={label}>
            Customer notes
            <textarea className={input} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </label>
          <label className={label}>
            Internal notes (staff only)
            <textarea className={input} rows={2} value={internal} onChange={(e) => setInternal(e.target.value)} />
          </label>
        </div>
      </section>

      <section className="rounded-3xl border border-[#e7ddd1] bg-white p-5 shadow-sm">
        <h2 className="mb-3 text-lg font-semibold">Status & payment</h2>
        <div className="grid gap-3 md:grid-cols-4">
          <label className={label}>
            Status
            <select className={input} value={status} onChange={(e) => setStatus(e.target.value)}>
              {statuses.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
          <label className={label}>
            Payment
            <select className={input} value={payment} onChange={(e) => setPayment(e.target.value)}>
              {payments.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
          <label className={label}>
            Total $
            <input
              className={input}
              inputMode="decimal"
              value={total}
              onChange={(e) => setTotal(e.target.value)}
              placeholder={itemsTotal ? itemsTotal.toFixed(2) : ''}
            />
          </label>
          <label className={label}>
            Deposit $
            <input className={input} inputMode="decimal" value={deposit} onChange={(e) => setDeposit(e.target.value)} />
          </label>
        </div>
        {itemsTotal > 0 && total === '' && (
          <p className="mt-2 text-xs text-[#6b5a52]">Total will be saved as ${itemsTotal.toFixed(2)} (from item prices) unless you type one.</p>
        )}
      </section>

      <div className="flex gap-3">
        <button
          type="button"
          onClick={save}
          disabled={saving}
          className="rounded-2xl bg-[#620b0b] px-8 py-4 text-lg font-bold text-white disabled:opacity-60"
        >
          {saving ? 'Saving…' : orderId ? 'Save changes' : 'Save order'}
        </button>
        <button type="button" onClick={() => router.back()} className="rounded-2xl border border-[#d9cbbd] px-6 py-4">
          Cancel
        </button>
      </div>
    </div>
  )
}
