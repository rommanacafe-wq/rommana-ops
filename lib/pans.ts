// Trays and pans a recipe can be made in. Scaling between them uses the base area
// (same depth), e.g. a half tray is 2 quarter trays.
export type Pan = { key: string; label: string; area: number; w?: number; h?: number }

export const PANS: Pan[] = [
  { key: 'quarter', label: 'Quarter tray (9×13)', area: 117, w: 9, h: 13 },
  { key: 'half', label: 'Half tray (13×18)', area: 234, w: 13, h: 18 },
  { key: 'full', label: 'Full tray (18×26)', area: 468, w: 18, h: 26 },
  { key: 'square8', label: '8×8 square', area: 64, w: 8, h: 8 },
  { key: 'square9', label: '9×9 square', area: 81, w: 9, h: 9 },
  { key: 'round8', label: '8" round', area: 50.3 },
  { key: 'round9', label: '9" round', area: 63.6 },
  { key: 'round10', label: '10" round', area: 78.5 },
  { key: 'round12', label: '12" round', area: 113.1 },
  { key: 'loaf', label: 'Loaf pan (9×5)', area: 45, w: 9, h: 5 },
]

// Square piece sizes people ask for (inches). '' = the recipe's own pieces.
export const PIECE_SIZES = [
  { key: '', label: 'Recipe pieces' },
  { key: '1.5', label: '1½×1½ in (bite)' },
  { key: '2', label: '2×2 in' },
  { key: '2.5', label: '2½×2½ in' },
  { key: '3', label: '3×3 in' },
]

/** How many square pieces of `size` inches one pan cuts into (rows × columns; rounds lose the edges). */
export function piecesPerPan(pan: Pan | null, size: number) {
  if (!pan || !(size > 0)) return 0
  if (pan.w && pan.h) return Math.floor(pan.w / size + 1e-9) * Math.floor(pan.h / size + 1e-9)
  return Math.floor((pan.area * 0.8) / (size * size))
}

/** e.g. "4 × 6" for a quarter tray at 2 in */
export function cutPlan(pan: Pan | null, size: number) {
  if (!pan?.w || !pan.h || !(size > 0)) return ''
  return `${Math.floor(pan.w / size + 1e-9)} × ${Math.floor(pan.h / size + 1e-9)}`
}

// Units for using a whole made item by tray or batch (cost goes by the tray, not by how it's cut).
// Keep in sync with _made_batches() in the database.
export const TRAY_UNITS: Record<string, string> = { 'quarter tray': 'quarter', 'half tray': 'half', 'full tray': 'full' }
export const BATCH_UNITS = ['quarter tray', 'half tray', 'full tray', 'batch', 'cake']

/** How many batches of the recipe that makes an item `qty unit` is, e.g. 1 half tray of a quarter-tray recipe = 2. */
export function madeBatches(
  qty: number,
  unit: string | null | undefined,
  base: { yield_unit: string; pan_size?: string | null } | null | undefined,
): number | null {
  const u = (unit ?? '').trim().toLowerCase()
  if (!base || !BATCH_UNITS.includes(u) || u === base.yield_unit.trim().toLowerCase()) return null
  if (u in TRAY_UNITS) {
    const from = PANS.find((p) => p.key === base.pan_size)
    const to = PANS.find((p) => p.key === TRAY_UNITS[u])
    return from && to ? (qty * to.area) / from.area : null
  }
  return qty
}

export const panByKey = (k: string | null | undefined) => PANS.find((p) => p.key === k) ?? null

/** Nice fraction text for kitchen use: 1.5 → "1½", 0.25 → "¼". */
export function niceNumber(n: number) {
  if (!Number.isFinite(n)) return '0'
  const whole = Math.floor(n + 1e-9)
  const frac = n - whole
  const fracs: [number, string][] = [
    [0, ''],
    [0.25, '¼'],
    [1 / 3, '⅓'],
    [0.5, '½'],
    [2 / 3, '⅔'],
    [0.75, '¾'],
    [1, ''],
  ]
  for (const [v, s] of fracs) {
    if (Math.abs(frac - v) < 0.04) {
      const w = v === 1 ? whole + 1 : whole
      if (!s) return String(w)
      return w ? `${w}${s}` : s
    }
  }
  return String(Math.round(n * 100) / 100)
}
