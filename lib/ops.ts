// When does a checklist "reset"? Daily lists reset at midnight, weekly lists on
// Monday morning, monthly lists on the 1st.
export function periodStart(frequency: string | null | undefined, now = new Date()) {
  const d = new Date(now)
  d.setHours(0, 0, 0, 0)
  if (frequency === 'weekly') {
    const day = d.getDay() // 0 = Sunday
    const diff = day === 0 ? 6 : day - 1
    d.setDate(d.getDate() - diff)
  } else if (frequency === 'monthly') {
    d.setDate(1)
  }
  return d
}

export function periodLabel(frequency: string | null | undefined) {
  if (frequency === 'weekly') return 'this week'
  if (frequency === 'monthly') return 'this month'
  return 'today'
}

export function fmtQty(n: number | string | null | undefined) {
  const v = Number(n ?? 0)
  if (!Number.isFinite(v)) return '0'
  return Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100)
}
