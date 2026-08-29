export type StudyParameterValue = string | number | boolean
import { isColor } from './generative/color.ts'
export type StudyParameters = Record<string, StudyParameterValue>

export interface NumberParameterDefinition {
  type: 'number' | 'integer'
  label: string
  description: string
  group: string
  default: number
  minimum: number
  maximum: number
  step: number
  sweep?: boolean
}

export interface StringParameterDefinition {
  type: 'string' | 'color'
  label: string
  description: string
  group: string
  default: string
  pattern?: string
}

export interface BooleanParameterDefinition {
  type: 'boolean'
  label: string
  description: string
  group: string
  default: boolean
}

export type StudyParameterDefinition = NumberParameterDefinition | StringParameterDefinition | BooleanParameterDefinition
export type StudyParameterDefinitions<Parameters extends StudyParameters> = {
  [Key in keyof Parameters]: StudyParameterDefinition
}

export interface StudyDefinition<Parameters extends StudyParameters = StudyParameters> {
  id: string
  version: number
  number: string
  title: string
  shortTitle: string
  description: string
  concepts: string[]
  defaults: Parameters
  parameters: StudyParameterDefinitions<Parameters>
  parse(value: unknown): Parameters
}

/** Models often send numbers and booleans as strings; coerce them by definition type. */
export function coercePromptParameter(value: string | number | boolean, definition: StudyParameterDefinition | undefined): string | number | boolean {
  if (!definition || typeof value !== 'string') return value
  if (definition.type === 'boolean') {
    if (value === 'true') return true
    if (value === 'false') return false
    return value
  }
  if (definition.type === 'number' || definition.type === 'integer') {
    let parsed = Number(value)
    return Number.isFinite(parsed) && value.trim() !== '' ? parsed : value
  }
  return value
}

/** Validate one model-supplied parameter value against its definition. Throws with a model-facing message. */
export function validatePromptParameter(key: string, value: string | number | boolean, definition: StudyParameterDefinition | undefined) {
  if (!definition) throw new Error(`Unknown artwork parameter: ${key}`)
  if (definition.type === 'boolean') {
    if (typeof value !== 'boolean') throw new Error(`Parameter ${key} must be a boolean`)
    return
  }
  if (definition.type === 'string' || definition.type === 'color') {
    if (typeof value !== 'string') throw new Error(`Parameter ${key} must be a string`)
    if (definition.type === 'color' && !isColor(value)) throw new Error(`Parameter ${key} must be a valid color`)
    if (definition.pattern && !new RegExp(definition.pattern).test(value)) throw new Error(`Parameter ${key} has an invalid format`)
    return
  }
  if (!('minimum' in definition) || !('maximum' in definition)) throw new Error(`Parameter ${key} is not numeric`)
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`Parameter ${key} must be a finite number`)
  if (definition.type === 'integer' && !Number.isInteger(value)) throw new Error(`Parameter ${key} must be an integer`)
  if (value < definition.minimum || value > definition.maximum) {
    throw new Error(`Parameter ${key} must be from ${definition.minimum} through ${definition.maximum}`)
  }
}

export function parseParameters<Parameters extends StudyParameters>(
  definitions: StudyParameterDefinitions<Parameters>,
  defaults: Parameters,
  value: unknown,
): Parameters {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError('parameters must be an object')
  }
  let input = value as Record<string, unknown>
  let result = { ...defaults }
  for (let key of Object.keys(definitions) as Array<keyof Parameters & string>) {
    if (input[key] === undefined) continue
    let definition = definitions[key]
    let next = input[key]
    if (definition.type === 'boolean') {
      if (typeof next !== 'boolean') throw new TypeError(`${key} must be a boolean`)
      result[key] = next as Parameters[typeof key]
      continue
    }
    if (definition.type === 'string' || definition.type === 'color') {
      if (typeof next !== 'string') throw new TypeError(`${key} must be a string`)
      if (definition.type === 'color' && !isColor(next)) throw new TypeError(`${key} must be a valid color`)
      if (definition.pattern && !new RegExp(definition.pattern).test(next)) {
        throw new TypeError(`${key} has an invalid format`)
      }
      result[key] = next as Parameters[typeof key]
      continue
    }
    if (typeof next !== 'number' || !Number.isFinite(next)) {
      throw new TypeError(`${key} must be a finite number`)
    }
    if (!('minimum' in definition) || !('maximum' in definition)) {
      throw new TypeError(`${key} is not numeric`)
    }
    if (next < definition.minimum || next > definition.maximum) {
      throw new RangeError(`${key} must be from ${definition.minimum} through ${definition.maximum}`)
    }
    result[key] = (definition.type === 'integer' ? Math.round(next) : next) as Parameters[typeof key]
  }
  return result
}
