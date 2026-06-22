export interface ScreenResolution {
  cssWidth: number
  cssHeight: number
  pixelRatio: number
  pixelWidth: number
  pixelHeight: number
}

export function getScreenPixelRatio(view: Pick<Window, 'devicePixelRatio'> = window): number {
  let ratio = view.devicePixelRatio
  return Number.isFinite(ratio) && ratio > 0 ? ratio : 1
}

export function resolveScreenResolution(
  cssWidth: number,
  cssHeight: number,
  pixelRatio = getScreenPixelRatio(),
): ScreenResolution {
  return {
    cssWidth,
    cssHeight,
    pixelRatio,
    pixelWidth: Math.max(1, Math.round(cssWidth * pixelRatio)),
    pixelHeight: Math.max(1, Math.round(cssHeight * pixelRatio)),
  }
}

export function observeScreenPixelRatio(
  callback: (pixelRatio: number) => void,
  signal: AbortSignal,
): void {
  let ratio = getScreenPixelRatio()
  let query: MediaQueryList | undefined

  function watch() {
    query?.removeEventListener('change', handleChange)
    query = matchMedia(`(resolution: ${ratio}dppx)`)
    query.addEventListener('change', handleChange, { signal })
  }

  function handleChange() {
    let next = getScreenPixelRatio()
    if (next === ratio) return
    ratio = next
    callback(next)
    watch()
  }

  watch()
}
