import { Input } from '@base-ui/react/input'
import { Select } from '@base-ui/react/select'
import type { ReactNode } from 'react'
import { isOklchInSrgbGamut, maxSrgbChroma, oklchToHex, rgbToOklch, RGBA, rotateOklchHueInSrgb } from './color.ts'
import type { OklchColor } from './color.ts'
import type { HueStep } from './types.ts'
import { maxSrgbChromaPoint, okhslToOklch, okhsvToOklch, oklchToOkhsl, oklchToOkhsv } from './okhsl.ts'

const SIZE = 220
const ABSOLUTE_CHROMA_MAX = 0.35
const GAMUT_PATTERN_COLOR = 'var(--picker-gamut-pattern)'
const GAMUT_PATTERN_OPACITY = 0.44
const gamutShadeCache = new Map<string, GamutShadePaths>()
const gamutPlaneRenderers = new WeakMap<HTMLCanvasElement, {
  readonly gl: WebGL2RenderingContext
  readonly program: WebGLProgram
  readonly mode: WebGLUniformLocation
  readonly hue: WebGLUniformLocation
  readonly chroma: WebGLUniformLocation
}>()

const gamutVertexShader = `#version 300 es
in vec2 position;
out vec2 coordinate;
void main() {
  coordinate = position * 0.5 + 0.5;
  gl_Position = vec4(position, 0.0, 1.0);
}`

const gamutFragmentShader = `#version 300 es
precision highp float;
in vec2 coordinate;
out vec4 outputColor;
uniform int chartMode;
uniform float selectedHue;
uniform float selectedChroma;

float gammaEncode(float channel) {
  return channel <= 0.0031308
    ? 12.92 * channel
    : 1.055 * pow(channel, 1.0 / 2.4) - 0.055;
}

float toeInverse(float lightness) {
  const float k1 = 0.206;
  const float k2 = 0.03;
  const float k3 = (1.0 + k1) / (1.0 + k2);
  return lightness * (lightness + k1) / (k3 * (lightness + k2));
}

vec3 oklabToLinearRgb(float lightness, float chroma, float hue) {
  float a = chroma * cos(hue);
  float b = chroma * sin(hue);
  float lRoot = lightness + 0.3963377774 * a + 0.2158037573 * b;
  float mRoot = lightness - 0.1055613458 * a - 0.0638541728 * b;
  float sRoot = lightness - 0.0894841775 * a - 1.2914855480 * b;
  float l = lRoot * lRoot * lRoot;
  float m = mRoot * mRoot * mRoot;
  float s = sRoot * sRoot * sRoot;
  return vec3(
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s
  );
}

float maxSaturation(float a, float b) {
  float k0;
  float k1;
  float k2;
  float k3;
  float k4;
  vec3 weights;
  if (-1.88170328 * a - 0.80936493 * b > 1.0) {
    k0 = 1.19086277; k1 = 1.76576728; k2 = 0.59662641; k3 = 0.75515197; k4 = 0.56771245;
    weights = vec3(4.0767416621, -3.3077115913, 0.2309699292);
  } else if (1.81444104 * a - 1.19445276 * b > 1.0) {
    k0 = 0.73956515; k1 = -0.45954404; k2 = 0.08285427; k3 = 0.1254107; k4 = 0.14503204;
    weights = vec3(-1.2684380046, 2.6097574011, -0.3413193965);
  } else {
    k0 = 1.35733652; k1 = -0.00915799; k2 = -1.1513021; k3 = -0.50559606; k4 = 0.00692167;
    weights = vec3(-0.0041960863, -0.7034186147, 1.7076147010);
  }
  float saturation = k0 + k1 * a + k2 * b + k3 * a * a + k4 * a * b;
  float kl = 0.3963377774 * a + 0.2158037573 * b;
  float km = -0.1055613458 * a - 0.0638541728 * b;
  float ks = -0.0894841775 * a - 1.2914855480 * b;
  vec3 roots = vec3(1.0) + saturation * vec3(kl, km, ks);
  float f = dot(weights, roots * roots * roots);
  float first = dot(weights, 3.0 * vec3(kl, km, ks) * roots * roots);
  float second = dot(weights, 6.0 * vec3(kl * kl, km * km, ks * ks) * roots);
  return saturation - f * first / (first * first - 0.5 * f * second);
}

vec2 findCusp(float hue) {
  float a = cos(hue);
  float b = sin(hue);
  float saturation = maxSaturation(a, b);
  vec3 rgb = oklabToLinearRgb(1.0, saturation, hue);
  float lightness = pow(1.0 / max(max(rgb.r, rgb.g), rgb.b), 1.0 / 3.0);
  return vec2(lightness, lightness * saturation);
}

vec2 okhsvToOklch(float saturation, float brightness, float hue) {
  vec2 edge = findCusp(hue);
  float maximumS = edge.y / edge.x;
  float maximumT = edge.y / (1.0 - edge.x);
  const float baseSaturation = 0.5;
  float k = 1.0 - baseSaturation / maximumS;
  float denominator = baseSaturation + maximumT - maximumT * k * saturation;
  float valueLightness = 1.0 - saturation * baseSaturation / denominator;
  float valueChroma = saturation * maximumT * baseSaturation / denominator;
  float lightness = brightness * valueLightness;
  float chroma = brightness * valueChroma;
  float toedValueLightness = toeInverse(valueLightness);
  float toedValueChroma = valueChroma * toedValueLightness / max(valueLightness, 0.000001);
  float nextLightness = toeInverse(lightness);
  chroma = chroma * nextLightness / max(lightness, 0.000001);
  lightness = nextLightness;
  vec3 rgb = oklabToLinearRgb(toedValueLightness, toedValueChroma, hue);
  float scale = pow(1.0 / max(max(rgb.r, rgb.g), max(rgb.b, 0.000001)), 1.0 / 3.0);
  return vec2(lightness * scale, chroma * scale);
}

bool inGamut(float lightness, float chroma, float hue) {
  vec3 rgb = oklabToLinearRgb(lightness, chroma, hue);
  return all(greaterThanEqual(rgb, vec3(-0.000001))) && all(lessThanEqual(rgb, vec3(1.000001)));
}

float maximumChroma(float lightness, float hue) {
  if (lightness <= 0.0 || lightness >= 1.0) return 0.0;
  float low = 0.0;
  float high = 0.5;
  for (int iteration = 0; iteration < 13; iteration++) {
    float middle = (low + high) * 0.5;
    if (inGamut(lightness, middle, hue)) low = middle;
    else high = middle;
  }
  return low * 0.9999;
}

vec3 okhslChromaScale(float lightness, float hue) {
  if (lightness <= 0.0 || lightness >= 1.0) return vec3(0.0);
  float a = cos(hue);
  float b = sin(hue);
  vec2 edge = findCusp(hue);
  float maximum = maximumChroma(lightness, hue);
  float maximumS = edge.y / edge.x;
  float maximumT = edge.y / (1.0 - edge.x);
  float triangle = min(lightness * maximumS, (1.0 - lightness) * maximumT);
  float gamutScale = triangle > 0.0 ? maximum / triangle : 0.0;
  float midS = 0.11516993 + 1.0 / (
    7.4477897 + 4.1590124 * b
    + a * (-2.19557347 + 1.75198401 * b + a * (-2.13704948 - 10.02301043 * b + a * (-4.24894561 + 5.38770819 * b + 4.69891013 * a)))
  );
  float midT = 0.11239642 + 1.0 / (
    1.6132032 - 0.68124379 * b
    + a * (0.40370612 + 0.90148123 * b + a * (-0.27087943 + 0.6122399 * b + a * (0.00299215 - 0.45399568 * b - 0.14661872 * a)))
  );
  float ca = max(lightness * midS, 0.000001);
  float cb = max((1.0 - lightness) * midT, 0.000001);
  float middle = 0.9 * gamutScale * sqrt(sqrt(1.0 / (1.0 / pow(ca, 4.0) + 1.0 / pow(cb, 4.0))));
  float lowA = max(lightness * 0.4, 0.000001);
  float lowB = max((1.0 - lightness) * 0.8, 0.000001);
  float low = sqrt(1.0 / (1.0 / (lowA * lowA) + 1.0 / (lowB * lowB)));
  return vec3(low, min(middle, maximum), maximum);
}

float okhslChroma(float saturation, vec3 scale) {
  const float middleSaturation = 0.8;
  if (scale.z <= 0.0 || scale.x <= 0.0 || scale.y <= 0.0) return 0.0;
  if (saturation < middleSaturation) {
    float t = 1.25 * saturation;
    float k1 = middleSaturation * scale.x;
    float k2 = 1.0 - k1 / scale.y;
    return t * k1 / (1.0 - k2 * t);
  }
  if (scale.z <= scale.y) return scale.z;
  float t = (saturation - middleSaturation) / (1.0 - middleSaturation);
  float k0 = scale.y;
  float k1 = (1.0 - middleSaturation) * scale.y * scale.y * 1.25 * 1.25 / scale.x;
  float k2 = 1.0 - k1 / (scale.z - scale.y);
  return min(scale.z, k0 + t * k1 / (1.0 - k2 * t));
}

vec2 okhslToOklch(float saturation, float pickerLightness, float hue) {
  float lightness = toeInverse(pickerLightness);
  return vec2(lightness, okhslChroma(saturation, okhslChromaScale(lightness, hue)));
}

void main() {
  float hue = radians(chartMode == 1 ? coordinate.x * 360.0 : selectedHue);
  vec2 polar;
  if (chartMode == 0) polar = vec2(coordinate.x, coordinate.y * 0.35);
  else if (chartMode == 1) polar = vec2(coordinate.y, selectedChroma);
  else if (chartMode == 2) polar = okhsvToOklch(coordinate.x, coordinate.y, hue);
  else polar = okhslToOklch(coordinate.x, coordinate.y, hue);
  vec3 linearRgb = oklabToLinearRgb(polar.x, polar.y, hue);
  if (any(lessThan(linearRgb, vec3(-0.000001))) || any(greaterThan(linearRgb, vec3(1.000001)))) {
    outputColor = vec4(0.0);
    return;
  }
  outputColor = vec4(
    gammaEncode(max(0.0, linearRgb.r)),
    gammaEncode(max(0.0, linearRgb.g)),
    gammaEncode(max(0.0, linearRgb.b)),
    1.0
  );
}`
type PickerPoint = OklchColor & {
  readonly color: string
  readonly hue: string
  readonly step: HueStep
  readonly label: string
}

