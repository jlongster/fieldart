const storageKey = 'fieldnote-artwork-session'

interface StoredArtworkSession {
  sessionID: string
  source: string
}

export function artworkSession(source: string) {
  let stored = readSession()
  if (!stored || stored.source !== source) return undefined
  return stored.sessionID
}

export function storeArtworkSession(sessionID: string, source: string) {
  sessionStorage.setItem(storageKey, JSON.stringify({ sessionID, source } satisfies StoredArtworkSession))
}

export function updateArtworkSessionSource(source: string) {
  let stored = readSession()
  if (stored) storeArtworkSession(stored.sessionID, source)
}

export function reconcileArtworkSession(source: string) {
  let stored = readSession()
  if (stored && stored.source !== source) clearArtworkSession()
}

export function clearArtworkSession() {
  sessionStorage.removeItem(storageKey)
}

function readSession(): StoredArtworkSession | undefined {
  let value = sessionStorage.getItem(storageKey)
  if (!value) return undefined
  try {
    let parsed = JSON.parse(value) as Partial<StoredArtworkSession>
    if (typeof parsed.sessionID === 'string' && typeof parsed.source === 'string') return parsed as StoredArtworkSession
  } catch { /* discard malformed tab state */ }
  clearArtworkSession()
  return undefined
}
