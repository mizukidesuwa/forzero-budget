// @ts-check

const FULLSCREEN_VERTEX = `#version 300 es
precision highp float;
out vec2 vUv;
void main() {
  vUv = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(vUv * 2.0 - 1.0, 0.0, 1.0);
}`;

const SSAO_FRAGMENT = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uDepth;
uniform vec2 uTexel;
uniform vec2 uTangent;
uniform vec2 uClip;
out vec4 pixel;

float ign(vec2 xy) {
  return fract(52.9829189 * fract(dot(xy, vec2(0.06711056, 0.00583715))));
}

float linearize(float d) {
  float n = uClip.x, f = uClip.y;
  float ndc = d * 2.0 - 1.0;
  return (2.0 * n * f) / max(f + n - ndc * (f - n), 1e-4);
}

vec3 viewPosAt(vec2 uv, float z) {
  vec2 ndc = uv * 2.0 - 1.0;
  return vec3(ndc.x * uTangent.x * z, ndc.y * uTangent.y * z, -z);
}

void main() {
  float dC = texture(uDepth, vUv).r;
  if (dC >= 0.9999) {
    pixel = vec4(1.0);
    return;
  }
  float zC = linearize(dC);
  if (zC > 92.0) {
    pixel = vec4(1.0);
    return;
  }
  vec3 pC = viewPosAt(vUv, zC);

  float zL = linearize(texture(uDepth, vUv - vec2(uTexel.x, 0.0)).r);
  float zR = linearize(texture(uDepth, vUv + vec2(uTexel.x, 0.0)).r);
  float zD = linearize(texture(uDepth, vUv - vec2(0.0, uTexel.y)).r);
  float zU = linearize(texture(uDepth, vUv + vec2(0.0, uTexel.y)).r);

  vec3 dX = abs(zR - zC) < abs(zC - zL)
    ? viewPosAt(vUv + vec2(uTexel.x, 0.0), zR) - pC
    : pC - viewPosAt(vUv - vec2(uTexel.x, 0.0), zL);
  vec3 dY = abs(zU - zC) < abs(zC - zD)
    ? viewPosAt(vUv + vec2(0.0, uTexel.y), zU) - pC
    : pC - viewPosAt(vUv - vec2(0.0, uTexel.y), zD);
  vec3 n = normalize(cross(dX, dY));

  vec3 upVec = abs(n.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
  vec3 tangent = normalize(cross(upVec, n));
  vec3 bitangent = cross(n, tangent);

  float angle = ign(gl_FragCoord.xy) * 6.2831853;
  float ca = cos(angle), sa = sin(angle);
  float radius = 1.15;
  float bias = 0.065 + zC * 0.0045;
  float occ = 0.0;

  for (int i = 0; i < 8; i++) {
    float fi = float(i);
    float a = fi * 2.3999632 + angle;
    float r = sqrt((fi + 0.5) / 8.0);
    vec2 disk = vec2(cos(a), sin(a)) * r;
    vec3 dir = normalize(tangent * (disk.x * ca - disk.y * sa)
                       + bitangent * (disk.x * sa + disk.y * ca)
                       + n * (0.42 + 0.52 * (1.0 - r)));
    float stepScale = 0.25 + 0.75 * ((fi + 0.5) / 8.0);
    vec3 samplePos = pC + dir * (radius * stepScale);
    vec2 sUv = vec2(samplePos.x / max(-samplePos.z * uTangent.x, 1e-4),
                    samplePos.y / max(-samplePos.z * uTangent.y, 1e-4)) * 0.5 + 0.5;
    if (sUv.x <= 0.001 || sUv.x >= 0.999 || sUv.y <= 0.001 || sUv.y >= 0.999) continue;
    float sZ = linearize(texture(uDepth, sUv).r);
    float dz = (-sZ) - samplePos.z;
    float stepHeight = abs(zC - sZ);
    // Ignore shallow road-curb height steps (<14cm) so paths don't get dark cartoon borders.
    float curbMask = smoothstep(0.12, 0.34, stepHeight + max(0.0, dz));
    float rangeCheck = smoothstep(0.0, 1.0, radius / max(stepHeight, 1e-4));
    if (dz >= bias) occ += rangeCheck * curbMask;
  }

  float ao = 1.0 - (occ / 8.0) * 0.82;
  float distFade = smoothstep(52.0, 92.0, zC);
  ao = mix(clamp(ao, 0.22, 1.0), 1.0, distFade);
  pixel = vec4(ao, 0.0, 0.0, 1.0);
}`;

const SSAO_BLUR_FRAGMENT = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uAo;
uniform sampler2D uDepth;
uniform vec2 uTexel;
uniform vec2 uClip;
out vec4 pixel;

float linearize(float d) {
  float n = uClip.x, f = uClip.y;
  float ndc = d * 2.0 - 1.0;
  return (2.0 * n * f) / max(f + n - ndc * (f - n), 1e-4);
}

void main() {
  float dC = texture(uDepth, vUv).r;
  if (dC >= 0.9999) {
    pixel = vec4(1.0);
    return;
  }
  float zC = linearize(dC);
  float sum = 0.0;
  float weightSum = 0.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 uv = vUv + vec2(float(x), float(y)) * uTexel * 1.5;
      float ao = texture(uAo, uv).r;
      float zS = linearize(texture(uDepth, uv).r);
      float w = exp(-abs(zS - zC) * 1.4) * (x == 0 && y == 0 ? 2.0 : 1.0);
      sum += ao * w;
      weightSum += w;
    }
  }
  pixel = vec4(sum / max(weightSum, 1e-4), 0.0, 0.0, 1.0);
}`;

const BLOOM_PREFILTER_FRAGMENT = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uSource;
uniform vec2 uTexel;
uniform vec3 uParams;
out vec4 pixel;
vec3 safeSample(vec2 uv) {
  return min(texture(uSource, clamp(uv, uTexel * 0.5, 1.0 - uTexel * 0.5)).rgb, vec3(10.0));
}
void main() {
  vec3 c = safeSample(vUv) * 0.5
    + (safeSample(vUv + vec2(-1.0, -1.0) * uTexel)
     + safeSample(vUv + vec2( 1.0, -1.0) * uTexel)
     + safeSample(vUv + vec2(-1.0,  1.0) * uTexel)
     + safeSample(vUv + vec2( 1.0,  1.0) * uTexel)) * 0.125;
  float br = max(max(c.r, c.g), c.b);
  float threshold = uParams.x;
  float knee = uParams.y;
  float soft = clamp(br - threshold + knee, 0.0, 2.0 * knee);
  soft = (soft * soft) / (4.0 * knee + 1e-4);
  float contrib = max(soft, br - threshold) / max(br, 1e-4);
  pixel = vec4(c * max(contrib, 0.0), 1.0);
}`;

const BLOOM_DOWN_FRAGMENT = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uSource;
uniform vec2 uTexel;
out vec4 pixel;
void main() {
  vec3 sum = texture(uSource, vUv).rgb * 4.0;
  sum += texture(uSource, vUv - uTexel).rgb;
  sum += texture(uSource, vUv + uTexel).rgb;
  sum += texture(uSource, vUv + vec2(uTexel.x, -uTexel.y)).rgb;
  sum += texture(uSource, vUv + vec2(-uTexel.x, uTexel.y)).rgb;
  pixel = vec4(sum * 0.125, 1.0);
}`;

const BLOOM_UP_FRAGMENT = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uSource;
uniform sampler2D uDetail;
uniform vec2 uTexel;
uniform float uBlend;
out vec4 pixel;
void main() {
  vec3 sum = texture(uSource, vUv + vec2(-uTexel.x * 2.0, 0.0)).rgb;
  sum += texture(uSource, vUv + vec2( uTexel.x * 2.0, 0.0)).rgb;
  sum += texture(uSource, vUv + vec2(0.0, -uTexel.y * 2.0)).rgb;
  sum += texture(uSource, vUv + vec2(0.0,  uTexel.y * 2.0)).rgb;
  sum += texture(uSource, vUv + vec2(-uTexel.x, -uTexel.y)).rgb * 2.0;
  sum += texture(uSource, vUv + vec2( uTexel.x, -uTexel.y)).rgb * 2.0;
  sum += texture(uSource, vUv + vec2(-uTexel.x,  uTexel.y)).rgb * 2.0;
  sum += texture(uSource, vUv + vec2( uTexel.x,  uTexel.y)).rgb * 2.0;
  vec3 base = texture(uDetail, vUv).rgb;
  pixel = vec4(mix(base, sum / 12.0, uBlend), 1.0);
}`;

// The FXAA tone cache uses the same RGB10_A2 scale when writing and reading samples.
const toneCacheScale = 15 / 16;

const PRESENT_FRAGMENT = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uSource;
uniform sampler2D uBloom;
uniform sampler2D uAo;
uniform vec2 uTexel;
uniform float uExposure;
uniform float uBloomStrength;
uniform float uAoStrength;
uniform float uOutputScale;
uniform int uFxaa;
#ifdef FXAA_TONE_CACHE
uniform highp sampler2D uToneCache;
#endif
out vec4 pixel;

const mat3 agxMat = mat3(
  0.842479062253094,  0.0423282422610123, 0.0423756549057051,
  0.0784335999999992, 0.878468636469772,  0.0784336,
  0.0792237451477643, 0.0791661274605434, 0.879142973793104
);
const mat3 agxMatInv = mat3(
  1.19687900512017,  -0.0528968517574562, -0.0529716355144438,
 -0.0980208811401368, 1.15190312990417,   -0.0980434501171241,
 -0.0990297440797205,-0.0989611768448433,  1.15107367264116
);

vec3 agxContrast(vec3 x) {
  vec3 x2 = x * x;
  vec3 x4 = x2 * x2;
  return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4
    - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
}

vec3 toneAgx(vec2 uv) {
  vec3 hdr = texture(uSource, uv).rgb;
  float ao = texture(uAo, uv).r;
  float lumaHdr = dot(hdr, vec3(0.2126, 0.7152, 0.0722));
  float aoMix = mix(1.0, ao, uAoStrength * (1.0 - 0.35 * clamp(lumaHdr, 0.0, 1.0)));
  hdr = hdr * aoMix + texture(uBloom, uv).rgb * uBloomStrength;
  hdr *= uExposure;
  vec3 val = agxMat * max(hdr, vec3(1e-6));
  val = clamp(log2(val), -12.47393, 4.026069);
  val = (val + 12.47393) / 16.5;
  return clamp(agxMatInv * agxContrast(val), 0.0, 1.0);
}

float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }

vec3 fxaaProbe(vec2 offset) {
#ifdef FXAA_TONE_CACHE
  ivec2 last = textureSize(uToneCache, 0) - ivec2(1);
  ivec2 coord = clamp(ivec2(gl_FragCoord.xy) + ivec2(offset), ivec2(0), last);
  return texelFetch(uToneCache, coord, 0).rgb / ${toneCacheScale};
#else
  return toneAgx(vUv + offset * uTexel);
#endif
}

vec3 edgeColor(vec2 p) {
#ifdef FXAA_TONE_CACHE
  return texture(uToneCache,p).rgb / ${toneCacheScale};
#else
  return toneAgx(p);
#endif
}

void main() {
  if (uFxaa == 0) {
    pixel = vec4(toneAgx(vUv) * uOutputScale, 1.0);
    return;
  }
  vec3 center = fxaaProbe(vec2(0.0));
  float m = luma(center);
  float nw = luma(fxaaProbe(vec2(-1.0,  1.0)));
  float ne = luma(fxaaProbe(vec2( 1.0,  1.0)));
  float sw = luma(fxaaProbe(vec2(-1.0, -1.0)));
  float se = luma(fxaaProbe(vec2( 1.0, -1.0)));
  float lo = min(m, min(min(nw, ne), min(sw, se)));
  float hi = max(m, max(max(nw, ne), max(sw, se)));
  if (hi - lo < max(0.024, hi * 0.115)) {
    pixel = vec4(center, 1.0);
    return;
  }
  vec2 direction = vec2(nw + sw - ne - se, nw + ne - sw - se);
  float softness = max(0.008, (nw + ne + sw + se) * 0.028);
  direction = clamp(direction / (min(abs(direction.x), abs(direction.y)) + softness), vec2(-6.0), vec2(6.0)) * uTexel;
  // Reuse the filtered display color when the tone cache is available.
  vec3 a = (edgeColor(vUv - direction * 0.162) + edgeColor(vUv + direction * 0.162)) * 0.5;
  vec3 b = a * 0.5 + (edgeColor(vUv - direction * 0.495) + edgeColor(vUv + direction * 0.495)) * 0.25;
  float ba = luma(b);
  pixel = vec4(ba < lo || ba > hi ? a : b, 1.0);
}`;

/**
 * Create HDR render target + quarter-res Depth SSAO + restrained Dual Kawase Bloom + AgX/FXAA pipeline.
 * @param {WebGL2RenderingContext} gl
 * @param {(v: string, f: string, u: string[]) => { p: WebGLProgram, u: Record<string, WebGLUniformLocation | null> }} program
 */
export function createPostProcess(gl, program) {
  gl.getExtension('EXT_color_buffer_float');
  gl.getExtension('EXT_color_buffer_half_float');

  const testTarget = (/** @type {number} */ internalFormat, /** @type {number} */ format, /** @type {number} */ type) => {
    const tex = gl.createTexture();
    const fbo = gl.createFramebuffer();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, 2, 2, 0, format, type, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(fbo);
    gl.deleteTexture(tex);
    return ok;
  };

  const hdrSpec = testTarget(gl.R11F_G11F_B10F, gl.RGB, gl.UNSIGNED_INT_10F_11F_11F_REV)
    ? { internalFormat: gl.R11F_G11F_B10F, format: gl.RGB, type: gl.UNSIGNED_INT_10F_11F_11F_REV, isHdr: true }
    : testTarget(gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT)
      ? { internalFormat: gl.RGBA16F, format: gl.RGBA, type: gl.HALF_FLOAT, isHdr: true }
      : { internalFormat: gl.RGBA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE, isHdr: false };

  const supportedSamples = (() => {
    try {
      const colors = Array.from(gl.getInternalformatParameter(gl.RENDERBUFFER, hdrSpec.internalFormat, gl.SAMPLES) ?? []);
      const depths = Array.from(gl.getInternalformatParameter(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, gl.SAMPLES) ?? []);
      return [4, 2].filter(n => colors.includes(n) && depths.includes(n));
    } catch { return []; }
  })();

  const ssaoProg = program(FULLSCREEN_VERTEX, SSAO_FRAGMENT, ['uDepth', 'uTexel', 'uTangent', 'uClip']);
  const ssaoBlurProg = program(FULLSCREEN_VERTEX, SSAO_BLUR_FRAGMENT, ['uAo', 'uDepth', 'uTexel', 'uClip']);
  const prefilterProg = program(FULLSCREEN_VERTEX, BLOOM_PREFILTER_FRAGMENT, ['uSource', 'uTexel', 'uParams']);
  const downProg = program(FULLSCREEN_VERTEX, BLOOM_DOWN_FRAGMENT, ['uSource', 'uTexel']);
  const upProg = program(FULLSCREEN_VERTEX, BLOOM_UP_FRAGMENT, ['uSource', 'uDetail', 'uTexel', 'uBlend']);
  const presentUniforms = [
    'uSource', 'uBloom', 'uAo', 'uTexel', 'uExposure', 'uBloomStrength', 'uAoStrength', 'uOutputScale', 'uFxaa',
  ];
  const presentProg = program(FULLSCREEN_VERTEX, PRESENT_FRAGMENT, presentUniforms);
  const cachedFxaaProg = program(FULLSCREEN_VERTEX,
    PRESENT_FRAGMENT.replace('precision highp float;', '#define FXAA_TONE_CACHE\nprecision highp float;'),
    [...presentUniforms, 'uToneCache']);
  for (const { p, u } of [presentProg, cachedFxaaProg]) {
    gl.useProgram(p);
    gl.uniform1i(u.uSource, 0);
    gl.uniform1i(u.uBloom, 1);
    gl.uniform1i(u.uAo, 2);
    if (u.uToneCache) gl.uniform1i(u.uToneCache, 3);
  }

  const whiteTex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, whiteTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));

  /** @typedef {{fbo: WebGLFramebuffer | null, tex: WebGLTexture | null, w: number, h: number, valid: boolean}} Mip */
  /** @returns {Mip} */
  const createMip = () => ({ fbo: null, tex: null, w: 0, h: 0, valid: false });
  const bloom = {
    nearMip: createMip(),
    middleMip: createMip(),
    farMip: createMip(),
    upMiddle: createMip(),
    upNear: createMip(),
    ready: false,
  };
  const ssao = {
    raw: createMip(),
    blur: createMip(),
    ready: false,
  };
  const toneCache = createMip();

  /** @returns {{resolve:WebGLFramebuffer|null, color:WebGLTexture|null, depthTex:WebGLTexture|null,
   * msaa:WebGLFramebuffer|null, sampleColor:WebGLRenderbuffer|null, sampleDepth:WebGLRenderbuffer|null}} */
  const emptyTargets = () => ({
    resolve: null, color: null, depthTex: null, msaa: null, sampleColor: null, sampleDepth: null,
  });
  const scene = {
    compact: false,
    reduced: false, viewWidth: 0, viewHeight: 0,
    effects: false,
    width: 0, height: 0, mode: '', samples: 0, valid: false,
    ...emptyTargets(),
  };

  function configureTex(/** @type {WebGLTexture | null} */ tex, /** @type {number} */ w, /** @type {number} */ h,
    /** @type {number} */ internalFormat, /** @type {number} */ format, /** @type {number} */ type, filter = /** @type {number} */ (gl.LINEAR)) {
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, w, h, 0, format, type, null);
  }

  function ensureMip(/** @type {Mip} */ mip, /** @type {number} */ w, /** @type {number} */ h,
    internalFormat = /** @type {number} */ (hdrSpec.internalFormat), format = /** @type {number} */ (hdrSpec.format), type = /** @type {number} */ (hdrSpec.type)) {
    if (mip.w === w && mip.h === h) return mip.valid;
    mip.fbo ??= gl.createFramebuffer();
    mip.tex ??= gl.createTexture();
    mip.w = w; mip.h = h;
    if (!mip.fbo || !mip.tex) return rejectMip(mip);
    configureTex(mip.tex, w, h, internalFormat, format, type, gl.LINEAR);
    gl.bindFramebuffer(gl.FRAMEBUFFER, mip.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, mip.tex, 0);
    mip.valid = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    return mip.valid || rejectMip(mip);
  }

  /** Remember the failed size. Do not retry a full-screen cache every frame.
   * @param {Mip} mip */
  function rejectMip(mip) {
    const { w, h } = mip;
    releaseMip(mip);
    mip.w = w;
    mip.h = h;
    return false;
  }

  /** @param {Mip} mip */
  function releaseMip(mip) {
    if (!mip.fbo && !mip.tex && !mip.w && !mip.h) return;
    gl.deleteFramebuffer(mip.fbo);
    gl.deleteTexture(mip.tex);
    Object.assign(mip, createMip());
  }

  function releaseSamples() {
    gl.deleteFramebuffer(scene.msaa);
    gl.deleteRenderbuffer(scene.sampleColor);
    gl.deleteRenderbuffer(scene.sampleDepth);
    scene.msaa = scene.sampleColor = scene.sampleDepth = null;
    scene.samples = 0;
  }

  function release() {
    releaseSamples();
    gl.deleteFramebuffer(scene.resolve);
    gl.deleteTexture(scene.color);
    gl.deleteTexture(scene.depthTex);
    Object.assign(scene, emptyTargets(), { valid: false, width: 0, height: 0, mode: '' });
    for (const mip of [bloom.nearMip, bloom.middleMip, bloom.farMip, bloom.upMiddle, bloom.upNear,
      ssao.raw, ssao.blur, toneCache]) releaseMip(mip);
    ssao.ready = bloom.ready = false;
  }

  // The default framebuffer includes depth and can still display the
  // scene. Free partial allocations and retry on the next size or resume.
  function rejectScene() {
    const { width, height, mode } = scene;
    release();
    Object.assign(scene, { width, height, mode });
    return null;
  }

  /** @param {number} width @param {number} height @param {boolean} compact @param {boolean} effects */
  function configureEffects(width, height, compact, effects) {
    const w4 = Math.max(2, width >> 2), h4 = Math.max(2, height >> 2);
    const w8 = Math.max(2, width >> 3), h8 = Math.max(2, height >> 3);
    bloom.ready = effects && ensureMip(bloom.nearMip, w4, h4);
    ssao.ready = false;
    if (!effects) releaseMip(bloom.nearMip);
    if (effects && !compact) {
      bloom.ready = ensureMip(bloom.middleMip, w8, h8) &&
        ensureMip(bloom.farMip, Math.max(2, w8 >> 1), Math.max(2, h8 >> 1)) &&
        ensureMip(bloom.upMiddle, w8, h8) && ensureMip(bloom.upNear, w4, h4) && bloom.ready;
      ssao.ready = ensureMip(ssao.raw, w4, h4, gl.R8, gl.RED, gl.UNSIGNED_BYTE) &&
        ensureMip(ssao.blur, w4, h4, gl.R8, gl.RED, gl.UNSIGNED_BYTE);
    } else {
      for (const mip of [bloom.middleMip, bloom.farMip, bloom.upMiddle, bloom.upNear, ssao.raw, ssao.blur]) releaseMip(mip);
    }
  }

  function attachBuffer(/** @type {WebGLRenderbuffer | null} */ buf, /** @type {number} */ attachment, /** @type {number} */ fmt, /** @type {number} */ w, /** @type {number} */ h, samples = 0) {
    gl.bindRenderbuffer(gl.RENDERBUFFER, buf);
    if (samples) gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, fmt, w, h);
    else gl.renderbufferStorage(gl.RENDERBUFFER, fmt, w, h);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, attachment, gl.RENDERBUFFER, buf);
  }

  function bindTex(/** @type {number} */ slot, /** @type {WebGLTexture | null} */ tex) {
    gl.activeTexture(gl.TEXTURE0 + slot);
    gl.bindTexture(gl.TEXTURE_2D, tex);
  }

  /** Reuse a complete, matching tone target only. Resize and manual AA use the regular path.
   * @param {number} width @param {number} height @param {string} aa */
  function sceneScale(width, height, aa, requested = 1) {
    return aa === 'fxaa' && toneCache.valid && toneCache.w === width && toneCache.h === height ? requested : 1;
  }

  /** @param {number} width @param {number} height @param {string} aa @param {boolean} compact @param {boolean} effects */
  function beginScene(width, height, aa, compact, effects, scale = 1) {
    const mode = aa || 'off';
    const sizeChanged = scene.width !== width || scene.height !== height;
    const effectsChanged = scene.compact !== compact || scene.effects !== effects;
    if (sizeChanged || scene.mode !== mode || effectsChanged) {
      if (sizeChanged || scene.mode !== mode) releaseSamples();
      if (mode === 'off') releaseMip(toneCache);
      scene.compact = compact;
      scene.effects = effects;
      scene.width = width; scene.height = height; scene.mode = mode;
      if (sizeChanged) {
        scene.resolve ??= gl.createFramebuffer();
        scene.color ??= gl.createTexture();
        scene.depthTex ??= gl.createTexture();
        if (!scene.resolve || !scene.color || !scene.depthTex) return rejectScene();
        configureTex(scene.color, width, height, hdrSpec.internalFormat, hdrSpec.format, hdrSpec.type, gl.LINEAR);
        configureTex(scene.depthTex, width, height, gl.DEPTH_COMPONENT24, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.NONE);
        gl.bindFramebuffer(gl.FRAMEBUFFER, scene.resolve);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, scene.color, 0);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, scene.depthTex, 0);
        scene.valid = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
        if (!scene.valid) return rejectScene();
      }
      if (!scene.valid) return null;
      if (sizeChanged || effectsChanged) configureEffects(width, height, compact, effects);
      if (!scene.samples && (mode === 'msaa' || mode === 'msaa2')) {
        scene.msaa = gl.createFramebuffer();
        scene.sampleColor = gl.createRenderbuffer();
        scene.sampleDepth = gl.createRenderbuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, scene.msaa);
        for (const count of supportedSamples) {
          if (!scene.msaa || !scene.sampleColor || !scene.sampleDepth) break;
          if (mode === 'msaa2' && count > 2) continue;
          attachBuffer(scene.sampleColor, gl.COLOR_ATTACHMENT0, hdrSpec.internalFormat, width, height, count);
          attachBuffer(scene.sampleDepth, gl.DEPTH_ATTACHMENT, gl.DEPTH_COMPONENT24, width, height, count);
          if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE) {
            scene.samples = count;
            break;
          }
        }
        if (!scene.samples) releaseSamples();
      }
    }
    if (!scene.valid) return null;
    scene.reduced = scale < 1;
    scene.viewWidth = Math.max(1, Math.round(width * scale));
    scene.viewHeight = Math.max(1, Math.round(height * scale));
    gl.bindFramebuffer(gl.FRAMEBUFFER, scene.samples ? scene.msaa : scene.resolve);
    gl.viewport(0, 0, scene.viewWidth, scene.viewHeight);
    return scene;
  }

  /**
   * @param {ReturnType<typeof program>} pipeline
   * @param {number} width @param {number} height
   * @param {number} exposure @param {number} bloomStrength @param {number} aoStrength
   * @param {boolean} fxaa
   */
  function drawPresent({ p, u }, width, height, exposure, bloomStrength, aoStrength, fxaa, outputScale = 1) {
    gl.useProgram(p);
    gl.uniform2f(u.uTexel, 1 / width, 1 / height);
    gl.uniform1f(u.uExposure, exposure);
    gl.uniform1f(u.uBloomStrength, bloomStrength);
    gl.uniform1f(u.uAoStrength, aoStrength);
    gl.uniform1f(u.uOutputScale, outputScale);
    gl.uniform1i(u.uFxaa, fxaa ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /**
   * @param {number} width @param {number} height @param {string} aa
   * @param {{ tangent?: number[], near?: number, far?: number }} camera
   * @param {number} exposure @param {number} bloomStrength @param {number} aoStrength
   */
  function present(width, height, aa, camera, exposure = 0.95, bloomStrength = 0.09, aoStrength = 0.45) {
    if (!scene.valid) return false;
    const runSsao = ssao.ready && aoStrength > 0.01 && Array.isArray(camera?.tangent);
    if (scene.samples) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, scene.msaa);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, scene.resolve);
      gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height,
        gl.COLOR_BUFFER_BIT | (runSsao ? gl.DEPTH_BUFFER_BIT : 0), gl.NEAREST);
      // Neither per-sample attachment is read again. Tile GPUs can discard both.
      gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT]);
    } else if (!runSsao) {
      gl.invalidateFramebuffer(gl.FRAMEBUFFER, [gl.DEPTH_ATTACHMENT]);
    }

    gl.disable(gl.DEPTH_TEST);
    gl.bindVertexArray(null);

    if (scene.reduced) {
      // Keep UVs aligned with the original HDR texture. Tone-map just the
      // rendered rectangle, then scale it without sampling its unused border.
      const { viewWidth, viewHeight } = scene;
      gl.bindFramebuffer(gl.FRAMEBUFFER, toneCache.fbo);
      gl.viewport(0, 0, width, height);
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(0, 0, viewWidth, viewHeight);
      bindTex(0, scene.color);
      bindTex(1, whiteTex);
      bindTex(2, whiteTex);
      drawPresent(presentProg, width, height, exposure, 0, 0, false);
      gl.disable(gl.SCISSOR_TEST);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
      gl.blitFramebuffer(0, 0, viewWidth, viewHeight, 0, 0, width, height, gl.COLOR_BUFFER_BIT, gl.LINEAR);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
      gl.enable(gl.DEPTH_TEST);
      return true;
    }

    if (runSsao) {
      const tangent = /** @type {number[]} */ (camera.tangent);
      const near = camera.near ?? 0.56, far = camera.far ?? 1200;
      gl.bindFramebuffer(gl.FRAMEBUFFER, ssao.raw.fbo);
      gl.viewport(0, 0, ssao.raw.w, ssao.raw.h);
      gl.useProgram(ssaoProg.p);
      bindTex(0, scene.depthTex);
      gl.uniform1i(ssaoProg.u.uDepth, 0);
      gl.uniform2f(ssaoProg.u.uTexel, 1 / ssao.raw.w, 1 / ssao.raw.h);
      gl.uniform2f(ssaoProg.u.uTangent, tangent[0], tangent[1]);
      gl.uniform2f(ssaoProg.u.uClip, near, far);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      gl.bindFramebuffer(gl.FRAMEBUFFER, ssao.blur.fbo);
      gl.viewport(0, 0, ssao.blur.w, ssao.blur.h);
      gl.useProgram(ssaoBlurProg.p);
      bindTex(0, ssao.raw.tex);
      bindTex(1, scene.depthTex);
      gl.uniform1i(ssaoBlurProg.u.uAo, 0);
      gl.uniform1i(ssaoBlurProg.u.uDepth, 1);
      gl.uniform2f(ssaoBlurProg.u.uTexel, 1 / ssao.blur.w, 1 / ssao.blur.h);
      gl.uniform2f(ssaoBlurProg.u.uClip, near, far);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    drawBloom(width, height);

    // Reuse tone-mapped pixel centers for the five FXAA edge probes.
    const fxaa = aa !== 'off';
    const useToneCache = fxaa && ensureMip(toneCache, width, height, gl.RGB10_A2, gl.RGBA, gl.UNSIGNED_INT_2_10_10_10_REV);
    const presentAoStrength = runSsao ? aoStrength : 0;
    const presentBloomStrength = bloom.ready ? bloomStrength : 0;
    gl.viewport(0, 0, width, height);
    bindTex(0, scene.color);
    bindTex(1, bloom.ready ? (scene.compact ? bloom.nearMip.tex : bloom.upNear.tex) : whiteTex);
    bindTex(2, runSsao ? ssao.blur.tex : whiteTex);
    if (useToneCache) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, toneCache.fbo);
      drawPresent(presentProg, width, height, exposure, presentBloomStrength, presentAoStrength, false, toneCacheScale);
      bindTex(3, toneCache.tex);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    drawPresent(useToneCache ? cachedFxaaProg : presentProg, width, height, exposure, presentBloomStrength, presentAoStrength, fxaa);
    gl.enable(gl.DEPTH_TEST);
    return true;
  }

  /** @param {number} width @param {number} height */
  function drawBloom(width, height) {
    if (!bloom.ready) return;
    gl.bindFramebuffer(gl.FRAMEBUFFER, bloom.nearMip.fbo);
    gl.viewport(0, 0, bloom.nearMip.w, bloom.nearMip.h);
    gl.useProgram(prefilterProg.p);
    bindTex(0, scene.color);
    gl.uniform1i(prefilterProg.u.uSource, 0);
    gl.uniform2f(prefilterProg.u.uTexel, 1 / width, 1 / height);
    gl.uniform3f(prefilterProg.u.uParams, 1.35, 0.35, 0.0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // At small display sizes the quarter-size highlight prefilter already spans several output pixels.
    if (!scene.compact) {
      // 2. Downsample -> bloom.middleMip -> bloom.farMip
      gl.useProgram(downProg.p);
      for (const [src, dst] of [[bloom.nearMip, bloom.middleMip], [bloom.middleMip, bloom.farMip]]) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo);
        gl.viewport(0, 0, dst.w, dst.h);
        bindTex(0, src.tex);
        gl.uniform1i(downProg.u.uSource, 0);
        gl.uniform2f(downProg.u.uTexel, 1 / src.w, 1 / src.h);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }

      // 3. Upsample -> bloom.upMiddle -> bloom.upNear
      gl.useProgram(upProg.p);
      /** @type {Array<[ReturnType<typeof createMip>, ReturnType<typeof createMip>, ReturnType<typeof createMip>, number]>} */
      const ups = [
        [bloom.farMip, bloom.middleMip, bloom.upMiddle, 0.55],
        [bloom.upMiddle, bloom.nearMip, bloom.upNear, 0.52],
      ];
      for (const [src, detail, dst, blend] of ups) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo);
        gl.viewport(0, 0, dst.w, dst.h);
        bindTex(0, src.tex);
        bindTex(1, detail.tex);
        gl.uniform1i(upProg.u.uSource, 0);
        gl.uniform1i(upProg.u.uDetail, 1);
        gl.uniform2f(upProg.u.uTexel, 1 / src.w, 1 / src.h);
        gl.uniform1f(upProg.u.uBlend, blend);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
    }

  }

  return {
    hdrSpec,
    release,
    sceneScale,
    beginScene,
    present,
    get samples() { return scene.samples; },
  };
}
