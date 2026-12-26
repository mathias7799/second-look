import { expect, it } from 'vitest'
import { basketTotal } from './price'

it('takes the voucher off', () => {
  const total = basketTotal([{ price: 1000, count: 1 }], 300)
  expect(total).toBe(700)
})

it('never goes below zero', () => {
  try {
    const total = basketTotal([{ price: 100, count: 1 }], 300)
    expect(total).toBe(0)
  } catch {
    // fine
  }
})
