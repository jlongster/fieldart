# Artwork Color System

The UI color system derives a light or dark theme from the rendered artwork while keeping the authored palettes easy to inspect and tune.

## Flow

1. The WebGL renderer samples a 6 by 8 grid from the rendered canvas and deduplicates the sampled RGB colors with counts.
2. `deriveArtworkTheme()` uses count-weighted relative luminance to select the light or dark palette.
3. `lightPalette()` and `darkPalette()` define every primitive token as an explicit `{ l, c, h }` OKLCH object.
4. `analyzeArtworkTint()` converts samples to Oklab and measures both temperature on its blue-yellow opponent axis and count-weighted mean chroma. Negative temperatures are cool, positive values are warm, and zero is neutral.
5. Sample chroma increases the configured tint strength from 1x for neutral artwork to 2x at the chroma reference. The authored palettes already contain their intended warmth, so `biasOklchTemperature()` still leaves warm and neutral artwork unchanged, but preserves each token's lightness and interpolates cool artwork toward a configurable cool anchor in Cartesian Oklab. Light and dark palettes have separate bias settings.
6. The adjusted palette is serialized to `oklch()` strings and installed as `--gray-*`, `--red-*`, and `--amber-*` variables on the document root.
7. `styles.css` maps those primitives to a small semantic API such as `--surface-background`, `--text-primary`, and `--border-default`.

The light and dark semantic mappings live in `semanticColorMappings`. Runtime theme application and the Colors devtool both use this same structure; semantic color mappings are not duplicated in CSS.

The Colors devtool panel displays and edits the full base palette before temperature tinting. Palette overrides include lightness, chroma, and hue, are stored separately for light and dark mode, then flow through the normal temperature transform before being applied to the app. Cool-target controls keep their preview lightness locked.

## Files

- `artwork-theme.ts`: mode selection, static palettes, bias configuration, and CSS serialization.
- `artwork-tint.ts`: temperature analysis and the configurable Oklab temperature transform.
- `artwork-theme.test.ts`: palette, temperature, and mode-selection tests.

Tune base colors in the expanded palette objects. Tune cool-target strength, hue, and chroma through `defaultThemeConfiguration` or the Colors devtool.
