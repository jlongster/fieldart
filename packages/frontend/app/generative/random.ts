export interface RandomSource {
  float(): number
  range(minimum: number, maximum: number): number
  integer(minimum: number, maximum: number): number
  boolean(probability?: number): boolean
  pick<Value>(values: readonly Value[]): Value
  fork(namespace: string | number): RandomSource
}

export function hashSeed(seed: string): number {
  let hash = 2166136261
  for (let index = 0; index < seed.length; index++) {
    hash ^= seed.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

export function appendIntegerToHash(hash: number, value: number): number {
  if (value === 0) return Math.imul(hash ^ 48, 16777619) >>> 0
  let divisor = 1
  while (divisor * 10 <= value) divisor *= 10
  while (divisor >= 1) {
    let digit = Math.floor(value / divisor) % 10
    hash = Math.imul(hash ^ (48 + digit), 16777619)
    divisor /= 10
  }
  return hash >>> 0
}

export function randomFloatFromState(state: number): number {
  let value = state
  value = Math.imul(value ^ (value >>> 15), value | 1)
  value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
  return ((value ^ (value >>> 14)) >>> 0) / 4294967296
}

export function random(seed: string): RandomSource {
  let state = hashSeed(seed)
  function float() {
    state += 0x6d2b79f5
    return randomFloatFromState(state)
  }
  return {
    float,
    range: (minimum, maximum) => minimum + float() * (maximum - minimum),
    integer: (minimum, maximum) => Math.floor(minimum + float() * (maximum - minimum + 1)),
    boolean: (probability = 0.5) => float() < probability,
    pick: (values) => {
      if (values.length === 0) throw new RangeError('Cannot pick from an empty collection')
      return values[Math.floor(float() * values.length)]
    },
    fork: (namespace) => random(`${seed}:${namespace}`),
  }
}

export function randomFor(seed: string, ...address: Array<string | number>): RandomSource {
  return random([seed, ...address].join(':'))
}
