// Shared bits for Events & booths.

export const CARD_FEE = 0.026

export type BoothEvent = {
  id: string
  name: string
  kind: string
  status: string
  start_date: string | null
  end_date: string | null
  hours: string | null
  location: string | null
  organizer: string | null
  expected_visitors: number | null
  notes: string | null
  actual_revenue: number | null
  outcome_notes: string | null
  extra_pct?: number
  tray_choices?: Record<string, string> | null
  price_style?: string | null
  bake_date?: string | null
  day_start?: string | null
  oven_full_trays?: number | null
  bake_offsets?: Record<string, number> | null
}
export type EventCost = { id: string; event_id: string; category: string; label: string; amount: number; paid: boolean }
export type EventItem = {
  id: string
  event_id: string
  recipe_id: string | null
  size_label: string | null
  name: string
  price: number
  unit_cost: number | null
  expected_qty: number
  sold_qty: number | null
  cost_share?: number | null
}
export type EventSupply = { id: string; event_id: string; item: string; qty: string | null; packed: boolean }

export const KINDS = [
  { key: 'booth', label: 'Booth' },
  { key: 'festival', label: 'Festival' },
  { key: 'market', label: 'Market' },
  { key: 'pop_up', label: 'Pop-up' },
  { key: 'catering_event', label: 'Catering event' },
  { key: 'other', label: 'Other' },
]
export const EVENT_STATUSES = [
  { key: 'idea', label: 'Idea', style: 'bg-slate-100 text-slate-700' },
  { key: 'applied', label: 'Applied', style: 'bg-amber-100 text-amber-800' },
  { key: 'confirmed', label: 'Confirmed', style: 'bg-emerald-100 text-emerald-800' },
  { key: 'done', label: 'Done', style: 'bg-sky-100 text-sky-800' },
  { key: 'cancelled', label: 'Cancelled', style: 'bg-rose-100 text-rose-800' },
]
export const COST_CATEGORIES = [
  { key: 'booth_fee', label: 'Booth / vendor fee' },
  { key: 'staff', label: 'Staff' },
  { key: 'travel', label: 'Travel & parking' },
  { key: 'rentals', label: 'Rentals (tent, generator…)' },
  { key: 'supplies', label: 'Extra supplies' },
  { key: 'marketing', label: 'Signs & marketing' },
  { key: 'other', label: 'Other' },
]
export const kindLabel = (k: string) => KINDS.find((x) => x.key === k)?.label ?? k
export const statusOfEvent = (k: string) => EVENT_STATUSES.find((x) => x.key === k) ?? EVENT_STATUSES[0]

export const BOOTH_CHECKLIST = [
  'Tent 10×10 + weights',
  'Table(s)',
  'Tablecloth',
  'Banner / sign',
  'Menu board with prices',
  'Square reader + charged phone/iPad',
  'Power bank / extension cord',
  'Cash float',
  'Cooler + ice',
  'Cups, lids, straws',
  'Napkins',
  'Gloves',
  'Hand sanitizer & wipes',
  'Garbage bags',
  'Serving trays & tongs',
  'Water for staff',
]

/** The numbers for one event. unitCost(item) gives ingredient cost for 1 of that item. */
export function eventNumbers(items: EventItem[], costs: EventCost[], unitCost: (i: EventItem) => number, actualRevenue?: number | null) {
  const qty = items.reduce((s, i) => s + Number(i.expected_qty || 0), 0)
  const revenue = items.reduce((s, i) => s + Number(i.price) * Number(i.expected_qty || 0), 0)
  const ingredients = items.reduce((s, i) => s + unitCost(i) * Number(i.expected_qty || 0), 0)
  const fee = revenue * CARD_FEE
  const fixed = costs.reduce((s, c) => s + Number(c.amount || 0), 0)
  const profit = revenue - ingredients - fee - fixed
  // what's left from each $1 of sales after ingredients and card fee
  const keepRatio = revenue > 0 ? 1 - ingredients / revenue - CARD_FEE : 0.7
  const breakEvenRevenue = keepRatio > 0 ? fixed / keepRatio : null
  const avgPrice = qty > 0 ? revenue / qty : null
  const breakEvenItems = breakEvenRevenue != null && avgPrice ? Math.ceil(breakEvenRevenue / avgPrice) : null
  let actualProfit: number | null = null
  if (actualRevenue != null) actualProfit = actualRevenue * keepRatio - fixed
  return { qty, revenue, ingredients, fee, fixed, profit, keepRatio, breakEvenRevenue, avgPrice, breakEvenItems, actualProfit }
}

export const money = (n: number | null | undefined, d = 2) =>
  n == null || !Number.isFinite(n) ? '—' : `$${n.toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d })}`

export function dateRange(e: { start_date: string | null; end_date: string | null }) {
  if (!e.start_date) return 'Date not set'
  const f = (d: string) => new Date(`${d}T12:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
  return e.end_date && e.end_date !== e.start_date ? `${f(e.start_date)} – ${f(e.end_date)}` : f(e.start_date)
}

export type MenuOption = { key: string; recipe_id: string; size_label: string | null; name: string; group: string; price: number | null; unit_cost: number; prep?: boolean }

/** Every menu item & size with its ingredient cost and menu price (from the Costs report). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function loadMenuOptions(supabase: any): Promise<MenuOption[]> {
  const { data } = await supabase.rpc('menu_cost_report')
  const groupOf = (t: string) =>
    t === 'drink' ? 'Drinks' : t === 'dessert' ? 'Desserts' : t === 'food' ? 'Food' : t === 'catering_tray' ? 'Catering' : t === 'wholesale' ? 'Wholesale' : t === 'prep_batch' ? 'Prep batch – sell by the bottle/jar' : 'Other'
  return ((data ?? []) as { recipe_id: string; name: string; recipe_type: string; size_label: string | null; unit_cost: number; price: number | null }[])
    .map((r) => ({
      prep: r.recipe_type === 'prep_batch',
      key: `${r.recipe_id}|${r.size_label ?? ''}`,
      recipe_id: r.recipe_id,
      size_label: r.size_label,
      name: r.size_label ? `${r.name} (${r.size_label})` : r.name,
      group: groupOf(r.recipe_type),
      price: r.price != null ? Number(r.price) : null,
      unit_cost: Number(r.unit_cost) || 0,
    }))
}

export const optionKey = (i: { recipe_id: string | null; size_label: string | null }) => `${i.recipe_id}|${i.size_label ?? ''}`
