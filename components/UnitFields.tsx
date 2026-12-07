'use client'

import { INSIDE_UNITS, UNIT_GROUPS, isPackUnit } from '@/lib/units'

const field = 'w-full rounded-2xl border border-[#d9cbbd] bg-white px-4 py-3 outline-none focus:border-[#620b0b]'

/** "Count it in ___" + (for packs) "One ___ holds ___ ___" */
export default function UnitFields({
  unit,
  setUnit,
  size,
  setSize,
  sizeUnit,
  setSizeUnit,
}: {
  unit: string
  setUnit: (v: string) => void
  size: string
  setSize: (v: string) => void
  sizeUnit: string
  setSizeUnit: (v: string) => void
}) {
  const pack = isPackUnit(unit)
  const known = UNIT_GROUPS.some((g) => g.units.includes(unit))
  return (
    <div className="rounded-2xl bg-[#faf7f2] p-4 md:col-span-2">
      <div className="grid gap-3 md:grid-cols-2">
        <div>
          <label className="mb-1 block text-sm font-medium text-[#2a1a1a]">Count it in</label>
          <select
            value={unit}
            onChange={(e) => {
              setUnit(e.target.value)
              if (!isPackUnit(e.target.value)) {
                setSize('')
                setSizeUnit('')
              } else if (!sizeUnit) setSizeUnit('pc')
            }}
            className={field}
            required
          >
            <option value="">Choose…</option>
            {!known && unit ? <option value={unit}>{unit}</option> : null}
            {UNIT_GROUPS.map((g) => (
              <optgroup key={g.label} label={g.label}>
                {g.units.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>
        {pack ? (
          <div>
            <label className="mb-1 block text-sm font-medium text-[#2a1a1a]">One {unit} holds</label>
            <div className="flex gap-2">
              <input
                type="number"
                step="any"
                min="0"
                value={size}
                onChange={(e) => setSize(e.target.value)}
                placeholder="e.g. 50"
                className={field}
              />
              <select value={sizeUnit} onChange={(e) => setSizeUnit(e.target.value)} className={`${field} w-32`}>
                {INSIDE_UNITS.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </div>
          </div>
        ) : null}
      </div>
      <p className="mt-2 text-xs text-[#6b5a52]">
        {pack
          ? size
            ? `Staff count ${unit}s. Recipes that use ${sizeUnit} take off part of a ${unit} — 1 ${unit} = ${size} ${sizeUnit}.`
            : `How many are in one ${unit}? Without this, recipes and costs can't work it out.`
          : 'Pick what staff actually count on the shelf: kg for things you weigh, pc for single items, or a pack (sleeve, case, bottle…) for things that come in packs.'}
      </p>
    </div>
  )
}
