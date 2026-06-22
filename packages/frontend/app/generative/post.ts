import type { PostEffect, Scene } from './types.ts'

export const dither = (strength = 1, scale = 1): PostEffect => ({ kind: 'dither', strength, scale })
export const chromaticAberration = (amount = 0.003, angle = 0): PostEffect => ({ kind: 'chromatic-aberration', amount, angle })
export const grain = (amount = 0.08, scale = 1, seed = 1): PostEffect => ({ kind: 'grain', amount, scale, seed })
export const vignette = (amount = 0.2, softness = 0.5): PostEffect => ({ kind: 'vignette', amount, softness })
export const contrast = (amount = 1): PostEffect => ({ kind: 'contrast', amount })

export function post(scene: Scene, ...effects: PostEffect[]): Scene {
  return { ...scene, effects: [...scene.effects, ...effects] }
}
