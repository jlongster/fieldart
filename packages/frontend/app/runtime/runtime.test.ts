import { describe, expect, test } from 'bun:test'

import { stripTypes } from './browser-module-loader.ts'

describe('stripTypes', () => {
  test('erases the TypeScript reflexes models slip into artwork source', async () => {
    expect(await stripTypes("let blend = 'multiply' as const")).toBe("let blend = 'multiply' ")
    expect(await stripTypes('const marks: ReturnType<typeof Object>[] = []')).toBe('const marks = []')
    expect(await stripTypes('let f = (a: number): number => a')).toBe('let f = (a) => a')
  })

  test('returns plain JavaScript untouched and falls back on transform errors', async () => {
    let source = "import { scene } from '@fieldnote/art'\nexport default scene"
    expect(await stripTypes(source)).toBe(source)
    let broken = 'const x ='
    expect(await stripTypes(broken)).toBe(broken)
  })
})

import { scene } from '../generative/scene.ts'
import type { Scene } from '../generative/types.ts'
import { defineArtwork } from './artwork.js'
import {
  ArtworkRuntime,
  type ArtworkModule,
  type ArtworkModuleLoader,
  type LoadSourceRequest,
} from './runtime.ts'

const radius = {
  type: 'number' as const,
  label: 'Radius',
  description: 'Circle radius.',
  group: 'Shape',
  default: 0.15,
  minimum: 0.05,
  maximum: 0.4,
  step: 0.01,
}

function artwork(options: {
  id?: string
  parameters?: Record<string, typeof radius>
  render?: (radius: number) => Scene
  onSetup?: () => void
  onDispose?: () => void
} = {}) {
  return defineArtwork({
    id: options.id ?? 'circle-study',
    parameters: options.parameters ?? { radius },
    setup() {
      options.onSetup?.()
      return {
        render(frame) {
          return options.render?.(Number(frame.parameters.radius)) ?? scene({ width: 1, height: 1 })
        },
        dispose: options.onDispose,
      }
    },
  })
}

function loaderFor(modules: Map<string, ArtworkModule>, disposed: string[] = []): ArtworkModuleLoader {
  return async (request) => {
    let module = modules.get(request.source)
    if (!module) throw new Error(`Unknown source: ${request.source}`)
    return { module, dispose: () => disposed.push(request.source) }
  }
}

