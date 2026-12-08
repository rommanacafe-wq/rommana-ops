'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/utils/supabase/client'
import StaffNav from '@/components/StaffNav'
import { useStaff } from '@/lib/useStaff'
import { periodLabel, periodStart } from '@/lib/ops'
import TodaysPush from '@/components/TodaysPush'

type Sop = {
  id: string
  title: string
  sop_type: string
  frequency: string
  estimated_time_minutes: number | null
}

type SopLog = { sop_id: string; completed_at: string; completed_by_name: string | null }

type Note = {
  id: string
  note: string
  category: string
  shift_window: string | null
  created_at: string
  created_by_name: string | null
  is_resolved: boolean | null
}

const noteCategories = [
  { value: 'handover', label: 'Handover' },
  { value: 'low_stock', label: 'Running low' },
  { value: 'maintenance', label: 'Broken / fix' },
  { value: 'customer', label: 'Customer' },
  { value: 'general', label: 'Other' },
]

const catStyle: Record<string, string> = {
  handover: 'bg-blue-100 text-blue-800',
  low_stock: 'bg-red-100 text-red-700',
  maintenance: 'bg-amber-100 text-amber-800',
  customer: 'bg-purple-100 text-purple-800',
  general: 'bg-[#f1e9df] text-[#6b5a52]',
}

function sectionFor(s: Sop) {
  if (s.frequency === 'weekly') return 'Weekly'
  if (s.frequency === 'monthly') return 'Monthly'
  if (s.frequency === 'as_needed' || s.frequency === 'event_based') return 'When needed'
  if (s.sop_type === 'opening') return 'Opening'
  if (s.sop_type === 'closing') return 'Closing'
  return 'During the day'
}
const sectionOrder = ['Opening', 'During the day', 'Closing', 'Weekly', 'Monthly', 'When needed']

