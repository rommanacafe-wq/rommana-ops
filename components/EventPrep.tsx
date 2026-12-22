'use client'

// Prep & schedule for one event: what goes into each item (e.g. a sweet box), how many
// batches to make, what to buy, and a day-by-day baking / packing schedule.
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { amountInItemUnits } from '@/lib/units'
import { searchList } from '@/lib/search'
import { niceNumber, panByKey, piecesPerPan, PIECE_SIZES, madeBatches } from '@/lib/pans'
import { type BoothEvent, type EventItem, money } from '@/lib/events'

type Part = { id: string; item_id: string; recipe_id: string | null; inventory_item_id: string | null; qty_per: number; piece_size: number | null; by_tray: string | null }
type Task = { id: string; task_date: string | null; title: string; recipe_id: string | null; batches: number | null; who: string | null; done: boolean; scale?: number | null; tray?: string | null; start_time?: string | null; est_minutes?: number | null }
type Ing = { inventory_item_id: string; quantity: number; unit: string; size_label: string | null; is_optional: boolean }
type Recipe = {
  id: string
  name: string
  recipe_type: string
  yield_quantity: number
  yield_unit: string
  shelf_life_days: number | null
  output_inventory_item_id: string | null
  is_active: boolean
  pan_size: string | null
  make_ahead_days: number | null
  make_ahead_type: string | null
  recipe_ingredients: Ing[]
  recipe_steps?: { step_title: string | null; time_minutes: number | null }[]
}
type Item = {
  id: string
  name: string
  unit: string
  package_size: number | null
  package_size_unit: string | null
  current_quantity: number | null
  stock_group: string | null
  suppliers: { name: string } | null
}

const input = 'rounded-xl border border-[#d9cbbd] bg-white px-3 py-2 outline-none focus:border-[#620b0b]'
const card = 'rounded-3xl border border-[#e7ddd1] bg-white p-5 shadow-sm'
const btn = 'rounded-xl bg-[#620b0b] px-4 py-2 font-bold text-white disabled:opacity-40'
const btn2 = 'rounded-xl border border-[#d9cbbd] bg-white px-3 py-2 text-sm font-semibold'

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00`)
  d.setDate(d.getDate() + n)
  return d.toISOString().slice(0, 10)
}
const nice = (iso: string | null) =>
  iso ? new Date(`${iso}T12:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }) : 'No date'
