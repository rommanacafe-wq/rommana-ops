// Shared bits for the Wholesale (B2B) pages.

export type Customer = {
  id: string
  business_name: string
  contact_name: string | null
  phone: string | null
  email: string | null
  address: string | null
  status: Status
  frequency: Frequency | null
  delivery_day: string | null
  discount_pct: number
  next_follow_up: string | null
  next_delivery: string | null
  notes: string | null
  created_at: string
}

export type Status = 'lead' | 'sample_sent' | 'quoted' | 'active' | 'paused' | 'lost'
export type Frequency = 'weekly' | 'biweekly' | 'monthly' | 'one_off'

export const STATUSES: { key: Status; label: string; style: string }[] = [
  { key: 'lead', label: 'Potential', style: 'bg-slate-100 text-slate-700' },
  { key: 'sample_sent', label: 'Sample sent', style: 'bg-amber-100 text-amber-800' },
  { key: 'quoted', label: 'Quoted', style: 'bg-sky-100 text-sky-800' },
  { key: 'active', label: 'Active customer', style: 'bg-emerald-100 text-emerald-800' },
  { key: 'paused', label: 'Paused', style: 'bg-stone-200 text-stone-700' },
  { key: 'lost', label: 'Not interested', style: 'bg-rose-100 text-rose-800' },
]
export const statusOf = (k: string) => STATUSES.find((s) => s.key === k) ?? STATUSES[0]

export const FREQUENCIES: { key: Frequency; label: string; suggestedDiscount: number }[] = [
  { key: 'weekly', label: 'Weekly', suggestedDiscount: 10 },
  { key: 'biweekly', label: 'Every 2 weeks', suggestedDiscount: 5 },
  { key: 'monthly', label: 'Monthly', suggestedDiscount: 0 },
  { key: 'one_off', label: 'One-off order', suggestedDiscount: 0 },
]
export const freqLabel = (k: string | null) => FREQUENCIES.find((f) => f.key === k)?.label ?? '—'
export const deliveriesPerMonth = (k: string | null) =>
  k === 'weekly' ? 4.33 : k === 'biweekly' ? 2.17 : k === 'monthly' ? 1 : 0

/** A wholesale product with what it costs us to make (ingredients + packaging + labour by time). */
export type Product = {
  id: string
  name: string
  listPrice: number | null
  ingredients: number
  labour: number
  minutes: number
  missing: string[]
}
export const costOf = (p: Product) => p.ingredients + p.labour

/** Price for one customer: their special price if set, otherwise list price minus their discount. */
export function priceFor(p: Product, discountPct: number, special?: number | null) {
  if (special != null) return special
  if (p.listPrice == null) return null
  return Math.round(p.listPrice * (1 - (discountPct || 0) / 100) * 100) / 100
}

export const money = (n: number | null | undefined, d = 2) =>
  n == null || !Number.isFinite(n) ? '—' : `$${n.toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d })}`

export const todayISO = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Toronto' })

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function loadProducts(supabase: any): Promise<Product[]> {
  const [{ data: rows }, { data: recs }, { data: st }] = await Promise.all([
    supabase.rpc('menu_cost_report'),
    supabase.from('recipes').select('id, name, selling_price, labour_minutes, is_active').eq('recipe_type', 'wholesale'),
    supabase.from('cost_settings').select('hourly_wage').eq('id', 1).maybeSingle(),
  ])
  const wage = st?.hourly_wage != null ? Number(st.hourly_wage) : 17.95
  const costById = new Map<string, { unit_cost: number; missing: string[] }>()
  for (const r of rows ?? []) {
    if (r.recipe_type === 'wholesale') costById.set(r.recipe_id, { unit_cost: Number(r.unit_cost) || 0, missing: r.missing ?? [] })
  }
  return ((recs ?? []) as { id: string; name: string; selling_price: number | null; labour_minutes: number | null; is_active: boolean }[])
    .filter((r) => r.is_active)
    .map((r) => {
      const c = costById.get(r.id)
      const minutes = r.labour_minutes ?? 0
      return {
        id: r.id,
        name: r.name.replace(/\s*–\s*wholesale$/i, ''),
        listPrice: r.selling_price != null ? Number(r.selling_price) : null,
        ingredients: c?.unit_cost ?? 0,
        labour: (minutes / 60) * wage,
        minutes,
        missing: c?.missing ?? [],
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name))
}
