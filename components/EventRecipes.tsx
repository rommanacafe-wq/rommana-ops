'use client'

// Recipes to follow for an event: the schedule, day by day, with each recipe already scaled to what
// that task makes (e.g. 9 full trays = 36 × the quarter-tray recipe). Tick off ingredients and tasks.
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { niceNumber, panByKey, piecesPerPan, cutPlan } from '@/lib/pans'
import { type BoothEvent } from '@/lib/events'

type Task = {
  id: string
  task_date: string | null
  title: string
  recipe_id: string | null
  batches: number | null
  scale: number | null
  tray: string | null
  done: boolean
  start_time: string | null
  est_minutes: number | null
}
type Ing = {
  id: string
  quantity: number
  unit: string
  display_amount: string | null
  is_optional: boolean
  size_label: string | null
  inventory_items: { name: string } | null
}
type Step = { id: string; step_number: number; step_title: string | null; instruction: string; time_minutes: number | null; quality_note: string | null }
type Recipe = {
  id: string
  name: string
  yield_quantity: number
  yield_unit: string
  pan_size: string | null
  internal_notes: string | null
  recipe_ingredients: Ing[]
  recipe_steps: Step[]
}

const card = 'rounded-3xl bg-white p-4 shadow-sm md:p-5'

function amountText(q: number, unit: string) {
  const u = unit.toLowerCase()
  if (u === 'g' && q >= 1000) return `${Math.round(q / 100) / 10} kg`
  if (u === 'ml' && q >= 1000) return `${Math.round(q / 100) / 10} L`
  if ((u === 'g' || u === 'ml') && q >= 20) return `${Math.round(q)} ${unit}`
  return `${niceNumber(q)} ${unit}`
}
const timeLabel = (t: string | null) => {
  if (!t) return ''
  const [h, m] = t.split(':').map(Number)
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}
const dur = (min: number | null) => (!min ? '' : min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`)
const dayLabel = (iso: string | null) =>
  iso ? new Date(`${iso}T12:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' }) : 'No date'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default function EventRecipes({ supabase, ev }: { supabase: SupabaseClient<any>; ev: BoothEvent }) {
  const [tasks, setTasks] = useState<Task[]>([])
  const [recipes, setRecipes] = useState<Record<string, Recipe>>({})
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const [ticks, setTicks] = useState<Record<string, boolean>>({})
  const [loading, setLoading] = useState(true)
  const tickKey = `event-ticks-${ev.id}`

  const load = useCallback(async () => {
    const { data: t } = await supabase
      .from('booth_event_tasks')
      .select('id, task_date, title, recipe_id, batches, scale, tray, done, start_time, est_minutes')
      .eq('event_id', ev.id)
      .order('task_date', { nullsFirst: false })
      .order('start_time', { nullsFirst: false })
      .order('created_at')
    const list = ((t as Task[]) ?? []).map((x) => ({ ...x, scale: x.scale == null ? null : Number(x.scale), batches: x.batches == null ? null : Number(x.batches) }))
    setTasks(list)
    const ids = Array.from(new Set(list.map((x) => x.recipe_id).filter(Boolean))) as string[]
    if (ids.length) {
      const { data: r } = await supabase
        .from('recipes')
        .select(
          `id, name, yield_quantity, yield_unit, pan_size, internal_notes,
           recipe_ingredients ( id, quantity, unit, display_amount, is_optional, size_label, inventory_items ( name ) ),
           recipe_steps ( id, step_number, step_title, instruction, time_minutes, quality_note )`,
        )
        .in('id', ids)
      const map: Record<string, Recipe> = {}
      for (const x of (r as unknown as Recipe[]) ?? []) {
        map[x.id] = {
          ...x,
          yield_quantity: Number(x.yield_quantity) || 1,
          recipe_ingredients: (x.recipe_ingredients ?? []).map((i) => ({
            ...i,
            quantity: Number(i.quantity),
            inventory_items: Array.isArray(i.inventory_items) ? i.inventory_items[0] ?? null : i.inventory_items,
          })),
          recipe_steps: [...(x.recipe_steps ?? [])].sort((a, b) => a.step_number - b.step_number),
        }
      }
      setRecipes(map)
    }
    setLoading(false)
  }, [supabase, ev.id])

  useEffect(() => {
    load()
    try {
      const saved = window.localStorage.getItem(tickKey)
      if (saved) setTicks(JSON.parse(saved))
    } catch {
      /* ticks are a convenience only */
    }
  }, [load, tickKey])

  function tick(k: string) {
    setTicks((t) => {
      const next = { ...t, [k]: !t[k] }
      try {
        window.localStorage.setItem(tickKey, JSON.stringify(next))
      } catch {
        /* ignore */
      }
      return next
    })
  }
  async function toggleDone(t: Task) {
    setTasks((ts) => ts.map((x) => (x.id === t.id ? { ...x, done: !x.done } : x)))
    await supabase.from('booth_event_tasks').update({ done: !t.done }).eq('id', t.id)
  }

  const byDay = useMemo(() => {
    const m = new Map<string, Task[]>()
    for (const t of tasks) {
      const k = t.task_date ?? ''
      if (!m.has(k)) m.set(k, [])
      m.get(k)!.push(t)
    }
    return Array.from(m.entries())
  }, [tasks])

  if (loading) return <section className={card}>Loading…</section>
  if (!tasks.length)
    return (
      <section className={card}>
        <h2 className="text-lg font-semibold">Recipes to follow</h2>
        <p className="mt-1 text-sm text-[#6b5a52]">No schedule yet. Go to 🧁 Prep &amp; schedule and tap ✨ Suggest a schedule – the recipes show up here, already scaled.</p>
      </section>
    )

  const doneCount = tasks.filter((t) => t.done).length

  return (
    <div className="space-y-4">
      <section className={card}>
        <h2 className="text-lg font-semibold">
          Recipes to follow <span className="text-sm font-normal text-[#6b5a52]">({doneCount}/{tasks.length} done)</span>
        </h2>
        <p className="text-sm text-[#6b5a52]">Each task with its recipe already scaled. Tap a task to open it, tick ingredients as you add them, and tick the task when it’s done.</p>
      </section>

      {byDay.map(([day, list]) => (
        <section key={day} className={card}>
          <h3 className="mb-2 text-xs font-bold uppercase tracking-[0.15em] text-[#6b5a52]">{dayLabel(day || null)}</h3>
          <div className="space-y-2">
            {list.map((t) => {
              const r = t.recipe_id ? recipes[t.recipe_id] : null
              const scale = t.scale ?? t.batches ?? 1
              const isOpen = open[t.id]
              const base = r ? panByKey(r.pan_size) : null
              const tray = panByKey(t.tray)
              const trays = tray && base ? Math.round((scale * base.area) / tray.area) : null
              const mixOnly = /^(Mix |Rub |Weigh )/.test(t.title)
              return (
                <div key={t.id} className={`rounded-2xl border p-3 ${t.done ? 'border-emerald-200 bg-emerald-50/50' : 'border-[#eadfd3]'}`}>
                  <div className="flex items-start gap-3">
                    <input type="checkbox" checked={t.done} onChange={() => toggleDone(t)} className="mt-1 h-5 w-5 accent-[#620b0b]" aria-label="Done" />
                    <button className="flex-1 text-left" onClick={() => r && setOpen((o) => ({ ...o, [t.id]: !o[t.id] }))}>
                      {(t.start_time || t.est_minutes) && (
                        <span className="block text-xs font-semibold text-[#620b0b]">
                          {timeLabel(t.start_time)}
                          {t.est_minutes ? ` · about ${dur(t.est_minutes)}` : ''}
                        </span>
                      )}
                      <span className={`font-semibold ${t.done ? 'text-[#6b5a52] line-through' : ''}`}>{t.title}</span>
                      {r && (
                        <span className="block text-xs text-[#6b5a52]">
                          {isOpen ? '▾' : '▸'} {niceNumber(Math.round(scale * 100) / 100)} × the {base ? base.label.split(' (')[0].toLowerCase() + ' ' : ''}recipe
                          {trays && tray ? ` · ${trays} ${tray.label.split(' (')[0].toLowerCase()}${trays === 1 ? '' : 's'}` : ''}
                        </span>
                      )}
                    </button>
                  </div>

                  {r && isOpen && (
                    <div className="mt-3 border-t border-[#f1e9df] pt-3">
                      {tray && base && tray.key !== base.key && (
                        <p className="mb-2 rounded-xl bg-[#f7f1e8] p-2 text-sm">
                          Each {tray.label.toLowerCase()} = {niceNumber(tray.area / base.area)} × the recipe.
                          {piecesPerPan(tray, 2) > 0 && ` Cut at 2×2 in: ${cutPlan(tray, 2)} = ${piecesPerPan(tray, 2)} pieces a tray.`}
                        </p>
                      )}
                      {r.internal_notes && <p className="mb-2 rounded-xl bg-amber-50 p-2 text-sm text-amber-900">{r.internal_notes}</p>}
                      <h4 className="text-xs font-bold uppercase tracking-[0.15em] text-[#6b5a52]">Ingredients{trays && trays > 1 ? ` – all ${trays} trays` : ''}</h4>
                      <ul className="mt-1 divide-y divide-[#f1e9df]">
                        {r.recipe_ingredients
                          .filter((i) => !i.size_label)
                          .map((i) => {
                            const k = `${t.id}:${i.id}`
                            return (
                              <li key={i.id}>
                                <label className="flex cursor-pointer items-center gap-3 py-2">
                                  <input type="checkbox" checked={!!ticks[k]} onChange={() => tick(k)} className="h-5 w-5 accent-[#620b0b]" />
                                  <span className={`flex-1 ${ticks[k] ? 'text-[#6b5a52] line-through' : ''}`}>
                                    {i.inventory_items?.name ?? 'Item'}
                                    {i.is_optional && <span className="text-xs text-[#6b5a52]"> (optional)</span>}
                                    {i.display_amount && <span className="block text-xs text-[#6b5a52]">1 recipe: {i.display_amount}</span>}
                                    {trays && trays > 1 && <span className="block text-xs text-[#6b5a52]">per tray: {amountText((i.quantity * scale) / trays, i.unit)}</span>}
                                  </span>
                                  <b className="text-right text-[#620b0b]">{amountText(i.quantity * scale, i.unit)}</b>
                                </label>
                              </li>
                            )
                          })}
                      </ul>
                      {!mixOnly || r.recipe_steps.length ? (
                        <>
                          <h4 className="mt-3 text-xs font-bold uppercase tracking-[0.15em] text-[#6b5a52]">Method</h4>
                          {scale !== 1 && <p className="text-xs text-[#6b5a52]">Amounts written in the steps are for 1 recipe – use the amounts above.</p>}
                          <ol className="mt-1 space-y-2">
                            {r.recipe_steps.map((s) => (
                              <li key={s.id} className="flex gap-2 text-sm">
                                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#620b0b] text-xs font-bold text-white">{s.step_number}</span>
                                <div>
                                  {s.step_title && <b>{s.step_title}. </b>}
                                  {s.instruction}
                                  {(s.time_minutes || s.quality_note) && (
                                    <span className="block text-xs text-[#6b5a52]">
                                      {s.time_minutes ? `${s.time_minutes} min. ` : ''}
                                      {s.quality_note}
                                    </span>
                                  )}
                                </div>
                              </li>
                            ))}
                          </ol>
                        </>
                      ) : null}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </section>
      ))}
    </div>
  )
}
