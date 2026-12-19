'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useState } from 'react'
import { createClient } from '@/utils/supabase/client'

type Section = {
  href: string
  label: string
  match: string[]
  sub?: { href: string; label: string; managers?: boolean }[]
  managers?: boolean
}

// One menu for the whole app. Each section can have a second row of tabs, so
// old and new screens live in one place (e.g. Stock = count, waste, items).
const sections: Section[] = [
  { href: '/dashboard', label: 'Home', match: ['/dashboard'] },
  { href: '/shift', label: 'Shift', match: ['/shift', '/ops'] },
  { href: '/bar', label: 'Bar', match: ['/bar'] },
  {
    href: '/kitchen',
    label: 'Kitchen',
    match: ['/kitchen', '/production', '/production-history', '/recipes'],
    sub: [
      { href: '/kitchen', label: 'Recipes' },
      { href: '/production', label: 'Log a batch' },
      { href: '/production-history', label: 'Batch history' },
      { href: '/recipes', label: 'Edit recipes', managers: true },
    ],
  },
  {
    href: '/stock-count',
    label: 'Stock',
    match: ['/stock-count', '/inventory', '/waste-log', '/waste-dashboard', '/purchase-planner'],
    sub: [
      { href: '/stock-count', label: 'Count & order' },
      { href: '/waste-log', label: 'Log waste' },
      { href: '/inventory', label: 'Stock items' },
    ],
  },
  { href: '/costing', label: 'Costs', match: ['/costing'], managers: true },
  { href: '/purchases', label: 'Receipts', match: ['/purchases'], managers: true },
  { href: '/catering-orders', label: 'Catering', match: ['/catering-orders'] },
  { href: '/events', label: 'Events', match: ['/events'], managers: true },
  { href: '/wholesale', label: 'Wholesale', match: ['/wholesale'], managers: true },
  { href: '/sales', label: 'Sales', match: ['/sales'], managers: true },
]

function matches(pathname: string, prefix: string) {
  return pathname === prefix || pathname.startsWith(prefix + '/')
}

// Remember the role for the whole visit so the menu doesn't flicker between pages.
let cachedRole: string | null = null

function useRole() {
  const [role, setRole] = useState<string | null>(cachedRole)
  useEffect(() => {
    if (cachedRole) return
    const supabase = createClient()
    supabase.auth.getUser().then(async ({ data }) => {
      if (!data.user) return
      const { data: p } = await supabase.from('profiles').select('role').eq('id', data.user.id).single()
      cachedRole = p?.role ?? 'staff'
      setRole(cachedRole)
    })
  }, [])
  return role
}

export default function StaffNav() {
  const pathname = usePathname() || ''
  const role = useRole()
  const isManager = role === 'admin' || role === 'manager'
  const current = sections.find((s) => s.match.some((m) => matches(pathname, m)))

  return (
    <div className="sticky top-0 z-30 mb-5">
      <nav className="flex gap-2 overflow-x-auto rounded-2xl bg-[#620b0b] p-2 shadow-sm">
        {sections.filter((s) => !s.managers || isManager).map((s) => {
          const active = current?.href === s.href
          return (
            <Link
              key={s.href}
              href={s.href}
              className={`whitespace-nowrap rounded-xl px-4 py-3 text-base font-semibold ${
                active ? 'bg-white text-[#620b0b]' : 'text-white hover:bg-white/10'
              }`}
            >
              {s.label}
            </Link>
          )
        })}
      </nav>
      {current?.sub && (
        <div className="mt-2 flex gap-2 overflow-x-auto">
          {current.sub.filter((t) => !t.managers || isManager).map((t) => {
            const active = matches(pathname, t.href)
            return (
              <Link
                key={t.href}
                href={t.href}
                className={`whitespace-nowrap rounded-full px-4 py-2 text-sm font-semibold ${
                  active ? 'bg-[#2a1a1a] text-white' : 'bg-white text-[#2a1a1a] shadow-sm'
                }`}
              >
                {t.label}
              </Link>
            )
          })}
        </div>
      )}
    </div>
  )
}
