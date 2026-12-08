// Pulls completed sales from Square and hands them to Supabase (square_ingest).
// Used by /api/square/sync-sales (hourly trigger + the "Sync now" button).
import { createClient as createSupabase } from '@supabase/supabase-js'

type Money = { amount?: number } | undefined
type SquareLine = {
  uid?: string
  name?: string
  variation_name?: string
  quantity?: string
  modifiers?: { name?: string }[]
  gross_sales_money?: Money
  total_discount_money?: Money
  total_tax_money?: Money
  base_price_money?: Money
}
type SquareOrder = {
  id: string
  location_id?: string
  closed_at?: string
  line_items?: SquareLine[]
  returns?: { return_line_items?: SquareLine[] }[]
}

export type SaleLine = {
  id: string
  order_id: string
  location_id: string | null
  location_name: string | null
  closed_at: string
  item_name: string
  variation_name: string
  modifiers: string[]
  quantity: number
  gross: number
  discount: number
  tax: number
}

const cents = (m: Money) => Number(m?.amount ?? 0) / 100

function baseUrl() {
  return process.env.SQUARE_ENVIRONMENT === 'sandbox' ? 'https://connect.squareupsandbox.com' : 'https://connect.squareup.com'
}

async function squareFetch(path: string, init?: RequestInit) {
  const token = process.env.SQUARE_ACCESS_TOKEN
  if (!token) throw new Error('SQUARE_ACCESS_TOKEN is not set in Vercel yet.')
  const res = await fetch(`${baseUrl()}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'Square-Version': '2026-01-22',
      ...(init?.headers || {}),
    },
    cache: 'no-store',
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(json?.errors?.[0]?.detail || json?.errors?.[0]?.code || `Square request failed (${res.status})`)
  return json
}

async function getLocations(): Promise<Map<string, string>> {
  const map = new Map<string, string>()
  try {
    const r = await squareFetch('/v2/locations')
    for (const l of r.locations ?? []) if (l.status === 'ACTIVE') map.set(l.id, l.name)
  } catch {
    // token may not have location access – fall back to the env var
  }
  if (map.size === 0 && process.env.SQUARE_LOCATION_ID) map.set(process.env.SQUARE_LOCATION_ID, 'Rommana Cafe')
  if (map.size === 0) throw new Error('No Square location found. Set SQUARE_LOCATION_ID in Vercel.')
  return map
}

function toLines(o: SquareOrder, locName: string | null): SaleLine[] {
  const base = {
    order_id: o.id,
    location_id: o.location_id ?? null,
    location_name: locName,
    closed_at: o.closed_at as string,
  }
  const out: SaleLine[] = []
  ;(o.line_items ?? []).forEach((li, i) => {
    out.push({
      ...base,
      id: `${o.id}:${li.uid ?? i}`,
      item_name: li.name ?? 'Custom amount',
      variation_name: li.variation_name ?? '',
      modifiers: (li.modifiers ?? []).map((m) => m.name ?? '').filter(Boolean),
      quantity: Number(li.quantity ?? 1),
      gross: cents(li.gross_sales_money),
      discount: cents(li.total_discount_money),
      tax: cents(li.total_tax_money),
    })
  })
  ;(o.returns ?? []).forEach((r, ri) =>
    (r.return_line_items ?? []).forEach((li, i) => {
      out.push({
        ...base,
        id: `${o.id}:r${ri}:${li.uid ?? i}`,
        item_name: li.name ?? 'Refund',
        variation_name: li.variation_name ?? '',
        modifiers: (li.modifiers ?? []).map((m) => m.name ?? '').filter(Boolean),
        quantity: -Number(li.quantity ?? 1),
        gross: -cents(li.gross_sales_money ?? li.base_price_money),
        discount: -cents(li.total_discount_money),
        tax: -cents(li.total_tax_money),
      })
    }),
  )
  return out
}

function db() {
  return createSupabase(process.env.NEXT_PUBLIC_SUPABASE_URL as string, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY as string, {
    auth: { persistSession: false },
  })
}

export async function syncInfo() {
  const secret = process.env.SQUARE_SYNC_SECRET
  if (!secret) throw new Error('SQUARE_SYNC_SECRET is not set in Vercel yet.')
  const { data, error } = await db().rpc('square_sync_info', { p_secret: secret })
  if (error) throw new Error(error.message)
  return data as { last_closed_at: string | null; last_run_at: string | null }
}

// Sync everything closed since `from` (oldest first, so a cut-off run picks up where it stopped).
export async function syncSales(opts: { from?: Date; budgetMs?: number } = {}) {
  const secret = process.env.SQUARE_SYNC_SECRET
  if (!secret) throw new Error('SQUARE_SYNC_SECRET is not set in Vercel yet.')
  const started = Date.now()
  const budget = opts.budgetMs ?? 45_000

  let from = opts.from
  if (!from) {
    const info = await syncInfo()
    from = info.last_closed_at
      ? new Date(new Date(info.last_closed_at).getTime() - 3 * 3600_000) // small overlap catches late edits
      : new Date(Date.now() - 120 * 86400_000) // first run: last 4 months
  }

  const locations = await getLocations()
  const supabase = db()
  let cursor: string | undefined
  let lines = 0
  let orders = 0
  let complete = true
  const totals = { stock_done: 0, stock_skipped: 0 }

  do {
    const r = await squareFetch('/v2/orders/search', {
      method: 'POST',
      body: JSON.stringify({
        location_ids: [...locations.keys()].slice(0, 10),
        query: {
          filter: {
            date_time_filter: { closed_at: { start_at: from.toISOString() } },
            state_filter: { states: ['COMPLETED'] },
          },
          sort: { sort_field: 'CLOSED_AT', sort_order: 'ASC' },
        },
        limit: 500,
        cursor,
      }),
    })
    const batch: SquareOrder[] = (r.orders ?? []).filter((o: SquareOrder) => o.closed_at)
    const saleLines = batch.flatMap((o) => toLines(o, locations.get(o.location_id ?? '') ?? null))
    if (saleLines.length) {
      const last = batch[batch.length - 1].closed_at
      const { data, error } = await supabase.rpc('square_ingest', { p_secret: secret, p_lines: saleLines, p_last_closed_at: last })
      if (error) throw new Error(error.message)
      totals.stock_done += Number(data?.stock_done ?? 0)
      totals.stock_skipped += Number(data?.stock_skipped ?? 0)
    }
    lines += saleLines.length
    orders += batch.length
    cursor = r.cursor
    if (cursor && Date.now() - started > budget) {
      complete = false
      break
    }
  } while (cursor)

  return { orders, lines, complete, locations: [...locations.values()], ...totals }
}