type PointProjection = {
  readonly hue: string
  readonly step: HueStep
  readonly mode: 'absolute' | 'hue-lightness'
  readonly surface: 'plane' | 'axis'
  readonly x: number
  readonly y: number
}

function PickerSelect({ id, label, value, options, icon, triggerLabel, bare = false, railAligned = false, showIndicator = true, popupAlign = 'end', onValueChange }: {
  readonly id: string
  readonly label: string
  readonly value: string
  readonly options: ReadonlyArray<{ readonly value: string; readonly label: string }>
  readonly icon: ReactNode
  readonly triggerLabel?: string
  readonly bare?: boolean
  readonly railAligned?: boolean
  readonly showIndicator?: boolean
  readonly popupAlign?: 'start' | 'end'
  readonly onValueChange: (value: string) => void
}) {
  return (
    <Select.Root
      value={value}
      modal={false}
      onValueChange={(next) => {
        if (typeof next === 'string') onValueChange(next)
      }}
    >
      <Select.Trigger className={bare
        ? `${railAligned ? 'h-5 w-5' : `h-6 ${triggerLabel ? 'flex w-auto gap-1 px-1' : 'grid w-6 place-items-center p-0'}`} ${railAligned ? 'mr-0.5 grid justify-self-center place-items-center p-0' : ''} shrink-0 cursor-pointer items-center rounded-[3px] border-0 bg-transparent text-[var(--picker-muted)] shadow-none outline-none hover:bg-[var(--picker-control-hover)] hover:text-[var(--picker-foreground)] data-[pressed]:bg-[var(--picker-control-pressed)] focus-visible:outline-1 focus-visible:outline-[var(--picker-focus-outline)]`
        : 'grid h-6 w-6 shrink-0 cursor-pointer place-items-center rounded-[3px] border-0 bg-[var(--picker-control-bg)] p-0 text-[var(--picker-control-text)] shadow-[var(--picker-control-shadow)] outline-none hover:shadow-[var(--picker-control-shadow-hover)] focus-visible:shadow-[var(--picker-control-shadow-focus)]'} aria-label={label}>
        {icon}
        {triggerLabel && <span className="text-[10px] leading-none">{triggerLabel}</span>}
      </Select.Trigger>
      <Select.Portal>
        <Select.Positioner className="z-[110]" side="bottom" align={popupAlign} sideOffset={4} alignItemWithTrigger={false} collisionAvoidance={{ side: 'flip', align: 'none', fallbackAxisSide: 'none' }}>
          <Select.Popup className="min-w-44 rounded-[3px] bg-[var(--picker-control-bg)] p-1 font-mono text-[11px] text-[var(--picker-control-text)] outline-none" style={{ boxShadow: 'var(--popover-shadow)' }} data-picker-popover>
            <Select.List>
              {options.map((option) => (
                <Select.Item className="flex min-h-7 cursor-pointer items-center gap-2 rounded-[2px] px-2 outline-none data-[highlighted]:bg-[var(--picker-control-highlight)] data-[selected]:font-semibold" value={option.value} key={`${id}:${option.value}`}>
                  {showIndicator && <Select.ItemIndicator className="grid w-3 place-items-center"><CheckIcon /></Select.ItemIndicator>}
                  <Select.ItemText>{option.label}</Select.ItemText>
                </Select.Item>
              ))}
            </Select.List>
          </Select.Popup>
        </Select.Positioner>
      </Select.Portal>
    </Select.Root>
  )
}

