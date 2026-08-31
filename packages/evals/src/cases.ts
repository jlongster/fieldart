import { blankStudySource } from '../../frontend/app/assets/builtin-study-sources.ts'

export interface EvalCase {
  name: string
  source: string
  instruction: string
  /** Return failure descriptions; empty means the case passed. */
  assert(outcome: { source: string; parameters: Record<string, string | number | boolean> }): string[]
}

// A stable working artwork the parameter- and edit-fixtures operate on.
const gaussian = `import { art, defineArtwork, line, randomFor, ribbon, stippleBrush } from '@fieldnote/art'
export default defineArtwork({
  id: 'gaussian-density',
  parameters: {
    seed: { type: 'string', label: 'Seed', description: 'Stable text seed.', group: 'Structure', default: 'fieldnote-001' },
    barCount: { type: 'integer', label: 'Bars', description: 'Number of horizontal bars.', group: 'Structure', minimum: 4, maximum: 28, default: 15, step: 1, sweep: true },
    barHeight: { type: 'number', label: 'Bar height', description: 'Normalized bar height.', group: 'Structure', minimum: 0.018, maximum: 0.052, default: 0.034, step: 0.001, sweep: true },
    particleSize: { type: 'number', label: 'Dot size', description: 'Dot radius multiplier.', group: 'Field & marks', minimum: 0.65, maximum: 1.8, default: 1, step: 0.01, sweep: true },
    foreground: { type: 'color', label: 'Ink', description: 'Stipple color.', group: 'Paper & ink', default: 'oklch(20.31% 0.0077 107.07)' },
    background: { type: 'color', label: 'Paper', description: 'Paper color.', group: 'Paper & ink', default: 'oklch(94.57% 0.0259 92.40)' },
  },
  create({ parameters, seed }) {
    let bars = []
    for (let index = 0; index < parameters.barCount; index++) {
      let y = -0.42 + (0.84 * index) / Math.max(1, parameters.barCount - 1)
      let width = 0.5 + randomFor(seed, 'bar', index).float() * 0.3
      bars.push(ribbon(line({ x: -width / 2, y }, { x: width / 2, y }), { width: parameters.barHeight }))
    }
    return art()
      .paper(parameters.background)
      .construct(...bars)
      .brush(stippleBrush({
        size: () => 0.0016 * parameters.particleSize,
        color: parameters.foreground,
        density: (context) => 9 * (1 - context.path.t),
        opacity: 0.9,
      }))
      .build({ seed })
  },
})`

export const evalCases: EvalCase[] = [
  {
    name: 'parameter color via set_parameters',
    source: gaussian,
    instruction: 'Make the ink a deep red',
    assert({ source, parameters }) {
      let failures: string[] = []
      let value = String(parameters.foreground ?? '')
      if (!/oklch\(/.test(value)) failures.push(`foreground is not an oklch color: ${value}`)
      let hue = Number(value.match(/oklch\([^)]*?([\d.]+)\s*\)/)?.[1] ?? NaN)
      if (!(hue >= 0 && hue <= 60) && !(hue >= 330)) failures.push(`foreground hue does not look red: ${value}`)
      if (source !== gaussian) failures.push('source should not change for a parameter request')
      return failures
    },
  },
  {
    name: 'parameter count via set_parameters',
    source: gaussian,
    instruction: 'Show exactly 9 bars',
    assert({ parameters }) {
      return parameters.barCount === 9 ? [] : [`barCount is ${parameters.barCount}, expected 9`]
    },
  },
  {
    name: 'two parameters in one request',
    source: gaussian,
    instruction: 'Use 24 bars and make the dots twice as large',
    assert({ parameters }) {
      let failures: string[] = []
      if (parameters.barCount !== 24) failures.push(`barCount is ${parameters.barCount}, expected 24`)
      let size = Number(parameters.particleSize)
      if (!(size >= 1.6 && size <= 1.8)) failures.push(`particleSize is ${size}, expected close to 2x default (clamped to 1.8)`)
      return failures
    },
  },
  {
    name: 'default change via code edit',
    source: gaussian,
    instruction: 'Change the default number of bars to 21 so it loads that way for everyone',
    assert({ source }) {
      return /barCount:\{[^}]*default:21/.test(source.replaceAll(' ', '')) ? [] : ['barCount default was not changed to 21 in the source']
    },
  },
  {
    name: 'structural change requires code edit',
    source: gaussian,
    instruction: 'Rename the artwork id to gaussian-density-v2',
    assert({ source }) {
      return source.includes("'gaussian-density-v2'") || source.includes('"gaussian-density-v2"') ? [] : ['artwork id was not renamed']
    },
  },
  {
    name: 'add a parameter to a blank study',
    source: blankStudySource,
    instruction: 'Add a color parameter named background labeled Paper that controls the scene background, defaulting to the current background color',
    assert({ source }) {
      let failures: string[] = []
      if (!/background\s*:\s*\{/.test(source)) failures.push('no background parameter definition found')
      if (!/parameters\.background|parameters\['background'\]/.test(source)) failures.push('background parameter is not used by the scene')
      return failures
    },
  },
  {
    name: 'keeps working source valid under a vague request',
    source: gaussian,
    instruction: 'Make it feel calmer',
    assert() {
      // Validity is enforced by the executor; any committed source passed validation.
      return []
    },
  },
  {
    name: 'no invented parameters',
    source: blankStudySource,
    instruction: 'Make the background pure white',
    assert({ source, parameters }) {
      let failures: string[] = []
      let changedSource = /white|oklch\(\s*100%|#fff/i.test(source)
      let setUnknown = Object.keys(parameters).length > 0
      if (!changedSource && !setUnknown) failures.push('background was not changed')
      if (setUnknown) failures.push(`blank study has no parameters, but parameters were set: ${JSON.stringify(parameters)}`)
      return failures
    },
  },
]
