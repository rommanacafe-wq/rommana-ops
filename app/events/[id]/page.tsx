'use client'

import { searchList } from '@/lib/search'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { createClient } from '@/utils/supabase/client'
import StaffNav from '@/components/StaffNav'
import { useStaff } from '@/lib/useStaff'
import EventRecipes from '@/components/EventRecipes'
import EventPrep from '@/components/EventPrep'
import {
  type BoothEvent,
  type EventCost,
  type EventItem,
  type EventSupply,
  type MenuOption,
  KINDS,
  EVENT_STATUSES,
  COST_CATEGORIES,
  BOOTH_CHECKLIST,
  CARD_FEE,
  statusOfEvent,
  eventNumbers,
  loadMenuOptions,
  optionKey,
  money,
  dateRange,
} from '@/lib/events'

const input = 'rounded-xl border border-[#d9cbbd] bg-white px-3 py-2 outline-none focus:border-[#620b0b]'
const card = 'rounded-3xl border border-[#e7ddd1] bg-white p-5 shadow-sm'
const btn = 'rounded-xl bg-[#620b0b] px-4 py-2 font-bold text-white disabled:opacity-40'
const btn2 = 'rounded-xl border border-[#d9cbbd] bg-white px-3 py-2 text-sm font-semibold'

export default function EventPlanPage() {
  const { id } = useParams<{ id: string }>()
  const router = useRouter()
  const supabase = useMemo(() => createClient(), [])
  const { isManager, loading: staffLoading } = useStaff()

  const [ev, setEv] = useState<BoothEvent | null>(null)
  const [form, setForm] = useState<Partial<BoothEvent>>({})
  const [costs, setCosts] = useState<EventCost[]>([])
  const [items, setItems] = useState<EventItem[]>([])
  const [supplies, setSupplies] = useState<EventSupply[]>([])
  const [options, setOptions] = useState<MenuOption[]>([])
  const [wage, setWage] = useState(17.95)
  const [square, setSquare] = useState<{ total: number; orders: number } | null>(null)
  const [msg, setMsg] = useState('')
  const [staffDraft, setStaffDraft] = useState({ people: '2', hours: '6' })
  const [newSupply, setNewSupply] = useState('')
  const [query, setQuery] = useState('')
  const [profitPct, setProfitPct] = useState('40') // profit to aim for, for suggested prices
  const [style, setStyle] = useState<'standard' | 'premium'>('standard') // pricing for a normal booth or a premium event
  const [madeIds, setMadeIds] = useState<Set<string>>(new Set()) // event items built from parts (boxes etc.)
  const [boxIds, setBoxIds] = useState<Set<string>>(new Set()) // items made of 2+ recipes – premium boxes
  const [view, setView] = useState<'plan' | 'prep' | 'recipes'>('plan')

  const load = useCallback(async () => {
    const [{ data: e }, { data: c }, { data: i }, { data: s }, opts, { data: st }, { data: sq }] = await Promise.all([
      supabase.from('booth_events').select('*').eq('id', id).single(),
      supabase.from('booth_event_costs').select('*').eq('event_id', id).order('category'),
      supabase.from('booth_event_items').select('*').eq('event_id', id).order('name'),
      supabase.from('booth_event_supplies').select('*').eq('event_id', id).order('item'),
      loadMenuOptions(supabase),
      supabase.from('cost_settings').select('hourly_wage').eq('id', 1).maybeSingle(),
      supabase.rpc('booth_event_square_sales', { p_event: id }),
    ])
    if (!e) return
    setEv(e as BoothEvent)
    setForm(e as BoothEvent)
    setCosts(((c as EventCost[]) ?? []).map((x) => ({ ...x, amount: Number(x.amount) })))
    setItems(((i as EventItem[]) ?? []).map((x) => ({ ...x, price: Number(x.price), expected_qty: Number(x.expected_qty) })))
    const itemIds = ((i as EventItem[]) ?? []).map((x) => x.id)
    if (itemIds.length) {
      const { data: pr } = await supabase.from('booth_event_item_parts').select('item_id, recipe_id').in('item_id', itemIds)
      const rows = (pr as { item_id: string; recipe_id: string | null }[]) ?? []
      setMadeIds(new Set(rows.map((x) => x.item_id)))
      const recipeCount: Record<string, number> = {}
      for (const x of rows) if (x.recipe_id) recipeCount[x.item_id] = (recipeCount[x.item_id] ?? 0) + 1
      setBoxIds(new Set(Object.keys(recipeCount).filter((k) => recipeCount[k] >= 2)))
    }
    const ps = (e as BoothEvent).price_style === 'premium' ? 'premium' : 'standard'
    setStyle(ps)
    setProfitPct(ps === 'premium' ? '55' : '40')
    setSupplies((s as EventSupply[]) ?? [])
    setOptions(opts)
    if (st?.hourly_wage != null) setWage(Number(st.hourly_wage))
    const sqd = sq as { total: number; orders: number } | null
    setSquare(sqd && Number(sqd.total) > 0 ? { total: Number(sqd.total), orders: Number(sqd.orders) } : null)
  }, [supabase, id])

  useEffect(() => {
    if (!staffLoading && isManager) load()
  }, [staffLoading, isManager, load])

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
  if (!ev) {
    return (
      <main className="min-h-screen bg-[#f7f1e8] p-6">
        <div className="mx-auto max-w-3xl">
          <StaffNav />
          <p className={card}>Loading…</p>
        </div>
      </main>
    )
  }

  const costMap = new Map(options.map((o) => [o.key, o]))
  const unitCost = (i: EventItem) => (i.recipe_id ? costMap.get(optionKey(i))?.unit_cost ?? 0 : Number(i.unit_cost) || 0)
  const n = eventNumbers(items, costs, unitCost, ev.actual_revenue)

  // Suggested price: the item's cost plus its share of the event's fixed costs (booth fee, staff…),
  // after the card fee, keeping the profit % you aim for. Never below the food-cost floor. Rounded up.
  // Event costs are split by % per item: equal shares, with premium boxes (2+ desserts) counting double,
  // unless a % is typed in for the item.
  const weightOf = (i: EventItem) => (boxIds.has(i.id) ? 2 : 1)
  const typed = items.filter((i) => i.cost_share != null && Number(i.cost_share) >= 0)
  const typedTotal = typed.reduce((s, i) => s + Number(i.cost_share), 0)
  const defaultW = items.filter((i) => !(i.cost_share != null && Number(i.cost_share) >= 0)).reduce((s, i) => s + weightOf(i), 0)
  const sharePct = (i: EventItem) =>
    i.cost_share != null && Number(i.cost_share) >= 0 ? Number(i.cost_share) : defaultW > 0 ? (Math.max(0, 100 - typedTotal) * weightOf(i)) / defaultW : 0
  const shareTotal = items.reduce((s, i) => s + sharePct(i), 0)
  const fixedEach = (i: EventItem) => {
    const q = Number(i.expected_qty || 0)
    return q > 0 ? (n.fixed * sharePct(i)) / 100 / q : 0
  }
  const nicePrice = (x: number) => (x < 10 ? Math.ceil(x * 2) / 2 : Math.ceil(x))
  // Premium events (e.g. RIS): gift-box pricing – ingredients + packaging about 15% of the price for things
  // you make, 45% for things you resell (coffee bags…), and whole-dollar prices. Standard: 30% food cost.
  const suggest = (i: EventItem) => {
    const c = unitCost(i)
    if (!(c > 0)) return null
    const made = !!i.recipe_id || madeIds.has(i.id)
    const costShare = style === 'premium' ? (made ? 0.15 : 0.45) : made ? 0.3 : 0.6
    const keep = 1 - CARD_FEE - (Number(profitPct) || 0) / 100
    const coverAll = keep > 0 ? (c + fixedEach(i)) / keep : Infinity
    const breakEven = (c + fixedEach(i)) / (1 - CARD_FEE)
    const raw = Math.max(coverAll, c / costShare)
    return { price: style === 'premium' ? Math.ceil(raw) : nicePrice(raw), breakEven }
  }
  async function chooseStyle(v: 'standard' | 'premium') {
    setStyle(v)
    setProfitPct(v === 'premium' ? '55' : '40')
    await supabase.from('booth_events').update({ price_style: v }).eq('id', id)
  }
  const s = statusOfEvent(ev.status)
  const set = (k: keyof BoothEvent, v: string | number | null) => setForm((f) => ({ ...f, [k]: v }))

  async function saveDetails(extra?: Partial<BoothEvent>) {
    const f = { ...form, ...(extra ?? {}) }
    const { error } = await supabase
      .from('booth_events')
      .update({
        name: f.name?.trim() || ev!.name,
        kind: f.kind,
        status: f.status,
        start_date: f.start_date || null,
        end_date: f.end_date || null,
        hours: f.hours || null,
        location: f.location || null,
        organizer: f.organizer || null,
        expected_visitors: f.expected_visitors ? Number(f.expected_visitors) : null,
        notes: f.notes || null,
        actual_revenue: f.actual_revenue === null || f.actual_revenue === undefined || (f.actual_revenue as unknown) === '' ? null : Number(f.actual_revenue),
        outcome_notes: f.outcome_notes || null,
      })
      .eq('id', ev!.id)
    if (error) return setMsg(error.message)
    setMsg('Saved.')
    load()
  }

  // ---- costs
  async function addCost(category = 'booth_fee', label = 'Booth fee', amount = 0) {
    const { error } = await supabase.from('booth_event_costs').insert({ event_id: ev!.id, category, label, amount })
    if (error) return setMsg(error.message)
    load()
  }
  async function updateCost(c: EventCost, patch: Partial<EventCost>) {
    setCosts((cs) => cs.map((x) => (x.id === c.id ? { ...x, ...patch } : x)))
    await supabase.from('booth_event_costs').update(patch).eq('id', c.id)
  }
  async function deleteCost(c: EventCost) {
    await supabase.from('booth_event_costs').delete().eq('id', c.id)
    load()
  }

  // ---- menu
  async function addItem(pick: string, customName?: string) {
    if (!pick) return
    if (pick === 'custom') {
      const { error } = await supabase
        .from('booth_event_items')
        .insert({ event_id: ev!.id, name: customName?.trim() || 'Custom item', price: 0, unit_cost: 0, expected_qty: 10 })
      if (error) return setMsg(error.message)
    } else {
      const o = costMap.get(pick)
      if (!o) return
      if (o.prep) {
        // a house-made batch (e.g. za'atar syrup) sold in bottles/jars: an item made of that batch
        const { data: row, error } = await supabase
          .from('booth_event_items')
          .insert({ event_id: ev!.id, name: `${o.name} – bottle`, price: 0, unit_cost: 0, expected_qty: 10 })
          .select('id')
          .single()
        if (error || !row) return setMsg(error?.message ?? 'Could not add')
        await supabase.from('booth_event_item_parts').insert({ item_id: row.id, recipe_id: o.recipe_id, qty_per: 250 })
        setMsg(`Added ${o.name} – bottle with 250 per bottle. In 🧁 Prep & schedule, change the amount per bottle and add the bottle/jar.`)
        setQuery('')
        return load()
      }
      const { error } = await supabase
        .from('booth_event_items')
        .insert({ event_id: ev!.id, recipe_id: o.recipe_id, size_label: o.size_label, name: o.name, price: o.price ?? 0, expected_qty: 20 })
      if (error) return setMsg(error.message)
    }
    setQuery('')
    load()
  }
  async function updateItem(i: EventItem, patch: Partial<EventItem>) {
    setItems((xs) => xs.map((x) => (x.id === i.id ? { ...x, ...patch } : x)))
    await supabase.from('booth_event_items').update(patch).eq('id', i.id)
  }
  async function deleteItem(i: EventItem) {
    await supabase.from('booth_event_items').delete().eq('id', i.id)
    load()
  }

  // ---- supplies
  async function addSupplies(names: string[]) {
    const have = new Set(supplies.map((x) => x.item.toLowerCase()))
    const rows = names.filter((x) => x.trim() && !have.has(x.trim().toLowerCase())).map((x) => ({ event_id: ev!.id, item: x.trim() }))
    if (!rows.length) return
    const { error } = await supabase.from('booth_event_supplies').insert(rows)
    if (error) return setMsg(error.message)
    setNewSupply('')
    load()
  }
  async function toggleSupply(x: EventSupply) {
    setSupplies((xs) => xs.map((y) => (y.id === x.id ? { ...y, packed: !y.packed } : y)))
    await supabase.from('booth_event_supplies').update({ packed: !x.packed }).eq('id', x.id)
  }
  async function deleteSupply(x: EventSupply) {
    await supabase.from('booth_event_supplies').delete().eq('id', x.id)
    load()
  }

  async function removeEvent() {
    if (!window.confirm(`Delete “${ev!.name}” and its plan?`)) return
    await supabase.from('booth_events').delete().eq('id', ev!.id)
    router.push('/events')
  }

  const found = searchList(options, query, (o) => `${o.name} ${o.group}`)
  const visitorsNeeded = ev.expected_visitors && n.breakEvenItems ? Math.round((n.breakEvenItems / ev.expected_visitors) * 100) : null
  const packed = supplies.filter((x) => x.packed).length
  const toPrepare = items.filter((i) => i.expected_qty > 0)

  return (
    <main className="min-h-screen bg-[#f7f1e8] p-4 md:p-6">
      <div className="mx-auto max-w-5xl">
        <StaffNav />
        <Link href="/events" className="text-sm font-semibold text-[#620b0b] underline">
          ← All events
        </Link>
        <div className="mb-4 mt-2 flex flex-wrap items-center gap-3">
          <h1 className="text-3xl font-semibold text-[#2a1a1a]">{ev.name}</h1>
          <span className={`rounded-full px-3 py-1 text-sm font-bold ${s.style}`}>{s.label}</span>
          <span className="text-sm text-[#6b5a52]">{dateRange(ev)}</span>
        </div>
        {msg && <p className="mb-4 rounded-xl bg-white p-3 text-sm font-semibold text-[#620b0b] shadow-sm">{msg}</p>}

        <div className="mb-4 flex flex-wrap gap-2">
          {(
            [
              ['plan', '📋 Plan & numbers'],
              ['prep', '🧁 Prep & schedule'],
              ['recipes', '📖 Recipes to follow'],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              onClick={() => setView(k)}
              className={`rounded-full px-4 py-2 text-sm font-semibold ${view === k ? 'bg-[#2a1a1a] text-white' : 'bg-white shadow-sm'}`}
            >
              {label}
            </button>
          ))}
        </div>

        {view === 'prep' && <EventPrep supabase={supabase} ev={ev} items={items} onCostsChanged={load} />}
        {view === 'recipes' && <EventRecipes supabase={supabase} ev={ev} />}

        {view === 'plan' && (
        <>
        {/* The numbers */}
        <section className="mb-4 rounded-3xl bg-[#2a1a1a] p-5 text-white shadow-sm">
          <div className="grid gap-3 sm:grid-cols-4">
            <Num label="Expected sales" value={money(n.revenue, 0)} hint={`${n.qty} items`} />
            <Num label="Ingredients + card fee" value={money(n.ingredients + n.fee, 0)} hint={n.revenue ? `${Math.round(((n.ingredients + n.fee) / n.revenue) * 100)}% of sales` : ''} />
            <Num label="Event costs" value={money(n.fixed, 0)} hint="fee, staff, travel…" />
            <Num
              label={ev.actual_revenue != null ? 'Actual profit' : 'Expected profit'}
              value={money(ev.actual_revenue != null ? n.actualProfit : n.profit, 0)}
              tone={(ev.actual_revenue != null ? n.actualProfit ?? 0 : n.profit) < 0 ? 'bad' : 'good'}
            />
          </div>
          <p className="mt-4 rounded-2xl bg-white/10 p-3 text-sm">
            {n.fixed > 0 ? (
              <>
                To cover the event costs you need to sell at least <b className="text-lg">{money(n.breakEvenRevenue, 0)}</b>
                {n.breakEvenItems ? (
                  <>
                    {' '}
                    – about <b>{n.breakEvenItems} items</b> at your average price of {money(n.avgPrice)}
                  </>
                ) : null}
                .{visitorsNeeded != null && <> That’s about {visitorsNeeded}% of the {ev.expected_visitors} visitors you expect buying one thing.</>}
                {n.revenue > 0 && n.breakEvenRevenue != null && (
                  <> Your plan is {n.revenue >= n.breakEvenRevenue ? `${money(n.revenue - n.breakEvenRevenue, 0)} above` : `${money(n.breakEvenRevenue - n.revenue, 0)} short of`} that.</>
                )}
              </>
            ) : (
              'Add the event costs (booth fee, staff…) to see what you need to sell to cover them.'
            )}
          </p>
        </section>

        {/* Details */}
        <section className={`${card} mb-4`}>
          <h2 className="mb-3 text-lg font-semibold">Details</h2>
          <div className="grid gap-3 md:grid-cols-3">
            <label className="text-sm md:col-span-2">
              Name
              <input className={`${input} w-full`} value={form.name ?? ''} onChange={(e) => set('name', e.target.value)} />
            </label>
            <label className="text-sm">
              Status
              <select className={`${input} w-full`} value={form.status} onChange={(e) => set('status', e.target.value)}>
                {EVENT_STATUSES.map((x) => (
                  <option key={x.key} value={x.key}>
                    {x.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm">
              Type
              <select className={`${input} w-full`} value={form.kind} onChange={(e) => set('kind', e.target.value)}>
                {KINDS.map((k) => (
                  <option key={k.key} value={k.key}>
                    {k.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm">
              Starts
              <input type="date" className={`${input} w-full`} value={form.start_date ?? ''} onChange={(e) => set('start_date', e.target.value)} />
            </label>
            <label className="text-sm">
              Ends (if more than 1 day)
              <input type="date" className={`${input} w-full`} value={form.end_date ?? ''} onChange={(e) => set('end_date', e.target.value)} />
            </label>
            <label className="text-sm">
              Hours
              <input className={`${input} w-full`} placeholder="e.g. 10am–6pm, set-up 8am" value={form.hours ?? ''} onChange={(e) => set('hours', e.target.value)} />
            </label>
            <label className="text-sm">
              Where
              <input className={`${input} w-full`} value={form.location ?? ''} onChange={(e) => set('location', e.target.value)} />
            </label>
            <label className="text-sm">
              Organizer / contact
              <input className={`${input} w-full`} value={form.organizer ?? ''} onChange={(e) => set('organizer', e.target.value)} />
            </label>
            <label className="text-sm">
              Expected visitors
              <input className={`${input} w-full`} inputMode="numeric" value={form.expected_visitors ?? ''} onChange={(e) => set('expected_visitors', e.target.value)} />
            </label>
            <label className="text-sm md:col-span-2">
              Notes
              <input className={`${input} w-full`} placeholder="Rules, power, deadlines…" value={form.notes ?? ''} onChange={(e) => set('notes', e.target.value)} />
            </label>
          </div>
          <div className="mt-3 flex">
            <button onClick={() => saveDetails()} className={btn}>
              Save details
            </button>
            <button onClick={removeEvent} className="ml-auto px-2 text-xs text-[#6b5a52] underline">
              Delete event
            </button>
          </div>
        </section>

        {/* Costs */}
        <section className={`${card} mb-4`}>
          <h2 className="mb-1 text-lg font-semibold">Event costs</h2>
          <p className="mb-3 text-sm text-[#6b5a52]">Everything you pay just for this event. Ingredients are counted from the menu below.</p>
          {costs.map((c) => (
            <div key={c.id} className="mb-2 flex flex-wrap items-center gap-2">
              <select className={input} value={c.category} onChange={(e) => updateCost(c, { category: e.target.value })}>
                {COST_CATEGORIES.map((k) => (
                  <option key={k.key} value={k.key}>
                    {k.label}
                  </option>
                ))}
              </select>
              <input className={`${input} min-w-[160px] flex-1`} defaultValue={c.label} onBlur={(e) => updateCost(c, { label: e.target.value })} />
              <span className="flex items-center gap-1">
                $
                <input className={`${input} w-24 text-right`} inputMode="decimal" defaultValue={c.amount} onBlur={(e) => updateCost(c, { amount: Number(e.target.value) || 0 })} />
              </span>
              <label className="flex items-center gap-1 text-sm">
                <input type="checkbox" checked={c.paid} onChange={() => updateCost(c, { paid: !c.paid })} /> paid
              </label>
              <button onClick={() => deleteCost(c)} className="px-2 text-[#6b5a52]">
                ✕
              </button>
            </div>
          ))}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button onClick={() => addCost('booth_fee', 'Booth fee', 0)} className={btn2}>
              + Booth fee
            </button>
            <button onClick={() => addCost('travel', 'Gas & parking', 0)} className={btn2}>
              + Travel
            </button>
            <button onClick={() => addCost('rentals', 'Rental', 0)} className={btn2}>
              + Rental
            </button>
            <button onClick={() => addCost('other', 'Other cost', 0)} className={btn2}>
              + Other
            </button>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-2xl bg-[#f7f1e8] p-3 text-sm">
            <b>Staff:</b>
            <input className={`${input} w-14 text-right`} value={staffDraft.people} onChange={(e) => setStaffDraft({ ...staffDraft, people: e.target.value })} />
            people ×
            <input className={`${input} w-14 text-right`} value={staffDraft.hours} onChange={(e) => setStaffDraft({ ...staffDraft, hours: e.target.value })} />
            hours × {money(wage)}/h = <b>{money((Number(staffDraft.people) || 0) * (Number(staffDraft.hours) || 0) * wage)}</b>
            <button
              onClick={() =>
                addCost(
                  'staff',
                  `Staff: ${staffDraft.people} × ${staffDraft.hours} h`,
                  Math.round((Number(staffDraft.people) || 0) * (Number(staffDraft.hours) || 0) * wage * 100) / 100,
                )
              }
              className={btn2}
            >
              Add staff cost
            </button>
          </div>
        </section>

        {/* Menu */}
        <section className={`${card} mb-4`}>
          <h2 className="mb-1 text-lg font-semibold">What you’re selling</h2>
          <p className="mb-3 text-sm text-[#6b5a52]">
            Prices start at your menu price – change them for the event. “Expected” is how many you think you’ll sell.
          </p>
          <div className="mb-2 flex flex-wrap items-center gap-1 text-sm font-semibold">
            Suggested prices for:
            {(
              [
                ['standard', 'Regular booth'],
                ['premium', 'Premium event'],
              ] as const
            ).map(([k, l]) => (
              <button key={k} onClick={() => chooseStyle(k)} className={`rounded-full px-3 py-1 ${style === k ? 'bg-[#2a1a1a] text-white' : 'bg-[#f7f1e8]'}`}>
                {l}
              </button>
            ))}
          </div>
          <p className="mb-2 text-xs text-[#6b5a52]">
            {style === 'premium'
              ? 'Premium event (big convention, gift boxes): what you make is priced so ingredients + packaging are about 15% of the price; things you resell about 45%. Whole-dollar prices.'
              : 'Regular booth: ingredients + packaging about 30% of the price for what you make, 60% for things you resell.'}
          </p>
          <label className="mb-3 flex flex-wrap items-center gap-2 text-sm">
            Suggested prices aim to keep
            <input className={`${input} w-16 text-right`} inputMode="numeric" value={profitPct} onChange={(e) => setProfitPct(e.target.value)} />
            % profit after ingredients, packaging, card fees and this event’s costs ({money(n.fixed, 0)}).
          </label>
          <p className="mb-3 text-xs text-[#6b5a52]">
            Event costs ({money(n.fixed, 0)}) are split between the items by <b>Share of event costs</b>: equal shares, with boxes of 2+ desserts counting double.
            Type a % to change an item’s share; empty = automatic.
            {Math.abs(shareTotal - 100) > 0.5 && <b className="text-[#620b0b]"> Shares add up to {Math.round(shareTotal)}% – make them 100%.</b>}
          </p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-sm">
              <thead className="text-left text-xs uppercase text-[#6b5a52]">
                <tr>
                  <th className="py-2">Item</th>
                  <th className="py-2 text-right">Price</th>
                  <th className="py-2 text-right">Share of event costs</th>
                  <th className="py-2 text-right">Suggested</th>
                  <th className="py-2 text-right">Cost each</th>
                  <th className="py-2 text-right">Expected</th>
                  <th className="py-2 text-right">Sales</th>
                  <th className="py-2 text-right">Left after ingredients</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {items.map((i) => {
                  const uc = unitCost(i)
                  return (
                    <tr key={i.id} className="border-t border-[#f1e9df]">
                      <td className="py-2">
                        {i.recipe_id ? (
                          i.name
                        ) : (
                          <input className={`${input} w-full`} defaultValue={i.name} onBlur={(e) => updateItem(i, { name: e.target.value })} />
                        )}
                      </td>
                      <td className="py-2 text-right">
                        <input
                          key={`${i.id}-${i.price}`}
                          className={`${input} w-20 text-right`}
                          inputMode="decimal"
                          defaultValue={i.price}
                          onBlur={(e) => updateItem(i, { price: Number(e.target.value) || 0 })}
                        />
                      </td>
                      <td className="py-2 text-right">
                        <span className="inline-flex items-center gap-1">
                          <input
                            key={`${i.id}-${i.cost_share ?? 'auto'}`}
                            className={`${input} w-16 text-right`}
                            inputMode="decimal"
                            placeholder={String(Math.round(sharePct(i) * 10) / 10)}
                            defaultValue={i.cost_share ?? ''}
                            onBlur={(e) => updateItem(i, { cost_share: e.target.value.trim() === '' ? null : Number(e.target.value) })}
                            title="Leave empty for the automatic split"
                          />
                          %
                        </span>
                        <span className="block text-[11px] text-[#6b5a52]">{money(fixedEach(i))} each</span>
                      </td>
                      <td className="py-2 text-right">
                        {(() => {
                          const sg = suggest(i)
                          if (!sg) return <span className="text-xs text-[#6b5a52]">add its cost</span>
                          return (
                            <div>
                              <button
                                onClick={() => updateItem(i, { price: sg.price })}
                                className={`rounded-lg px-2 py-1 font-semibold ${Number(i.price) >= sg.price ? 'text-emerald-700' : 'bg-[#f7e3e0] text-[#620b0b]'}`}
                                title="Tap to use this price"
                              >
                                {money(sg.price)}
                              </button>
                              <span className="block text-[11px] text-[#6b5a52]">break-even {money(sg.breakEven)}</span>
                            </div>
                          )
                        })()}
                      </td>
                      <td className="py-2 text-right">
                        {i.recipe_id ? (
                          money(uc)
                        ) : (
                          <input className={`${input} w-20 text-right`} inputMode="decimal" defaultValue={i.unit_cost ?? 0} onBlur={(e) => updateItem(i, { unit_cost: Number(e.target.value) || 0 })} />
                        )}
                      </td>
                      <td className="py-2 text-right">
                        <input className={`${input} w-20 text-right`} inputMode="numeric" defaultValue={i.expected_qty} onBlur={(e) => updateItem(i, { expected_qty: Number(e.target.value) || 0 })} />
                      </td>
                      <td className="py-2 text-right font-semibold">{money(i.price * i.expected_qty, 0)}</td>
                      <td className="py-2 text-right text-emerald-700">{money((i.price * (1 - CARD_FEE) - uc) * i.expected_qty, 0)}</td>
                      <td className="py-2 text-right">
                        <button onClick={() => deleteItem(i)} className="px-2 text-[#6b5a52]">
                          ✕
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <div className="mt-3">
            <input
              className={`${input} w-full`}
              placeholder="🔍 Search something to sell…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query.trim() && (
              <div className="mt-1 max-h-80 overflow-y-auto rounded-xl border border-[#d9cbbd] bg-white">
                {found.map((o) => (
                  <button
                    key={o.key}
                    onClick={() => addItem(o.key)}
                    className="flex w-full items-center justify-between gap-2 border-b border-[#f1e8de] px-3 py-2 text-left text-sm hover:bg-[#f7f1e8]"
                  >
                    <span>{o.name}</span>
                    <span className="shrink-0 text-xs text-[#6b5a52]">
                      {o.price != null ? money(o.price) : ''} · {o.group}
                    </span>
                  </button>
                ))}
                <button onClick={() => addItem('custom', query)} className="w-full px-3 py-2 text-left text-sm font-semibold text-[#620b0b] hover:bg-[#f7f1e8]">
                  + Add “{query.trim()}” as a new item (a box, bundle…)
                </button>
              </div>
            )}
          </div>
          {toPrepare.length > 0 && (
            <div className="mt-4 rounded-2xl bg-[#f7f1e8] p-3 text-sm">
              <b>To prepare:</b> {toPrepare.map((i) => `${i.expected_qty} × ${i.name}`).join(' · ')}
              <span className="block text-xs text-[#6b5a52]">
                Tip: open each recipe in Kitchen → Recipes and use “How many” to get the batch amounts.
              </span>
            </div>
          )}
        </section>

        {/* Supplies */}
        <section className={`${card} mb-4`}>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <h2 className="flex-1 text-lg font-semibold">
              Packing list {supplies.length > 0 && <span className="text-sm font-normal text-[#6b5a52]">({packed}/{supplies.length} packed)</span>}
            </h2>
            <button onClick={() => addSupplies(BOOTH_CHECKLIST)} className={btn2}>
              + Usual booth checklist
            </button>
          </div>
          <ul className="grid gap-1 md:grid-cols-2">
            {supplies.map((x) => (
              <li key={x.id} className="flex items-center gap-2 rounded-xl px-2 py-1 hover:bg-[#f7f1e8]">
                <input type="checkbox" className="h-5 w-5" checked={x.packed} onChange={() => toggleSupply(x)} />
                <span className={`flex-1 ${x.packed ? 'text-[#6b5a52] line-through' : ''}`}>{x.item}</span>
                <button onClick={() => deleteSupply(x)} className="px-1 text-xs text-[#6b5a52]">
                  ✕
                </button>
              </li>
            ))}
          </ul>
          <div className="mt-3 flex gap-2">
            <input
              className={`${input} flex-1`}
              placeholder="Add an item, e.g. 2 extra kettles"
              value={newSupply}
              onChange={(e) => setNewSupply(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && addSupplies([newSupply])}
            />
            <button onClick={() => addSupplies([newSupply])} className={btn}>
              Add
            </button>
          </div>
        </section>

        {/* After */}
        <section className={`${card} mb-8`}>
          <h2 className="mb-1 text-lg font-semibold">After the event</h2>
          <p className="mb-3 text-sm text-[#6b5a52]">Put in what you actually sold to see the real profit and compare with the plan.</p>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 text-sm">
              Actual sales (before tax) $
              <input
                className={`${input} w-28 text-right`}
                inputMode="decimal"
                value={form.actual_revenue ?? ''}
                onChange={(e) => set('actual_revenue', e.target.value as unknown as number)}
              />
            </label>
            {square && (
              <button onClick={() => saveDetails({ actual_revenue: square.total })} className={btn2}>
                Use Square: {money(square.total)} ({square.orders} orders)
              </button>
            )}
          </div>
          <textarea
            className={`${input} mt-3 w-full`}
            rows={3}
            placeholder="How did it go? What sold out, what didn’t sell, what to change next time…"
            value={form.outcome_notes ?? ''}
            onChange={(e) => set('outcome_notes', e.target.value)}
          />
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button onClick={() => saveDetails(ev.status !== 'done' && form.actual_revenue ? { status: 'done' } : undefined)} className={btn}>
              Save results
            </button>
            {ev.actual_revenue != null && (
              <span className="text-sm">
                Sold {money(Number(ev.actual_revenue), 0)} vs {money(n.revenue, 0)} planned ·{' '}
                <b className={(n.actualProfit ?? 0) < 0 ? 'text-rose-700' : 'text-emerald-700'}>{money(n.actualProfit, 0)} profit</b> after
                ingredients, card fees and event costs
              </span>
            )}
          </div>
        </section>
        </>
        )}
      </div>
    </main>
  )
}

function Num({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: 'good' | 'bad' }) {
  return (
    <div>
      <div className="text-xs uppercase tracking-wider text-white/70">{label}</div>
      <div className={`text-2xl font-bold ${tone === 'bad' ? 'text-rose-300' : tone === 'good' ? 'text-emerald-300' : ''}`}>{value}</div>
      {hint && <div className="text-xs text-white/60">{hint}</div>}
    </div>
  )
}
