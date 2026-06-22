import type { Rect, Vec2 } from './types.ts'

export const point = (x: number, y: number): Vec2 => ({ x, y })
export const rectangle = (x: number, y: number, width: number, height: number): Rect => ({ x, y, width, height })
export const rectArea = (rect: Rect): number => rect.width * rect.height
export const rectCenter = (rect: Rect): Vec2 => ({ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 })

export function insetRect(rect: Rect, amount: number): Rect {
  return {
    x: rect.x + amount,
    y: rect.y + amount,
    width: Math.max(0, rect.width - amount * 2),
    height: Math.max(0, rect.height - amount * 2),
  }
}

export function scaleRect(rect: Rect, amount: number, origin = rectCenter(rect)): Rect {
  return {
    x: origin.x + (rect.x - origin.x) * amount,
    y: origin.y + (rect.y - origin.y) * amount,
    width: rect.width * amount,
    height: rect.height * amount,
  }
}

export function translatePoint(value: Vec2, offset: Vec2): Vec2 {
  return { x: value.x + offset.x, y: value.y + offset.y }
}

export function rotatePoint(value: Vec2, angle: number, origin: Vec2 = { x: 0, y: 0 }): Vec2 {
  let cosine = Math.cos(angle)
  let sine = Math.sin(angle)
  let x = value.x - origin.x
  let y = value.y - origin.y
  return { x: origin.x + x * cosine - y * sine, y: origin.y + x * sine + y * cosine }
}
