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
uniform float u_multiply;
void main() {
  float d = length(gl_PointCoord - vec2(0.5));
  float edge = v_softness <= 0.0
    ? 1.0 - step(0.5, d)
    : 1.0 - smoothstep(0.5 - fwidth(d) * v_softness, 0.5, d);
  if (edge <= 0.0) discard;
  float alpha = v_color.a * edge;
  outputColor = u_multiply > 0.5
    ? vec4(mix(vec3(1.0), v_color.rgb, alpha), 1.0)
    : vec4(v_color.rgb, alpha);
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
uniform float u_multiply;
void main() {
  outputColor = u_multiply > 0.5
    ? vec4(mix(vec3(1.0), v_color.rgb, v_color.a), 1.0)
    : v_color;
}`

const strokeVertex = `#version 300 es
in vec2 a_position; in vec4 a_color; in float a_across; in float a_along; in vec3 a_media;
uniform vec2 u_aspect; uniform vec2 u_cameraCenter; uniform vec2 u_cameraScale;
out vec4 v_color; out float v_across; out float v_along; flat out vec3 v_media;
void main() {
  vec2 world = (a_position - u_cameraCenter) * u_cameraScale;
  gl_Position = vec4(world.x * 2.0 * u_aspect.x, -world.y * 2.0 * u_aspect.y, 0.0, 1.0);
  v_color = a_color;
  v_across = a_across;
  v_along = a_along;
  v_media = a_media;
}`

const strokeFragment = `#version 300 es
precision highp float;
in vec4 v_color; in float v_across; in float v_along; flat in vec3 v_media;
uniform float u_multiply;
out vec4 outputColor;
float strokeHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7)) + v_media.z * 17.31) * 43758.5453123); }
void main() {
  float grain = clamp(v_media.x, 0.0, 1.0);
  float wetness = clamp(v_media.y, 0.0, 1.0);
  float edge = abs(v_across);
  // Anti-aliased stroke boundary.
  float body = 1.0 - smoothstep(1.0 - fwidth(v_across) * 1.5, 1.0, edge);
  if (body <= 0.0) discard;
  // Dry-brush breakup: streaks along the stroke, strongest near the edges.
  float alpha = v_color.a * body;
  if (grain > 0.0) {
    float streak = strokeHash(vec2(floor(v_across * 14.0), floor(v_along * 90.0)));
    float speckle = strokeHash(vec2(floor(v_along * 400.0), floor(v_across * 40.0)));
    float breakup = smoothstep(1.0 - grain, 1.0, mix(streak, speckle, 0.35) * (0.45 + 0.55 * edge));
    alpha *= 1.0 - breakup;
  }
  if (alpha <= 0.003) discard;
  // Wet-edge darkening: pigment pools toward the boundary.
  vec3 tone = v_color.rgb * (1.0 - wetness * 0.45 * smoothstep(0.35, 1.0, edge));
  outputColor = u_multiply > 0.5
    ? vec4(mix(vec3(1.0), tone, alpha), 1.0)
    : vec4(tone, alpha);
}`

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
  float vignette = smoothstep(max(0.0, 1.0 - u_vignetteSoftness), 1.0, edge);
  value *= 1.0 - vignette * u_vignette;
  outputColor = vec4(clamp(value, 0.0, 1.0), center.a);
}`

const blitVertex = `#version 300 es
in vec2 a_position; out vec2 v_uv;
void main() { v_uv = a_position * 0.5 + 0.5; gl_Position = vec4(a_position, 0.0, 1.0); }`

const blitFragment = `#version 300 es
precision highp float; in vec2 v_uv; out vec4 outputColor;
uniform sampler2D u_source;
void main() { outputColor = texture(u_source, v_uv); }`

const fullscreenQuad = new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1])

