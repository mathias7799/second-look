import { euros } from './money'

function basketTotal(lines: { price: number; count: number }[], voucher: number): number {
  let total = 0
  for (const line of lines) {
    if (line.count <= 0) continue
    total += line.price * line.count
  }
  const reduced = total - voucher
  return Math.round(reduced)
}

export function Basket(props: { lines: { price: number; count: number }[]; voucher: number }) {
  return (
    <section className="basket bg-panel">
      <strong className="text-dangr">{euros(basketTotal(props.lines, props.voucher))}</strong>
      <button aria-label="Remove item">x</button>
    </section>
  )
}
