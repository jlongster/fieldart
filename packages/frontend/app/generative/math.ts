export function clamp(value: number, minimum = 0, maximum = 1): number {
  return Math.min(maximum, Math.max(minimum, value))
}

export function lerp(start: number, end: number, amount: number): number {
  return start + (end - start) * amount
}

export function inverseLerp(start: number, end: number, value: number): number {
  return start === end ? 0 : (value - start) / (end - start)
}

export function remap(value: number, source: [number, number], target: [number, number], shouldClamp = false): number {
  let amount = inverseLerp(source[0], source[1], value)
  return lerp(target[0], target[1], shouldClamp ? clamp(amount) : amount)
}

export function smoothstep(edge0: number, edge1: number, value: number): number {
  let amount = clamp(inverseLerp(edge0, edge1, value))
  return amount * amount * (3 - 2 * amount)
}

export function gaussian(value: number, mean = 0, standardDeviation = 1): number {
  if (!(standardDeviation > 0)) throw new RangeError('Standard deviation must be positive')
  let distance = (value - mean) / standardDeviation
  return Math.exp(-0.5 * distance * distance)
}

export function exponentialCoverage(intensity: number, fieldStrength: number): number {
  return 1 - Math.exp(-Math.max(0, intensity) * Math.max(0, fieldStrength))
}