describe('ArtworkRuntime', () => {
  test('loads, evaluates, and promotes a revision', async () => {
    let runtime = new ArtworkRuntime({
      loadModule: loaderFor(new Map([['first', { default: artwork() }]])),
    })

    let result = await runtime.loadSource({ source: 'first', revision: 1, filename: 'first.js' })

    expect(result.accepted).toBe(true)
    expect(result.scene).toEqual(scene({ width: 1, height: 1 }))
    expect(runtime.getStatus()).toEqual({ state: 'running', revision: 1 })
    expect(runtime.getParameters()).toEqual({ radius: 0.15 })
    expect(runtime.getDiagnostics()).toEqual([])
  })

  test('keeps the last-known-good revision when a candidate fails', async () => {
    let disposed: string[] = []
    let runtime = new ArtworkRuntime({
      loadModule: loaderFor(new Map([
        ['good', { default: artwork() }],
        ['bad', { default: { id: 'not-branded' } }],
      ]), disposed),
    })
    await runtime.loadSource({ source: 'good', revision: 1 })
    let previous = runtime.getScene()

    let result = await runtime.loadSource({ source: 'bad', revision: 2, filename: 'bad.js' })

    expect(result.accepted).toBe(false)
    expect(result.diagnostic?.kind).toBe('contract')
    expect(runtime.getScene()).toBe(previous)
    expect(runtime.getStatus()).toEqual({ state: 'error', failedRevision: 2, runningRevision: 1 })
    expect(disposed).toEqual(['bad'])
  })

  test('atomically disposes the previous lifecycle after promotion', async () => {
    let events: string[] = []
    let disposed: string[] = []
    let runtime = new ArtworkRuntime({
      loadModule: loaderFor(new Map([
        ['one', { default: artwork({ id: 'one', onDispose: () => events.push('dispose one') }) }],
        ['two', { default: artwork({ id: 'two', onSetup: () => events.push('setup two') }) }],
      ]), disposed),
    })
    await runtime.loadSource({ source: 'one', revision: 1 })

    await runtime.loadSource({ source: 'two', revision: 2 })

    expect(events).toEqual(['setup two', 'dispose one'])
    expect(disposed).toEqual(['one'])
  })

  test('reconciles compatible parameter values across definitions', async () => {
    let size = { ...radius, label: 'Size', default: 0.2 }
    let runtime = new ArtworkRuntime({
      loadModule: loaderFor(new Map([
        ['one', { default: artwork() }],
        ['two', { default: artwork({ parameters: { radius: size, spacing: radius } }) }],
      ])),
    })
    await runtime.loadSource({ source: 'one', revision: 1 })
    runtime.setParameters({ radius: 0.3 })

    await runtime.loadSource({ source: 'two', revision: 2 })

    expect(runtime.getParameters()).toEqual({ radius: 0.3, spacing: 0.15 })
  })

  test('restarts setup while preserving the loaded module and parameters', async () => {
    let setups = 0
    let disposals = 0
    let disposedModules: string[] = []
    let runtime = new ArtworkRuntime({
      loadModule: loaderFor(new Map([
        ['one', { default: artwork({ onSetup: () => setups++, onDispose: () => disposals++ }) }],
      ]), disposedModules),
    })
    await runtime.loadSource({ source: 'one', revision: 1 })
    runtime.setParameters({ radius: 0.25 })

    runtime.restart()

    expect(setups).toBe(2)
    expect(disposals).toBe(1)
    expect(disposedModules).toEqual([])
    expect(runtime.getParameters()).toEqual({ radius: 0.25 })
    runtime.dispose()
    expect(disposedModules).toEqual(['one'])
  })

  test('ignores a stale load that resolves after a newer revision', async () => {
    let resolveFirst: ((module: ArtworkModule) => void) | undefined
    let disposed: number[] = []
    let loadModule: ArtworkModuleLoader = (request: LoadSourceRequest) => {
      if (request.revision === 1) {
        return new Promise((resolve) => {
          resolveFirst = (module) => resolve({ module, dispose: () => disposed.push(1) })
        })
      }
      return Promise.resolve({
        module: { default: artwork({ id: 'newer' }) },
        dispose: () => disposed.push(2),
      })
    }
    let runtime = new ArtworkRuntime({ loadModule })

    let first = runtime.loadSource({ source: 'one', revision: 1 })
    let second = await runtime.loadSource({ source: 'two', revision: 2 })
    resolveFirst!({ default: artwork({ id: 'older' }) })
    let stale = await first

    expect(second.accepted).toBe(true)
    expect(stale.accepted).toBe(false)
    expect(runtime.getStatus()).toEqual({ state: 'running', revision: 2 })
    expect(disposed).toEqual([1])
  })

  test('preserves the previous scene when a later frame fails validation', async () => {
    let renders = 0
    let valid = scene({ width: 1, height: 1 })
    let runtime = new ArtworkRuntime({
      loadModule: loaderFor(new Map([
        ['one', {
          default: artwork({
            render: () => {
              renders++
              if (renders === 1) return valid
              return { ...valid, width: Number.NaN }
            },
          }),
        }],
      ])),
    })
    await runtime.loadSource({ source: 'one', revision: 1 })

    let result = runtime.frame(100)

    expect(result).toBe(valid)
    expect(runtime.getDiagnostics()[0]?.kind).toBe('render')
    expect(runtime.getStatus()).toEqual({ state: 'error', failedRevision: 1, runningRevision: 1 })
  })
})
