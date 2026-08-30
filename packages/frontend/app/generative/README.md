# Fieldnote Generative API

Fieldnote studies are ordinary TypeScript programs composed from small pure functions.

```ts
import {
  color,
  composeScene,
  inset,
  mapAttributes,
  randomFor,
  rectangle,
  rectangleLayer,
  scene,
  subdivideRectangle,
} from '../generative/index.ts'

let regions = subdivideRectangle(rectangle(0.1, 0.1, 0.8, 0.8), {
  seed,
  maxDepth: depth,
  shouldSplit: (element) => randomFor(seed, element.id).boolean(0.8),
})

let geometry = inset(regions, gap)
let styled = mapAttributes(geometry, (element) => ({
  fill: element.attributes.depth % 2 ? '#c6573d' : '#22211c',
}))

return composeScene(scene({ background: '#f3edda' }), [
  { rectangles: rectangleLayer(styled, { color: (element) => color(element.attributes.fill) }) },
])
```

## Modules

- `random` — seeded streams and stable addressed namespaces
- `math` — interpolation, remapping, smoothing, Gaussian functions, coverage curves
- `color` — parsing, alpha, interpolation, and palettes
- `geometry` — points, rectangles, centers, area, inset, scale, translate, rotate
- `collections` — immutable map, filter, sort, combine, geometry and attribute transforms
- `fields` — scalar/vector fields, Gaussian/radial fields, field mapping and combination
- `sampling` — deterministic field-weighted point sampling inside element collections
- `subdivide` — deterministic recursive rectangle subdivision with stable IDs and attributes
- `transforms` — collection-level geometry transforms
- `scene` — point, rectangle, and path appearance mappings plus scene composition
- `signals` — dynamic values evaluated from normalized progress, arc length, index, and count
- `lines` — line, circle, spiral, box, square, wave, zigzag, Lissajous, weighted composition, transforms, and repetition
- `noise` — seeded gradient noise, fbm, vector noise, curl fields, Poisson-disc sampling
- `flow` — streamline tracing through vector fields, polyline parametric lines
- `brushes` — dynamic round, spray, bristle, stipple-fill, and combined brushes (dot-stamping)
- `strokes` — GPU brush strokes with width/color signals, taper, dry-brush grain, wet edges; filled polygons, regular polygons, organic blobs
- `post` — dither, chromatic aberration, grain, vignette, and contrast effects
- `art` — terse construction → brush/stroke → post artwork builder

Marks support `blend: 'multiply'` so overlapping ink darkens like real media.

## Parametric Artwork

Every parameter may be a constant or a function of progress:

```ts
let motif = combineLines(
  [circle(p => 0.08 + p.t * 0.03), 1],
  [zigzag(0.02, 9), p => 0.3 + p.t * 0.7],
)

return art()
  .paper('#f3edda')
  .frame({ scale: 1.08 })
  .repeat(motif, {
    count: 18,
    along: transformLine(spiral(p => 0.06 + p.t * 0.34, 3), {
      translate: { x: 0.5, y: 0.5 },
    }),
    scale: p => 0.55 + p.t * 0.65,
    rotate: oscillate(2, 0.35),
  })
  .brush(
    roundBrush({
      size: p => 0.001 + Math.sin(p.t * Math.PI) * 0.002,
      spacing: p => 0.001 + p.t * 0.0015,
      color: p => p.t < 0.55 ? '#191816' : '#c6573d',
    }),
    sprayBrush({ spread: p => 0.003 + p.t * 0.01 }),
  )
  .post(
    grain(0.025),
    chromaticAberration(0.0012),
    dither(0.18),
    contrast(1.06),
    vignette(0.08),
  )
  .build({ samples: 720, seed: 'twirl-001' })
```

`Progress` contains `t`, `length`, `totalLength`, `index`, and `count`. Weighted line
composition accepts up to five lines. Repetition places a complete constructed shape along
another parametric line and may dynamically control scale and rotation at every placement.

World coordinates are isotropic: one unit in `x` equals one unit in `y` regardless of paper
aspect ratio. `.frame({ scale })` uniformly fits the construction, while an explicit
`.frame({ scale: { x, y } })` is required for intentional non-uniform distortion.
The default camera is centered at `{ x: 0, y: 0 }`. Artwork using page coordinates from
`0` through `1` should explicitly use `.frame({ center: { x: 0.5, y: 0.5 } })`.

For temporary browser evaluation, losslessly compress a complete JavaScript module with Fieldnote's
`encodeSource()` helper and place the resulting `d1.` value in the page's `source` query parameter.
Raw JavaScript is also accepted; Fieldnote immediately compresses it and redirects to the canonical
`d1.` URL before evaluation. Fieldnote never fetches source URLs. Query previews are evaluated
through `ArtworkRuntime` and are never persisted.
An optional `name` query parameter provides display metadata, such as
`name=Gaussian+density`; Fieldnote renders it as `Study: Gaussian density` in the header.
The read-only code inspector can format source with Prettier at print width 80; formatting
re-evaluates the module and replaces the compressed `source` value in the current URL. Selecting
source reveals a gutter action on the first selected line for copying agent-oriented context.

## Shape Stacks

Use `stackLines()` when one shape should define the footprint and later shapes should only
deform it:

```ts
let shape = stackLines(
  circle(circleSize),
  modifier(zigzag(0.2, frequency), {
    size: zigzagSize,
    weight: zigzagWeight,
  }),
  modifier(wave(0.15, 6), {
    size: waveSize,
    weight: p => waveWeight * Math.sin(p.t * Math.PI),
  }),
)
```

The first line is the base and solely determines final bounds. Each modifier contributes its
deviation from its own start-to-end baseline. The result is normalized back into the base
bounds, so modifier size and weight alter the internal contour without changing width or
height. Modifier displacement is zero at both endpoints, preserving closed base shapes.

`combineLines()` remains available for raw coordinate addition when changing overall extent is
intentional.

## Ribbon Construction And Instances

`ribbon(line, { width })` gives an invisible line a fillable transverse envelope. Use
`repeatInstances()` or the attribute-aware `.repeat()` form to create stable instances with
per-instance attributes and transforms. `stippleBrush()` samples candidates inside each ribbon
and receives `{ path, across, instance }`, so mark density can depend on both path progress and
repeat metadata.

## Invariants

- Utilities are pure and return new values.
- Element IDs remain stable unless an operation explicitly creates new elements.
- Randomness is addressed by seed, element ID, and purpose rather than global call order.
- Geometry stays normalized and renderer-independent.
- Appearance functions may derive values from any element attribute.
- Studies return a backend-neutral `Scene`; the shared WebGL renderer handles display and export.
