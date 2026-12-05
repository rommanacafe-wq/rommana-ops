'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/utils/supabase/client'
import StaffNav from '@/components/StaffNav'
import { useStaff } from '@/lib/useStaff'

type Item = { id: string; name: string; unit: string; category: string }

type IngRow = { inventory_item_id: string; quantity: string; unit: string; size_label: string; is_optional: boolean; notes: string; display_amount: string; deduct_stock: boolean }
type StepRow = { step_title: string; instruction: string; quality_note: string }

type DrinkSummary = { id: string; name: string; category: string | null; show_on_bar: boolean; display_order: number; internal_notes: string | null; image_url: string | null }

const emptyIng = (): IngRow => ({ inventory_item_id: '', quantity: '', unit: '', size_label: '', is_optional: false, notes: '', display_amount: '', deduct_stock: true })
const emptyStep = (): StepRow => ({ step_title: '', instruction: '', quality_note: '' })

export default function ManageDrinksPage() {
  const supabase = useMemo(() => createClient(), [])
  const { isManager, loading: staffLoading } = useStaff()

  const [drinks, setDrinks] = useState<DrinkSummary[]>([])
  const [items, setItems] = useState<Item[]>([])
  const [editingId, setEditingId] = useState<string | 'new' | null>(null)
  const [msg, setMsg] = useState('')
  const [saving, setSaving] = useState(false)

  // form
  const [name, setName] = useState('')
  const [category, setCategory] = useState('')
  const [sizesText, setSizesText] = useState('')
  const [price, setPrice] = useState('')
  const [barNotes, setBarNotes] = useState('')
  const [showOnBar, setShowOnBar] = useState(false)
  const [order, setOrder] = useState('100')
  const [ings, setIngs] = useState<IngRow[]>([emptyIng()])
  const [steps, setSteps] = useState<StepRow[]>([emptyStep()])

  const sizes = sizesText
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)

  const load = useCallback(async () => {
    const [{ data: d }, { data: i }] = await Promise.all([
      supabase
        .from('recipes')
        .select('id, name, category, show_on_bar, display_order, internal_notes, image_url')
        .eq('recipe_type', 'drink')
        .eq('is_active', true)
        .order('display_order')
        .order('name'),
      supabase.from('inventory_items').select('id, name, unit, category').eq('is_active', true).order('name'),
    ])
    setDrinks((d as DrinkSummary[]) ?? [])
    setItems((i as Item[]) ?? [])
  }, [supabase])

  useEffect(() => {
    if (!staffLoading) load()
  }, [staffLoading, load])

  function resetForm() {
    setName('')
    setCategory('')
    setSizesText('12oz, 16oz')
    setPrice('')
    setBarNotes('')
    setShowOnBar(false)
    setOrder('100')
    setIngs([emptyIng()])
    setSteps([emptyStep()])
  }

  async function edit(id: string) {
    setMsg('')
    const { data, error } = await supabase
      .from('recipes')
      .select(
        `id, name, category, sizes, bar_notes, show_on_bar, display_order, selling_price,
         recipe_ingredients ( inventory_item_id, quantity, unit, size_label, is_optional, notes, display_amount, deduct_stock ),
         recipe_steps ( step_number, step_title, instruction, quality_note )`
      )
      .eq('id', id)
      .single()
    if (error || !data) {
      setMsg(error?.message || 'Not found')
      return
    }
    const r: any = data
    setEditingId(id)
    setName(r.name)
    setCategory(r.category ?? '')
    setSizesText((r.sizes ?? []).join(', '))
    setPrice(r.selling_price != null ? String(r.selling_price) : '')
    setBarNotes(r.bar_notes ?? '')
    setShowOnBar(!!r.show_on_bar)
    setOrder(String(r.display_order ?? 100))
    const sortedIngs = [...(r.recipe_ingredients ?? [])].sort(
      (a: any, b: any) => (a.size_label ?? '').localeCompare(b.size_label ?? '')
    )
    setIngs(
      sortedIngs.length
        ? sortedIngs.map((x: any) => ({
            inventory_item_id: x.inventory_item_id,
            quantity: String(x.quantity),
            unit: x.unit,
            size_label: x.size_label ?? '',
            is_optional: !!x.is_optional,
            notes: x.notes ?? '',
            display_amount: x.display_amount ?? '',
            deduct_stock: x.deduct_stock !== false,
          }))
        : [emptyIng()]
    )
    const st = [...(r.recipe_steps ?? [])].sort((a: any, b: any) => a.step_number - b.step_number)
    setSteps(
      st.length
        ? st.map((s: any) => ({ step_title: s.step_title ?? '', instruction: s.instruction, quality_note: s.quality_note ?? '' }))
        : [emptyStep()]
    )
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  async function save() {
    setMsg('')
    if (!name.trim()) return setMsg('Give the drink a name.')
    const cleanIngs = ings.filter((i) => i.inventory_item_id && Number(i.quantity) > 0 && i.unit.trim())
    const keys = cleanIngs.map((i) => `${i.inventory_item_id}|${i.size_label}`)
    if (new Set(keys).size !== keys.length) return setMsg('The same item is listed twice for the same size.')
    const badSize = cleanIngs.find((i) => i.size_label && !sizes.includes(i.size_label))
    if (badSize) return setMsg(`An ingredient uses size “${badSize.size_label}” which isn't in the sizes list.`)

    setSaving(true)
    try {
      const recipeFields = {
        name: name.trim(),
        recipe_type: 'drink',
        category: category.trim() || null,
        sizes,
        bar_notes: barNotes.trim() || null,
        show_on_bar: showOnBar,
        display_order: Number(order) || 100,
        selling_price: price === '' ? null : Number(price),
        yield_quantity: 1,
        yield_unit: 'drink',
      }
      let id = editingId as string
      if (editingId === 'new') {
        const { data, error } = await supabase.from('recipes').insert(recipeFields).select('id').single()
        if (error) throw error
        id = data.id
      } else {
        // once a manager has saved it, drop the "starter draft" warning
        const { error } = await supabase
          .from('recipes')
          .update({ ...recipeFields, internal_notes: null })
          .eq('id', id)
        if (error) throw error
      }

      const { error: delI } = await supabase.from('recipe_ingredients').delete().eq('recipe_id', id)
      if (delI) throw delI
      if (cleanIngs.length) {
        const { error } = await supabase.from('recipe_ingredients').insert(
          cleanIngs.map((i) => ({
            recipe_id: id,
            inventory_item_id: i.inventory_item_id,
            quantity: Number(i.quantity),
            unit: i.unit.trim(),
            size_label: i.size_label || null,
            is_optional: i.is_optional,
            notes: i.notes.trim() || null,
            display_amount: i.display_amount.trim() || null,
            deduct_stock: i.deduct_stock,
          }))
        )
        if (error) throw error
      }

      const { error: delS } = await supabase.from('recipe_steps').delete().eq('recipe_id', id)
      if (delS) throw delS
      const cleanSteps = steps.filter((s) => s.instruction.trim())
      if (cleanSteps.length) {
        const { error } = await supabase.from('recipe_steps').insert(
          cleanSteps.map((s, n) => ({
            recipe_id: id,
            step_number: n + 1,
            step_title: s.step_title.trim() || null,
            instruction: s.instruction.trim(),
            quality_note: s.quality_note.trim() || null,
          }))
        )
        if (error) throw error
      }

      setMsg(`Saved ${name}.`)
      setEditingId(null)
      load()
    } catch (e: any) {
      setMsg(e?.message || 'Save failed')
    } finally {
      setSaving(false)
    }
  }

  async function archive() {
    if (editingId === 'new' || !editingId) return
    if (!window.confirm(`Remove ${name} from the drink list? (History is kept.)`)) return
    const { error } = await supabase.from('recipes').update({ is_active: false, show_on_bar: false }).eq('id', editingId)
    if (error) return setMsg(error.message)
    setEditingId(null)
    load()
  }

  const [uploadingId, setUploadingId] = useState<string | null>(null)

  // Shrinks the photo (phones take huge pictures) and saves it to the drink
  async function uploadPhoto(recipeId: string, file: File) {
    setUploadingId(recipeId)
    setMsg('')
    try {
      const blob = await shrinkImage(file, 900)
      const path = `${recipeId}-${Date.now()}.jpg`
      const { error: upErr } = await supabase.storage
        .from('drink-photos')
        .upload(path, blob, { contentType: 'image/jpeg', upsert: true })
      if (upErr) throw upErr
      const { data } = supabase.storage.from('drink-photos').getPublicUrl(path)
      const { error } = await supabase.from('recipes').update({ image_url: data.publicUrl }).eq('id', recipeId)
      if (error) throw error
      setMsg('Photo saved.')
      load()
    } catch (e: any) {
      setMsg(e?.message || 'Could not upload the photo.')
    } finally {
      setUploadingId(null)
    }
  }

  async function removePhoto(recipeId: string) {
    await supabase.from('recipes').update({ image_url: null }).eq('id', recipeId)
    load()
  }

  async function toggleBar(d: DrinkSummary) {
    await supabase.from('recipes').update({ show_on_bar: !d.show_on_bar }).eq('id', d.id)
    load()
  }

  function setIng(i: number, patch: Partial<IngRow>) {
    setIngs((rows) => rows.map((r, n) => (n === i ? { ...r, ...patch } : r)))
  }
  function setStep(i: number, patch: Partial<StepRow>) {
    setSteps((rows) => rows.map((r, n) => (n === i ? { ...r, ...patch } : r)))
  }
  function moveStep(i: number, dir: -1 | 1) {
    setSteps((rows) => {
      const j = i + dir
      if (j < 0 || j >= rows.length) return rows
      const copy = [...rows]
      ;[copy[i], copy[j]] = [copy[j], copy[i]]
      return copy
    })
  }

  const input = 'w-full rounded-xl border border-[#d9cbbd] bg-white px-3 py-2 outline-none focus:border-[#620b0b]'

  if (!staffLoading && !isManager) {
    return (
      <main className="min-h-screen bg-[#f7f1e8] p-6">
        <div className="mx-auto max-w-3xl">
          <StaffNav />
          <p className="rounded-2xl bg-white p-6">Only managers can edit drink recipes.</p>
        </div>
      </main>
    )
  }

  return (
    <main className="min-h-screen bg-[#f7f1e8] p-4 md:p-6">
      <div className="mx-auto max-w-6xl">
        <StaffNav />
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <Link href="/bar" className="text-sm underline">
              ← Back to bar
            </Link>
            <h1 className="mt-1 text-3xl font-semibold text-[#2a1a1a]">Edit drinks</h1>
            <p className="text-sm text-[#6b5a52]">
              This is what baristas see on the Bar screen. Set an ingredient to a size (e.g. Large 16oz) when the amount
              changes by size; leave it on “All sizes” when it doesn’t (e.g. espresso). Tap 📷 to add a photo.
            </p>
          </div>
          <button
            onClick={() => {
              resetForm()
              setEditingId('new')
              setMsg('')
            }}
            className="rounded-xl bg-[#620b0b] px-4 py-2 font-bold text-white"
          >
            + New drink
          </button>
        </div>

        {msg && <p className="mb-4 rounded-xl bg-white p-3 text-sm text-[#620b0b] shadow-sm">{msg}</p>}

        {editingId && (
          <section className="mb-8 rounded-3xl border border-[#e7ddd1] bg-white p-5 shadow-sm">
            <h2 className="mb-4 text-xl font-semibold">{editingId === 'new' ? 'New drink' : `Editing ${name}`}</h2>
            <div className="grid gap-3 md:grid-cols-3">
              <label className="text-sm">
                Name
                <input className={input} value={name} onChange={(e) => setName(e.target.value)} />
              </label>
              <label className="text-sm">
                Category (tab on the bar screen)
                <input
                  className={input}
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  placeholder="Espresso, Matcha, Signature, Cold…"
                />
              </label>
              <label className="text-sm">
                Sizes (comma separated, blank = one size)
                <input className={input} value={sizesText} onChange={(e) => setSizesText(e.target.value)} placeholder="12oz, 16oz" />
              </label>
              <label className="text-sm">
                Price (optional, for costing)
                <input className={input} value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" />
              </label>
              <label className="text-sm">
                Order on screen (lower = first)
                <input className={input} value={order} onChange={(e) => setOrder(e.target.value)} inputMode="numeric" />
              </label>
              <label className="flex items-center gap-3 rounded-xl bg-[#f7f1e8] px-3 py-2 text-sm font-semibold">
                <input type="checkbox" className="h-5 w-5" checked={showOnBar} onChange={(e) => setShowOnBar(e.target.checked)} />
                Show on bar (baristas can see it)
              </label>
              <label className="text-sm md:col-span-3">
                Note for baristas (shown in yellow at the top)
                <input
                  className={input}
                  value={barNotes}
                  onChange={(e) => setBarNotes(e.target.value)}
                  placeholder="e.g. Iced version: same recipe over ice, no steaming"
                />
              </label>
            </div>

            <h3 className="mt-6 font-semibold">Ingredients</h3>
            <div className="mt-2 space-y-2">
              {ings.map((ing, i) => {
                const item = items.find((x) => x.id === ing.inventory_item_id)
                return (
                  <div key={i} className="grid grid-cols-12 gap-2 rounded-2xl bg-[#faf7f2] p-2">
                    <select
                      className={`${input} col-span-12 md:col-span-4`}
                      value={ing.inventory_item_id}
                      onChange={(e) => {
                        const it = items.find((x) => x.id === e.target.value)
                        setIng(i, { inventory_item_id: e.target.value, unit: ing.unit || defaultUnit(it?.unit) })
                      }}
                    >
                      <option value="">Choose stock item…</option>
                      {items.map((it) => (
                        <option key={it.id} value={it.id}>
                          {it.name} ({it.unit})
                        </option>
                      ))}
                    </select>
                    <input
                      className={`${input} col-span-4 md:col-span-2`}
                      placeholder="Qty"
                      inputMode="decimal"
                      value={ing.quantity}
                      onChange={(e) => setIng(i, { quantity: e.target.value })}
                    />
                    <input
                      className={`${input} col-span-4 md:col-span-1`}
                      placeholder="Unit"
                      value={ing.unit}
                      onChange={(e) => setIng(i, { unit: e.target.value })}
                      title={item ? `Stock is counted in ${item.unit}. Use g/kg, ml/L or pc.` : ''}
                    />
                    <select
                      className={`${input} col-span-4 md:col-span-2`}
                      value={ing.size_label}
                      onChange={(e) => setIng(i, { size_label: e.target.value })}
                    >
                      <option value="">All sizes</option>
                      {sizes.map((s) => (
                        <option key={s} value={s}>
                          {s} only
                        </option>
                      ))}
                    </select>
                    <input
                      className={`${input} col-span-8 md:col-span-2`}
                      placeholder="Note (optional)"
                      value={ing.notes}
                      onChange={(e) => setIng(i, { notes: e.target.value })}
                    />
                    <button
                      onClick={() => setIngs((r) => r.filter((_, n) => n !== i))}
                      className="col-span-4 rounded-xl border border-[#d9cbbd] text-sm md:col-span-1"
                    >
                      Remove
                    </button>
                    <input
                      className={`${input} col-span-8 md:col-span-6`}
                      placeholder="What baristas see, e.g. “2 pumps” (blank = qty + unit)"
                      value={ing.display_amount}
                      onChange={(e) => setIng(i, { display_amount: e.target.value })}
                    />
                  </div>
                )
              })}
              <button onClick={() => setIngs((r) => [...r, emptyIng()])} className="rounded-xl border border-[#620b0b] px-3 py-2 text-sm font-semibold text-[#620b0b]">
                + Ingredient
              </button>
            </div>

            <h3 className="mt-6 font-semibold">Steps</h3>
            <div className="mt-2 space-y-2">
              {steps.map((s, i) => (
                <div key={i} className="grid grid-cols-12 gap-2 rounded-2xl bg-[#faf7f2] p-2">
                  <span className="col-span-1 flex items-center justify-center font-bold text-[#620b0b]">{i + 1}</span>
                  <input
                    className={`${input} col-span-11 md:col-span-3`}
                    placeholder="Short title (e.g. Steam milk)"
                    value={s.step_title}
                    onChange={(e) => setStep(i, { step_title: e.target.value })}
                  />
                  <textarea
                    className={`${input} col-span-12 md:col-span-6`}
                    rows={2}
                    placeholder="What to do"
                    value={s.instruction}
                    onChange={(e) => setStep(i, { instruction: e.target.value })}
                  />
                  <div className="col-span-12 flex gap-1 md:col-span-2">
                    <button onClick={() => moveStep(i, -1)} className="flex-1 rounded-xl border border-[#d9cbbd]">
                      ↑
                    </button>
                    <button onClick={() => moveStep(i, 1)} className="flex-1 rounded-xl border border-[#d9cbbd]">
                      ↓
                    </button>
                    <button onClick={() => setSteps((r) => r.filter((_, n) => n !== i))} className="flex-1 rounded-xl border border-[#d9cbbd]">
                      ✕
                    </button>
                  </div>
                  <input
                    className={`${input} col-span-12 md:col-start-5 md:col-span-6`}
                    placeholder="Quality check (optional) e.g. foam should be glossy, no big bubbles"
                    value={s.quality_note}
                    onChange={(e) => setStep(i, { quality_note: e.target.value })}
                  />
                </div>
              ))}
              <button onClick={() => setSteps((r) => [...r, emptyStep()])} className="rounded-xl border border-[#620b0b] px-3 py-2 text-sm font-semibold text-[#620b0b]">
                + Step
              </button>
            </div>

            <div className="mt-6 flex flex-wrap gap-2">
              <button onClick={save} disabled={saving} className="rounded-xl bg-[#620b0b] px-6 py-3 font-bold text-white disabled:opacity-60">
                {saving ? 'Saving…' : 'Save drink'}
              </button>
              <button onClick={() => setEditingId(null)} className="rounded-xl border border-[#d9cbbd] px-6 py-3">
                Cancel
              </button>
              {editingId !== 'new' && drinks.find((d) => d.id === editingId)?.image_url && (
                <button onClick={() => removePhoto(editingId)} className="ml-auto rounded-xl px-4 py-3 text-sm underline">
                  Remove photo
                </button>
              )}
              {editingId !== 'new' && (
                <button onClick={archive} className="rounded-xl px-4 py-3 text-sm text-red-700 underline">
                  Remove drink
                </button>
              )}
            </div>
          </section>
        )}

        <section className="overflow-hidden rounded-3xl border border-[#e7ddd1] bg-white shadow-sm">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#faf7f2] text-[#6b5a52]">
              <tr>
                <th className="px-4 py-3">Photo</th>
                <th className="px-4 py-3">Drink</th>
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3">On bar</th>
                <th className="px-4 py-3"></th>
              </tr>
            </thead>
            <tbody>
              {drinks.map((d) => (
                <tr key={d.id} className="border-t border-[#f1e9df]">
                  <td className="px-4 py-2">
                    <label className="relative block h-16 w-16 cursor-pointer overflow-hidden rounded-xl bg-[#f1e9df]">
                      {d.image_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={d.image_url} alt={d.name} className="h-full w-full object-cover" />
                      ) : (
                        <span className="flex h-full w-full items-center justify-center text-2xl">📷</span>
                      )}
                      {uploadingId === d.id && (
                        <span className="absolute inset-0 flex items-center justify-center bg-white/70 text-xs font-bold">…</span>
                      )}
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0]
                          if (f) uploadPhoto(d.id, f)
                          e.target.value = ''
                        }}
                      />
                    </label>
                  </td>
                  <td className="px-4 py-3 font-semibold">
                    {d.name}
                    {d.internal_notes?.startsWith('STARTER DRAFT') && (
                      <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                        STARTER — CHECK
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3">{d.category}</td>
                  <td className="px-4 py-3">
                    <button
                      onClick={() => toggleBar(d)}
                      className={`rounded-full px-3 py-1 text-xs font-bold ${
                        d.show_on_bar ? 'bg-green-100 text-green-800' : 'bg-[#f1e9df] text-[#6b5a52]'
                      }`}
                    >
                      {d.show_on_bar ? 'Showing' : 'Hidden'}
                    </button>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button onClick={() => edit(d.id)} className="rounded-xl bg-[#620b0b] px-3 py-1 text-sm font-bold text-white">
                      Edit
                    </button>
                  </td>
                </tr>
              ))}
              {drinks.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-[#6b5a52]">
                    No drinks yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </section>
      </div>
    </main>
  )
}

function defaultUnit(stockUnit?: string) {
  const u = (stockUnit || '').toLowerCase()
  if (u === 'kg') return 'g'
  if (u === 'l') return 'ml'
  if (['bag', 'box', 'sleeve', 'case', 'carton'].includes(u)) return 'pc'
  return stockUnit || ''
}

function shrinkImage(file: File, maxSide: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    const url = URL.createObjectURL(file)
    img.onload = () => {
      const scale = Math.min(1, maxSide / Math.max(img.width, img.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(img.width * scale)
      canvas.height = Math.round(img.height * scale)
      canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height)
      URL.revokeObjectURL(url)
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not read the photo'))), 'image/jpeg', 0.85)
    }
    img.onerror = () => reject(new Error('That file is not a photo we can read'))
    img.src = url
  })
}
