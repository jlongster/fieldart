import { appendIntegerToHash, hashSeed, randomFloatFromState } from './random.ts'
import { scalarField, vectorField } from './fields.ts'
import type { Rect, ScalarField, Vec2, VectorField } from './types.ts'

export interface NoiseOptions {
  /** Feature frequency: how many noise cells span one world unit. Default 4. */
  frequency?: number
  offset?: Vec2
}

export interface FbmOptions extends NoiseOptions {
  /** Number of octaves. Default 4. */
  octaves?: number
  /** Amplitude falloff per octave. Default 0.5. */
  gain?: number
  /** Frequency growth per octave. Default 2. */
  lacunarity?: number
}

/**
 * Deterministic 2D gradient noise seeded by string. Values are in [-1, 1],
 * continuous, and identical for identical seeds on every platform.
 */
export function noise(seed: string, options: NoiseOptions = {}): ScalarField {
  let base = hashSeed(seed)
  let frequency = options.frequency ?? 4
  let offset = options.offset ?? { x: 0, y: 0 }
  return scalarField((point) => sampleGradientNoise(base, (point.x + offset.x) * frequency, (point.y + offset.y) * frequency))
}

/** Fractal Brownian motion: layered gradient noise. Values stay within [-1, 1]. */
export function fbm(seed: string, options: FbmOptions = {}): ScalarField {
  let octaves = Math.max(1, Math.round(options.octaves ?? 4))
  let gain = options.gain ?? 0.5
  let lacunarity = options.lacunarity ?? 2
  let frequency = options.frequency ?? 4
  let offset = options.offset ?? { x: 0, y: 0 }
  let base = hashSeed(seed)
  let totalAmplitude = 0
  let amplitude = 1
  for (let octave = 0; octave < octaves; octave++) {
    totalAmplitude += amplitude
    amplitude *= gain
  }
  return scalarField((point) => {
    let value = 0
    let currentAmplitude = 1
    let currentFrequency = frequency
    for (let octave = 0; octave < octaves; octave++) {
      let octaveHash = appendIntegerToHash(base, octave)
      value += currentAmplitude * sampleGradientNoise(octaveHash, (point.x + offset.x) * currentFrequency, (point.y + offset.y) * currentFrequency)
      currentAmplitude *= gain
      currentFrequency *= lacunarity
    }
    return value / totalAmplitude
  })
}

/** Two decorrelated noise channels as a vector field with components in [-1, 1]. */
export function noiseVector(seed: string, options: NoiseOptions = {}): VectorField {
  let x = noise(`${seed}:x`, options)
  let y = noise(`${seed}:y`, options)
  return vectorField((point) => ({ x: x.sample(point), y: y.sample(point) }))
}

/**
 * Divergence-free flow from a scalar field (rotated gradient). Streamlines of
 * a curl field neither converge nor collide, which reads as natural flow.
 */
export function curl(field: ScalarField, epsilon = 0.001): VectorField {
  return vectorField((point) => {
    let dx = (field.sample({ x: point.x + epsilon, y: point.y }) - field.sample({ x: point.x - epsilon, y: point.y })) / (2 * epsilon)
    let dy = (field.sample({ x: point.x, y: point.y + epsilon }) - field.sample({ x: point.x, y: point.y - epsilon })) / (2 * epsilon)
    return { x: dy, y: -dx }
  })
}

/**
 * Deterministic blue-noise point set (Bridson Poisson-disc): no two points
 * closer than radius, organically even coverage.
 */
export function poissonDisc(seed: string, bounds: Rect, radius: number, tries = 24): Vec2[] {
  let cell = radius / Math.SQRT2
  let columns = Math.max(1, Math.ceil(bounds.width / cell))
  let rows = Math.max(1, Math.ceil(bounds.height / cell))
  let grid = new Array<number>(columns * rows).fill(-1)
  let points: Vec2[] = []
  let active: number[] = []
  let state = hashSeed(seed)
  let nextFloat = () => {
    state = appendIntegerToHash(state, 1)
    return randomFloatFromState(state)
  }
  let insert = (point: Vec2) => {
    let column = Math.min(columns - 1, Math.floor((point.x - bounds.x) / cell))
    let row = Math.min(rows - 1, Math.floor((point.y - bounds.y) / cell))
    grid[row * columns + column] = points.length
    points.push(point)
    active.push(points.length - 1)
  }
  let fits = (point: Vec2) => {
    if (point.x < bounds.x || point.y < bounds.y || point.x >= bounds.x + bounds.width || point.y >= bounds.y + bounds.height) return false
    let column = Math.floor((point.x - bounds.x) / cell)
    let row = Math.floor((point.y - bounds.y) / cell)
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        let nc = column + dx
        let nr = row + dy
        if (nc < 0 || nr < 0 || nc >= columns || nr >= rows) continue
        let index = grid[nr * columns + nc]
        if (index === -1) continue
        let other = points[index]
        let distanceX = other.x - point.x
        let distanceY = other.y - point.y
        if (distanceX * distanceX + distanceY * distanceY < radius * radius) return false
      }
    }
    return true
  }
  insert({ x: bounds.x + nextFloat() * bounds.width, y: bounds.y + nextFloat() * bounds.height })
  while (active.length > 0) {
    let slot = Math.floor(nextFloat() * active.length)
    let origin = points[active[slot]]
    let placed = false
    for (let attempt = 0; attempt < tries; attempt++) {
      let angle = nextFloat() * Math.PI * 2
      let distance = radius * (1 + nextFloat())
      let candidate = { x: origin.x + Math.cos(angle) * distance, y: origin.y + Math.sin(angle) * distance }
      if (!fits(candidate)) continue
      insert(candidate)
      placed = true
      break
    }
    if (!placed) active.splice(slot, 1)
  }
  return points
}

const gradientAngles = new Array(16).fill(0).map((_, index) => (index / 16) * Math.PI * 2)

function sampleGradientNoise(hash: number, x: number, y: number): number {
  let x0 = Math.floor(x)
  let y0 = Math.floor(y)
  let fx = x - x0
  let fy = y - y0
  let ux = fade(fx)
  let uy = fade(fy)
  let g00 = cornerDot(hash, x0, y0, fx, fy)
  let g10 = cornerDot(hash, x0 + 1, y0, fx - 1, fy)
  let g01 = cornerDot(hash, x0, y0 + 1, fx, fy - 1)
  let g11 = cornerDot(hash, x0 + 1, y0 + 1, fx - 1, fy - 1)
  // Scale into [-1, 1]: gradient noise's natural range is about ±sqrt(2)/2.
  return Math.max(-1, Math.min(1, lerpValue(lerpValue(g00, g10, ux), lerpValue(g01, g11, ux), uy) * Math.SQRT2))
}

function cornerDot(hash: number, cellX: number, cellY: number, dx: number, dy: number): number {
  let corner = appendIntegerToHash(appendIntegerToHash(hash, cellX | 0), cellY | 0)
  let angle = gradientAngles[Math.floor(randomFloatFromState(corner) * 16) & 15]
  return Math.cos(angle) * dx + Math.sin(angle) * dy
}

function fade(value: number): number {
  return value * value * value * (value * (value * 6 - 15) + 10)
}

function lerpValue(from: number, to: number, amount: number): number {
  return from + (to - from) * amount
}
