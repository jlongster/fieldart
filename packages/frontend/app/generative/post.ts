import type { PostEffect, Scene } from './types.ts'

export const dither = (strength = 1, scale = 1): PostEffect => ({ kind: 'dither', strength, scale })
export const chromaticAberration = (amount = 0.003, angle = 0): PostEffect => ({ kind: 'chromatic-aberration', amount, angle })
/** Film grain strength: 0 is off; keep subtle (<= 0.06). */
export const grain = (amount = 0.08, scale = 1, seed = 1): PostEffect => ({ kind: 'grain', amount, scale, seed })
/** Edge darkening strength: 0 is off, 1 fully black edges. */
export const vignette = (amount = 0.2, softness = 0.5): PostEffect => ({ kind: 'vignette', amount, softness })
/**
 * Contrast MULTIPLIER around mid-gray: 1 is neutral (unlike the other
 * effects, 0 is not!), 1.1 is a subtle boost, below 1 flattens toward gray.
 */
export const contrast = (amount = 1): PostEffect => ({ kind: 'contrast', amount })

export function post(scene: Scene, ...effects: PostEffect[]): Scene {
  return { ...scene, effects: [...scene.effects, ...effects] }
}
