/// <reference lib="webworker" />

import { GeneratedArtwork } from './assets/generated-artwork.ts'
import { WebGlSceneRenderer } from './assets/webgl-scene.ts'
import type { ArtworkWorkerRequest, ArtworkWorkerResponse } from './artwork-worker-protocol.ts'
import type { Scene } from './generative/types.ts'

let artwork = new GeneratedArtwork()
let canvas: OffscreenCanvas | undefined
let renderer: WebGlSceneRenderer | undefined
let scene: Scene | undefined

globalThis.onmessage = async (event: MessageEvent<ArtworkWorkerRequest>) => {
  let message = event.data
  try {
    if (message.type === 'initialize') {
      canvas = message.canvas
      renderer = new WebGlSceneRenderer(canvas)
      respond({ type: 'ready' })
      return
    }
    if (!renderer || !canvas) throw new Error('Rendering worker is not initialized')
    if (message.type === 'load') {
      let evaluationStart = performance.now()
      let result = await artwork.load(message.source)
      let evaluationMs = performance.now() - evaluationStart
      if (!result.accepted || !result.scene) throw new Error(result.diagnostic?.message ?? 'Artwork source was not accepted')
      scene = result.scene
      let timing = timedRender(renderer, scene, evaluationMs)
      let definition = artwork.getDefinition()!
      respond({
        type: 'loaded',
        requestId: message.requestId,
        descriptor: { id: definition.id, apiVersion: definition.apiVersion, parameters: definition.parameters },
        parameters: { ...(artwork.getParameters() ?? {}) },
        colors: renderer.sampleColors(),
        timing,
      })
      return
    }
    if (message.type === 'parameters') {
      let evaluationStart = performance.now()
      scene = artwork.setParameters(message.parameters)
      let evaluationMs = performance.now() - evaluationStart
      let timing = timedRender(renderer, scene, evaluationMs)
      respond({ type: 'rendered', requestId: message.requestId, colors: renderer.sampleColors(), timing })
      return
    }
    if (message.type === 'new-seed') {
      let evaluationStart = performance.now()
      scene = artwork.newSeed()
      let evaluationMs = performance.now() - evaluationStart
      let timing = timedRender(renderer, scene, evaluationMs)
      respond({ type: 'rendered', requestId: message.requestId, colors: renderer.sampleColors(), timing })
      return
    }
    if (message.type === 'resize') {
      canvas.width = message.width
      canvas.height = message.height
      let timing = scene ? timedRender(renderer, scene, 0) : { evaluationMs: 0, renderMs: 0, marks: 0 }
      respond({ type: 'rendered', requestId: message.requestId, colors: scene ? renderer.sampleColors() : [], timing })
      return
    }
    if (message.type === 'capture') {
      respond({ type: 'blob', requestId: message.requestId, blob: await canvas.convertToBlob({ type: 'image/png' }) })
      return
    }
    let exportCanvas = new OffscreenCanvas(message.width, message.height)
    let exportRenderer = new WebGlSceneRenderer(exportCanvas)
    try {
      if (!scene) throw new Error('No artwork is available to export')
      exportRenderer.render(scene)
      respond({ type: 'blob', requestId: message.requestId, blob: await exportCanvas.convertToBlob({ type: 'image/png' }) })
    } finally {
      exportRenderer.dispose()
    }
  } catch (error) {
    respond({ type: 'error', requestId: 'requestId' in message ? message.requestId : undefined, message: error instanceof Error ? error.message : String(error) })
  }
}

function respond(message: ArtworkWorkerResponse) {
  globalThis.postMessage(message)
}

/** Export prints at 3300px wide; previews render at that scale and downsample so tone matches the print exactly. */
const exportWidth = 3300

function timedRender(renderer: WebGlSceneRenderer, scene: Scene, evaluationMs: number) {
  let start = performance.now()
  let canvas = renderer.canvas
  let factor = Math.min(6, Math.max(1, exportWidth / Math.max(1, canvas.width)))
  let target = factor > 1.05 ? { width: Math.round(canvas.width * factor), height: Math.round(canvas.height * factor) } : undefined
  let marks = renderer.render(scene, true, target)
  return { evaluationMs, renderMs: performance.now() - start, marks }
}