export class WebGlSceneRenderer {
  readonly gl: WebGL2RenderingContext
  readonly pointProgram: WebGLProgram
  readonly shapeProgram: WebGLProgram
  readonly strokeProgram: WebGLProgram
  readonly pointBuffer: WebGLBuffer
  readonly shapeBuffer: WebGLBuffer
  readonly strokeBuffer: WebGLBuffer
  readonly pointVao: WebGLVertexArrayObject
  readonly shapeVao: WebGLVertexArrayObject
  readonly strokeVao: WebGLVertexArrayObject
  readonly postProgram: WebGLProgram
  readonly blitProgram: WebGLProgram
  readonly postBuffer: WebGLBuffer
  readonly postVao: WebGLVertexArrayObject
  readonly blitVao: WebGLVertexArrayObject
  readonly framebuffer: WebGLFramebuffer
  readonly texture: WebGLTexture
  readonly supersampleFramebuffer: WebGLFramebuffer
  readonly supersampleTexture: WebGLTexture
  private pointValues = new Float32Array(0)
  private shapeValues = new Float32Array(0)
  private strokeValues = new Float32Array(0)
  private pointBufferBytes = 0
  private shapeBufferBytes = 0
  private strokeBufferBytes = 0
  private framebufferWidth = 0
  private framebufferHeight = 0
  private supersampleWidth = 0
  private supersampleHeight = 0
  /** Dimensions of the surface currently being drawn into. */
  private renderWidth = 0
  private renderHeight = 0

  constructor(readonly canvas: HTMLCanvasElement | OffscreenCanvas) {
    let gl = canvas.getContext('webgl2', { alpha: false, antialias: true, preserveDrawingBuffer: true }) as WebGL2RenderingContext | null
    if (!gl) throw new Error('WebGL2 is required')
    this.gl = gl
    this.pointProgram = createProgram(gl, pointVertex, pointFragment)
    this.shapeProgram = createProgram(gl, shapeVertex, shapeFragment)
    this.strokeProgram = createProgram(gl, strokeVertex, strokeFragment)
    this.postProgram = createProgram(gl, postVertex, postFragment)
    this.blitProgram = createProgram(gl, blitVertex, blitFragment)
    this.pointBuffer = gl.createBuffer()!
    this.shapeBuffer = gl.createBuffer()!
    this.strokeBuffer = gl.createBuffer()!
    this.pointVao = gl.createVertexArray()!
    this.shapeVao = gl.createVertexArray()!
    this.strokeVao = gl.createVertexArray()!
    this.postBuffer = gl.createBuffer()!
    this.postVao = gl.createVertexArray()!
    this.blitVao = gl.createVertexArray()!
    this.framebuffer = gl.createFramebuffer()!
    this.texture = gl.createTexture()!
    this.supersampleFramebuffer = gl.createFramebuffer()!
    this.supersampleTexture = gl.createTexture()!
    gl.bindBuffer(gl.ARRAY_BUFFER, this.postBuffer)
    gl.bufferData(gl.ARRAY_BUFFER, fullscreenQuad, gl.STATIC_DRAW)
  }

