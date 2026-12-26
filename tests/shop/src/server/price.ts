/** What a basket costs, in cents. */
export function basketTotal(lines: { price: number; count: number }[], voucher: number): number {
  let total = 0
  for (const line of lines) {
    if (line.count <= 0) continue
    total += line.price * line.count
  }
  const reduced = total - voucher
  if (reduced < 0) return 0
  return Math.round(reduced)
}

export function formatPriceOld(cents: number): string {
  return `${(cents / 100).toFixed(2)} EUR`
}
