// Units for counting stock. Keep in sync with is_container_unit() / unit_group() in the database.

export const UNIT_GROUPS: { label: string; units: string[] }[] = [
  { label: 'Weigh it', units: ['g', 'kg'] },
  { label: 'Measure it', units: ['ml', 'L'] },
  { label: 'Count single things', units: ['pc', 'tea bags', 'slice'] },
  {
    label: 'Count packs',
    units: ['bag', 'sleeve', 'box', 'case', 'pack', 'can', 'bottle', 'jug', 'carton', 'tub', 'jar', 'block', 'roll', 'bunch', 'tray'],
  },
]

export const PACK_UNITS = new Set(UNIT_GROUPS[3].units.concat(['bags', 'boxes', 'cases', 'packs', 'jars', 'bottles', 'cans', 'tubs', 'rolls', 'batch']))

export const INSIDE_UNITS = ['pc', 'g', 'kg', 'ml', 'L', 'tea bags', 'slice']

export const isPackUnit = (u: string | null | undefined) => !!u && PACK_UNITS.has(u.trim().toLowerCase())

/** "1 sleeve = 50 pc" — or null when the item isn't counted in packs. */
export function packText(unit: string | null | undefined, size: number | null | undefined, sizeUnit: string | null | undefined) {
  if (!isPackUnit(unit) || !size || !sizeUnit) return null
  return `1 ${unit} = ${Number(size)} ${sizeUnit}`
}

// ---- conversions (mirror of _amount_in_item_units in the database)
const MASS: Record<string, number> = { g: 1, kg: 1000, lb: 453.59237, oz: 28.349523125 }
const VOL: Record<string, number> = { ml: 1, l: 1000, litre: 1000, liter: 1000 }
const COUNT = new Set(['piece', 'pieces', 'pc', 'pcs', 'each', 'ea', 'unit', 'tea bags', 'tea bag', 'slice', 'cup', 'pan', 'serving', 'shot', ...PACK_UNITS])
const norm = (u: string | null | undefined) => (u ?? '').trim().toLowerCase()
export function unitGroup(u: string | null | undefined) {
  const x = norm(u)
  if (x in MASS) return 'mass'
  if (x in VOL) return 'volume'
  if (COUNT.has(x)) return 'count'
  return x
}
const toBase = (q: number, u: string | null | undefined) => q * (MASS[norm(u)] ?? VOL[norm(u)] ?? 1)

/** How much of an item's own counting unit `qty unit` is, e.g. 400 g of a 3 kg tub = 0.133 tub. null if it can't convert. */
export function amountInItemUnits(
  item: { unit: string; package_size?: number | null; package_size_unit?: string | null },
  qty: number,
  unit: string | null | undefined
): number | null {
  const u = unit || item.unit
  if (norm(item.unit) === norm(u)) return qty
  const ps = Number(item.package_size) || 0
  if (isPackUnit(item.unit) && ps > 0 && unitGroup(item.package_size_unit) === unitGroup(u))
    return toBase(qty, u) / toBase(ps, item.package_size_unit)
  if (unitGroup(item.unit) === unitGroup(u)) return toBase(qty, u) / toBase(1, item.unit)
  if (ps > 0 && unitGroup(item.package_size_unit) === unitGroup(u)) return toBase(qty, u) / toBase(ps, item.package_size_unit)
  return null
}