function renderGamutPlane(canvas: HTMLCanvasElement, mode: 'okhsv' | 'okhsl' | 'absolute' | 'hue-lightness', hue: number, chroma: number, size: number) {
  let renderer = gamutPlaneRenderers.get(canvas)
  if (!renderer) {
    const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, premultipliedAlpha: false })
    if (!gl) return false
    const compile = (type: number, source: string) => {
      const shader = gl.createShader(type)
      if (!shader) throw new Error('Could not create color picker shader.')
      gl.shaderSource(shader, source)
      gl.compileShader(shader)
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? 'Could not compile color picker shader.')
      return shader
    }
    const program = gl.createProgram()
    if (!program) throw new Error('Could not create color picker program.')
    gl.attachShader(program, compile(gl.VERTEX_SHADER, gamutVertexShader))
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, gamutFragmentShader))
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? 'Could not link color picker program.')
    const buffer = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW)
    const position = gl.getAttribLocation(program, 'position')
    gl.enableVertexAttribArray(position)
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0)
    const chartMode = gl.getUniformLocation(program, 'chartMode')
    const selectedHue = gl.getUniformLocation(program, 'selectedHue')
    const selectedChroma = gl.getUniformLocation(program, 'selectedChroma')
    if (!chartMode || !selectedHue || !selectedChroma) throw new Error('Could not locate color picker shader uniforms.')
    renderer = { gl, program, mode: chartMode, hue: selectedHue, chroma: selectedChroma }
    gamutPlaneRenderers.set(canvas, renderer)
  }
  if (canvas.width !== size || canvas.height !== size) {
    canvas.width = size
    canvas.height = size
  }
  const gl = renderer.gl
  gl.viewport(0, 0, size, size)
  gl.useProgram(renderer.program)
  gl.uniform1i(renderer.mode, mode === 'absolute' ? 0 : mode === 'hue-lightness' ? 1 : mode === 'okhsv' ? 2 : 3)
  gl.uniform1f(renderer.hue, hue)
  gl.uniform1f(renderer.chroma, chroma)
  gl.clearColor(0, 0, 0, 0)
  gl.clear(gl.COLOR_BUFFER_BIT)
  gl.drawArrays(gl.TRIANGLES, 0, 6)
  return true
}

