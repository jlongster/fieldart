import type { Scene } from '../generative/index.ts'
import type { SampledColor } from '../artwork-worker-protocol.ts'

const pointVertex = `#version 300 es
in vec2 a_position; in float a_radius; in float a_softness; in vec4 a_color;
uniform vec2 u_viewport; uniform vec2 u_aspect; uniform vec2 u_cameraCenter; uniform vec2 u_cameraScale; out vec4 v_color; flat out float v_softness;
void main() {
  vec2 world = (a_position - u_cameraCenter) * u_cameraScale;
  gl_Position = vec4(world.x * 2.0 * u_aspect.x, -world.y * 2.0 * u_aspect.y, 0.0, 1.0);
  gl_PointSize = max(1.0, a_radius * min(u_viewport.x, u_viewport.y) * 2.0);
  v_color = a_color;
  v_softness = a_softness;
}`

const pointFragment = `#version 300 es
precision highp float; in vec4 v_color; flat in float v_softness; out vec4 outputColor;
void main() {
  float d = length(gl_PointCoord - vec2(0.5));
  float edge = v_softness <= 0.0
    ? 1.0 - step(0.5, d)
    : 1.0 - smoothstep(0.5 - fwidth(d) * v_softness, 0.5, d);
  if (edge <= 0.0) discard;
  outputColor = vec4(v_color.rgb, v_color.a * edge);
}`

const shapeVertex = `#version 300 es
in vec2 a_position; in vec4 a_color; out vec4 v_color;
uniform vec2 u_aspect; uniform vec2 u_cameraCenter; uniform vec2 u_cameraScale;
void main() {
  vec2 world = (a_position - u_cameraCenter) * u_cameraScale;
  gl_Position = vec4(world.x * 2.0 * u_aspect.x, -world.y * 2.0 * u_aspect.y, 0.0, 1.0);
  v_color = a_color;
}`

const shapeFragment = `#version 300 es
precision highp float; in vec4 v_color; out vec4 outputColor;
void main() { outputColor = v_color; }`

const postVertex = `#version 300 es
in vec2 a_position; out vec2 v_uv;
void main() { v_uv = a_position * 0.5 + 0.5; gl_Position = vec4(a_position, 0.0, 1.0); }`

const postFragment = `#version 300 es
precision highp float;
in vec2 v_uv; out vec4 outputColor;
uniform sampler2D u_scene;
uniform vec2 u_resolution;
uniform float u_aberration; uniform float u_aberrationAngle;
uniform float u_dither; uniform float u_ditherScale;
uniform float u_grain; uniform float u_grainScale; uniform float u_grainSeed;
uniform float u_vignette; uniform float u_vignetteSoftness;
uniform float u_contrast;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7)) + u_grainSeed) * 43758.5453123); }
void main() {
  vec2 direction = vec2(cos(u_aberrationAngle), sin(u_aberrationAngle)) * u_aberration;
  vec4 center = texture(u_scene, v_uv);
  vec3 value = vec3(
    texture(u_scene, v_uv + direction).r,
    center.g,
    texture(u_scene, v_uv - direction).b
  );
  value = (value - 0.5) * u_contrast + 0.5;
  float noise = hash(floor(gl_FragCoord.xy / max(0.25, u_grainScale))) - 0.5;
  value += noise * u_grain;
  if (u_dither > 0.0) {
    float threshold = hash(floor(gl_FragCoord.xy / max(0.25, u_ditherScale)));
    vec3 quantized = floor(value * 16.0 + threshold * u_dither) / 15.0;
    value = mix(value, quantized, clamp(u_dither, 0.0, 1.0));
  }
  float edge = length(v_uv - 0.5) * 1.4142;
  float vignette = smoothstep(1.0, max(0.0, 1.0 - u_vignetteSoftness), edge);
  value *= 1.0 - vignette * u_vignette;
  outputColor = vec4(clamp(value, 0.0, 1.0), center.a);
}`

const fullscreenQuad = new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1])

