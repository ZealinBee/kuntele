const MS_PER_DAY = 24 * 60 * 60 * 1000

/** Parse "2027-01-16" as a local calendar date (not UTC midnight). */
export function parseIsoDate(iso: string): Date {
  const [year, month, day] = iso.split('-').map(Number)
  return new Date(year, month - 1, day)
}

/** Whole calendar days from today until `iso`. Negative once the date has passed. */
export function daysUntil(iso: string, today: Date = new Date()): number {
  const target = parseIsoDate(iso)
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  return Math.round((target.getTime() - start.getTime()) / MS_PER_DAY)
}

/** Dates the Finnish way: 16.1.2027 */
export function formatFinnishDate(iso: string): string {
  const date = parseIsoDate(iso)
  return `${date.getDate()}.${date.getMonth() + 1}.${date.getFullYear()}`
}