export function OklchColorPicker({ value, previousValue, inputMode, chartMode, modifier, hueGeneratorOpen, points = [], activePoint, projections = [], onChange, onPreviewChange, onInputModeChange, onChartModeChange, onModifierChange, onHueGeneratorOpenChange, onPointSelect, onPointHover, onProjectionChange, onProjectionEnd }: {
  readonly value: OklchColor
  readonly previousValue?: OklchColor
  readonly inputMode: 'hex' | 'lch'
  readonly chartMode: 'auto' | 'okhsv' | 'okhsl' | 'absolute' | 'hue-lightness'
  readonly modifier?: 'shift'
  readonly hueGeneratorOpen: boolean
  readonly points?: ReadonlyArray<PickerPoint>
  readonly activePoint?: { readonly hue: string; readonly step: HueStep }
  readonly projections?: ReadonlyArray<PointProjection>
  readonly onChange: (value: OklchColor) => void
  readonly onPreviewChange: (value: OklchColor) => void
  readonly onInputModeChange: (mode: 'hex' | 'lch') => void
  readonly onChartModeChange: (mode: 'auto' | 'okhsv' | 'okhsl' | 'absolute' | 'hue-lightness') => void
  readonly onModifierChange: (modifier: 'shift' | undefined) => void
  readonly onHueGeneratorOpenChange: (open: boolean) => void
  readonly onPointSelect: (selection: { readonly hue: string; readonly step: HueStep }) => void
  readonly onPointHover: (selection?: { readonly hue: string; readonly step: HueStep }) => void
  readonly onProjectionChange: (update: {
    readonly mode: PointProjection['mode']
    readonly surface: PointProjection['surface']
    readonly point?: { readonly x: number; readonly y: number }
  }) => void
  readonly onProjectionEnd: () => void
}) {
  const hue = Number.isFinite(value.h) ? value.h : 0
  const okhsv = oklchToOkhsv({ ...value, h: hue })
  const okhsl = oklchToOkhsl({ ...value, h: hue })
  const multipleSwatches = points.length > 1
  const availableChartMode = !multipleSwatches && (chartMode === 'absolute' || chartMode === 'hue-lightness') ? 'auto' : chartMode
  const autoCrossHue = points.length > 1
    && points.every((point) => point.step === points[0]?.step)
    && points.some((point) => point.hue !== points[0]?.hue)
  const effectiveChartMode = availableChartMode === 'auto' ? (autoCrossHue ? 'hue-lightness' : 'okhsv') : availableChartMode
  const absoluteChroma = effectiveChartMode === 'absolute'
  const hueLightness = effectiveChartMode === 'hue-lightness'
  const okhslMode = effectiveChartMode === 'okhsl'
  const projectionMode = absoluteChroma ? 'absolute' : hueLightness ? 'hue-lightness' : undefined
  const projectionFor = (point: { readonly hue: string; readonly step: HueStep }, surface: PointProjection['surface'] = 'plane') => projectionMode
    ? projections.find((projection) => projection.mode === projectionMode && projection.surface === surface && projection.hue === point.hue && projection.step === point.step)
    : undefined
  const activeProjection = activePoint ? projectionFor(activePoint) : undefined
  const selectedHues = new Set(points.map((point) => point.hue))
  const selectedSteps = new Set(points.map((point) => point.step))
  const pickerTitle = points.length === 1
    ? `${points[0]!.hue} ${points[0]!.step}`
    : selectedHues.size === 1
      ? `${points[0]!.hue} ${Math.min(...selectedSteps)}-${Math.max(...selectedSteps)}`
      : selectedSteps.size === 1
        ? `Colors at step ${points[0]!.step}`
        : `${points.length} colors`
  const displayTitle = pickerTitle.charAt(0).toUpperCase() + pickerTitle.slice(1)
  const gamutShade = effectiveChartMode === 'okhsv' || effectiveChartMode === 'okhsl'
    ? undefined
    : cachedGamutShade(
        effectiveChartMode === 'absolute' ? `absolute:${hue.toFixed(3)}` : `hue-lightness:${value.c.toFixed(5)}`,
        () => effectiveChartMode === 'absolute' ? absoluteGamutShade(hue) : hueLightnessGamutShade(value.c),
      )
  const railUnavailableHeight = hueLightness
    ? Math.max(0, 1 - maxSrgbChroma(value.l, hue) / ABSOLUTE_CHROMA_MAX) * SIZE
    : 0
  const hex = oklchToHex(value)

  const mountSquare = (canvas: HTMLCanvasElement | null) => {
    if (!canvas) return
    const density = Math.max(1, Math.min(3, window.devicePixelRatio || 1))
    const size = Math.round(SIZE * density)
    const renderKey = `${effectiveChartMode}:${density}:${hueLightness ? value.c.toFixed(5) : hue.toFixed(3)}`
    if (canvas.dataset.renderKey === renderKey && canvas.width === size && canvas.height === size) return
    if (renderGamutPlane(canvas, effectiveChartMode, hue, value.c, size)) {
      canvas.dataset.renderKey = renderKey
      return
    }
    const context = canvas.getContext('2d')
    if (!context) return
    canvas.width = size
    canvas.height = size
    canvas.dataset.renderKey = renderKey
    const image = context.createImageData(size, size)
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const candidate = okhslMode
          ? okhslToOklch({ h: hue, s: x / (size - 1), l: 1 - y / (size - 1) })
          : hueLightness
          ? { l: 1 - y / (size - 1), c: value.c, h: x / (size - 1) * 360 }
          : absoluteChroma
            ? { l: x / (size - 1), c: (1 - y / (size - 1)) * ABSOLUTE_CHROMA_MAX, h: hue }
            : okhsvToOklch({ h: hue, s: x / (size - 1), v: 1 - y / (size - 1) })
        const valid = effectiveChartMode === 'okhsv' || effectiveChartMode === 'okhsl' || isOklchInSrgbGamut(candidate)
        const color = valid ? RGBA.fromHex(oklchToHex(candidate)).toInts() : [0, 0, 0, 0]
        const offset = (y * size + x) * 4
        image.data[offset] = color[0]
        image.data[offset + 1] = color[1]
        image.data[offset + 2] = color[2]
        image.data[offset + 3] = valid ? 255 : 0
      }
    }
    context.putImageData(image, 0, 0)
  }

  const mountAxis = (canvas: HTMLCanvasElement | null) => {
    if (!canvas) return
    const density = Math.max(1, Math.min(3, window.devicePixelRatio || 1))
    const width = Math.round(16 * density)
    const height = Math.round(SIZE * density)
    const renderKey = hueLightness
      ? `chroma:${density}:${value.l.toFixed(4)}:${hue.toFixed(2)}`
      : `hue:${density}`
    if (canvas.dataset.renderKey === renderKey && canvas.width === width && canvas.height === height) return
    const context = canvas.getContext('2d')
    if (!context) return
    canvas.width = width
    canvas.height = height
    canvas.dataset.renderKey = renderKey
    const image = context.createImageData(width, height)
    for (let y = 0; y < height; y++) {
      const candidate = hueLightness
        ? { l: value.l, c: (1 - y / (height - 1)) * ABSOLUTE_CHROMA_MAX, h: hue }
        : maxSrgbChromaPoint(y / (height - 1) * 360)
      const valid = !hueLightness || isOklchInSrgbGamut(candidate)
      const color = valid ? RGBA.fromHex(oklchToHex(candidate)).toInts() : [0, 0, 0, 0]
      for (let x = 0; x < width; x++) {
        const offset = (y * width + x) * 4
        image.data[offset] = color[0]
        image.data[offset + 1] = color[1]
        image.data[offset + 2] = color[2]
        image.data[offset + 3] = valid ? 255 : 0
      }
    }
    context.putImageData(image, 0, 0)
  }

  const coordinatesFor = (source: OklchColor) => {
    const sourceHue = Number.isFinite(source.h) ? source.h : 0
    if (hueLightness) return { x: sourceHue / 360, y: 1 - source.l }
    if (absoluteChroma) return { x: source.l, y: 1 - source.c / ABSOLUTE_CHROMA_MAX }
    if (okhslMode) {
      const sourceOkhsl = oklchToOkhsl({ ...source, h: sourceHue })
      return { x: sourceOkhsl.s, y: 1 - sourceOkhsl.l }
    }
    const sourceOkhsv = oklchToOkhsv({ ...source, h: sourceHue })
    return { x: sourceOkhsv.s, y: 1 - sourceOkhsv.v }
  }
  const colorAt = (x: number, y: number, source: OklchColor) => {
    const sourceHue = Number.isFinite(source.h) ? source.h : 0
    if (hueLightness) return { l: 1 - y, c: source.c, h: x * 360 }
    if (absoluteChroma) return { l: x, c: (1 - y) * ABSOLUTE_CHROMA_MAX, h: sourceHue }
    if (okhslMode) return okhslToOklch({ h: sourceHue, s: x, l: 1 - y })
    return okhsvToOklch({ h: sourceHue, s: x, v: 1 - y })
  }
  const beginSquareDrag = (element: HTMLElement, source: OklchColor) => {
    const start = coordinatesFor(source)
    element.dataset.dragStartX = String(start.x)
    element.dataset.dragStartY = String(start.y)
    element.dataset.dragStartLightness = String(source.l)
    element.dataset.dragStartChroma = String(source.c)
    element.dataset.dragStartHue = String(source.h)
  }
  const updateSquare = (element: HTMLElement, clientX: number, clientY: number) => {
    const bounds = element.getBoundingClientRect()
    const pointerX = Math.max(0, Math.min(1, (clientX - bounds.left) / bounds.width))
    const pointerY = Math.max(0, Math.min(1, (clientY - bounds.top) / bounds.height))
    const source = {
      l: Number(element.dataset.dragStartLightness),
      c: Number(element.dataset.dragStartChroma),
      h: Number(element.dataset.dragStartHue),
    }
    const startX = Number(element.dataset.dragStartX)
    const startY = Number(element.dataset.dragStartY)
    const target = colorAt(pointerX, pointerY, source)
    if (effectiveChartMode === 'okhsv' || effectiveChartMode === 'okhsl') {
      onPreviewChange(target)
      return
    }
    if (isOklchInSrgbGamut(target)) {
      onProjectionChange({ mode: effectiveChartMode, surface: 'plane', point: undefined })
      onPreviewChange(target)
      return
    }
    let invalidStep = -1
    const steps = 64
    for (let step = 1; step <= steps; step++) {
      const progress = step / steps
      const candidate = colorAt(
        startX + (pointerX - startX) * progress,
        startY + (pointerY - startY) * progress,
        source,
      )
      if (!isOklchInSrgbGamut(candidate)) {
        invalidStep = step
        break
      }
    }
    if (invalidStep === -1) {
      onProjectionChange({ mode: effectiveChartMode, surface: 'plane', point: undefined })
      onPreviewChange(target)
      return
    }
    let low = (invalidStep - 1) / steps
    let high = invalidStep / steps
    for (let iteration = 0; iteration < 14; iteration++) {
      const middle = (low + high) / 2
      const candidate = colorAt(
        startX + (pointerX - startX) * middle,
        startY + (pointerY - startY) * middle,
        source,
      )
      if (isOklchInSrgbGamut(candidate)) low = middle
      else high = middle
    }
    const mappedX = startX + (pointerX - startX) * low
    const mappedY = startY + (pointerY - startY) * low
    onPreviewChange(colorAt(mappedX, mappedY, source))
    onProjectionChange({ mode: effectiveChartMode, surface: 'plane', point: { x: pointerX, y: pointerY } })
  }
  const updateAxis = (element: HTMLElement, clientY: number, source: OklchColor) => {
    const bounds = element.getBoundingClientRect()
    const position = Math.max(0, Math.min(1, (clientY - bounds.top) / bounds.height))
    if (hueLightness) {
      const candidate = { ...source, c: (1 - position) * ABSOLUTE_CHROMA_MAX }
      if (isOklchInSrgbGamut(candidate)) {
        onPreviewChange(candidate)
        return
      }
      let low = 0
      let high = 1
      for (let iteration = 0; iteration < 14; iteration++) {
        const middle = (low + high) / 2
        const current = { ...source, c: source.c + (candidate.c - source.c) * middle }
        if (isOklchInSrgbGamut(current)) low = middle
        else high = middle
      }
      onPreviewChange({ ...source, c: source.c + (candidate.c - source.c) * low })
      return
    }
    onPreviewChange(rotateOklchHueInSrgb(source, position * 360))
  }
  const mountModifiers = (node: HTMLDivElement | null) => {
    if (!node) return
    const update = (event: KeyboardEvent) => {
      onModifierChange(event.shiftKey ? 'shift' : undefined)
    }
    const resetDragging = () => {
      const dragging = document.documentElement.dataset.pickerPointDragging === 'true'
      delete document.documentElement.dataset.pickerPointDragging
      if (dragging) onProjectionEnd()
    }
    const reset = () => {
      onModifierChange(undefined)
      resetDragging()
    }
    document.addEventListener('keydown', update)
    document.addEventListener('keyup', update)
    document.addEventListener('pointerup', resetDragging)
    document.addEventListener('pointercancel', resetDragging)
    window.addEventListener('blur', reset)
    return () => {
      document.removeEventListener('keydown', update)
      document.removeEventListener('keyup', update)
      document.removeEventListener('pointerup', resetDragging)
      document.removeEventListener('pointercancel', resetDragging)
      window.removeEventListener('blur', reset)
    }
  }
  const syncHexInput = (input: HTMLInputElement | null) => {
    if (input && input !== document.activeElement) input.value = hex
  }
  const commitHex = (input: HTMLInputElement) => {
    const candidate = input.value.trim()
    const normalized = candidate.startsWith('#') ? candidate : `#${candidate}`
    if (!/^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(normalized)) {
      input.value = hex
      return
    }
    const color = RGBA.fromHex(normalized)
    onChange(rgbToOklch(color.r, color.g, color.b))
  }
  const commitChannel = (channel: 'l' | 'c' | 'h', input: HTMLInputElement) => {
    const parsed = Number(input.value)
    if (!Number.isFinite(parsed)) {
      input.value = formatChannel(channel, value[channel])
      return
    }
    const next = channel === 'l'
      ? Math.max(0, Math.min(1, parsed))
      : channel === 'c'
        ? Math.max(0, parsed)
        : ((parsed % 360) + 360) % 360
    onChange({ ...value, [channel]: next })
  }

  return (
    <div className="w-[244px] font-mono text-[11px] text-[var(--picker-foreground)]" data-chart-mode={availableChartMode} data-effective-chart-mode={effectiveChartMode} data-shift={modifier === 'shift'} data-picker-modifiers ref={mountModifiers}>
      <div className="mb-1.5 grid h-5 grid-cols-[196px_16px_16px] items-center gap-2">
        <span className="truncate text-[10px] text-[var(--picker-muted)]" data-picker-title>{displayTitle}</span>
        <button
          className="grid h-4 w-4 cursor-pointer place-items-center rounded-[2px] border-0 bg-transparent p-0 text-[var(--picker-muted)] outline-none hover:text-[var(--picker-foreground)] focus-visible:outline-1 focus-visible:outline-[var(--picker-foreground)] disabled:cursor-default disabled:opacity-35"
          type="button"
          aria-label="Hue generator"
          aria-pressed={hueGeneratorOpen}
          disabled={multipleSwatches}
          onClick={() => onHueGeneratorOpenChange(!hueGeneratorOpen)}
        >
          <svg className="pointer-events-none" width="14" height="10" viewBox="0 0 14 10" fill="none" aria-hidden="true">
            <path d="M0.75 5C2.25 0.75 4.75 0.75 7 5C9.25 9.25 11.75 9.25 13.25 5" stroke="currentColor" strokeLinecap="round" />
          </svg>
        </button>
        <PickerSelect
          id="picker-chart-mode"
          label="Color chart mode"
          value={availableChartMode}
          bare
          railAligned
          showIndicator={false}
          onValueChange={(next) => onChartModeChange(next as 'auto' | 'okhsv' | 'okhsl' | 'absolute' | 'hue-lightness')}
          options={[
            { value: 'auto', label: 'Auto' },
            { value: 'okhsv', label: 'HSV' },
            { value: 'okhsl', label: 'HSL' },
            ...(multipleSwatches ? [
              { value: 'absolute', label: 'Absolute chroma' },
              { value: 'hue-lightness', label: 'Hue / lightness gamut' },
            ] : []),
          ]}
          icon={<svg className="pointer-events-none" width="13" height="13" viewBox="0 0 14 14" fill="none" aria-hidden="true">
            <path d="M5.8 1.5H8.2L8.55 2.85C8.9 3 9.23 3.19 9.52 3.42L10.85 3.03L12.05 5.1L11.05 6.06C11.08 6.37 11.08 6.68 11.05 6.99L12.05 7.95L10.85 10.02L9.52 9.63C9.23 9.86 8.9 10.05 8.55 10.2L8.2 11.55H5.8L5.45 10.2C5.1 10.05 4.77 9.86 4.48 9.63L3.15 10.02L1.95 7.95L2.95 6.99C2.92 6.68 2.92 6.37 2.95 6.06L1.95 5.1L3.15 3.03L4.48 3.42C4.77 3.19 5.1 3 5.45 2.85L5.8 1.5Z" stroke="currentColor" strokeLinejoin="round" />
            <circle cx="7" cy="6.53" r="1.65" stroke="currentColor" />
          </svg>}
        />
      </div>
      <div className="flex gap-2">
        <div
          className="relative h-[220px] w-[220px] cursor-crosshair touch-none overflow-hidden rounded-[2px]"
          data-picker-square
          onPointerDown={(event) => {
            beginSquareDrag(event.currentTarget, value)
            document.documentElement.dataset.pickerPointDragging = 'true'
            event.currentTarget.setPointerCapture(event.pointerId)
            updateSquare(event.currentTarget, event.clientX, event.clientY)
          }}
          onPointerMove={(event) => {
            if (event.currentTarget.hasPointerCapture(event.pointerId)) updateSquare(event.currentTarget, event.clientX, event.clientY)
          }}
        >
          <canvas key={okhslMode ? 'okhsl' : 'gamut'} className="block h-full w-full" width={SIZE} height={SIZE} ref={mountSquare} />
          {gamutShade && (
            <GamutShade
              id="picker-square-gamut"
              top={gamutShade.top}
              bottom={gamutShade.bottom}
              boundaries={[gamutShade.topBoundary, gamutShade.bottomBoundary]}
            />
          )}
          <div className="pointer-events-none absolute inset-0" data-marker-layer="selected colors">
            {points.map((point) => (
              <PickerMarker
                key={point.label}
                point={point}
                active={activePoint?.hue === point.hue && activePoint.step === point.step}
                projection={projectionFor(point)}
                absoluteChroma={absoluteChroma}
                hueLightness={hueLightness}
                okhslMode={okhslMode}
                onSelect={onPointSelect}
                onHover={onPointHover}
                onDragStart={(marker) => {
                  const square = marker.closest<HTMLElement>('[data-picker-square]')
                  if (square) beginSquareDrag(square, point)
                }}
                onDrag={(marker, clientX, clientY) => {
                  const square = marker.closest<HTMLElement>('[data-picker-square]')
                  if (square) updateSquare(square, clientX, clientY)
                }}
              />
            ))}
          </div>
          <span
            className="pointer-events-none absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[var(--picker-marker-border)] shadow-[0_0_0_1px_var(--picker-marker-outline)]"
            style={{
              left: `${activeProjection ? activeProjection.x * 100 : hueLightness ? hue / 360 * 100 : absoluteChroma ? value.l * 100 : (okhslMode ? okhsl.s : okhsv.s) * 100}%`,
              top: `${activeProjection ? activeProjection.y * 100 : hueLightness ? (1 - value.l) * 100 : absoluteChroma ? (1 - Math.min(1, value.c / ABSOLUTE_CHROMA_MAX)) * 100 : (1 - (okhslMode ? okhsl.l : okhsv.v)) * 100}%`,
            }}
          />
          {points.map((point) => {
            const projection = projectionFor(point)
            if (!projection) return null
            const mapped = coordinatesFor(point)
            return (
              <span
                key={`ghost:${point.label}`}
                className="pointer-events-none absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[var(--picker-marker-border)] bg-transparent opacity-50 shadow-[0_0_0_1px_var(--picker-marker-outline)]"
                style={{ left: `${mapped.x * 100}%`, top: `${mapped.y * 100}%` }}
                data-picker-ghost-point
              />
            )
          })}
        </div>
        <div
          className="relative h-[220px] w-4 cursor-ns-resize touch-none overflow-hidden rounded-[2px]"
          data-picker-axis={hueLightness ? 'chroma' : 'hue'}
          onPointerDown={(event) => {
            event.currentTarget.dataset.startLightness = String(value.l)
            event.currentTarget.dataset.startChroma = String(value.c)
            document.documentElement.dataset.pickerPointDragging = 'true'
            event.currentTarget.setPointerCapture(event.pointerId)
            updateAxis(event.currentTarget, event.clientY, value)
          }}
          onPointerMove={(event) => {
            if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
            updateAxis(event.currentTarget, event.clientY, {
              l: Number(event.currentTarget.dataset.startLightness),
              c: Number(event.currentTarget.dataset.startChroma),
              h: hue,
            })
          }}
        >
          <canvas className="block h-full w-full" width={16} height={SIZE} ref={mountAxis} />
          {hueLightness && (
            <GamutShade
              id="picker-rail-gamut"
              width={16}
              top={`M0 0H16V${railUnavailableHeight}H0Z`}
              boundaries={[`M0 ${railUnavailableHeight}H16`]}
            />
          )}
          <span
            className="pointer-events-none absolute right-0.5 left-0.5 h-1.5 -translate-y-1/2 rounded-full bg-[var(--picker-marker-border)] shadow-[0_0_0_1px_var(--picker-marker-outline)]"
            style={{ top: `${hueLightness ? (1 - Math.min(1, value.c / ABSOLUTE_CHROMA_MAX)) * 100 : hue / 360 * 100}%` }}
            data-picker-axis-point
          />
        </div>
      </div>
      {previousValue && (
        <div className="mt-1.5" data-color-comparison>
          <div className="mb-1 grid grid-cols-2 text-[9px] leading-none text-[var(--picker-muted)]">
            <span>Previous</span>
            <span>Current</span>
          </div>
          <div className="flex h-7 overflow-hidden rounded-[2px]">
            <button
              className="h-full flex-1 cursor-pointer border-0 p-0 outline-none focus-visible:inset-ring-2 focus-visible:inset-ring-[var(--picker-marker-border)]"
              type="button"
              aria-label="Restore previous color"
              style={{ backgroundColor: oklchToHex(previousValue) }}
              onClick={() => onChange(previousValue)}
            />
            <span className="h-full flex-1" style={{ backgroundColor: hex }} />
          </div>
        </div>
      )}
      <div className="mt-2 flex items-center gap-2 text-[var(--picker-muted)]">
        <PickerSelect
          id="picker-input-mode"
          label="Color value format"
          value={inputMode}
          bare
          triggerLabel={inputMode.toUpperCase()}
          showIndicator={false}
          popupAlign="start"
          onValueChange={(next) => onInputModeChange(next as 'hex' | 'lch')}
          options={[{ value: 'hex', label: 'HEX' }, { value: 'lch', label: 'LCH' }]}
          icon={<svg className="pointer-events-none" width="8" height="5" viewBox="0 0 8 5" fill="none" aria-hidden="true">
            <path d="M1 1L4 4L7 1" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" />
          </svg>}
        />
        {inputMode === 'hex'
          ? (
            <label className="flex min-w-0 flex-1 items-center">
              <Input
                className={`${fieldClass} min-w-0 flex-1`}
                type="text"
                aria-label="Hex color"
                defaultValue=""
                maxLength={7}
                ref={syncHexInput}
                onBlur={(event) => commitHex(event.currentTarget)}
                onFocus={(event) => event.currentTarget.select()}
                onKeyDown={(event) => handleFieldKey(event.currentTarget, event.key, hex)}
              />
            </label>
          )
          : (
            <div className="flex min-w-0 flex-1 items-center gap-1.5">
              {(['l', 'c', 'h'] as const).map((channel) => (
                <label className="flex min-w-0 flex-1 items-center gap-0.5" key={channel}>
                  <span className="uppercase">{channel}:</span>
                  <Input
                    className={`${fieldClass} min-w-0 flex-1`}
                    type="text"
                    inputMode="decimal"
                    aria-label={`${channel.toUpperCase()} value`}
                    defaultValue=""
                    ref={(input) => {
                      if (input instanceof HTMLInputElement && input !== document.activeElement) input.value = formatChannel(channel, value[channel])
                    }}
                    onBlur={(event) => commitChannel(channel, event.currentTarget)}
                    onFocus={(event) => event.currentTarget.select()}
                    onKeyDown={(event) => handleFieldKey(event.currentTarget, event.key, formatChannel(channel, value[channel]))}
                  />
                </label>
              ))}
            </div>
          )}
      </div>
    </div>
  )
}