export class WebGlSceneRenderer {
  readonly gl: WebGL2RenderingContext
  readonly pointProgram: WebGLProgram
  readonly shapeProgram: WebGLProgram
  readonly pointBuffer: WebGLBuffer
  readonly shapeBuffer: WebGLBuffer
  readonly pointVao: WebGLVertexArrayObject
  readonly shapeVao: WebGLVertexArrayObject
  readonly postProgram: WebGLProgram
  readonly postBuffer: WebGLBuffer
  readonly postVao: WebGLVertexArrayObject
  readonly framebuffer: WebGLFramebuffer
  readonly texture: WebGLTexture
  private pointValues = new Float32Array(0)
  private shapeValues = new Float32Array(0)
  private pointBufferBytes = 0
  private shapeBufferBytes = 0
  private framebufferWidth = 0
  private framebufferHeight = 0

  constructor(readonly canvas: HTMLCanvasElement | OffscreenCanvas) {
    let gl = canvas.getContext('webgl2', { alpha: false, antialias: true, preserveDrawingBuffer: true }) as WebGL2RenderingContext | null
    if (!gl) throw new Error('WebGL2 is required')
    this.gl = gl
    this.pointProgram = createProgram(gl, pointVertex, pointFragment)
    this.shapeProgram = createProgram(gl, shapeVertex, shapeFragment)
    this.postProgram = createProgram(gl, postVertex, postFragment)
    this.pointBuffer = gl.createBuffer()!
    this.shapeBuffer = gl.createBuffer()!
    this.pointVao = gl.createVertexArray()!
    this.shapeVao = gl.createVertexArray()!
    this.postBuffer = gl.createBuffer()!
    this.postVao = gl.createVertexArray()!
    this.framebuffer = gl.createFramebuffer()!
    this.texture = gl.createTexture()!
    gl.bindBuffer(gl.ARRAY_BUFFER, this.postBuffer)
    gl.bufferData(gl.ARRAY_BUFFER, fullscreenQuad, gl.STATIC_DRAW)
  }

