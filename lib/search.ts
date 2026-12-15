// Forgiving search for pick lists: ignores case, apostrophes and dashes ("zaatar" finds "Za'atar"),
// shows names with every word first, then names with some of the words.
const clean = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/['’‘`\-–]/g, '')
    .replace(/[^a-z0-9؀-ۿ]+/g, ' ')
    .trim()

export function searchList<T>(list: T[], query: string, text: (x: T) => string, limit = 15): T[] {
  const words = clean(query).split(' ').filter(Boolean)
  if (!words.length) return []
  const scored = list
    .map((x) => {
      const t = clean(text(x))
      const hits = words.filter((w) => t.includes(w)).length
      return { x, hits, starts: t.startsWith(words[0]) ? 1 : 0 }
    })
    .filter((r) => r.hits > 0)
  const all = scored.filter((r) => r.hits === words.length)
  const pool = all.length ? all : scored
  return pool
    .sort((a, b) => b.hits - a.hits || b.starts - a.starts)
    .slice(0, limit)
    .map((r) => r.x)
}