const round1 = (n: number) => Math.round(n * 10) / 10
const hrs = (min: number) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`)
const clock12 = (min: number) => {
  const h = Math.floor(min / 60) % 24
  return `${h % 12 || 12}:${String(min % 60).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}${min >= 24 * 60 ? ' (next day)' : ''}`
}

export default function EventPrep({
  supabase,
  ev,
  items,
  onCostsChanged,
}: {
  supabase: SupabaseClient
  ev: BoothEvent & { extra_pct?: number }
  items: EventItem[]
  onCostsChanged: () => void
}) {
  const [parts, setParts] = useState<Part[]>([])
  const [tasks, setTasks] = useState<Task[]>([])
  const [recipes, setRecipes] = useState<Recipe[]>([])
  const [stock, setStock] = useState<Item[]>([])
  const [itemCost, setItemCost] = useState<Record<string, number>>({})
  const [recipeCost, setRecipeCost] = useState<Record<string, number>>({})
  const [extra, setExtra] = useState(String(ev.extra_pct ?? 10))
  // which tray each tray recipe is baked in for this event (quarter / half / full); empty = pick for me
  const [trayChoice, setTrayChoice] = useState<Record<string, string>>(ev.tray_choices ?? {})
  const [adding, setAdding] = useState<Record<string, string>>({})
  const [newTask, setNewTask] = useState({ task_date: '', title: '' })
  const [msg, setMsg] = useState('')

  const load = useCallback(async () => {
    const ids = items.map((i) => i.id)
    const [{ data: p }, { data: t }, { data: r }, { data: s }, { data: uc }, { data: rc }] = await Promise.all([
      ids.length ? supabase.from('booth_event_item_parts').select('*').in('item_id', ids) : Promise.resolve({ data: [] }),
      supabase.from('booth_event_tasks').select('*').eq('event_id', ev.id).order('task_date', { nullsFirst: false }).order('start_time', { nullsFirst: false }).order('created_at'),
      supabase
        .from('recipes')
        .select('id, name, recipe_type, yield_quantity, yield_unit, shelf_life_days, output_inventory_item_id, is_active, pan_size, make_ahead_days, make_ahead_type, recipe_steps(step_title, time_minutes), recipe_ingredients(inventory_item_id, quantity, unit, size_label, is_optional)')
        .in('recipe_type', ['food', 'dessert', 'prep_batch'])
        .order('name'),
      supabase.from('inventory_items').select('id, name, unit, package_size, package_size_unit, current_quantity, stock_group, suppliers(name)').eq('is_active', true).order('name'),
      supabase.rpc('item_unit_costs'),
      supabase.rpc('menu_cost_report'),
    ])
    setParts(((p as Part[]) ?? []).map((x) => ({ ...x, qty_per: Number(x.qty_per), piece_size: x.piece_size == null ? null : Number(x.piece_size) })))
    setTasks((t as Task[]) ?? [])
    setRecipes(
      ((r as Recipe[]) ?? [])
        .filter((x) => x.is_active)
        .map((x) => ({
          ...x,
          yield_quantity: Number(x.yield_quantity) || 1,
          recipe_ingredients: (x.recipe_ingredients ?? []).map((i) => ({ ...i, quantity: Number(i.quantity) })),
        })),
    )
    setStock(((s as unknown as Item[]) ?? []).map((x) => ({ ...x, current_quantity: Number(x.current_quantity ?? 0) })))
    setItemCost(Object.fromEntries(((uc as { id: string; unit_cost: number | null }[]) ?? []).map((x) => [x.id, Number(x.unit_cost) || 0])))
    // cost of 1 yield unit of each recipe (first size only)
    const rcMap: Record<string, number> = {}
    for (const row of (rc as { recipe_id: string; unit_cost: number }[]) ?? []) if (!(row.recipe_id in rcMap)) rcMap[row.recipe_id] = Number(row.unit_cost) || 0
    setRecipeCost(rcMap)
  }, [supabase, ev.id, items])

  useEffect(() => {
    load()
  }, [load])

  const recipeById = useMemo(() => new Map(recipes.map((r) => [r.id, r])), [recipes])
  const stockById = useMemo(() => new Map(stock.map((s) => [s.id, s])), [stock])
  const prepByOutput = useMemo(() => new Map(recipes.filter((r) => r.output_inventory_item_id).map((r) => [r.output_inventory_item_id!, r])), [recipes])
  const factor = 1 + (Number(extra) || 0) / 100

  // Tray recipes: bake in whole trays. b = batches of the recipe's own pan needed.
  const trayPlan = useCallback(
    (r: Recipe, b: number, sized?: { size: number; pcs: number } | null) => {
      const from = panByKey(r.pan_size)
      if (!from || !['quarter', 'half', 'full'].includes(r.pan_size ?? '') || r.recipe_type === 'prep_batch') return null
      const area = b * from.area // tray area needed
      const auto = area >= 468 - 1e-6 ? 'full' : area >= 234 - 1e-6 ? 'half' : 'quarter'
      const key = trayChoice[r.id] || auto
      const to = panByKey(key)!
      // all of it cut to one size (e.g. 2×2): count by what each tray really cuts – a full tray cuts 117, not 4 × 24
      const perTray = sized ? piecesPerPan(to, sized.size) : 0
      const n = Math.max(1, perTray > 0 ? Math.ceil(sized!.pcs / perTray - 1e-9) : Math.ceil(area / to.area - 1e-9))
      return { key, label: to.label, n, eq: (n * to.area) / from.area, auto: !trayChoice[r.id], perTray, size: sized?.size ?? null }
    },
    [trayChoice],
  )

  // A part can be a recipe cut to a set size (e.g. 2×2 in): turn its count into the recipe's own units.
  const unitsPer = useCallback(
    (p: Part) => {
      if (!p.recipe_id || (!p.piece_size && !p.by_tray)) return 1
      const r = recipeById.get(p.recipe_id)
      // by the tray: 1 half tray of a quarter-tray recipe = 2 batches, however it's cut
      if (p.by_tray) {
        const from = panByKey(r?.pan_size)
        const to = panByKey(p.by_tray)
        return r && from && to ? (r.yield_quantity * to.area) / from.area : 1
      }
      const n = piecesPerPan(panByKey(r?.pan_size), p.piece_size!)
      return r && n > 0 ? r.yield_quantity / n : 1
    },
    [recipeById],
  )

  // ---------------- the maths ----------------
  const plan = useMemo(() => {
    const needUnits: Record<string, number> = {} // recipe id -> yield units needed
    const sized: Record<string, { size: number; pcs: number } | null> = {} // recipe id -> pieces at one set size
    const needStock: Record<string, number> = {} // stock item id -> amount in its own unit
    const addStock = (id: string, amt: number) => {
      const prep = prepByOutput.get(id)
      if (prep && prep.recipe_type === 'prep_batch') {
        needUnits[prep.id] = (needUnits[prep.id] ?? 0) + amt
      } else needStock[id] = (needStock[id] ?? 0) + amt
    }
    for (const it of items) {
      const qty = Number(it.expected_qty || 0) * factor
      const ps = parts.filter((p) => p.item_id === it.id)
      if (ps.length) {
        for (const p of ps) {
          if (p.recipe_id) {
            needUnits[p.recipe_id] = (needUnits[p.recipe_id] ?? 0) + qty * p.qty_per * unitsPer(p)
            // pieces of one set size (null = mixed / not sized, so trays go by area)
            const cur = sized[p.recipe_id]
            if (p.piece_size && !p.by_tray && cur !== null && (!cur || cur.size === p.piece_size))
              sized[p.recipe_id] = { size: p.piece_size, pcs: (cur?.pcs ?? 0) + qty * p.qty_per }
            else sized[p.recipe_id] = null
          }
          else if (p.inventory_item_id) addStock(p.inventory_item_id, qty * p.qty_per)
        }
      } else if (it.recipe_id && recipeById.has(it.recipe_id)) {
        needUnits[it.recipe_id] = (needUnits[it.recipe_id] ?? 0) + qty
        sized[it.recipe_id] = null
      }
    }
    // expand recipes into ingredients; prep batches found inside become batches too (a few levels deep)
    const batches: Record<string, number> = {}
    const trays: Record<string, NonNullable<ReturnType<typeof trayPlan>>> = {}
    const done = new Set<string>()
    // menu recipes first, then the prep batches they use (so a prep's total is complete before it's expanded)
    for (let pass = 0; pass < 4; pass++) {
      for (const [rid, units] of Object.entries({ ...needUnits })) {
        if (done.has(rid)) continue
        const r = recipeById.get(rid)
        if (!r) continue
        if (pass === 0 && r.recipe_type === 'prep_batch') continue
        done.add(rid)
        const b = Math.ceil((units / r.yield_quantity) * 100) / 100
        batches[rid] = b
        const tp = trayPlan(r, b, sized[rid])
        if (tp) trays[rid] = tp
        const whole = tp ? tp.eq : Math.ceil(b - 1e-9)
        for (const ing of r.recipe_ingredients) {
          if (ing.is_optional || ing.size_label) continue
          const item = stockById.get(ing.inventory_item_id)
          if (!item) continue
          // a made item used by the tray / batch (e.g. 1 half tray of basboosa) → batches of its recipe
          const maker = recipes.find((x) => x.output_inventory_item_id === item.id)
          const mb = maker ? madeBatches(ing.quantity * whole, ing.unit, maker) : null
          if (maker && mb != null) {
            needUnits[maker.id] = (needUnits[maker.id] ?? 0) + mb * maker.yield_quantity
            continue
          }
          const amt = amountInItemUnits(item, ing.quantity * whole, ing.unit)
          if (amt != null) addStock(item.id, amt)
        }
      }
    }
    const sizedPcs = Object.fromEntries(Object.entries(sized).map(([k, v]) => [k, v?.pcs ?? 0]))
    return { needUnits, needStock, batches, trays, sizedPcs }
  }, [items, parts, factor, recipes, recipeById, stockById, prepByOutput, unitsPer, trayPlan])

  const partCost = (p: Part) =>
    p.qty_per * (p.recipe_id ? (recipeCost[p.recipe_id] ?? 0) * unitsPer(p) : itemCost[p.inventory_item_id!] ?? 0)
  // cost of 1 of an event item from its parts
  const partsCost = useCallback(
    (itemId: string) =>
      parts
        .filter((p) => p.item_id === itemId)
        .reduce((s, p) => s + partCost(p), 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [parts, recipeCost, itemCost, unitsPer],
  )

  // keep the event's cost per item in step with what's in it
  async function syncCost(itemId: string) {
    const it = items.find((i) => i.id === itemId)
    if (!it || it.recipe_id) return
    const c = Math.round(partsCost(itemId) * 100) / 100
    if (Number(it.unit_cost ?? 0) !== c) {
      await supabase.from('booth_event_items').update({ unit_cost: c }).eq('id', itemId)
      onCostsChanged()
    }
  }
  useEffect(() => {
    if (!recipes.length) return
    for (const it of items) if (!it.recipe_id && parts.some((p) => p.item_id === it.id)) syncCost(it.id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parts, recipeCost, itemCost])

  // ---------------- actions ----------------
  async function addPart(itemId: string, v: string) {
    if (!v) return
    const [kind, id] = v.split(':')
    const { error } = await supabase
      .from('booth_event_item_parts')
      .insert({ item_id: itemId, recipe_id: kind === 'r' ? id : null, inventory_item_id: kind === 's' ? id : null, qty_per: 1 })
    if (error) return setMsg(error.message)
    setAdding((a) => ({ ...a, [itemId]: '' }))
    load()
  }
  async function updatePart(p: Part, qty: number) {
    if (!(qty > 0)) return
    setParts((ps) => ps.map((x) => (x.id === p.id ? { ...x, qty_per: qty } : x)))
    await supabase.from('booth_event_item_parts').update({ qty_per: qty }).eq('id', p.id)
  }
  // '' = recipe pieces, 'p:2' = 2×2 in pieces, 't:half' = by the half tray
  async function updatePieceSize(p: Part, v: string) {
    const piece_size = v.startsWith('p:') ? Number(v.slice(2)) : null
    const by_tray = v.startsWith('t:') ? v.slice(2) : null
    setParts((ps) => ps.map((x) => (x.id === p.id ? { ...x, piece_size, by_tray } : x)))
    await supabase.from('booth_event_item_parts').update({ piece_size, by_tray }).eq('id', p.id)
  }
  async function deletePart(p: Part) {
    await supabase.from('booth_event_item_parts').delete().eq('id', p.id)
    load()
  }
  // bake some recipes earlier than bake day (days before), e.g. long-keeping ones to free up the oven
  const [bakeEarly, setBakeEarly] = useState<Record<string, number>>(ev.bake_offsets ?? {})
  async function chooseBakeEarly(rid: string, days: number) {
    const next = { ...bakeEarly }
    if (days > 0) next[rid] = days
    else delete next[rid]
    setBakeEarly(next)
    await supabase.from('booth_events').update({ bake_offsets: next }).eq('id', ev.id)
  }
  async function chooseTray(rid: string, key: string) {
    const next = { ...trayChoice }
    if (key) next[rid] = key
    else delete next[rid]
    setTrayChoice(next)
    await supabase.from('booth_events').update({ tray_choices: next }).eq('id', ev.id)
  }
  async function saveExtra() {
    await supabase.from('booth_events').update({ extra_pct: Number(extra) || 0 }).eq('id', ev.id)
  }

  // Bake day: everything is baked the day before the event (or the day set), so it's fresh.
  const [bakeDate, setBakeDate] = useState<string>(ev.bake_date ?? (ev.start_date ? addDays(ev.start_date, -1) : ''))
  async function saveBakeDate(v: string) {
    setBakeDate(v)
    await supabase.from('booth_events').update({ bake_date: v || null }).eq('id', ev.id)
  }
  // when the day starts and how many full trays the oven takes at once – for times & durations
  const [dayStart, setDayStart] = useState<string>((ev.day_start ?? '08:00').slice(0, 5))
  const [ovenTrays, setOvenTrays] = useState<string>(String(ev.oven_full_trays ?? 2))
  async function saveTiming(patch: { day_start?: string; oven_full_trays?: number }) {
    await supabase.from('booth_events').update(patch).eq('id', ev.id)
  }

  async function suggestSchedule() {
    if (!ev.start_date) return setMsg('Set the event date first (Details).')
    if (tasks.length && !window.confirm('Replace the current schedule with a new suggested one?')) return
    const start = ev.start_date
    const end = ev.end_date && ev.end_date > start ? ev.end_date : start
    const bake = bakeDate && bakeDate <= start ? bakeDate : addDays(start, -1)
    const days: string[] = []
    for (let d = start; d <= end; d = addDays(d, 1)) days.push(d)
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Toronto' })
    const notBefore = (d: string) => (d < today ? today : d)
    const rows: Omit<Task, 'id' | 'done'>[] = []
    const trayWord = (rid: string, n: number) => {
      const tp = plan.trays[rid]
      return tp ? ` – ${n} ${tp.label.split(' (')[0].toLowerCase()}${n === 1 ? '' : 's'}` : ''
    }

    // 1) early prep: pastes, jams, syrups, fillings (prep batches that aren't the baked item itself)
    const early = Object.entries(plan.batches).filter(([rid, b]) => {
      const r = recipeById.get(rid)
      return r && b > 0 && r.recipe_type === 'prep_batch' && r.yield_unit !== 'piece'
    })
    let firstPrep = bake
    for (const [rid, b] of early) {
      const r = recipeById.get(rid)!
      const shelf = r.shelf_life_days ?? 3
      // as early as 3 days before baking, but it must still be good on the last day it's used
      // thin (1:1) syrup spoils faster and needs the fridge – make it the day before so it takes fridge space for less time
      const thin = /thin|1:1/i.test(r.name)
      const ahead = thin ? 1 : Math.max(1, Math.min(3, shelf - 1))
      const d = notBefore(addDays(bake, -ahead))
      if (d < firstPrep) firstPrep = d
      const whole = Math.ceil(b - 1e-9)
      // how to store it
      const store = /thick|2:1/i.test(r.name)
        ? 'cool, cover & label; a cool room is fine (fridge if there\'s space)'
        : /jam|filling|labneh/i.test(r.name)
          ? 'cool in shallow chafing pans within 2 h, then cover, label & FRIDGE'
          : /syrup/i.test(r.name) && !thin
            ? 'cool, bottle or jar, label & fridge'
            : 'cool in shallow chafing pans, then lidded & labelled containers in the FRIDGE'
      rows.push({ task_date: d, title: `Prep ${r.name} – ${store}`, recipe_id: rid, batches: whole, who: null, scale: whole })
    }
    if (early.length)
      rows.push({
        task_date: notBefore(addDays(firstPrep, -1)),
        title:
          'Make fridge space & get containers ready: move café stock you won\'t need to the back, drinks & cans into a cooler with ice; wash & dry lidded food-grade containers and chafing pans; painter\'s tape + marker for labels (name, date, trays)',
        recipe_id: null,
        batches: null,
        who: null,
      })

    // 2) shopping before any prep
    rows.push({ task_date: notBefore(addDays(firstPrep, -2)), title: 'Order / buy everything on the shopping list', recipe_id: null, batches: null, who: null })

    // 3) doughs & batters that can wait in the fridge, then the baking
    // a menu item that's only taken from a batch (e.g. Biscoff Cookie = 1 from the cookie batch) isn't baked again
    const isPack = (id: string) => /takeout|wrapping|cups|counter/i.test(stockById.get(id)?.stock_group ?? '')
    const onlyFromBatches = (r: Recipe) =>
      r.recipe_ingredients.length > 0 &&
      r.recipe_ingredients.every((ing) => recipes.some((x) => x.output_inventory_item_id === ing.inventory_item_id) || isPack(ing.inventory_item_id))
    const baked = Object.entries(plan.batches).filter(([rid, b]) => {
      const r = recipeById.get(rid)
      return r && b > 0 && !(r.recipe_type === 'prep_batch' && r.yield_unit !== 'piece') && !onlyFromBatches(r)
    })
    for (const [rid, b] of baked) {
      const r = recipeById.get(rid)!
      const tp = plan.trays[rid]
      const whole = tp ? tp.n : Math.ceil(b - 1e-9)
      const bt = (n: number) => (tp ? null : n)
      // batches of the recipe's own size, so the recipe tab can scale it (1 full tray = 4 quarter-tray batches)
      const sc = (n: number) => (tp ? (n * panByKey(tp.key)!.area) / panByKey(r.pan_size)!.area : n)
      const shelf = r.shelf_life_days ?? 2
      const ahead = Number(r.make_ahead_days) || 0
      // everything is baked before the event – nothing is baked once it starts.
      // Flag anything that won't still be good on the last day.
      const myBake = addDays(bake, -(bakeEarly[rid] ?? 0))
      const keepsAll = (Date.parse(end) - Date.parse(myBake)) / 86400000 < shelf
      const bakes: { d: string; n: number }[] = [{ d: myBake, n: whole }]
      for (const x of bakes) {
        const forTxt = keepsAll ? '' : ` ⚠ keeps ${shelf} day${shelf === 1 ? '' : 's'} – check it lasts to ${nice(end)}`
        // what can be done ahead depends on what makes it rise:
        // full = whole dough in the fridge (baking powder only); dry_fat = dry mix + fat, no liquid (yeast stays asleep);
        // dry = weigh the dry mix only (batters best mixed fresh)
        const kind = ahead > 0 ? r.make_ahead_type || 'full' : null
        const aheadTitle =
          kind === 'dry_fat'
            ? `Rub the fat into the dry mix for ${r.name}${trayWord(rid, x.n)} – NO liquid yet, one covered, labelled chafing pan per recipe at room temp (not the fridge, away from the oven)`
            : kind === 'dry'
              ? `Weigh the dry mix for ${r.name}${trayWord(rid, x.n)} – cover`
              : `Mix ${r.name} dough${trayWord(rid, x.n)} – wrap or press flat in covered pans, label & FRIDGE`
        const bakeTitle =
          kind === 'dry_fat' || kind === 'dry'
            ? `Add the liquid, mix & bake ${r.name}${trayWord(rid, x.n)} – cool on racks, then wrap`
            : kind === 'full'
              ? `Bake ${r.name}${trayWord(rid, x.n)} – cool on racks, then wrap`
              : `Make & bake ${r.name}${trayWord(rid, x.n)} – cool on racks, then wrap`
        if (kind)
          rows.push({ task_date: notBefore(addDays(x.d, -ahead)), title: aheadTitle + forTxt, recipe_id: rid, batches: bt(x.n), who: null, scale: sc(x.n), tray: tp?.key ?? null })
        rows.push({ task_date: notBefore(x.d), title: bakeTitle + forTxt, recipe_id: rid, batches: bt(x.n), who: null, scale: sc(x.n), tray: tp?.key ?? null })
      }
    }

    // 4) everything boxed & packed before the event starts (once cooled, on bake day / that night)
    const boxed = items.filter((i) => parts.some((p) => p.item_id === i.id))
    const packDay = notBefore(bake < start ? bake : addDays(start, -1))
    const forAll = days.length > 1 ? ` – all ${days.length} days` : ''
    for (const it of boxed) {
      const n = Math.ceil(Number(it.expected_qty || 0) * factor)
      const hasTray = parts.some((p) => p.item_id === it.id && p.recipe_id && panByKey(recipeById.get(p.recipe_id)?.pan_size))
      const verb = hasTray ? 'Cool, cut, box & label' : 'Pack & label'
      rows.push({ task_date: packDay, title: `${verb} ${n} × ${it.name}${forAll}`, recipe_id: null, batches: null, who: null })
    }
    rows.push({ task_date: packDay, title: 'Pack the car with the packing list – everything ready to leave first thing', recipe_id: null, batches: null, who: null })
    rows.push({ task_date: start, title: 'Load & transport to the event (morning)', recipe_id: null, batches: null, who: null })

    // ---- estimated time for each task, then start times one after another through each day
    const oven = Math.max(0.5, Number(ovenTrays) || 2)
    const bakeMin = (r: Recipe) => r.recipe_steps?.find((x) => /bake/i.test(x.step_title ?? '') && x.time_minutes)?.time_minutes ?? 30
    const stepsMin = (r: Recipe) => (r.recipe_steps ?? []).reduce((m, x) => m + (Number(x.time_minutes) || 0), 0) || 30
    const fullEq = (r: Recipe, scale: number) => {
      const p = panByKey(r.pan_size)
      return p ? (scale * p.area) / 468 : 0
    }
    const estimate = (row: Omit<Task, 'id' | 'done'>) => {
      const t = row.title
      if (/^Order \/ buy/.test(t)) return 120
      if (/^Pack the car/.test(t)) return 60
      if (/^Load & transport/.test(t)) return 90
      const box = t.match(/^(Cool, cut, box & label|Pack & label) (\d+)/)
      if (box) return Math.round(Number(box[2]) * (box[1].startsWith('Cool') ? 1 : 0.3)) + 15
      const r = row.recipe_id ? recipeById.get(row.recipe_id) : null
      if (!r) return 30
      const sc = Number(row.scale ?? row.batches ?? 1)
      const fe = fullEq(r, sc)
      if (/^Prep /.test(t)) return Math.round(stepsMin(r) * Math.max(1, Math.ceil(sc / 4)) + 15)
      if (/^(Rub|Weigh|Mix) /.test(t)) return Math.round(15 + 6 * Math.max(1, fe || sc / 4))
      // bake tasks: mixing/assembling + oven loads (oven is the slow part)
      const loads = fe > 0 ? Math.ceil(fe / oven - 1e-9) : Math.ceil(sc / Math.max(1, oven * 2) - 1e-9)
      const mixing = /^Bake /.test(t) ? 10 + 3 * Math.max(1, fe) : 15 + 6 * Math.max(1, fe || sc / 4)
      // rising / resting before the oven (e.g. yeast qizha 50 min) – trays rise while earlier loads bake, so count it once
      const rise = (r.recipe_steps ?? []).filter((x) => /rise|rest|proof/i.test(x.step_title ?? '')).reduce((m, x) => m + (Number(x.time_minutes) || 0), 0)
      return Math.round(mixing + rise + loads * (bakeMin(r) + 5))
    }
    const toMin = (hhmm: string) => {
      const [h, m] = hhmm.split(':').map(Number)
      return (h || 0) * 60 + (m || 0)
    }
    const fmt = (min: number) => `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`
    const clock: Record<string, number> = {}
    for (const row of rows) {
      row.est_minutes = estimate(row)
      const d = row.task_date ?? ''
      const startAt = /^Load & transport/.test(row.title) ? toMin('07:00') : clock[d] ?? toMin(dayStart || '08:00')
      row.start_time = fmt(startAt)
      clock[d] = startAt + row.est_minutes
    }

    if (tasks.length) await supabase.from('booth_event_tasks').delete().eq('event_id', ev.id)
    const { error } = await supabase.from('booth_event_tasks').insert(rows.map((r) => ({ ...r, event_id: ev.id })))
    if (error) return setMsg(error.message)
    load()
  }
  async function addTask() {
    if (!newTask.title.trim()) return
    const { error } = await supabase.from('booth_event_tasks').insert({ event_id: ev.id, task_date: newTask.task_date || null, title: newTask.title.trim() })
    if (error) return setMsg(error.message)
    setNewTask({ task_date: newTask.task_date, title: '' })
    load()
  }
  async function updateTask(t: Task, patch: Partial<Task>) {
    setTasks((ts) => ts.map((x) => (x.id === t.id ? { ...x, ...patch } : x)))
    await supabase.from('booth_event_tasks').update(patch).eq('id', t.id)
  }
  async function deleteTask(t: Task) {
    await supabase.from('booth_event_tasks').delete().eq('id', t.id)
    load()
  }
  async function clearSchedule() {
    if (!window.confirm('Remove every task in this schedule?')) return
    await supabase.from('booth_event_tasks').delete().eq('event_id', ev.id)
    load()
  }

  // ---------------- view ----------------
  const pickable = recipes.filter((r) => r.recipe_type !== 'prep_batch' || r.yield_unit === 'piece')
  const packaging = stock.filter((s) => /takeout|wrapping|cups|counter/i.test(s.stock_group ?? ''))
  const otherStock = stock.filter((s) => !packaging.includes(s))
  const allOptions = [
    ...pickable.map((r) => ({ value: `r:${r.id}`, name: r.name, group: 'Recipe' })),
    ...packaging.map((x) => ({ value: `s:${x.id}`, name: x.name, group: 'Packaging' })),
    ...otherStock.map((x) => ({ value: `s:${x.id}`, name: x.name, group: 'Stock' })),
  ]
  const searchOptions = (q: string) => searchList(allOptions, q, (o) => `${o.name} ${o.group}`)
  const label = (p: Part) => (p.recipe_id ? recipeById.get(p.recipe_id)?.name : stockById.get(p.inventory_item_id!)?.name) ?? '—'
  const unitOf = (p: Part) => (p.recipe_id ? recipeById.get(p.recipe_id)?.yield_unit : stockById.get(p.inventory_item_id!)?.unit) ?? ''
  const panOf = (p: Part) => (p.recipe_id ? panByKey(recipeById.get(p.recipe_id)?.pan_size) : null)

  const batchRows = Object.entries(plan.batches)
    .map(([rid, b]) => ({ r: recipeById.get(rid)!, b, units: plan.needUnits[rid] ?? 0 }))
    .filter((x) => x.r)
    .sort((a, b) => Number(a.r.recipe_type === 'prep_batch') - Number(b.r.recipe_type === 'prep_batch') || a.r.name.localeCompare(b.r.name))
  const shopping = Object.entries(plan.needStock)
    .map(([id, need]) => {
      const s = stockById.get(id)!
      const have = Math.max(0, Number(s?.current_quantity ?? 0))
      return { s, need, have, buy: Math.max(0, need - have) }
    })
    .filter((x) => x.s && x.need > 0)
  const bySupplier = shopping.reduce<Record<string, typeof shopping>>((acc, x) => {
    const k = x.s.suppliers?.name ?? 'No source set'
    ;(acc[k] ??= []).push(x)
    return acc
  }, {})
  const tasksByDate = tasks.reduce<Record<string, Task[]>>((acc, t) => {
    ;(acc[t.task_date ?? ''] ??= []).push(t)
    return acc
  }, {})
  for (const k of Object.keys(tasksByDate)) tasksByDate[k].sort((a, b) => (a.start_time ?? '99').localeCompare(b.start_time ?? '99'))
  const doneCount = tasks.filter((t) => t.done).length

  return (
    <div className="space-y-4">
      {msg && <p className="rounded-xl bg-white p-3 text-sm font-semibold text-[#620b0b] shadow-sm">{msg}</p>}

      {/* 1. what's in each item */}
      <section className={card}>
        <h2 className="text-lg font-semibold">1. What’s in each item</h2>
        <p className="mb-3 text-sm text-[#6b5a52]">
          Build each box from your recipes (by the piece, a set size like 2×2, or by the tray) and packaging. Its cost updates the event numbers.
        </p>
        {items.length === 0 && <p className="text-sm">Add what you’re selling on the Plan tab first.</p>}
        <div className="space-y-4">
          {items.map((it) => {
            const ps = parts.filter((p) => p.item_id === it.id)
            return (
              <div key={it.id} className="rounded-2xl border border-[#eee6df] p-4">
                <div className="mb-2 flex flex-wrap items-baseline gap-2">
                  <b className="text-base">{it.name}</b>
                  <span className="text-sm text-[#6b5a52]">
                    {it.expected_qty} expected · sells {money(Number(it.price))}
                  </span>
                  {ps.length > 0 && (
                    <span className="ml-auto text-sm">
                      Cost <b>{money(partsCost(it.id))}</b> · left{' '}
                      <b className="text-emerald-700">{money(Number(it.price) * 0.974 - partsCost(it.id))}</b> each
                    </span>
                  )}
                </div>
                {ps.length === 0 && it.recipe_id && (
                  <p className="mb-2 text-xs text-[#6b5a52]">Sold as is – counted as {it.expected_qty} of this recipe’s own pieces. To sell it cut to a set size (like 2×2 in), add the recipe below and pick the size.</p>
                )}
                {ps.map((p) => (
                  <div key={p.id} className="mb-2 rounded-xl border border-[#eadfd3] p-2 text-sm">
                    <div className="flex items-start gap-2">
                      <span className="flex-1 font-medium">
                        {label(p)}
                        {p.recipe_id ? '' : <span className="font-normal text-[#6b5a52]"> (stock)</span>}
                      </span>
                      <span className="text-[#6b5a52]">{money(partCost(p))}</span>
                      <button onClick={() => deletePart(p)} className="px-1 text-[#6b5a52]" aria-label="Remove">
                        ✕
                      </button>
                    </div>
                    <div className="mt-1 flex items-center gap-2">
                      <input className={`${input} w-20 text-right`} inputMode="decimal" defaultValue={p.qty_per} onBlur={(e) => updatePart(p, Number(e.target.value))} />
                      {panOf(p) ? (
                        <select
                          className={`${input} min-w-0 flex-1 text-sm`}
                          value={p.by_tray ? `t:${p.by_tray}` : p.piece_size ? `p:${p.piece_size}` : ''}
                          onChange={(e) => updatePieceSize(p, e.target.value)}
                          title="Count it by pieces of a set size, or by the tray"
                        >
                          <optgroup label="By the tray">
                            <option value="t:quarter">quarter tray</option>
                            <option value="t:half">half tray</option>
                            <option value="t:full">full tray</option>
                          </optgroup>
                          <optgroup label="By the piece">
                            {PIECE_SIZES.map((ps) => (
                              <option key={ps.key} value={ps.key ? `p:${ps.key}` : ''}>
                                {ps.key ? `${ps.label} pcs` : `${unitOf(p)} (recipe size)`}
                              </option>
                            ))}
                          </optgroup>
                        </select>
                      ) : (
                        <span className="text-[#6b5a52]">{unitOf(p)}</span>
                      )}
                    </div>
                  </div>
                ))}
                <div className="relative mt-2">
                  <input
                    className={`${input} w-full text-sm`}
                    placeholder="🔍 Search a recipe or packaging to add…"
                    value={adding[it.id] ?? ''}
                    onChange={(e) => setAdding((a) => ({ ...a, [it.id]: e.target.value }))}
                  />
                  {(adding[it.id] ?? '').trim().length > 0 && (
                    <div className="mt-1 max-h-72 overflow-y-auto rounded-xl border border-[#d9cbbd] bg-white">
                      {searchOptions(adding[it.id]).map((o) => (
                        <button
                          key={o.value}
                          onClick={() => addPart(it.id, o.value)}
                          className="flex w-full items-center justify-between gap-2 border-b border-[#f1e8de] px-3 py-2 text-left text-sm last:border-0 hover:bg-[#f7f1e8]"
                        >
                          <span>{o.name}</span>
                          <span className="shrink-0 text-xs text-[#6b5a52]">{o.group}</span>
                        </button>
                      ))}
                      {searchOptions(adding[it.id]).length === 0 && <p className="px-3 py-2 text-sm text-[#6b5a52]">Nothing found</p>}
                    </div>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </section>

      {/* 2. batches */}
      <section className={card}>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h2 className="flex-1 text-lg font-semibold">2. How much to make</h2>
          <label className="flex items-center gap-2 text-sm">
            Make extra
            <input className={`${input} w-16 text-right`} inputMode="numeric" value={extra} onChange={(e) => setExtra(e.target.value)} onBlur={saveExtra} />% for samples &amp; breakage
          </label>
        </div>
        {batchRows.length === 0 ? (
          <p className="text-sm text-[#6b5a52]">Add recipes to your items above to see the batches.</p>
        ) : (
          <div className="space-y-2">
            {batchRows.map(({ r, b, units }) => {
              const tp = plan.trays[r.id]
              const base = panByKey(r.pan_size)
              return (
                <div key={r.id} className="rounded-xl border border-[#eadfd3] p-3 text-sm">
                  <div className="flex items-start gap-2">
                    <b className="flex-1">
                      {r.name}
                      {r.recipe_type === 'prep_batch' && <span className="ml-2 rounded bg-[#f7f1e8] px-1.5 text-xs font-normal">prep</span>}
                    </b>
                    <span className="text-xs text-[#6b5a52]">keeps {r.shelf_life_days ? `${r.shelf_life_days} day${r.shelf_life_days === 1 ? '' : 's'}` : '—'}</span>
                  </div>
                  {tp && base ? (
                    <>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <span className="text-lg font-bold text-[#620b0b]">
                          Make {tp.n} {tp.label.split(' (')[0].toLowerCase()}
                          {tp.n === 1 ? '' : 's'}
                        </span>
                        <select className={`${input} py-1 text-sm`} value={trayChoice[r.id] ?? ''} onChange={(e) => chooseTray(r.id, e.target.value)}>
                          <option value="">Best tray size</option>
                          <option value="quarter">Quarter trays</option>
                          <option value="half">Half trays</option>
                          <option value="full">Full trays</option>
                        </select>
                        {(() => {
                          // only offer earlier days that still keep to the last event day
                          const span = ev.start_date ? Math.round((Date.parse(ev.end_date && ev.end_date > ev.start_date ? ev.end_date : ev.start_date) - Date.parse(bakeDate || ev.start_date)) / 86400000) : 0
                          const max = Math.max(0, Math.min(3, (r.shelf_life_days ?? 0) - 1 - span))
                          if (max < 1 && !bakeEarly[r.id]) return null
                          return (
                            <select className={`${input} py-1 text-sm`} value={bakeEarly[r.id] ?? 0} onChange={(e) => chooseBakeEarly(r.id, Number(e.target.value))}>
                              <option value={0}>Bake on bake day</option>
                              {[1, 2, 3].filter((n) => n <= Math.max(max, bakeEarly[r.id] ?? 0)).map((n) => (
                                <option key={n} value={n}>
                                  Bake {n} day{n === 1 ? '' : 's'} earlier
                                </option>
                              ))}
                            </select>
                          )
                        })()}
                      </div>
                      <p className="mt-1 text-xs text-[#6b5a52]">
                        {tp.perTray > 0 ? `${Math.ceil(plan.sizedPcs[r.id] ?? 0)} pieces at ${tp.size}×${tp.size} in · each ${tp.label.split(' (')[0].toLowerCase()} cuts ${tp.perTray} · ` : ''}
                        Needed: {niceNumber(Math.round(b * 100) / 100)} × the {base.label.split(' (')[0].toLowerCase()} recipe
                        {tp.key !== r.pan_size ? ` · each ${tp.label.split(' (')[0].toLowerCase()} = ${niceNumber(panByKey(tp.key)!.area / base.area)}× the recipe` : ''}
                        {tp.eq - b > 0.05 ? ` · ${niceNumber(Math.round((tp.eq - b) * 100) / 100)} recipe extra from rounding up` : ''}
                      </p>
                    </>
                  ) : (
                    <>
                      <div className="mt-2 text-lg font-bold text-[#620b0b]">
                        Make {Math.ceil(b - 1e-9)} batch{Math.ceil(b - 1e-9) === 1 ? '' : 'es'}
                      </div>
                      <p className="mt-1 text-xs text-[#6b5a52]">
                        Needed: {round1(units)} {r.yield_unit} · 1 batch makes {niceNumber(r.yield_quantity)} {r.yield_unit}
                      </p>
                    </>
                  )}
                </div>
              )
            })}
          </div>
        )}
        <p className="mt-2 text-xs text-[#6b5a52]">Amounts for each tray: Kitchen → pick the recipe → Tray size. The shopping list below uses these trays.</p>
      </section>

      {/* 3. shopping */}
      <section className={card}>
        <h2 className="text-lg font-semibold">3. What you need (ingredients &amp; packaging)</h2>
        <p className="mb-3 text-sm text-[#6b5a52]">Total for all the batches above, against what the app thinks is in stock. Do a stock count first for the best numbers.</p>
        {shopping.length === 0 ? (
          <p className="text-sm text-[#6b5a52]">Nothing yet.</p>
        ) : (
          Object.entries(bySupplier)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([sup, list]) => (
              <div key={sup} className="mb-4">
                <h3 className="mb-1 text-xs font-bold uppercase tracking-[0.15em] text-[#6b5a52]">{sup}</h3>
                <table className="w-full text-sm">
                  <tbody>
                    {list
                      .sort((a, b) => a.s.name.localeCompare(b.s.name))
                      .map(({ s, need, have, buy }) => (
                        <tr key={s.id} className="border-t border-[#f1e9df]">
                          <td className="py-1.5">{s.name}</td>
                          <td className="py-1.5 text-right">
                            need {round1(need)} {s.unit}
                          </td>
                          <td className="py-1.5 text-right text-[#6b5a52]">
                            have {round1(have)}
                          </td>
                          <td className={`py-1.5 text-right font-bold ${buy > 0 ? 'text-[#620b0b]' : 'text-emerald-700'}`}>
                            {buy > 0 ? `buy ${Math.ceil(buy * 10) / 10} ${s.unit}` : 'enough ✓'}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            ))
        )}
      </section>

      {/* 4. schedule */}
      <section className={card}>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h2 className="flex-1 text-lg font-semibold">
            4. Schedule {tasks.length > 0 && <span className="text-sm font-normal text-[#6b5a52]">({doneCount}/{tasks.length} done)</span>}
          </h2>
          <label className="flex items-center gap-2 text-sm">
            Day starts
            <input type="time" className={`${input} py-1 text-sm`} value={dayStart} onChange={(e) => setDayStart(e.target.value)} onBlur={() => saveTiming({ day_start: dayStart })} />
          </label>
          <label className="flex items-center gap-2 text-sm">
            Oven takes
            <input className={`${input} w-14 py-1 text-right text-sm`} inputMode="decimal" value={ovenTrays} onChange={(e) => setOvenTrays(e.target.value)} onBlur={() => saveTiming({ oven_full_trays: Number(ovenTrays) || 2 })} />
            full trays at once
          </label>
          <label className="flex items-center gap-2 text-sm">
            Bake day
            <input type="date" className={`${input} py-1 text-sm`} value={bakeDate} onChange={(e) => saveBakeDate(e.target.value)} />
          </label>
          <button onClick={suggestSchedule} className={btn2}>
            ✨ Suggest a schedule
          </button>
          {tasks.length > 0 && (
            <button onClick={clearSchedule} className="px-2 text-xs text-[#6b5a52] underline">
              clear
            </button>
          )}
        </div>
        <p className="mb-3 text-xs text-[#6b5a52]">
          The suggestion uses each recipe’s shelf life: things that keep are made ahead, short-life items are made the day
          before each event day. Change any date or add your own tasks.
        </p>
        {Object.entries(tasksByDate)
          .sort(([a], [b]) => (a || '9999').localeCompare(b || '9999'))
          .map(([d, ts]) => (
            <div key={d || 'none'} className="mb-3">
              <h3 className="mb-1 font-semibold">
                {nice(d || null)}
                {(() => {
                  const mins = ts.reduce((m, t) => m + (Number(t.est_minutes) || 0), 0)
                  if (!mins) return null
                  const last = ts.reduce((mx, t) => {
                    if (!t.start_time) return mx
                    const [h, m] = t.start_time.split(':').map(Number)
                    return Math.max(mx, h * 60 + m + (Number(t.est_minutes) || 0))
                  }, 0)
                  return (
                    <span className={`ml-2 text-xs font-normal ${mins > 12 * 60 ? 'text-[#620b0b]' : 'text-[#6b5a52]'}`}>
                      ≈ {hrs(mins)} of work{last ? ` · done about ${clock12(last)}` : ''}
                      {mins > 12 * 60 ? ' – too much for one person, split it or add help' : ''}
                    </span>
                  )
                })()}
              </h3>
              <ul className="space-y-1">
                {ts.map((t) => (
                  <li key={t.id} className="flex flex-wrap items-center gap-2 rounded-xl px-2 py-1 hover:bg-[#f7f1e8]">
                    <input type="checkbox" className="h-5 w-5" checked={t.done} onChange={() => updateTask(t, { done: !t.done })} />
                    <input
                      type="time"
                      className={`${input} w-28 py-1 text-sm`}
                      value={(t.start_time ?? '').slice(0, 5)}
                      onChange={(e) => updateTask(t, { start_time: e.target.value || null })}
                      title="Start time"
                    />
                    <span className={`flex-1 ${t.done ? 'text-[#6b5a52] line-through' : ''}`}>
                      {t.title}
                      {t.batches ? <b> – {t.batches} batch{t.batches === 1 ? '' : 'es'}</b> : null}
                    </span>
 <span className="flex items-center gap-1 text-xs text-[#6b5a52]">
                      ~
                      <input
                        className={`${input} w-16 py-1 text-right text-sm`}
                        inputMode="numeric"
                        defaultValue={t.est_minutes ?? ''}
                        onBlur={(e) => updateTask(t, { est_minutes: Number(e.target.value) || null })}
                        title="Minutes it takes"
                      />
                      min{t.est_minutes && t.est_minutes >= 90 ? ` (${hrs(t.est_minutes)})` : ''}
                    </span>
                    <input className={`${input} w-28 py-1 text-sm`} placeholder="who" defaultValue={t.who ?? ''} onBlur={(e) => updateTask(t, { who: e.target.value || null })} />
                    <input type="date" className={`${input} py-1 text-sm`} value={t.task_date ?? ''} onChange={(e) => updateTask(t, { task_date: e.target.value || null })} />
                    <button onClick={() => deleteTask(t)} className="px-1 text-xs text-[#6b5a52]">
                      ✕
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        <div className="mt-3 flex flex-wrap gap-2">
          <input type="date" className={input} value={newTask.task_date} onChange={(e) => setNewTask({ ...newTask, task_date: e.target.value })} />
          <input
            className={`${input} min-w-[200px] flex-1`}
            placeholder="Add a task, e.g. Print labels"
            value={newTask.title}
            onChange={(e) => setNewTask({ ...newTask, title: e.target.value })}
            onKeyDown={(e) => e.key === 'Enter' && addTask()}
          />
          <button onClick={addTask} className={btn}>
            Add
          </button>
        </div>
      </section>
    </div>
  )
}