  render(scene: Scene, synchronize = false): number {
    let { gl } = this
    let hasEffects = scene.effects.length > 0
    if (hasEffects) {
      this.prepareFramebuffer()
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer)
    } else {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    }
    gl.viewport(0, 0, this.canvas.width, this.canvas.height)
    gl.clearColor(scene.background.r, scene.background.g, scene.background.b, scene.background.a)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)

    if (scene.rectangles.length) this.drawRectangles(scene)
    if (scene.paths.length) this.drawPaths(scene)
    if (scene.points.length) this.drawPoints(scene)
    if (hasEffects) this.drawPost(scene)
    if (synchronize) gl.finish()
    else gl.flush()
    return scene.points.length + scene.rectangles.length + scene.paths.length
  }

  sampleColors(columns = 6, rows = 8): SampledColor[] {
    let { gl } = this
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    let colors = new Map<number, SampledColor>()
    let pixel = new Uint8Array(4)
    for (let row = 0; row < rows; row++) {
      let y = Math.min(this.canvas.height - 1, Math.round((row + 0.5) * this.canvas.height / rows))
      for (let column = 0; column < columns; column++) {
        let x = Math.min(this.canvas.width - 1, Math.round((column + 0.5) * this.canvas.width / columns))
        gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
        let r = quantize(pixel[0]), g = quantize(pixel[1]), b = quantize(pixel[2])
        let key = (r << 16) | (g << 8) | b
        let existing = colors.get(key)
        if (existing) existing.count++
        else colors.set(key, { r, g, b, count: 1 })
      }
    }
    return [...colors.values()].sort((a, b) => b.count - a.count)
  }

  dispose() {
    let { gl } = this
    gl.deleteBuffer(this.pointBuffer)
    gl.deleteBuffer(this.shapeBuffer)
    gl.deleteVertexArray(this.pointVao)
    gl.deleteVertexArray(this.shapeVao)
    gl.deleteBuffer(this.postBuffer)
    gl.deleteVertexArray(this.postVao)
    gl.deleteFramebuffer(this.framebuffer)
    gl.deleteTexture(this.texture)
    gl.deleteProgram(this.pointProgram)
    gl.deleteProgram(this.shapeProgram)
    gl.deleteProgram(this.postProgram)
  }

  private drawPoints(scene: Scene) {
    let { gl } = this
    let length = scene.points.length * 8
    this.pointValues = ensureCapacity(this.pointValues, length)
    for (let index = 0; index < scene.points.length; index++) {
      let point = scene.points[index]
      let offset = index * 8
      this.pointValues[offset] = point.position.x
      this.pointValues[offset + 1] = point.position.y
      this.pointValues[offset + 2] = point.radius
      this.pointValues[offset + 3] = point.softness
      this.pointValues[offset + 4] = point.color.r
      this.pointValues[offset + 5] = point.color.g
      this.pointValues[offset + 6] = point.color.b
      this.pointValues[offset + 7] = point.color.a
    }
    gl.useProgram(this.pointProgram)
    gl.bindVertexArray(this.pointVao)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.pointBuffer)
    this.pointBufferBytes = uploadBuffer(gl, this.pointValues, length, this.pointBufferBytes)
    gl.uniform2f(gl.getUniformLocation(this.pointProgram, 'u_viewport'), this.canvas.width, this.canvas.height)
    this.cameraUniforms(this.pointProgram, scene)
    attribute(gl, this.pointProgram, 'a_position', 2, 32, 0)
    attribute(gl, this.pointProgram, 'a_radius', 1, 32, 8)
    attribute(gl, this.pointProgram, 'a_softness', 1, 32, 12)
    attribute(gl, this.pointProgram, 'a_color', 4, 32, 16)
    gl.drawArrays(gl.POINTS, 0, scene.points.length)
    gl.bindVertexArray(null)
  }

  private drawRectangles(scene: Scene) {
    let length = scene.rectangles.length * 6 * 6
    this.shapeValues = ensureCapacity(this.shapeValues, length)
    let offset = 0
    for (let mark of scene.rectangles) {
      let { x, y, width, height } = mark.bounds
      offset = writeShapeVertex(this.shapeValues, offset, x, y, mark.color)
      offset = writeShapeVertex(this.shapeValues, offset, x + width, y, mark.color)
      offset = writeShapeVertex(this.shapeValues, offset, x, y + height, mark.color)
      offset = writeShapeVertex(this.shapeValues, offset, x, y + height, mark.color)
      offset = writeShapeVertex(this.shapeValues, offset, x + width, y, mark.color)
      offset = writeShapeVertex(this.shapeValues, offset, x + width, y + height, mark.color)
    }
    this.drawShapeBuffer(length, glMode(this.gl, 'triangles'), scene)
  }

  private drawPaths(scene: Scene) {
    let length = scene.paths.reduce((sum, path) => sum + path.points.length * 6, 0)
    this.shapeValues = ensureCapacity(this.shapeValues, length)
    let offset = 0
    for (let path of scene.paths) {
      for (let point of path.points) offset = writeShapeVertex(this.shapeValues, offset, point.x, point.y, path.color)
    }
    this.drawShapeBuffer(length, glMode(this.gl, 'line-strip'), scene)
  }

  private drawShapeBuffer(length: number, mode: number, scene: Scene) {
    let { gl } = this
    gl.useProgram(this.shapeProgram)
    this.cameraUniforms(this.shapeProgram, scene)
    gl.bindVertexArray(this.shapeVao)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.shapeBuffer)
    this.shapeBufferBytes = uploadBuffer(gl, this.shapeValues, length, this.shapeBufferBytes)
    attribute(gl, this.shapeProgram, 'a_position', 2, 24, 0)
    attribute(gl, this.shapeProgram, 'a_color', 4, 24, 8)
    gl.drawArrays(mode, 0, length / 6)
    gl.bindVertexArray(null)
  }

  private cameraUniforms(program: WebGLProgram, scene: Scene) {
    let { gl } = this
    let minimum = Math.min(this.canvas.width, this.canvas.height)
    gl.uniform2f(gl.getUniformLocation(program, 'u_aspect'), minimum / this.canvas.width, minimum / this.canvas.height)
    gl.uniform2f(gl.getUniformLocation(program, 'u_cameraCenter'), scene.camera.center.x, scene.camera.center.y)
    gl.uniform2f(gl.getUniformLocation(program, 'u_cameraScale'), scene.camera.scale.x, scene.camera.scale.y)
  }

  private prepareFramebuffer() {
    let { gl } = this
    gl.bindTexture(gl.TEXTURE_2D, this.texture)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    if (this.framebufferWidth !== this.canvas.width || this.framebufferHeight !== this.canvas.height) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, this.canvas.width, this.canvas.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
      this.framebufferWidth = this.canvas.width
      this.framebufferHeight = this.canvas.height
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.texture, 0)
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('Post-processing framebuffer is incomplete')
  }

  private drawPost(scene: Scene) {
    let { gl } = this
    let settings = resolveEffects(scene.effects)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, this.canvas.width, this.canvas.height)
    gl.disable(gl.BLEND)
    gl.useProgram(this.postProgram)
    gl.bindVertexArray(this.postVao)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.postBuffer)
    attribute(gl, this.postProgram, 'a_position', 2, 8, 0)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.texture)
    uniform1i(gl, this.postProgram, 'u_scene', 0)
    uniform2f(gl, this.postProgram, 'u_resolution', this.canvas.width, this.canvas.height)
    for (let [name, value] of Object.entries(settings)) uniform1f(gl, this.postProgram, name, value)
    gl.drawArrays(gl.TRIANGLES, 0, 6)
    gl.bindVertexArray(null)
  }
}

