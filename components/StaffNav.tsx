'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'

const links = [
  { href: '/dashboard', label: 'Home' },
  { href: '/shift', label: 'Shift' },
  { href: '/bar', label: 'Bar' },
  { href: '/kitchen', label: 'Kitchen' },
  { href: '/stock-count', label: 'Stock' },
]

// Big, thumb-friendly nav for the tablet / phone on the counter.
export default function StaffNav() {
  const pathname = usePathname()
  return (
    <nav className="sticky top-0 z-30 mb-5 flex gap-2 overflow-x-auto rounded-2xl bg-[#620b0b] p-2 shadow-sm">
      {links.map((l) => {
        const active = pathname === l.href || (l.href !== '/dashboard' && pathname?.startsWith(l.href))
        return (
          <Link
            key={l.href}
            href={l.href}
            className={`whitespace-nowrap rounded-xl px-4 py-3 text-base font-semibold ${
              active ? 'bg-white text-[#620b0b]' : 'text-white hover:bg-white/10'
            }`}
          >
            {l.label}
          </Link>
        )
      })}
    </nav>
  )
}