type GamutColumn = { readonly x: number; readonly first: number; readonly last: number; readonly valid: boolean }
type GamutShadePaths = { readonly top: string; readonly bottom: string; readonly topBoundary: string; readonly bottomBoundary: string }

function cachedGamutShade(key: string, make: () => GamutShadePaths) {
  const cached = gamutShadeCache.get(key)
  if (cached) return cached
  const shade = make()
  if (gamutShadeCache.size >= 24) gamutShadeCache.delete(gamutShadeCache.keys().next().value!)
  gamutShadeCache.set(key, shade)
  return shade
}

function absoluteGamutShade(hue: number) {
  const columns = Array.from({ length: SIZE + 1 }, (_, column): GamutColumn => {
    const lightness = column / SIZE
    const chroma = maxSrgbChroma(lightness, hue) * 0.9999
    return {
      x: column,
      first: (1 - Math.min(1, chroma / ABSOLUTE_CHROMA_MAX)) * SIZE,
      last: SIZE,
      valid: true,
    }
  })
  return gamutShadePaths(columns)
}

function hueLightnessGamutShade(chroma: number) {
  const columns = Array.from({ length: SIZE + 1 }, (_, column): GamutColumn => {
    if (chroma <= 0.000001) return { x: column, first: 0, last: SIZE, valid: true }
    const hue = column / SIZE * 360
    const peak = maxSrgbChromaPoint(hue)
    if (chroma > peak.c || !isOklchInSrgbGamut({ l: peak.l, c: chroma, h: hue })) {
      return { x: column, first: SIZE, last: SIZE, valid: false }
    }
    let lowerInvalid = 0
    let lowerValid = peak.l
    let upperValid = peak.l
    let upperInvalid = 1
    for (let iteration = 0; iteration < 14; iteration++) {
      const lower = (lowerInvalid + lowerValid) / 2
      if (isOklchInSrgbGamut({ l: lower, c: chroma, h: hue })) lowerValid = lower
      else lowerInvalid = lower
      const upper = (upperValid + upperInvalid) / 2
      if (isOklchInSrgbGamut({ l: upper, c: chroma, h: hue })) upperValid = upper
      else upperInvalid = upper
    }
    return {
      x: column,
      first: (1 - upperValid) * SIZE,
      last: (1 - lowerValid) * SIZE,
      valid: true,
    }
  })
  return gamutShadePaths(columns)
}

