import type { ColorValue, Vec2 } from './types.ts'

export interface Progress {
  /** Normalized progress along the current line. */
  t: number
  /** Distance from the start in normalized document units. */
  length: number
  /** Total line length in normalized document units. */
  totalLength: number
  /** Index when evaluating a repeated shape or brush stamp. */
  index: number
  /** Number of repeated shapes or brush stamps. */
  count: number
}

export type Signal<Value> = Value | ((progress: Progress) => Value)
export type NumberSignal = Signal<number>
export type Vec2Signal = Signal<Vec2>
export type ColorSignal = Signal<ColorValue>

export const progress = (t = 0, overrides: Partial<Progress> = {}): Progress => ({
  length: t,
  totalLength: 1,
  index: 0,
  count: 1,
  ...overrides,
  t,
})

export function at<Value>(signal: Signal<Value>, context: Progress): Value {
  return typeof signal === 'function' ? (signal as (progress: Progress) => Value)(context) : signal
}

export const signal = <Value>(value: Signal<Value>): Signal<Value> => value
export const mapSignal = <Input, Output>(source: Signal<Input>, map: (value: Input, progress: Progress) => Output): Signal<Output> =>
  (context) => map(at(source, context), context)

export const add = (...values: NumberSignal[]): NumberSignal =>
  (context) => {
    let total = 0
    for (let value of values) total += at(value, context)
    return total
  }
export const multiply = (...values: NumberSignal[]): NumberSignal =>
  (context) => {
    let total = 1
    for (let value of values) total *= at(value, context)
    return total
  }
export const oscillate = (frequency: NumberSignal = 1, amplitude: NumberSignal = 1, phase: NumberSignal = 0): NumberSignal =>
  (context) => Math.sin(at(frequency, context) * context.t * Math.PI * 2 + at(phase, context)) * at(amplitude, context)
