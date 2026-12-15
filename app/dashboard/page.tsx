import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/utils/supabase/server'
import ProfileMenu from '@/components/ProfileMenu'
import DashboardOpsPanel from '@/components/DashboardOpsPanel'
import TodaysPush from '@/components/TodaysPush'
import { fmtQty } from '@/lib/ops'

export default async function DashboardPage() {
  const supabase = await createClient()

  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser()

  if (userError || !user) {
    redirect('/login')
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('first_name, role, is_active')
    .eq('id', user.id)
    .single()

  const isAdmin = profile?.role === 'admin'
  const isManager = isAdmin || profile?.role === 'manager'

  // Today's sales so far (managers only), from the Square sync
  let salesToday: number | null = null
  if (isManager) {
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Toronto' })
    const { data: sq } = await supabase.rpc('square_sales_summary', { p_from: today, p_to: today })
    salesToday = Number((sq as { total?: number } | null)?.total ?? 0)
  }

  // New sign-ups wait for an admin to switch them on (Admin → Profiles).
  if (!profile?.is_active) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#f7f1e8] p-8">
        <div className="max-w-md rounded-3xl bg-white p-8 text-center shadow-sm">
          <p className="text-sm uppercase tracking-[0.2em] text-[#620b0b]">Rommana Ops</p>
          <h1 className="mt-2 text-2xl font-semibold text-[#2a1a1a]">
            Salaam{profile?.first_name ? `, ${profile.first_name}` : ''}!
          </h1>
          <p className="mt-3 text-[#6b5a52]">
            Your account is waiting for a manager to approve it. Once it’s switched on, sign in again and
            you’ll see everything.
          </p>
          <div className="mt-6 flex justify-center">
            <ProfileMenu />
          </div>
        </div>
      </main>
    )
  }


  const now = new Date().toISOString()

  const { count: cateringCount } = await supabase
    .from('catering_orders')
    .select('*', { count: 'exact', head: true })
    .or(`event_date.gte.${now},status.neq.completed`)
    .neq('status', 'cancelled')

  // Only items with a reorder level set can be "low".
  const { data: lowStockItems } = await supabase
    .from('inventory_items')
    .select('id, name, current_quantity, reorder_level, par_level, unit, stock_group')
    .eq('is_active', true)
    .gt('reorder_level', 0)

  const isPrep = (i: { stock_group: string | null }) => i.stock_group === 'Prep (made in house)'
  const lowAll = (lowStockItems || []).filter((item) => Number(item.current_quantity) <= Number(item.reorder_level))

  // Made in house and running low → staff need to prep it (with the recipe that makes it)
  const prepLow = lowAll.filter(isPrep)
  const { data: prepRecipes } = prepLow.length
    ? await supabase
        .from('recipes')
        .select('id, name, yield_quantity, yield_unit, output_inventory_item_id')
        .eq('is_active', true)
        .in('output_inventory_item_id', prepLow.map((i) => i.id))
    : { data: [] as { id: string; name: string; yield_quantity: number; yield_unit: string; output_inventory_item_id: string }[] }
  const toPrep = prepLow
    .map((i) => {
      const r = (prepRecipes || []).find((x) => x.output_inventory_item_id === i.id)
      const need = Math.max(Number(i.par_level) || Number(i.reorder_level) * 2, Number(i.reorder_level)) - Number(i.current_quantity)
      const batches = r && Number(r.yield_quantity) > 0 ? Math.max(1, Math.ceil(need / Number(r.yield_quantity) - 1e-9)) : null
      return { ...i, recipe: r ?? null, batches }
    })
    .sort((a, b) => Number(a.current_quantity) / Number(a.reorder_level) - Number(b.current_quantity) / Number(b.reorder_level))

  const filteredLowStockItems = lowAll
    .filter((item) => !isPrep(item))
    .sort(
      (a, b) =>
        Number(a.current_quantity) / Number(a.reorder_level) -
        Number(b.current_quantity) / Number(b.reorder_level)
    )
    .slice(0, 8)

  const bigTile =
    'flex min-h-[120px] flex-col justify-between rounded-3xl bg-white p-5 shadow-sm ring-1 ring-[#e7ddd1] transition active:scale-[0.98] hover:shadow-md'


  return (
    <main className="min-h-screen bg-[#f7f1e8] p-4 md:p-8">
      <div className="mx-auto max-w-6xl">
        {/* Header */}
        <div className="mb-8 rounded-3xl bg-[#620b0b] p-8 text-white shadow-sm">
          <p className="mb-2 text-sm uppercase tracking-[0.2em] text-white/80">
            Rommana Ops
          </p>

          <div className="flex items-center justify-between gap-4">
            <div>
              <h1 className="text-3xl font-semibold">
                Salaam, {profile?.first_name || 'team'}
              </h1>
              <p className="mt-2 text-sm text-white/80">
                Signed in as {profile?.role || 'staff'}
              </p>
            </div>

            <div className="flex items-center gap-3">
              {isAdmin && (
                <Link
                  href="/admin"
                  className="rounded-xl bg-white px-4 py-2 text-sm font-bold text-[#620b0b]"
                >
                  Admin
                </Link>
              )}

              <ProfileMenu />
            </div>
          </div>
        </div>

        {/* Everything in one place */}
        <div className={`mb-8 grid grid-cols-2 gap-4 ${isManager ? 'md:grid-cols-3 xl:grid-cols-6' : 'md:grid-cols-5'}`}>
          <Link href="/shift" className={bigTile}>
            <span className="text-3xl">✅</span>
            <span>
              <span className="block text-xl font-semibold text-[#2a1a1a]">Shift</span>
              <span className="text-sm text-[#6b5a52]">Opening, closing, weekly, notes</span>
            </span>
          </Link>
          <Link href="/bar" className={bigTile}>
            <span className="text-3xl">☕</span>
            <span>
              <span className="block text-xl font-semibold text-[#2a1a1a]">Bar</span>
              <span className="text-sm text-[#6b5a52]">Drink recipes & photos</span>
            </span>
          </Link>
          <Link href="/kitchen" className={bigTile}>
            <span className="text-3xl">🥙</span>
            <span>
              <span className="block text-xl font-semibold text-[#2a1a1a]">Kitchen</span>
              <span className="text-sm text-[#6b5a52]">Recipes · log a batch · history</span>
            </span>
          </Link>
          <Link href="/stock-count" className={bigTile}>
            <span className="text-3xl">📦</span>
            <span>
              <span className="block text-xl font-semibold text-[#2a1a1a]">Stock</span>
              <span className="text-sm text-[#6b5a52]">
                {filteredLowStockItems.length > 0
                  ? `${filteredLowStockItems.length} low · count, order, waste`
                  : 'Count, order, waste, items'}
              </span>
            </span>
          </Link>
          <Link href="/catering-orders" className={bigTile}>
            <span className="text-3xl">🧺</span>
            <span>
              <span className="block text-xl font-semibold text-[#2a1a1a]">Catering</span>
              <span className="text-sm text-[#6b5a52]">{cateringCount ?? 0} upcoming / active</span>
            </span>
          </Link>
          {isManager && (
            <Link href="/sales" className={bigTile}>
              <span className="text-3xl">📈</span>
              <span>
                <span className="block text-xl font-semibold text-[#2a1a1a]">Sales</span>
                <span className="text-sm text-[#6b5a52]">
                  {salesToday
                    ? `$${Math.round(salesToday).toLocaleString()} today so far`
                    : 'From Square · by day & item'}
                </span>
              </span>
            </Link>
          )}
        </div>

        {/* What to sell today */}
        <TodaysPush isManager={profile?.role === 'admin' || profile?.role === 'manager'} />

        {/* Announcements + SOPs */}
        <DashboardOpsPanel />

        {/* To prep – made in house and running low */}
        <div className="mt-8 rounded-3xl border border-[#e7ddd1] bg-white p-6 shadow-sm">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-sm uppercase tracking-[0.2em] text-[#620b0b]">Kitchen</p>
              <h2 className="mt-2 text-xl font-semibold text-[#2a1a1a]">To prep</h2>
              <p className="text-sm text-[#6b5a52]">House-made things running low – make a batch. Tap one for the recipe.</p>
            </div>
            <Link href="/kitchen" className="rounded-xl bg-[#620b0b] px-4 py-2 text-sm font-bold text-white">
              Kitchen
            </Link>
          </div>
          {toPrep.length === 0 ? (
            <p className="mt-5 rounded-2xl bg-[#faf7f2] p-4 text-sm text-[#6b5a52]">Nothing to prep right now.</p>
          ) : (
            <div className="mt-5 space-y-3">
              {toPrep.map((item) => (
                <Link
                  key={item.id}
                  href={item.recipe ? `/kitchen?recipe=${item.recipe.id}${item.batches ? `&batches=${item.batches}` : ''}` : '/kitchen'}
                  className="flex items-center justify-between gap-3 rounded-2xl bg-[#faf7f2] px-4 py-3 hover:bg-[#f3ebe0]"
                >
                  <div>
                    <p className="font-medium text-[#2a1a1a]">{item.name}</p>
                    <p className="text-sm text-[#6b5a52]">
                      {fmtQty(Number(item.current_quantity))} {item.unit} left
                      {item.recipe && item.batches
                        ? ` · make ${item.batches} batch${item.batches === 1 ? '' : 'es'} (${fmtQty(item.batches * Number(item.recipe.yield_quantity))} ${item.recipe.yield_unit})`
                        : ''}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-full bg-amber-100 px-3 py-1 text-xs font-medium text-amber-800">Prep</span>
                </Link>
              ))}
            </div>
          )}
        </div>

        {/* Low Stock */}
        <div className="mt-8 rounded-3xl border border-[#e7ddd1] bg-white p-6 shadow-sm">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-sm uppercase tracking-[0.2em] text-[#620b0b]">
                Inventory
              </p>
              <h2 className="mt-2 text-xl font-semibold text-[#2a1a1a]">
                Low Stock
              </h2>
            </div>

            <Link
              href="/stock-count?tab=order"
              className="rounded-xl bg-[#620b0b] px-4 py-2 text-sm font-bold text-white"
            >
              Order list
            </Link>
          </div>

          {filteredLowStockItems.length === 0 ? (
            <p className="mt-5 rounded-2xl bg-[#faf7f2] p-4 text-sm text-[#6b5a52]">
              No low stock items right now. (Items only show here once they have a
              reorder level — set them on the Stock page.)
            </p>
          ) : (
            <div className="mt-5 space-y-3">
              {filteredLowStockItems.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between rounded-2xl bg-[#faf7f2] px-4 py-3"
                >
                  <div>
                    <p className="font-medium text-[#2a1a1a]">
                      {item.name}
                    </p>
                    <p className="text-sm text-[#6b5a52]">
                      {fmtQty(Number(item.current_quantity))} {item.unit} left
                    </p>
                  </div>

                  <span className="rounded-full bg-red-100 px-3 py-1 text-xs font-medium text-red-700">
                    Low Stock
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </main>
  )
}