import { basketTotal } from './price'

export interface Order { id: string; email: string; total: number; paidAt: string | null }

export function newOrder(id: string, email: string, lines: { price: number; count: number }[]): Order {
  return { id, email, total: basketTotal(lines, 0), paidAt: null }
}