function gamutShadePaths(columns: ReadonlyArray<GamutColumn>): GamutShadePaths {
  const top = `M0 0H${SIZE}${[...columns].reverse().map((point) => `L${point.x.toFixed(2)} ${point.first.toFixed(2)}`).join('')}Z`
  const bottom = `M0 ${SIZE}H${SIZE}${[...columns].reverse().map((point) => `L${point.x.toFixed(2)} ${point.last.toFixed(2)}`).join('')}Z`
  const boundary = (edge: 'first' | 'last') => {
    let connected = false
    return columns.map((point) => {
      if (!point.valid) {
        connected = false
        return ''
      }
      const command = connected ? 'L' : 'M'
      connected = true
      return `${command}${point.x.toFixed(2)} ${point[edge].toFixed(2)}`
    }).join('')
  }
  const topBoundary = boundary('first')
  const bottomBoundary = boundary('last')
  return { top, bottom, topBoundary, bottomBoundary }
}

function GamutShade({ id, top, bottom, boundaries, width = SIZE }: {
  readonly id: string
  readonly top: string
  readonly bottom?: string
  readonly boundaries: ReadonlyArray<string>
  readonly width?: number
}) {
  const rise = width * Math.tan(Math.PI / 18)
  const hatch = Array.from({ length: Math.ceil((SIZE + rise * 2) / 5) }, (_, index) => {
    const y = -rise + index * 5
    return `M0 ${y}L${width} ${y + rise}`
  }).join('')
  return (
    <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox={`0 0 ${width} ${SIZE}`} preserveAspectRatio="none" shapeRendering="geometricPrecision" aria-hidden="true">
      <defs>
        <mask id={`${id}-mask`} maskUnits="userSpaceOnUse" x="0" y="0" width={width} height={SIZE}>
          <rect width={width} height={SIZE} fill="var(--picker-contrast-dark)" />
          <path d={top} fill="var(--picker-contrast-light)" />
          {bottom && <path d={bottom} fill="var(--picker-contrast-light)" />}
        </mask>
      </defs>
      <g mask={`url(#${id}-mask)`}>
        <rect width={width} height={SIZE} fill="var(--picker-gamut-mask)" fillOpacity="0.78" />
        <path d={hatch} fill="none" stroke={GAMUT_PATTERN_COLOR} strokeWidth="0.75" opacity={GAMUT_PATTERN_OPACITY} />
      </g>
      {boundaries.map((boundary, index) => (
        <path key={`${id}:${index}`} d={boundary} fill="none" stroke="var(--picker-gamut-boundary)" strokeWidth="0.85" strokeLinecap="round" strokeLinejoin="round" opacity="0.8" />
      ))}
      <rect
        x="0.375"
        y="0.375"
        width={width - 0.75}
        height={SIZE - 0.75}
        fill="none"
        stroke={GAMUT_PATTERN_COLOR}
        strokeWidth="0.75"
        opacity={GAMUT_PATTERN_OPACITY}
        data-gamut-frame
      />
    </svg>
  )
}

