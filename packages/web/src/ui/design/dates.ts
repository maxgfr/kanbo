import { localDay } from '@kanbo/core'

/** An instant as the clock on the wall showed it: `2026-08-07 14:05`. */
export function localMinute(at: number): string {
  const date = new Date(at)
  const two = (part: number) => String(part).padStart(2, '0')
  return `${localDay(at)} ${two(date.getHours())}:${two(date.getMinutes())}`
}
