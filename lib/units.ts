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