function quantize(value: number) { return Math.min(255, Math.round(value / 16) * 16) }

function resolveEffects(effects: Scene['effects']): Record<string, number> {
  let output = {
    u_aberration: 0, u_aberrationAngle: 0,
    u_dither: 0, u_ditherScale: 1,
    u_grain: 0, u_grainScale: 1, u_grainSeed: 1,
    u_vignette: 0, u_vignetteSoftness: 0.5,
    u_contrast: 1,
  }
  for (let effect of effects) {
    if (effect.kind === 'chromatic-aberration') { output.u_aberration = effect.amount; output.u_aberrationAngle = effect.angle }
    if (effect.kind === 'dither') { output.u_dither = effect.strength; output.u_ditherScale = effect.scale }
    if (effect.kind === 'grain') { output.u_grain = effect.amount; output.u_grainScale = effect.scale; output.u_grainSeed = effect.seed }
    if (effect.kind === 'vignette') { output.u_vignette = effect.amount; output.u_vignetteSoftness = effect.softness }
    if (effect.kind === 'contrast') output.u_contrast = effect.amount
  }
  return output
}

function ensureCapacity(values: Float32Array<ArrayBuffer>, required: number): Float32Array<ArrayBuffer> {
  if (values.length >= required) return values
  let capacity = Math.max(256, values.length || 1)
  while (capacity < required) capacity *= 2
  return new Float32Array(capacity)
}

function uploadBuffer(
  gl: WebGL2RenderingContext,
  values: Float32Array,
  length: number,
  allocatedBytes: number,
): number {
  let requiredBytes = values.BYTES_PER_ELEMENT * length
  if (requiredBytes > allocatedBytes) {
    let allocated = values.byteLength
    gl.bufferData(gl.ARRAY_BUFFER, allocated, gl.DYNAMIC_DRAW)
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, values, 0, length)
    return allocated
  }
  gl.bufferSubData(gl.ARRAY_BUFFER, 0, values, 0, length)
  return allocatedBytes
}

function writeShapeVertex(values: Float32Array, offset: number, x: number, y: number, color: Scene['background']): number {
  values[offset] = x
  values[offset + 1] = y
  values[offset + 2] = color.r
  values[offset + 3] = color.g
  values[offset + 4] = color.b
  values[offset + 5] = color.a
  return offset + 6
}

function uniform1f(gl: WebGL2RenderingContext, program: WebGLProgram, name: string, value: number) { gl.uniform1f(gl.getUniformLocation(program, name), value) }
function uniform1i(gl: WebGL2RenderingContext, program: WebGLProgram, name: string, value: number) { gl.uniform1i(gl.getUniformLocation(program, name), value) }
function uniform2f(gl: WebGL2RenderingContext, program: WebGLProgram, name: string, x: number, y: number) { gl.uniform2f(gl.getUniformLocation(program, name), x, y) }

function attribute(gl: WebGL2RenderingContext, program: WebGLProgram, name: string, size: number, stride: number, offset: number) {
  let location = gl.getAttribLocation(program, name)
  gl.enableVertexAttribArray(location)
  gl.vertexAttribPointer(location, size, gl.FLOAT, false, stride, offset)
}

function createProgram(gl: WebGL2RenderingContext, vertexSource: string, fragmentSource: string): WebGLProgram {
  let program = gl.createProgram()!
  for (let [type, source] of [[gl.VERTEX_SHADER, vertexSource], [gl.FRAGMENT_SHADER, fragmentSource]] as const) {
    let shader = gl.createShader(type)!
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? 'Shader error')
    gl.attachShader(program, shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? 'Link error')
  return program
}

function glMode(gl: WebGL2RenderingContext, mode: 'triangles' | 'line-strip'): number {
  return mode === 'triangles' ? gl.TRIANGLES : gl.LINE_STRIP
}