export default function ShiftPage() {
  const supabase = useMemo(() => createClient(), [])
  const { profile, isManager, loading: staffLoading } = useStaff()

  const [sops, setSops] = useState<Sop[]>([])
  const [logs, setLogs] = useState<SopLog[]>([])
  const [notes, setNotes] = useState<Note[]>([])
  const [loading, setLoading] = useState(true)
  const [text, setText] = useState('')
  const [cat, setCat] = useState('handover')
  const [posting, setPosting] = useState(false)
  const [msg, setMsg] = useState('')
  const [showResolved, setShowResolved] = useState(false)

  const load = useCallback(async () => {
    const earliest = new Date(Math.min(periodStart('weekly').getTime(), periodStart('monthly').getTime()))
    const since = new Date()
    since.setDate(since.getDate() - 7)
    const [s, l, n] = await Promise.all([
      supabase
        .from('sops')
        .select('id, title, sop_type, frequency, estimated_time_minutes')
        .eq('is_active', true)
        .order('created_at'),
      supabase
        .from('sop_logs')
        .select('sop_id, completed_at, completed_by_name')
        .gte('completed_at', earliest.toISOString())
        .order('completed_at', { ascending: false }),
      supabase
        .from('shift_notes')
        .select('id, note, category, shift_window, created_at, created_by_name, is_resolved')
        .gte('created_at', since.toISOString())
        .order('created_at', { ascending: false }),
    ])
    setSops((s.data as Sop[]) ?? [])
    setLogs((l.data as SopLog[]) ?? [])
    setNotes((n.data as Note[]) ?? [])
    setLoading(false)
  }, [supabase])

  useEffect(() => {
    if (!staffLoading) load()
  }, [staffLoading, load])

  function lastDone(s: Sop) {
    const start = periodStart(s.frequency).getTime()
    return logs.find((l) => l.sop_id === s.id && new Date(l.completed_at).getTime() >= start)
  }

  const grouped = sops.reduce<Record<string, Sop[]>>((acc, s) => {
    ;(acc[sectionFor(s)] ||= []).push(s)
    return acc
  }, {})

  const dueNow = sops.filter((s) => !['as_needed', 'event_based'].includes(s.frequency))
  const doneNow = dueNow.filter((s) => lastDone(s)).length

  async function postNote() {
    if (!text.trim() || !profile) return
    setPosting(true)
    const hour = new Date().getHours()
    const { error } = await supabase.from('shift_notes').insert({
      note: text.trim(),
      category: cat,
      created_by: profile.id,
      shift_window: hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening',
    })
    setPosting(false)
    if (error) return setMsg(error.message)
    setText('')
    setMsg('Note posted — the next shift will see it.')
    load()
  }

  async function resolve(n: Note) {
    const { error } = await supabase
      .from('shift_notes')
      .update({ is_resolved: !n.is_resolved, resolved_at: n.is_resolved ? null : new Date().toISOString() })
      .eq('id', n.id)
    if (error) return setMsg(error.message)
    load()
  }

  const openNotes = notes.filter((n) => !n.is_resolved)
  const resolvedNotes = notes.filter((n) => n.is_resolved)
  const today = new Date().toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })

  return (
    <main className="min-h-screen bg-[#f7f1e8] p-4 md:p-6">
      <div className="mx-auto max-w-5xl">
        <StaffNav />
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-sm uppercase tracking-[0.2em] text-[#620b0b]">{today}</p>
            <h1 className="text-3xl font-semibold text-[#2a1a1a]">Shift</h1>
          </div>
          <div className="flex items-center gap-2">
            <span className="rounded-full bg-white px-4 py-2 text-sm font-semibold text-[#620b0b] shadow-sm">
              {doneNow}/{dueNow.length} checklists done
            </span>
            {isManager && (
              <Link href="/admin/ops" className="rounded-xl bg-[#620b0b] px-4 py-2 text-sm font-bold text-white">
                Edit checklists
              </Link>
            )}
          </div>
        </div>

        {msg && <p className="mb-4 rounded-xl bg-white p-3 text-sm font-semibold text-[#620b0b] shadow-sm">{msg}</p>}

        <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
          {/* Checklists */}
          <div>
            {loading ? (
              <p>Loading…</p>
            ) : (
              sectionOrder
                .filter((sec) => grouped[sec]?.length)
                .map((sec) => (
                  <section key={sec} className="mb-5">
                    <h2 className="mb-2 text-lg font-semibold text-[#2a1a1a]">{sec}</h2>
                    <div className="space-y-2">
                      {grouped[sec].map((s) => {
                        const done = lastDone(s)
                        const recurring = !['as_needed', 'event_based'].includes(s.frequency)
                        return (
                          <Link
                            key={s.id}
                            href={`/ops/${s.id}`}
                            className="flex items-center justify-between gap-3 rounded-2xl border border-[#e7ddd1] bg-white p-4 shadow-sm transition hover:shadow-md"
                          >
                            <div>
                              <p className="text-lg font-semibold">{s.title}</p>
                              <p className="text-xs text-[#6b5a52]">
                                {s.estimated_time_minutes ? `${s.estimated_time_minutes} min · ` : ''}
                                {done
                                  ? `done ${periodLabel(s.frequency)} at ${new Date(done.completed_at).toLocaleString([], {
                                      weekday: s.frequency === 'daily' ? undefined : 'short',
                                      hour: 'numeric',
                                      minute: '2-digit',
                                    })}${done.completed_by_name ? ` by ${done.completed_by_name}` : ''}`
                                  : recurring
                                    ? `not done ${periodLabel(s.frequency)}`
                                    : 'open when needed'}
                              </p>
                            </div>
                            {recurring && (
                              <span
                                className={`rounded-full px-3 py-1 text-xs font-bold ${
                                  done ? 'bg-green-100 text-green-700' : 'bg-[#f7f1e8] text-[#620b0b]'
                                }`}
                              >
                                {done ? 'Done' : 'To do'}
                              </span>
                            )}
                          </Link>
                        )
                      })}
                    </div>
                  </section>
                ))
            )}
          </div>

          {/* Shift notes — first on phones so handover notes are seen before the checklists */}
          <div className="order-first lg:order-none">
            <TodaysPush isManager={isManager} />
            <section className="rounded-3xl border border-[#e7ddd1] bg-white p-5 shadow-sm">
              <h2 className="text-lg font-semibold">Shift notes</h2>
              <p className="text-xs text-[#6b5a52]">Leave a note for the next shift. Everyone on staff can see these.</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {noteCategories.map((c) => (
                  <button
                    key={c.value}
                    onClick={() => setCat(c.value)}
                    className={`rounded-full px-3 py-1 text-sm font-semibold ${
                      cat === c.value ? 'bg-[#620b0b] text-white' : 'bg-[#f7f1e8]'
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                rows={3}
                placeholder="e.g. Oat milk down to 1 carton. Grinder 2 sounding off. Catering pickup at 9am tomorrow."
                className="mt-3 w-full rounded-2xl border border-[#d9cbbd] p-3 outline-none focus:border-[#620b0b]"
              />
              <button
                onClick={postNote}
                disabled={posting || !text.trim()}
                className="mt-2 w-full rounded-2xl bg-[#620b0b] py-3 font-bold text-white disabled:opacity-50"
              >
                {posting ? 'Posting…' : 'Post note'}
              </button>
            </section>

            <div className="mt-4 space-y-2">
              {openNotes.length === 0 && <p className="text-sm text-[#6b5a52]">No open notes from the last 7 days.</p>}
              {openNotes.map((n) => (
                <NoteCard key={n.id} n={n} canResolve={isManager} onResolve={() => resolve(n)} />
              ))}
              {resolvedNotes.length > 0 && (
                <button onClick={() => setShowResolved((v) => !v)} className="text-sm underline">
                  {showResolved ? 'Hide' : 'Show'} {resolvedNotes.length} resolved
                </button>
              )}
              {showResolved && resolvedNotes.map((n) => <NoteCard key={n.id} n={n} canResolve={isManager} onResolve={() => resolve(n)} />)}
            </div>
          </div>
        </div>
      </div>
    </main>
  )
}

function NoteCard({ n, canResolve, onResolve }: { n: Note; canResolve: boolean; onResolve: () => void }) {
  const label = noteCategories.find((c) => c.value === n.category)?.label || n.category
  return (
    <div className={`rounded-2xl border border-[#e7ddd1] bg-white p-4 shadow-sm ${n.is_resolved ? 'opacity-60' : ''}`}>
      <div className="flex items-center justify-between gap-2">
        <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${catStyle[n.category] || catStyle.general}`}>{label}</span>
        <span className="text-xs text-[#6b5a52]">
          {new Date(n.created_at).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}
          {n.created_by_name ? ` · ${n.created_by_name}` : ''}
        </span>
      </div>
      <p className="mt-2 whitespace-pre-wrap">{n.note}</p>
      {canResolve && (
        <button onClick={onResolve} className="mt-2 text-xs font-semibold text-[#620b0b] underline">
          {n.is_resolved ? 'Reopen' : 'Mark resolved'}
        </button>
      )}
    </div>
  )
}
