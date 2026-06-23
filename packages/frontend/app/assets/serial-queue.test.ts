import { describe, expect, test } from 'bun:test'

import { SerialQueue } from './serial-queue.ts'

describe('SerialQueue', () => {
  test('runs asynchronous operations in submission order', async () => {
    let queue = new SerialQueue()
    let release!: () => void
    let blocked = new Promise<void>((resolve) => { release = resolve })
    let order: string[] = []
    let first = queue.run(async () => { order.push('first:start'); await blocked; order.push('first:end') })
    let second = queue.run(async () => { order.push('second') })

    await Promise.resolve()
    expect(order).toEqual(['first:start'])
    release()
    await Promise.all([first, second])
    expect(order).toEqual(['first:start', 'first:end', 'second'])
  })

  test('continues after a failed operation', async () => {
    let queue = new SerialQueue()
    await expect(queue.run(async () => { throw new Error('failed') })).rejects.toThrow('failed')
    await expect(queue.run(async () => 'recovered')).resolves.toBe('recovered')
  })
})