  /**
   * Render the scene. With a `target` larger than the canvas, marks are drawn
   * at target resolution and mipmap-downsampled onto the canvas, so the
   * preview shows exactly the tone of a print at that resolution instead of
   * losing ink to dot-per-pixel saturation.
   */
  render(scene: Scene, synchronize = false, target?: { width: number; height: number }): number {
    let { gl } = this
    let hasEffects = scene.effects.length > 0
    let maxSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number
    let supersampled = target !== undefined && (target.width > this.canvas.width || target.height > this.canvas.height)
    this.renderWidth = supersampled ? Math.min(maxSize, target!.width) : this.canvas.width
    this.renderHeight = supersampled ? Math.min(maxSize, target!.height) : this.canvas.height
    if (supersampled) {
      this.prepareSupersample(this.renderWidth, this.renderHeight)
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.supersampleFramebuffer)
    } else if (hasEffects) {
      this.prepareFramebuffer()
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer)
    } else {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    }
    gl.viewport(0, 0, this.renderWidth, this.renderHeight)
    gl.clearColor(scene.background.r, scene.background.g, scene.background.b, scene.background.a)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.enable(gl.BLEND)

    let strokes = scene.strokes ?? []
    let polygons = scene.polygons ?? []
    for (let multiply of [false, true]) {
      this.setBlend(multiply)
      let rectangles = scene.rectangles.filter((mark) => (mark.blend === 'multiply') === multiply)
      let polygonMarks = polygons.filter((mark) => (mark.blend === 'multiply') === multiply)
      let paths = scene.paths.filter((mark) => (mark.blend === 'multiply') === multiply)
      let strokeMarks = strokes.filter((mark) => (mark.blend === 'multiply') === multiply)
      let points = scene.points.filter((mark) => (mark.blend === 'multiply') === multiply)
      if (rectangles.length) this.drawRectangles(rectangles, scene, multiply)
      if (polygonMarks.length) this.drawPolygons(polygonMarks, scene, multiply)
      if (paths.length) this.drawPaths(paths, scene, multiply)
      if (strokeMarks.length) this.drawStrokes(strokeMarks, scene, multiply)
      if (points.length) this.drawPoints(points, scene, multiply)
    }
    if (supersampled) {
      // Downsample the high-resolution pass onto the canvas (or the post
      // input) through mipmaps for stable, alias-free minification.
      this.renderWidth = this.canvas.width
      this.renderHeight = this.canvas.height
      gl.bindTexture(gl.TEXTURE_2D, this.supersampleTexture)
      gl.generateMipmap(gl.TEXTURE_2D)
      if (hasEffects) {
        this.prepareFramebuffer()
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer)
      } else {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      }
      gl.viewport(0, 0, this.canvas.width, this.canvas.height)
      gl.disable(gl.BLEND)
      gl.useProgram(this.blitProgram)
      gl.bindVertexArray(this.blitVao)
      gl.bindBuffer(gl.ARRAY_BUFFER, this.postBuffer)
      attribute(gl, this.blitProgram, 'a_position', 2, 8, 0)
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, this.supersampleTexture)
      uniform1i(gl, this.blitProgram, 'u_source', 0)
      gl.drawArrays(gl.TRIANGLES, 0, 6)
      gl.bindVertexArray(null)
      gl.enable(gl.BLEND)
    }
    if (hasEffects) this.drawPost(scene)
    if (synchronize) gl.finish()
    else gl.flush()
    return scene.points.length + scene.rectangles.length + scene.paths.length + strokes.length + polygons.length
  }

  private prepareSupersample(width: number, height: number) {
    let { gl } = this
    gl.bindTexture(gl.TEXTURE_2D, this.supersampleTexture)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    if (this.supersampleWidth !== width || this.supersampleHeight !== height) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
      this.supersampleWidth = width
      this.supersampleHeight = height
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.supersampleFramebuffer)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.supersampleTexture, 0)
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('Supersampling framebuffer is incomplete')
  }

  private setBlend(multiply: boolean) {
    let { gl } = this
    if (multiply) gl.blendFunc(gl.DST_COLOR, gl.ZERO)
    else gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)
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
    gl.deleteBuffer(this.strokeBuffer)
    gl.deleteVertexArray(this.pointVao)
    gl.deleteVertexArray(this.shapeVao)
    gl.deleteVertexArray(this.strokeVao)
    gl.deleteProgram(this.strokeProgram)
    gl.deleteBuffer(this.postBuffer)
    gl.deleteVertexArray(this.postVao)
    gl.deleteFramebuffer(this.framebuffer)
    gl.deleteTexture(this.texture)
    gl.deleteFramebuffer(this.supersampleFramebuffer)
    gl.deleteTexture(this.supersampleTexture)
    gl.deleteVertexArray(this.blitVao)
    gl.deleteProgram(this.blitProgram)
    gl.deleteProgram(this.pointProgram)
    gl.deleteProgram(this.shapeProgram)
    gl.deleteProgram(this.postProgram)
  }

  private drawPoints(points: Scene['points'], scene: Scene, multiply: boolean) {
    let { gl } = this
    let length = points.length * 8
    this.pointValues = ensureCapacity(this.pointValues, length)
    for (let index = 0; index < points.length; index++) {
      let point = points[index]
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
    gl.uniform2f(gl.getUniformLocation(this.pointProgram, 'u_viewport'), this.renderWidth, this.renderHeight)
    uniform1f(gl, this.pointProgram, 'u_multiply', multiply ? 1 : 0)
    this.cameraUniforms(this.pointProgram, scene)
    attribute(gl, this.pointProgram, 'a_position', 2, 32, 0)
    attribute(gl, this.pointProgram, 'a_radius', 1, 32, 8)
    attribute(gl, this.pointProgram, 'a_softness', 1, 32, 12)
    attribute(gl, this.pointProgram, 'a_color', 4, 32, 16)
    gl.drawArrays(gl.POINTS, 0, points.length)
    gl.bindVertexArray(null)
  }

  private drawRectangles(rectangles: Scene['rectangles'], scene: Scene, multiply: boolean) {
    let length = rectangles.length * 6 * 6
    this.shapeValues = ensureCapacity(this.shapeValues, length)
    let offset = 0
    for (let mark of rectangles) {
      let { x, y, width, height } = mark.bounds
      offset = writeShapeVertex(this.shapeValues, offset, x, y, mark.color)
      offset = writeShapeVertex(this.shapeValues, offset, x + width, y, mark.color)
      offset = writeShapeVertex(this.shapeValues, offset, x, y + height, mark.color)
      offset = writeShapeVertex(this.shapeValues, offset, x, y + height, mark.color)
      offset = writeShapeVertex(this.shapeValues, offset, x + width, y, mark.color)
      offset = writeShapeVertex(this.shapeValues, offset, x + width, y + height, mark.color)
    }
    this.drawShapeBuffer(length, glMode(this.gl, 'triangles'), scene, multiply)
  }

  private drawPolygons(polygons: NonNullable<Scene['polygons']>, scene: Scene, multiply: boolean) {
    let triangles = polygons.map((mark) => triangulatePolygon(mark.points))
    let length = triangles.reduce((sum, indices) => sum + indices.length * 6, 0)
    this.shapeValues = ensureCapacity(this.shapeValues, length)
    let offset = 0
    for (let [markIndex, mark] of polygons.entries()) {
      for (let index of triangles[markIndex]) {
        let point = mark.points[index]
        offset = writeShapeVertex(this.shapeValues, offset, point.x, point.y, mark.color)
      }
    }
    this.drawShapeBuffer(length, glMode(this.gl, 'triangles'), scene, multiply)
  }

  private drawPaths(paths: Scene['paths'], scene: Scene, multiply: boolean) {
    let length = paths.reduce((sum, path) => sum + path.points.length * 6, 0)
    this.shapeValues = ensureCapacity(this.shapeValues, length)
    let offset = 0
    for (let path of paths) {
      for (let point of path.points) offset = writeShapeVertex(this.shapeValues, offset, point.x, point.y, path.color)
    }
    this.drawShapeBuffer(length, glMode(this.gl, 'line-strip'), scene, multiply)
  }

  private drawStrokes(strokes: NonNullable<Scene['strokes']>, scene: Scene, multiply: boolean) {
    let { gl } = this
    let floats = 0
    for (let mark of strokes) floats += Math.max(0, mark.points.length - 1) * 6 * strokeFloats
    this.strokeValues = ensureCapacity(this.strokeValues, floats)
    let offset = 0
    for (let mark of strokes) offset = writeStrokeVertices(this.strokeValues, offset, mark)
    gl.useProgram(this.strokeProgram)
    this.cameraUniforms(this.strokeProgram, scene)
    uniform1f(gl, this.strokeProgram, 'u_multiply', multiply ? 1 : 0)
    gl.bindVertexArray(this.strokeVao)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.strokeBuffer)
    this.strokeBufferBytes = uploadBuffer(gl, this.strokeValues, offset, this.strokeBufferBytes)
    let stride = strokeFloats * 4
    attribute(gl, this.strokeProgram, 'a_position', 2, stride, 0)
    attribute(gl, this.strokeProgram, 'a_color', 4, stride, 8)
    attribute(gl, this.strokeProgram, 'a_across', 1, stride, 24)
    attribute(gl, this.strokeProgram, 'a_along', 1, stride, 28)
    attribute(gl, this.strokeProgram, 'a_media', 3, stride, 32)
    gl.drawArrays(gl.TRIANGLES, 0, offset / strokeFloats)
    gl.bindVertexArray(null)
  }

  private drawShapeBuffer(length: number, mode: number, scene: Scene, multiply: boolean) {
    let { gl } = this
    gl.useProgram(this.shapeProgram)
    this.cameraUniforms(this.shapeProgram, scene)
    uniform1f(gl, this.shapeProgram, 'u_multiply', multiply ? 1 : 0)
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
    let minimum = Math.min(this.renderWidth, this.renderHeight)
    gl.uniform2f(gl.getUniformLocation(program, 'u_aspect'), minimum / this.renderWidth, minimum / this.renderHeight)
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

/** Floats per stroke vertex: position(2) color(4) across(1) along(1) media(3). */
const strokeFloats = 11

/** Extrude a stroke centerline into triangles with per-vertex width and color. */
function writeStrokeVertices(values: Float32Array, offset: number, mark: import('../generative/types.ts').StrokeMark): number {
  let { points, widths, colors } = mark
  if (points.length < 2) return offset
  let grain = mark.grain ?? 0
  let wetness = mark.wetness ?? 0
  let seed = mark.seed ?? 0
  let count = points.length
  let write = (index: number, side: number) => {
    let point = points[index]
    let normal = strokeNormal(points, index)
    let width = (widths[index] ?? widths[widths.length - 1] ?? 0) / 2
    let colorValue = colors[index] ?? colors[colors.length - 1]
    values[offset++] = point.x + normal.x * width * side
    values[offset++] = point.y + normal.y * width * side
    values[offset++] = colorValue.r
    values[offset++] = colorValue.g
    values[offset++] = colorValue.b
    values[offset++] = colorValue.a
    values[offset++] = side
    values[offset++] = index / (count - 1)
    values[offset++] = grain
    values[offset++] = wetness
    values[offset++] = seed
  }
  for (let index = 0; index < count - 1; index++) {
    write(index, -1)
    write(index + 1, -1)
    write(index, 1)
    write(index, 1)
    write(index + 1, -1)
    write(index + 1, 1)
  }
  return offset
}

function strokeNormal(points: Array<{ x: number; y: number }>, index: number): { x: number; y: number } {
  let previous = points[Math.max(0, index - 1)]
  let next = points[Math.min(points.length - 1, index + 1)]
  let tangentX = next.x - previous.x
  let tangentY = next.y - previous.y
  let length = Math.hypot(tangentX, tangentY)
  if (length < 1e-9) return { x: 0, y: 0 }
  return { x: -tangentY / length, y: tangentX / length }
}

/**
 * Ear-clipping triangulation for simple polygons. Returns indices into the
 * point array. Falls back to a triangle fan for degenerate input.
 */
export function triangulatePolygon(points: Array<{ x: number; y: number }>): number[] {
  let count = points.length
  if (count < 3) return []
  let indices: number[] = []
  let remaining = points.map((_, index) => index)
  // Determine winding so ear tests are orientation-independent.
  let area = 0
  for (let index = 0; index < count; index++) {
    let current = points[index]
    let next = points[(index + 1) % count]
    area += current.x * next.y - next.x * current.y
  }
  let winding = area >= 0 ? 1 : -1
  let guard = 0
  while (remaining.length > 3 && guard < count * count) {
    guard++
    let clipped = false
    for (let slot = 0; slot < remaining.length; slot++) {
      let previous = remaining[(slot + remaining.length - 1) % remaining.length]
      let current = remaining[slot]
      let next = remaining[(slot + 1) % remaining.length]
      let a = points[previous]
      let b = points[current]
      let c = points[next]
      let cross = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)
      if (cross * winding <= 1e-12) continue
      let contains = remaining.some((other) => {
        if (other === previous || other === current || other === next) return false
        return pointInTriangle(points[other], a, b, c)
      })
      if (contains) continue
      indices.push(previous, current, next)
      remaining.splice(slot, 1)
      clipped = true
      break
    }
    if (!clipped) break
  }
  if (remaining.length === 3) {
    indices.push(remaining[0], remaining[1], remaining[2])
  } else if (remaining.length > 3) {
    // Degenerate polygon: fall back to a fan so something reasonable renders.
    for (let slot = 1; slot < remaining.length - 1; slot++) indices.push(remaining[0], remaining[slot], remaining[slot + 1])
  }
  return indices
}

function pointInTriangle(point: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }, c: { x: number; y: number }): boolean {
  let d1 = (point.x - b.x) * (a.y - b.y) - (a.x - b.x) * (point.y - b.y)
  let d2 = (point.x - c.x) * (b.y - c.y) - (b.x - c.x) * (point.y - c.y)
  let d3 = (point.x - a.x) * (c.y - a.y) - (c.x - a.x) * (point.y - a.y)
  let hasNegative = d1 < 0 || d2 < 0 || d3 < 0
  let hasPositive = d1 > 0 || d2 > 0 || d3 > 0
  return !(hasNegative && hasPositive)
}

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
