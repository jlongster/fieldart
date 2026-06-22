import type { Collection, Element, ValueSource } from './types.ts'

export function elements<Geometry, Attributes extends Record<string, unknown>>(
  values: ReadonlyArray<{ id: string; geometry: Geometry; attributes: Attributes }>,
): Collection<Geometry, Attributes> {
  return values.map((value) => ({ id: value.id, geometry: value.geometry, attributes: { ...value.attributes } }))
}

export function mapElements<Geometry, Attributes extends Record<string, unknown>, NextGeometry, NextAttributes extends Record<string, unknown>>(
  collection: Collection<Geometry, Attributes>,
  transform: (element: Element<Geometry, Attributes>, index: number) => Element<NextGeometry, NextAttributes>,
): Collection<NextGeometry, NextAttributes> {
  return collection.map(transform)
}

export function mapGeometry<Geometry, Attributes extends Record<string, unknown>>(
  collection: Collection<Geometry, Attributes>,
  transform: (geometry: Geometry, element: Element<Geometry, Attributes>, index: number) => Geometry,
): Collection<Geometry, Attributes> {
  return collection.map((element, index) => ({ ...element, geometry: transform(element.geometry, element, index) }))
}

export function mapAttributes<Geometry, Attributes extends Record<string, unknown>, Extra extends Record<string, unknown>>(
  collection: Collection<Geometry, Attributes>,
  transform: (element: Element<Geometry, Attributes>, index: number) => Extra,
): Collection<Geometry, Attributes & Extra> {
  return collection.map((element, index) => ({ ...element, attributes: { ...element.attributes, ...transform(element, index) } }))
}

export function filterElements<Geometry, Attributes extends Record<string, unknown>>(
  collection: Collection<Geometry, Attributes>,
  predicate: (element: Element<Geometry, Attributes>, index: number) => boolean,
): Collection<Geometry, Attributes> {
  return collection.filter(predicate)
}

export function sortElements<Geometry, Attributes extends Record<string, unknown>>(
  collection: Collection<Geometry, Attributes>,
  compare: (first: Element<Geometry, Attributes>, second: Element<Geometry, Attributes>) => number,
): Collection<Geometry, Attributes> {
  return [...collection].sort(compare)
}

export function combine<Geometry, Attributes extends Record<string, unknown>>(
  ...collections: Array<Collection<Geometry, Attributes>>
): Collection<Geometry, Attributes> {
  return collections.flat()
}

export function resolveValue<ElementType, Value>(source: ValueSource<ElementType, Value>, element: ElementType, index: number): Value {
  return typeof source === 'function' ? (source as (element: ElementType, index: number) => Value)(element, index) : source
}
