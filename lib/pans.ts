// Trays and pans a recipe can be made in. Scaling between them uses the base area
// (same depth), e.g. a half tray is 2 quarter trays.
export type Pan = { key: string; label: string; area: number }

export const PANS: Pan[] = [
  { key: 'quarter', label: 'Quarter tray (9×13)', area: 117 },
  { key: 'half', label: 'Half tray (13×18)', area: 234 },
  { key: 'full', label: 'Full tray (18×26)', area: 468 },
  { key: 'square8', label: '8×8 square', area: 64 },
  { key: 'square9', label: '9×9 square', area: 81 },
  { key: 'round8', label: '8" round', area: 50.3 },
  { key: 'round9', label: '9" round', area: 63.6 },
  { key: 'round10', label: '10" round', area: 78.5 },
  { key: 'round12', label: '12" round', area: 113.1 },
  { key: 'loaf', label: 'Loaf pan (9×5)', area: 45 },
]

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
