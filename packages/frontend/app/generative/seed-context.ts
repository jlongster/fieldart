let artworkSeed = 'art'

export function currentArtworkSeed() {
  return artworkSeed
}

export function withArtworkSeed<Value>(seed: string, operation: () => Value): Value {
  let previous = artworkSeed
  artworkSeed = seed
  try {
    return operation()
  } finally {
    artworkSeed = previous
  }
}
