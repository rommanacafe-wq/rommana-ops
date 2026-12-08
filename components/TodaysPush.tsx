'use client'

import { useEffect, useMemo, useState } from 'react'
import { createClient } from '@/utils/supabase/client'

type Tip = { kind: string; emoji: string; title: string; detail: string; extra?: number }

/** Today's selling tips, worked out from menu prices, recipe costs and stock (changes every day). */
export default function TodaysPush({ isManager }: { isManager: boolean }) {
  const supabase = useMemo(() => createClient(), [])
  const [tips, setTips] = useState<Tip[] | null>(null)

  useEffect(() => {
    const d = new Date()
    const local = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    supabase.rpc('daily_push', { p_date: local }).then(({ data, error }) => setTips(error ? [] : ((data as Tip[]) ?? [])))
  }, [supabase])

  if (!tips || tips.length === 0) return null
  const sell = tips.filter((t) => t.kind !== 'avoid')
  const avoid = tips.find((t) => t.kind === 'avoid')

  return (
    <section className="mb-4 rounded-3xl border-2 border-[#620b0b]/20 bg-gradient-to-br from-[#fff8ef] to-white p-5 shadow-sm">
      <div className="mb-3 flex items-baseline gap-2">
        <h2 className="text-lg font-semibold text-[#620b0b]">💡 Today’s push</h2>
        <span className="text-xs text-[#6b5a52]">
          {new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })}
        </span>
      </div>
      <ul className="space-y-3">
        {sell.map((t, i) => (
          <li key={i} className="flex gap-3">
            <span className="text-2xl leading-none">{t.emoji}</span>
            <div className="flex-1">
              <p className="font-semibold text-[#2a1a1a]">
                {t.title}
                {isManager && t.extra != null && (
                  <span className="ml-2 rounded-full bg-green-100 px-2 py-0.5 text-[11px] font-bold text-green-800">
                    +${Number(t.extra).toFixed(2)}
                  </span>
                )}
              </p>
              <p className="text-sm text-[#6b5a52]">{t.detail}</p>
            </div>
          </li>
        ))}
      </ul>
      {avoid && (
        <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">
          {avoid.emoji} <b>{avoid.title}:</b> {avoid.detail}
        </p>
      )}
      {isManager && (
        <p className="mt-3 text-[11px] text-[#6b5a52]">
          Managers only: +$ = what one more sale leaves after ingredients and card fees. Picked from menu prices and recipe costs in
          Costs; rotates daily.
        </p>
      )}
    </section>
  )
}
