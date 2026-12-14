'use client'

import Link from 'next/link'
import { useParams } from 'next/navigation'
import { useEffect, useMemo, useState } from 'react'
import { createClient } from '@/utils/supabase/client'
import { freqLabel, money } from '@/lib/wholesale'

type Q = {
  id: string
  quote_number: number
  frequency: string | null
  valid_until: string | null
  notes: string | null
  created_at: string
  customer_id: string
  wholesale_customers: { business_name: string; contact_name: string | null; address: string | null; email: string | null; phone: string | null } | null
  wholesale_quote_lines: { id: string; qty: number; unit_price: number; recipes: { name: string } | null }[]
}

// A clean, printable quote to send to a wholesale customer (Print → Save as PDF).
export default function QuotePrintPage() {
  const { id } = useParams<{ id: string }>()
  const supabase = useMemo(() => createClient(), [])
  const [q, setQ] = useState<Q | null>(null)
  const [err, setErr] = useState('')

  useEffect(() => {
    supabase
      .from('wholesale_quotes')
      .select(
        'id, quote_number, frequency, valid_until, notes, created_at, customer_id, wholesale_customers(business_name, contact_name, address, email, phone), wholesale_quote_lines(id, qty, unit_price, recipes(name))',
      )
      .eq('id', id)
      .single()
      .then(({ data, error }) => {
        if (error) setErr(error.message)
        else setQ(data as unknown as Q)
      })
  }, [supabase, id])

  if (err) return <p className="p-8">{err}</p>
  if (!q) return <p className="p-8">Loading…</p>

  const lines = q.wholesale_quote_lines
  const total = lines.reduce((s, l) => s + Number(l.qty) * Number(l.unit_price), 0)
  const cust = q.wholesale_customers
  const clean = (n: string) => n.replace(/\s*–\s*wholesale$/i, '')

  return (
    <main className="min-h-screen bg-[#f7f1e8] p-4 print:bg-white print:p-0">
      <div className="mx-auto mb-4 flex max-w-3xl gap-2 print:hidden">
        <Link href={`/wholesale/${q.customer_id}`} className="rounded-xl border border-[#d9cbbd] bg-white px-3 py-2 text-sm font-semibold">
          ← Back
        </Link>
        <button onClick={() => window.print()} className="ml-auto rounded-xl bg-[#620b0b] px-4 py-2 font-bold text-white">
          Print / Save as PDF
        </button>
      </div>

      <div className="mx-auto max-w-3xl rounded-3xl bg-white p-10 shadow-sm print:rounded-none print:shadow-none">
        <div className="flex items-start gap-4 border-b border-[#eee6df] pb-6">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/rommana-logo.png" alt="Rommana Café" width={72} height={72} className="rounded-2xl" />
          <div className="flex-1">
            <div className="text-2xl font-semibold text-[#620b0b]">Rommana Café</div>
            <div className="text-sm text-[#6b5a52]">
              569 Lancaster St W, Kitchener ON · 226-444-6625 · hala@rommana.ca
            </div>
          </div>
          <div className="text-right">
            <div className="text-xl font-semibold">Quote #{q.quote_number}</div>
            <div className="text-sm text-[#6b5a52]">{q.created_at.slice(0, 10)}</div>
          </div>
        </div>

        <div className="mt-6 grid gap-4 text-sm md:grid-cols-2">
          <div>
            <div className="text-xs uppercase tracking-wider text-[#6b5a52]">Prepared for</div>
            <div className="text-base font-semibold">{cust?.business_name}</div>
            {cust?.contact_name && <div>{cust.contact_name}</div>}
            {cust?.address && <div>{cust.address}</div>}
            {cust?.email && <div>{cust.email}</div>}
            {cust?.phone && <div>{cust.phone}</div>}
          </div>
          <div className="md:text-right">
            <div className="text-xs uppercase tracking-wider text-[#6b5a52]">Order</div>
            <div className="text-base font-semibold">{freqLabel(q.frequency)}</div>
            {q.valid_until && <div>Prices valid until {q.valid_until}</div>}
          </div>
        </div>

        <table className="mt-8 w-full text-sm">
          <thead className="border-b border-[#eee6df] text-left text-xs uppercase tracking-wider text-[#6b5a52]">
            <tr>
              <th className="py-2">Item</th>
              <th className="py-2 text-right">Qty</th>
              <th className="py-2 text-right">Price</th>
              <th className="py-2 text-right">Total</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.id} className="border-b border-[#f4efe9]">
                <td className="py-3">{clean(l.recipes?.name ?? 'Item')}</td>
                <td className="py-3 text-right">{Number(l.qty)}</td>
                <td className="py-3 text-right">{money(Number(l.unit_price))}</td>
                <td className="py-3 text-right">{money(Number(l.qty) * Number(l.unit_price))}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={3} className="pt-4 text-right font-semibold">
                Total per delivery
              </td>
              <td className="pt-4 text-right text-lg font-semibold text-[#620b0b]">{money(total)}</td>
            </tr>
          </tfoot>
        </table>

        <p className="mt-2 text-right text-xs text-[#6b5a52]">Prices before HST, where applicable.</p>
        {q.notes && <p className="mt-6 rounded-2xl bg-[#f7f1e8] p-4 text-sm print:bg-white print:p-0">{q.notes}</p>}
        <p className="mt-10 text-center text-sm text-[#6b5a52]">Thank you – we’d love to bake for you! 🍰</p>
      </div>
    </main>
  )
}
