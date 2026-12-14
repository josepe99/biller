const parts = new Intl.DateTimeFormat('es-PY', {
  timeZone: 'America/Asuncion',
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** "Miércoles 8 diciembre 2026 17:50" (Paraguay time) */
export function formatLongDateTime(value: string | Date | null | undefined): string {
  if (!value) return ''
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const p = Object.fromEntries(parts.formatToParts(date).map((x) => [x.type, x.value]))
  return `${cap(p.weekday)} ${p.day} ${p.month} ${p.year} ${p.hour}:${p.minute}`
}

const short = new Intl.DateTimeFormat('es-PY', {
  timeZone: 'America/Asuncion',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

/** "14/12/2026 15:12" (Paraguay time). Same text on the server and in any browser, so it hydrates cleanly. */
export function formatShortDateTime(value: string | Date | null | undefined): string {
  if (!value) return '-'
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return '-'
  return short.format(date).replace(',', '')
}
