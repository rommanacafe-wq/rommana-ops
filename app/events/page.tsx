'use client'

import Link from 'next/link'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/utils/supabase/client'
import StaffNav from '@/components/StaffNav'
import { useStaff } from '@/lib/useStaff'
import {
  type BoothEvent,
  type EventCost,
  type EventItem,
  type MenuOption,
  KINDS,
  kindLabel,
  statusOfEvent,
  eventNumbers,
  loadMenuOptions,
  optionKey,
  money,
  dateRange,
} from '@/lib/events'

const input = 'rounded-xl border border-[#d9cbbd] bg-white px-3 py-2 outline-none focus:border-[#620b0b]'
const card = 'rounded-3xl border border-[#e7ddd1] bg-white p-5 shadow-sm'

export default function EventsPage() {
  const supabase = useMemo(() => createClient(), [])
  const router = useRouter()
  const { isManager, loading: staffLoading } = useStaff()
  const [events, setEvents] = useState<BoothEvent[]>([])
  const [costs, setCosts] = useState<EventCost[]>([])
  const [items, setItems] = useState<EventItem[]>([])
  const [options, setOptions] = useState<MenuOption[]>([])
  const [adding, setAdding] = useState(false)
  const [draft, setDraft] = useState({ name: '', kind: 'booth', start_date: '', location: '' })
  const [msg, setMsg] = useState('')

  const load = useCallback(async () => {
    const [{ data: e }, { data: c }, { data: i }, opts] = await Promise.all([
      supabase.from('booth_events').select('*').order('start_date', { ascending: true, nullsFirst: false }),
      supabase.from('booth_event_costs').select('*'),
      supabase.from('booth_event_items').select('*'),
      loadMenuOptions(supabase),
    ])
    setEvents((e as BoothEvent[]) ?? [])
    setCosts((c as EventCost[]) ?? [])
    setItems((i as EventItem[]) ?? [])
    setOptions(opts)
  }, [supabase])

  useEffect(() => {
    if (!staffLoading && isManager) load()
  }, [staffLoading, isManager, load])

  async function addEvent() {
    if (!draft.name.trim()) return setMsg('Give the event a name.')
    const { data, error } = await supabase
      .from('booth_events')
      .insert({ name: draft.name.trim(), kind: draft.kind, start_date: draft.start_date || null, location: draft.location.trim() || null })
      .select('id')
      .single()
    if (error) return setMsg(error.message)
    router.push(`/events/${data.id}`)
  }

  if (!staffLoading && !isManager) {
    return (
      <main className="min-h-screen bg-[#f7f1e8] p-6">
        <div className="mx-auto max-w-3xl">
          <StaffNav />
          <p className={card}>Events are for managers only.</p>
        </div>
      </main>
    )
  }

  const costMap = new Map(options.map((o) => [o.key, o.unit_cost]))
  const unitCost = (i: EventItem) => (i.recipe_id ? costMap.get(optionKey(i)) ?? 0 : Number(i.unit_cost) || 0)
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Toronto' })
  const isPast = (e: BoothEvent) => e.status === 'done' || e.status === 'cancelled' || (!!e.start_date && (e.end_date ?? e.start_date) < today)
  const upcoming = events.filter((e) => !isPast(e))
  const past = events.filter(isPast).reverse()

  const Card = ({ e }: { e: BoothEvent }) => {
    const n = eventNumbers(
      items.filter((i) => i.event_id === e.id),
      costs.filter((c) => c.event_id === e.id),
      unitCost,
      e.actual_revenue,
    )
    const s = statusOfEvent(e.status)
    return (
      <Link href={`/events/${e.id}`} className={`${card} block hover:border-[#620b0b]`}>
        <div className="flex items-start gap-2">
          <div className="flex-1">
            <div className="text-lg font-semibold">{e.name}</div>
            <div className="text-sm text-[#6b5a52]">
              {dateRange(e)} · {kindLabel(e.kind)}
              {e.location ? ` · ${e.location}` : ''}
            </div>
          </div>
          <span className={`rounded-full px-2 py-1 text-xs font-bold ${s.style}`}>{s.label}</span>
        </div>
        <div className="mt-3 grid grid-cols-3 gap-2 text-center text-sm">
          <div className="rounded-xl bg-[#f7f1e8] p-2">
            <div className="text-xs text-[#6b5a52]">Costs</div>
            <b>{money(n.fixed, 0)}</b>
          </div>
          <div className="rounded-xl bg-[#f7f1e8] p-2">
            <div className="text-xs text-[#6b5a52]">Need to sell</div>
            <b>{money(n.breakEvenRevenue, 0)}</b>
          </div>
          <div className="rounded-xl bg-[#f7f1e8] p-2">
            <div className="text-xs text-[#6b5a52]">{e.actual_revenue != null ? 'Actual profit' : 'Expected profit'}</div>
            <b className={(e.actual_revenue != null ? n.actualProfit ?? 0 : n.profit) < 0 ? 'text-rose-700' : 'text-emerald-700'}>
              {money(e.actual_revenue != null ? n.actualProfit : n.profit, 0)}
            </b>
          </div>
        </div>
      </Link>
    )
  }

  return (
    <main className="min-h-screen bg-[#f7f1e8] p-4 md:p-6">
      <div className="mx-auto max-w-5xl">
        <StaffNav />
        <div className="mb-4 flex flex-wrap items-end gap-3">
          <div className="mr-auto">
            <h1 className="text-3xl font-semibold text-[#2a1a1a]">Events &amp; booths</h1>
            <p className="text-sm text-[#6b5a52]">Plan each event: costs, what you’re selling, what you need to sell to cover it, and what to pack.</p>
          </div>
          <button onClick={() => setAdding(!adding)} className="rounded-2xl bg-[#620b0b] px-5 py-3 font-bold text-white">
            + New event
          </button>
        </div>
        {msg && <p className="mb-4 rounded-xl bg-white p-3 text-sm font-semibold text-[#620b0b] shadow-sm">{msg}</p>}

        {adding && (
          <div className={`${card} mb-4 grid gap-3 md:grid-cols-4`}>
            <input className={`${input} md:col-span-2`} placeholder="Event name, e.g. Kitchener Christmas Market" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
            <select className={input} value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value })}>
              {KINDS.map((k) => (
                <option key={k.key} value={k.key}>
                  {k.label}
                </option>
              ))}
            </select>
            <input type="date" className={input} value={draft.start_date} onChange={(e) => setDraft({ ...draft, start_date: e.target.value })} />
            <input className={`${input} md:col-span-3`} placeholder="Where" value={draft.location} onChange={(e) => setDraft({ ...draft, location: e.target.value })} />
            <button onClick={addEvent} className="rounded-2xl bg-[#620b0b] px-4 py-2 font-bold text-white">
              Create and plan
            </button>
          </div>
        )}

        <h2 className="mb-2 text-lg font-semibold">Coming up</h2>
        {upcoming.length === 0 ? (
          <p className={`${card} mb-6`}>No events planned. Tap “New event” to add one.</p>
        ) : (
          <div className="mb-6 grid gap-3 md:grid-cols-2">
            {upcoming.map((e) => (
              <Card key={e.id} e={e} />
            ))}
          </div>
        )}

        {past.length > 0 && (
          <>
            <h2 className="mb-2 text-lg font-semibold">Past events</h2>
            <div className="mb-8 grid gap-3 md:grid-cols-2">
              {past.map((e) => (
                <Card key={e.id} e={e} />
              ))}
            </div>
          </>
        )}
      </div>
    </main>
  )
}
