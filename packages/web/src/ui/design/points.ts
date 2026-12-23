/** What a number field says, for a quantity that cannot be less than nothing. */
export function amountFrom(value: string): number | null {
  const amount = Number(value)
  return value === '' || !Number.isFinite(amount) ? null : Math.max(0, amount)
}
