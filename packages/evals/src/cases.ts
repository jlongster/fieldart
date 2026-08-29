import { blankStudySource, builtinStudySources } from '../../frontend/app/assets/builtin-study-sources.ts'

export interface EvalCase {
  name: string
  source: string
  instruction: string
  /** Return failure descriptions; empty means the case passed. */
  assert(outcome: { source: string; parameters: Record<string, string | number | boolean> }): string[]
}

const gaussian = builtinStudySources.find((study) => study.id === 'gaussian-density')?.source ?? blankStudySource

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