const fieldClass = 'h-6 rounded-[3px] border-0 bg-[var(--picker-control-bg)] px-1.5 py-1 font-mono text-[11px] text-[var(--picker-control-text)] shadow-[var(--picker-field-shadow)] outline-none focus:shadow-[var(--picker-field-shadow-focus)]'

function formatChannel(channel: 'l' | 'c' | 'h', value: number) {
  return channel === 'h' ? value.toFixed(1) : value.toFixed(3)
}

function CheckIcon() {
  return (
    <svg className="block" width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" aria-hidden="true">
      <path d="M1.5 5L4 7.5L8.5 2.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function handleFieldKey(input: HTMLInputElement, key: string, fallback: string) {
  if (key === 'Enter') input.blur()
  if (key === 'Escape') {
    input.value = fallback
    input.blur()
  }
}

function PickerMarker({ point, active, projection, absoluteChroma, hueLightness, okhslMode, onSelect, onHover, onDragStart, onDrag }: {
  readonly point: PickerPoint
  readonly active: boolean
  readonly projection?: PointProjection
  readonly absoluteChroma: boolean
  readonly hueLightness: boolean
  readonly okhslMode: boolean
  readonly onSelect: (selection: { readonly hue: string; readonly step: HueStep }) => void
  readonly onHover: (selection?: { readonly hue: string; readonly step: HueStep }) => void
  readonly onDragStart: (marker: HTMLElement) => void
  readonly onDrag: (marker: HTMLElement, clientX: number, clientY: number) => void
}) {
  const hsvPosition = oklchToOkhsv(point)
  const hslPosition = okhslMode ? oklchToOkhsl(point) : undefined
  return (
    <button
      className="group/marker pointer-events-auto absolute grid h-4 w-4 -translate-x-1/2 -translate-y-1/2 cursor-pointer place-items-center rounded-full border-0 bg-transparent p-0 outline-none focus-visible:ring-2 focus-visible:ring-[var(--picker-marker-border)]"
      type="button"
      style={{
        left: `${projection ? projection.x * 100 : hueLightness ? point.h / 360 * 100 : absoluteChroma ? point.l * 100 : (hslPosition?.s ?? hsvPosition.s) * 100}%`,
        top: `${projection ? projection.y * 100 : hueLightness ? (1 - point.l) * 100 : absoluteChroma ? (1 - Math.min(1, point.c / ABSOLUTE_CHROMA_MAX)) * 100 : (1 - (hslPosition?.l ?? hsvPosition.v)) * 100}%`,
      }}
      data-picker-drag-point={projection ? true : undefined}
      title={point.label}
      aria-label={`Select ${point.label}`}
      aria-pressed={active}
      onPointerEnter={() => onHover({ hue: point.hue, step: point.step })}
      onPointerLeave={() => onHover(undefined)}
      onPointerDown={(event) => {
        event.stopPropagation()
        event.preventDefault()
        onSelect({ hue: point.hue, step: point.step })
        onDragStart(event.currentTarget)
        document.documentElement.dataset.pickerPointDragging = 'true'
        event.currentTarget.setPointerCapture(event.pointerId)
      }}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
          onDrag(event.currentTarget, event.clientX, event.clientY)
        }
      }}
      onClick={(event) => {
        event.stopPropagation()
        onSelect({ hue: point.hue, step: point.step })
      }}
    >
      <span
        className="h-2 w-2 rounded-full border border-[var(--picker-marker-border)] shadow-[0_0_0_1px_var(--picker-marker-outline-strong)] transition-transform group-hover/marker:scale-150 group-focus-visible/marker:scale-150"
        style={{ backgroundColor: point.color }}
        aria-hidden="true"
      />
    </button>
  )
}
