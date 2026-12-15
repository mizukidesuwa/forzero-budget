import { streetDetail, visibilityMargin } from '../data/map-assets.js';
import { createPropStream, uploadPropGeometry } from './prop-stream.js';
import { uploadLabelLayers } from './label-layers.js';
import { createWallVisibility } from './wall-visibility.js';
import { createRangeDrawer } from './range-drawer.js';
import { createRigBatches } from './rig-batches.js';
import { packStaticMesh, enableStaticAttributes } from './static-vertices.js';
import { bakeCloudDensity } from './cloud-texture.js';
import { uploadGroundCover } from './ground-cover.js';
import { createTerrainField } from './terrain-field.js';
import { createLabelTextures, enableShapeAttributes, releaseStaging } from './mesh-resources.js';
import { graphicsPresets, nearShadowResolution, touchSignWidth } from '../data/display-resolution.js';
import { createPostProcess } from './post-process.js';
import { createWakeLines } from './wake-lines.js';
import { createSignRasterizer } from '../core/sign-source.js';
import { signCanvas } from '../core/canvas.js';
import { readShapeGeometry } from '../core/shape.js';
import { WATER_Y, add, identity, multiply, ortho, randomSource, scale, viewAt } from '../core/math.js';
import { currentWeather, getActiveWeatherId } from './atmosphere.js';
import { frustumPlanes, reflectionCrop, seesBounds, shapeBounds, waterReflectionArea } from './bounds.js';
import { createStaticCuller, createVisibilityWindow, visibilityDomain } from './static-visibility.js';
import { DEPTH_FRAGMENT, DEPTH_VERTEX, FRAGMENT, MOTE_FRAGMENT, MOTE_VERTEX, PUDDLE_FRAGMENT, PUDDLE_VERTEX, RAIN_FRAGMENT, RAIN_VERTEX, SKY_FRAGMENT, SKY_VERTEX, VERTEX } from './shaders.js';
import { createTrafficBatchDrawer } from './traffic.js';
import { createLocalLights } from './local-lights.js';
import { createTireEffects } from './tire-effects.js';

export function reflectionAreaForView(world, camera, frustum, graphics, lakeBounds = []) {
  if (!world.hasWater || (world.clearReflectionsOnly && graphics.effects !== 'full')) return null;
  return waterReflectionArea(camera, frustum, world.waterBounds ?? lakeBounds);
}

export function renderer(canvas, lakeBounds = [], { touch = false } = {}) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: true, powerPreference: 'high-performance' });
  if (!gl) throw new Error('WebGL 2 unavailable');
  const viewportLimit = gl.getParameter(gl.MAX_VIEWPORT_DIMS);
  const maxTexSize = gl.getParameter(gl.MAX_TEXTURE_SIZE);
  const attachmentLimit = Math.min(maxTexSize, gl.getParameter(gl.MAX_RENDERBUFFER_SIZE));
  const anisoExt = gl.getExtension('EXT_texture_filter_anisotropic')
    || gl.getExtension('MOZ_EXT_texture_filter_anisotropic')
    || gl.getExtension('WEBKIT_EXT_texture_filter_anisotropic');
  const maxAniso = anisoExt ? Math.min(8, gl.getParameter(anisoExt.MAX_TEXTURE_MAX_ANISOTROPY_EXT)) : 0;
  gl.enable(gl.DEPTH_TEST);
  gl.clearColor(.735, .790, .758, 1);

  function shader(name, source) {
    const compiled = gl.createShader(name);
    gl.shaderSource(compiled, source);
    gl.compileShader(compiled);
    return compiled;
  }

  function program(vertex, fragment, uniforms, feedback = null) {
    const p = gl.createProgram();
    const sources = [];
    try {
      sources.push(shader(gl.VERTEX_SHADER, vertex));
      sources.push(shader(gl.FRAGMENT_SHADER, fragment));
      sources.forEach(s => gl.attachShader(p, s));
      if (feedback) gl.transformFeedbackVaryings(p, feedback, gl.INTERLEAVED_ATTRIBS);
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
        throw new Error([...sources.map(s=>gl.getShaderInfoLog(s)),gl.getProgramInfoLog(p)].filter(Boolean).join('\n'));
      }
    } catch (error) {
      gl.deleteProgram(p);
      throw error;
    } finally {
      sources.forEach(s => gl.deleteShader(s));
    }
    const u = Object.fromEntries(uniforms.map(name => [name, gl.getUniformLocation(p, name)]));
    return { p, u };
  }

  const drawBatches = createRangeDrawer(gl);
  const rigs = createRigBatches(gl,drawBatches);
  const surfaceUniforms = ['uVp', 'uModel', 'uRig','uLayers','uVehicles','uFirst','uLight', 'uNearLight', 'uFarOnly', 'uEye', 'uSun', 'uDepth', 'uNearDepth',
    'uReflection', 'uDecal', 'uGroundNoise', 'uTerrainField', 'uTerrainDomain', 'uCover', 'uCoverDomain', 'uPropFade', 'uSize', 'uTime', 'uMaterial', 'uMirror', 'uGhost', 'uReflect',
    'uFogColor', 'uFillLow', 'uFillHigh', 'uSunColor', 'uHeadPos', 'uHeadDir', 'uRiderPos', 'uAtmosphere', 'uFogParams', 'uDormBlackout', 'uSignColors', 'uLabels'];
  const localLights = createLocalLights(gl, program);
  const propStream = createPropStream(gl);
  function surfaceProgram(vertex, fragment, instances = false) {
    function link(source, uniforms) {
      const pipeline = program(vertex, source, instances ? [...uniforms,'uBase'] : uniforms);
      if (instances) propStream.connect(pipeline.p);
      gl.useProgram(pipeline.p);
      const { u } = pipeline;
      gl.uniform1i(u.uDepth, 0);
      gl.uniform1i(u.uNearDepth, 1);
      gl.uniform1i(u.uReflection, 2);
      gl.uniform1i(u.uDecal, 3);
      gl.uniform1i(u.uGroundNoise, 4);
      gl.uniform1i(u.uTerrainField, 6);
      gl.uniform1i(u.uCover, 7);
      if (u.uLabels) gl.uniform1i(u.uLabels,8);
      return pipeline;
    }
    const unlit = link(fragment, surfaceUniforms);
    let lit;
    return {
      unlit,
      withLights() {
        if (!lit) {
          lit = link(fragment.replace('precision highp float;', '#define LOCAL_LIGHTS\nprecision highp float;'),
            [...surfaceUniforms, 'uStreetLightCount']);
          localLights.connect(lit.p);
        }
        return lit;
      },
    };
  }
  const maskedSurface = surfaceProgram(VERTEX.replace('precision highp float;', '#define LABELS\nprecision highp float;'), FRAGMENT);
  const opaqueSurface = surfaceProgram(rigs.vertex(VERTEX), FRAGMENT.replace('precision highp float;', '#define OPAQUE_PASS\nprecision highp float;'));
  // Solid scenery already uses world coordinates and needs only its opaque material.
  const staticVertex = VERTEX.replace('precision highp float;', '#define STATIC_SCENE\nprecision highp float;');
  const staticFragment = FRAGMENT.replace('precision highp float;',
    '#define OPAQUE_PASS\n#define STATIC_SCENE\nprecision highp float;');
  const solidSurface = surfaceProgram(staticVertex, staticFragment);
  const terrainSurface = surfaceProgram(staticVertex,
    FRAGMENT.replace('precision highp float;', '#define OPAQUE_PASS\n#define TERRAIN_PASS\nprecision highp float;'));
  const foliageSurface = surfaceProgram(
    VERTEX.replace('precision highp float;', '#define STATIC_SCENE\n#define FOLIAGE_PASS\nprecision highp float;'),
    FRAGMENT.replace('precision highp float;', '#define OPAQUE_PASS\n#define STATIC_SCENE\n#define FOLIAGE_PASS\nprecision highp float;'));
  const propSurface = surfaceProgram(
    propStream.vertex(VERTEX),
    FRAGMENT.replace('precision highp float;', '#define OPAQUE_PASS\n#define PROP_INSTANCES\nprecision highp float;'), true);
  let trafficSurface, drawTrafficBatches;
  const clouds = bakeCloudDensity(gl, program);
  const skyFragment = clouds ? SKY_FRAGMENT.replace('precision highp float;', '#define CLOUD_TEXTURE\nprecision highp float;') : SKY_FRAGMENT;
  const sky = program(SKY_VERTEX, skyFragment, ['uCloudDensity', 'uDomain', 'uRight', 'uUp', 'uBack', 'uSun', 'uSkyLow', 'uSkyHigh', 'uCloudColor', 'uSunGlow', 'uTangent', 'uCloudAlpha', 'uMirror','uTime']);
  if (clouds) {
    gl.useProgram(sky.p);
    gl.uniform1i(sky.u.uCloudDensity,5);
    gl.uniform4fv(sky.u.uDomain,clouds.domain);
  }
  const depth = program(rigs.vertex(DEPTH_VERTEX), DEPTH_FRAGMENT, ['uVp', 'uModel','uRig']);
  const propDepth = program(propStream.vertex(DEPTH_VERTEX), DEPTH_FRAGMENT, ['uVp','uBase']);
  propStream.connect(propDepth.p);
  const rainProg = program(RAIN_VERTEX, RAIN_FRAGMENT, ['uVp', 'uEye', 'uTime']);
  const moteProg = program(MOTE_VERTEX, MOTE_FRAGMENT, ['uVp', 'uEye', 'uTime']);
  const puddleProg = program(PUDDLE_VERTEX, PUDDLE_FRAGMENT, [
    'uVp', 'uEye', 'uSun', 'uFillLow', 'uFillHigh', 'uFogColor', 'uFogParams', 'uAtmosphere', 'uTime', 'uRipples',
  ]);
  const post = createPostProcess(gl, program);
  const drawTireEffects = createTireEffects(gl, program);

  const rasterize = createSignRasterizer(touch ? touchSignWidth : Infinity);
  const fullColor = new Float32Array([-1, 0, 0, 0, 0, 0]);
  function canvasTexture(source) {
    const mask = !!source.palette;
    const pixels = rasterize(source, mask);
    const tex = gl.createTexture();
    if (!tex) throw new Error('Cannot allocate map texture');
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    try {
      gl.texImage2D(gl.TEXTURE_2D, 0, mask ? gl.R8 : gl.RGBA, mask ? gl.RED : gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    } catch (error) {
      gl.deleteTexture(tex);
      throw error;
    } finally {
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    }
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (anisoExt && maxAniso > 1) gl.texParameterf(gl.TEXTURE_2D, anisoExt.TEXTURE_MAX_ANISOTROPY_EXT, maxAniso);
    return tex;
  }

  const labelTextures = createLabelTextures(canvasTexture, texture => gl.deleteTexture(texture));

  class Mesh {
    constructor(shape, material = 0, image = null, dynamic = false) {
      this.material = material;
      this.label = image ? labelTextures.acquire(image) : null;
      this.palette = image?.palette;
      this.texture = this.label?.texture ?? flatTexture;
      this.usage = dynamic ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW;
      this.dynamic = dynamic;
      this.offset = 0;
      this.vertexCapacity = 0;
      const source = readShapeGeometry(shape);
      if (!dynamic && !(source.vertices instanceof Float32Array)) this.bounds = shapeBounds(source.vertices);
      this.vao = gl.createVertexArray();
      this.vbo = gl.createBuffer();
      this.index = gl.createBuffer();
      try {
        if (!this.vao || !this.vbo || !this.index) throw new Error('Cannot allocate scene mesh');
        this.update(source);
        if (this.staticStride) enableStaticAttributes(gl, this.staticStride);
        else enableShapeAttributes(gl);
      } catch (error) {
        this.dispose();
        throw error;
      } finally {
        gl.bindVertexArray(null);
        if (source.cellBuffer) {
          releaseStaging(source.vertices);
          releaseStaging(source.indices);
        }
      }
    }

    dispose() {
      gl.deleteVertexArray(this.vao);
      gl.deleteBuffer(this.vbo);
      gl.deleteBuffer(this.index);
      if (this.positions) gl.deleteBuffer(this.positions);
      if (this.label) {
        labelTextures.release(this.label);
        this.label = null;
      }
    }

    updatePositions(data) {
      gl.bindVertexArray(this.vao);
      if (!this.positions) this.positions = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.positions);
      if (this.positionBytes !== data.byteLength) {
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
        this.positionBytes = data.byteLength;
      } else gl.bufferSubData(gl.ARRAY_BUFFER, 0, data);
      if (!this.splitPose) {
        gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
        gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
        this.splitPose = true;
      }
    }

    update(shape, newTopology = false) {
      gl.bindVertexArray(this.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
      if (this.splitPose) {
        gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 44, 0);
        gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 44, 12);
        this.splitPose = false;
      }
      let vertices;
      if (this.dynamic) {
        const vertexLength = shape.vertices.length;
        if (!this.poseVertices || this.vertexCapacity < vertexLength) {
          this.vertexCapacity = Math.max(vertexLength, Math.ceil(this.vertexCapacity * 1.5), 1);
          this.poseVertices = new Float32Array(this.vertexCapacity);
          this.poseVertices.set(shape.vertices);
          gl.bufferData(gl.ARRAY_BUFFER, this.poseVertices, this.usage);
        } else {
          this.poseVertices.set(shape.vertices, 0);
          gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.poseVertices, 0, vertexLength);
        }
        vertices = this.poseVertices;
      } else {
        vertices = shape.vertices instanceof Float32Array ? shape.vertices : new Float32Array(shape.vertices);
      }
      if (!this.dynamic) {
        this.layers=shape.layers;
        const packed = shape.cellBuffer ? packStaticMesh(vertices, shape.indices, this.material,this.layers) : null;
        this.staticStride = packed?.stride;
        this.shortIndices = packed && packed.data.byteLength / packed.stride <= 65535;
        gl.bufferData(gl.ARRAY_BUFFER, packed?.data ?? vertices, this.usage);
      }
      // The animated rider keeps the same mesh topology between poses.
      if (newTopology || this.count !== shape.indices.length) {
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.index);
        const indices = shape.indices instanceof Uint32Array ? shape.indices : new Uint32Array(shape.indices);
        if (this.shortIndices) {
          // 65535 is reserved for fixed-index primitive restart. Narrow
          // forward in the disposable staging store after vertex remapping.
          const small = new Uint16Array(indices.buffer,indices.byteOffset,indices.length);
          for (let i=0;i<indices.length;i++) small[i]=indices[i];
          gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,small,gl.STATIC_DRAW);
        } else gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
        this.count = shape.indices.length;
      }
    }
  }

  function instanceMeshes(entries) {
    return uploadPropGeometry(entries, shape => new Mesh(shape));
  }

  const flatTexture = canvasTexture(signCanvas(1, 1, ctx => {
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, 1, 1);
  }));

  function configureTargetTexture(texture, filter = gl.NEAREST) {
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  function groundNoiseTexture() {
    const size = 512, fill = randomSource(73041), pixels = new Uint8Array(size * size);
    for (let i = 0; i < pixels.length; i++) pixels[i] = Math.floor(fill() * 256);
    const texture = gl.createTexture();
    configureTargetTexture(texture, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, size, size, 0, gl.RED, gl.UNSIGNED_BYTE, pixels);
    return texture;
  }

  const groundNoise = groundNoiseTexture();
  const terrainField = createTerrainField(gl, program, groundNoise);

  function depthTarget(size) {
    const target = gl.createFramebuffer(), texture = gl.createTexture();
    if (!target || !texture) {
      gl.deleteFramebuffer(target);
      gl.deleteTexture(texture);
      return null;
    }
    configureTargetTexture(texture, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, size, size, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, texture, 0);
    gl.drawBuffers([gl.NONE]);
    gl.readBuffer(gl.NONE);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      gl.deleteFramebuffer(target);
      gl.deleteTexture(texture);
      return null;
    }
    return { target, texture, size };
  }

  // Select the actual preset before allocating, including on restore.
  const worldDepth = { size: 0 }, nearDepth = { size: 0 };
  function releaseDepth(target) {
    if (!target.texture) return;
    gl.deleteFramebuffer(target.target);
    gl.deleteTexture(target.texture);
    target.target = target.texture = null;
  }
  function resizeDepth(target, requested) {
    if (requested === target.requested && target.texture) return false;
    releaseDepth(target);
    // On allocation failure keep depth comparisons functional. Retry the
    // full preset after suspension or a quality change, never every frame.
    for (let size = Math.min(maxTexSize, requested); size; size >>= 1) {
      const next = depthTarget(size);
      if (next) {
        Object.assign(target, next, { requested });
        return true;
      }
      if (gl.isContextLost()) break;
    }
    throw new Error('Shadow framebuffer unavailable');
  }

  function fitShadows(shortEdge, graphics) {
    const { economy, compact, full, clear, enterCompact, leaveCompact } = nearShadowResolution;
    const threshold = nearDepth.requested === compact ? leaveCompact : enterCompact;
    const standardSize = shortEdge < threshold ? compact : full;
    resizeDepth(nearDepth, graphics.effects === 'off' ? economy : graphics.effects === 'full' ? clear : standardSize);
    if (resizeDepth(worldDepth, graphics.farShadow)) csm.dirty = true;
  }
  const reflection = {
    target: null, texture: null, depth: null,
    width: 0, height: 0, valid: false, lastAt: -Infinity, lastWorld: null, lastWeather: null,
    lastEye: null, lastVp: null,
  };

  function releaseMirror() {
    lists.mirror.length = 0;
    gl.deleteFramebuffer(reflection.target);
    gl.deleteTexture(reflection.texture);
    gl.deleteRenderbuffer(reflection.depth);
    reflection.target = reflection.texture = reflection.depth = reflection.lastWorld = null;
    reflection.width = reflection.height = 0;
    reflection.valid = false;
  }

  function releaseTargets(all = false) {
    post.release();
    releaseMirror();
    if (all) {
      releaseDepth(nearDepth);
      releaseDepth(worldDepth);
      csm.lastWorld = null;
      csm.dirty = true;
      // Travel can spend hundreds of milliseconds building the next map
      // before the next rAF. Submit the frees before entering that work.
      gl.flush();
    }
  }

  function resizeMirror(width, height, graphics) {
    const reduction = Math.min(graphics.mirrorScale, graphics.mirrorEdge / Math.max(width, height));
    const w = Math.max(1, Math.round(width * reduction)), h = Math.max(1, Math.round(height * reduction));
    if (reflection.width === w && reflection.height === h) return false;
    reflection.target ??= gl.createFramebuffer();
    reflection.texture ??= gl.createTexture();
    reflection.depth ??= gl.createRenderbuffer();
    if (!reflection.target || !reflection.texture || !reflection.depth) {
      releaseMirror();
      return false;
    }
    configureTargetTexture(reflection.texture, gl.LINEAR);
    const { internalFormat, format, type } = post.hdrSpec;
    gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, w, h, 0, format, type, null);
    gl.bindRenderbuffer(gl.RENDERBUFFER, reflection.depth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, reflection.target);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, reflection.texture, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, reflection.depth);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      gl.bindTexture(gl.TEXTURE_2D, reflection.texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
        releaseMirror();
        return false;
      }
    }
    reflection.width = w;
    reflection.height = h;
    reflection.valid = false;
    return true;
  }

  function reflectionViewChanged(camera) {
    if (!reflection.lastEye || !reflection.lastVp) return true;
    const eyeMoved = camera.eye.some((value, index) => Math.abs(value - reflection.lastEye[index]) > .28);
    const viewTurned = camera.vp.some((value, index) => Math.abs(value - reflection.lastVp[index]) > .045);
    return eyeMoved || viewTurned;
  }

  function lightMatrix(center, radius, distance, far, sunDir, texSize = 0) {
    const eye = add(center, scale(sunDir, distance));
    const view = viewAt(eye, center).matrix;
    if (texSize > 0) {
      const texelSize = (2 * radius) / texSize;
      view[12] = Math.round(view[12] / texelSize) * texelSize;
      view[13] = Math.round(view[13] / texelSize) * texelSize;
    }
    return multiply(ortho(radius, .1, far), view);
  }

  const csm = {
    lastWorld: null,
    lastWeatherId: null,
    lastAnchor: null,
    dirty: true,
    farLight: lightMatrix([-8, 0, 5], 145, 320, 720, currentWeather().sun, worldDepth.size),
  };

  const reflectionTransform = identity();
  reflectionTransform[5] = -1;
  reflectionTransform[13] = WATER_Y * 2;

  // Pages are scratch space for one view. No array is shared between
  // simultaneously live lists (in particular mirror vs. main).
  const lists = {solid:[], foliage:[], ground:[], surfaces:[], decals:[], route:[], mirror:[],
    far:[], near:[], actors:[], props:[], casters:[], farProps:[], planes:[], lightPlanes:[]};
  const occlusion = createWallVisibility();
  const mainWindow=createVisibilityWindow(visibilityMargin.planes);
  const lightWindow=createVisibilityWindow(visibilityMargin.light);
  let domain;
  function visiblePropBatches(props, planes, eye, graphics, hidden, depth=false) {
    const result=depth ? lists.casters : lists.props;
    let n=0;
    if (props) {
      const ex=eye[0],ez=eye[2], batches=props.batches;
      for(let i=0;i<batches.length;i++) {
        const batch=batches[i], {low,high}=batch.bounds;
        if(depth && !batch.castsShadow) continue;
        const city=batch.kind==='tower', street=batch.kind==='street';
        const limit=city || (depth && street) ? Infinity :
          (depth ? graphics.propShadowDistance : street ? streetDetail.furniture[1] : graphics.propDistance) + visibilityMargin.travel;
        const dx=Math.max(0,low[0]-ex,ex-high[0]), dz=Math.max(0,low[2]-ez,ez-high[2]);
        if(dx*dx+dz*dz>limit*limit || !seesBounds(planes,batch.bounds)) continue;
        const end=depth || city ? Infinity : street ? limit : graphics.propFade[1]+visibilityMargin.travel;
        const density=city || street ? 1 : graphics.propDensity;
        const item=depth ? (batch.shadowBatch ??= copyBatch(batch)) : batch;
        if(props.select(item,density,planes,null,eye,end,hidden)) result[n++]=item;
      }
    }
    result.length=n;
  }

  function copyBatch({instances,extent,count,mesh}) {
    return {instances,extent,count,mesh,visible:0};
  }

  // A shadow view must not invalidate either of the other two selections.
  function distantCasters(props,planes,eye) {
    let count=0;
    if (props) for (const batch of props.batches) {
      if ((batch.kind==='tower' || batch.kind==='street') && seesBounds(planes,batch.bounds)) {
        const depth=batch.farBatch ??= copyBatch(batch);
        if(props.select(depth,1,planes,null,eye,Infinity)) lists.farProps[count++]=depth;
      }
    }
    lists.farProps.length=count;
  }

  function shadowPass(destination, projection, objects, propVao = null) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, destination.target);
    gl.viewport(0, 0, destination.size, destination.size);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1.8, 2.5);
    gl.useProgram(depth.p);
    gl.uniformMatrix4fv(depth.u.uVp, false, projection);
    rigs.draw(objects, (_mesh, model, _previous, previousModel) => {
      if (model !== previousModel) gl.uniformMatrix4fv(depth.u.uModel, false, model);
    },depth.u.uRig);
    const casters=destination===worldDepth ? lists.farProps : lists.casters;
    if (propVao && casters.length) {
      gl.useProgram(propDepth.p);
      gl.uniformMatrix4fv(propDepth.u.uVp, false, projection);
      propStream.draw(propVao,destination===worldDepth?'far':'near',propDepth.u.uBase);
    }
    gl.disable(gl.POLYGON_OFFSET_FILL);
  }

  let headPos = [0, 1, 0], headDir = [1, 0, 0], riderPos = [0, 0, 0];
  function bindTexture(index, texture) {
    gl.activeTexture(gl.TEXTURE0 + index);
    gl.bindTexture(gl.TEXTURE_2D, texture);
  }

  function bindSurfaceInputs(reflectionSource) {
    // The reflection pass and main scene have different framebuffers. Resize and post-processing
    // also use these texture units, so rebind at the beginning of each set of surface draws.
    bindTexture(0, worldDepth.texture);
    bindTexture(1, nearDepth.texture);
    bindTexture(2, reflectionSource);
    bindTexture(4, groundNoise);
  }

  let dormBlackout=false;
  function surfacePass(surface, projection, eye, farLight, nearLight, size, time, objects,
    { isReflection = false, ghost = false, reflect = true, cover = null, propFade = null } = {}, drawMeshes = drawBatches) {
    if (objects.length === 0) return;
    const useLamps = !isReflection && !ghost && localLights.streetCount > 0;
    const pipeline = useLamps ? surface.withLights() : surface.unlit;
    const { p, u } = pipeline;
    gl.useProgram(p);
    if(u.uDormBlackout&&pipeline.blackout!==dormBlackout) {
      gl.uniform1f(u.uDormBlackout,dormBlackout?1:0);
      pipeline.blackout=dormBlackout;
    }
    if (useLamps) gl.uniform1i(u.uStreetLightCount, localLights.streetCount);
    if (surface === propSurface) gl.uniform2fv(u.uPropFade, propFade);
    if (surface === terrainSurface) {
      bindTexture(6, terrainField?.texture ?? flatTexture);
      if (terrainField) gl.uniform3fv(u.uTerrainDomain, terrainField.domain);
      bindTexture(7, cover?.texture ?? flatTexture);
      if (cover) gl.uniform3fv(u.uCoverDomain, cover.domain);
      else gl.uniform3f(u.uCoverDomain, 0, 0, 0);
    }
    // Each view owns one size pair for this frame. Actors, road and ghosts
    // can revisit a program after another pass without changing the camera.
    if (pipeline.view !== size) {
      pipeline.view = size;
      gl.uniformMatrix4fv(u.uVp, false, projection);
      if (pipeline.farLight !== farLight) {
        gl.uniformMatrix4fv(u.uLight, false, farLight);
        pipeline.farLight = farLight;
      }
      if (nearLight) gl.uniformMatrix4fv(u.uNearLight, false, nearLight);
      if (pipeline.farOnly !== !nearLight) {
        pipeline.farOnly = !nearLight;
        gl.uniform1i(u.uFarOnly, pipeline.farOnly ? 1 : 0);
      }
      gl.uniform3fv(u.uEye, eye);
      if (u.uHeadPos) gl.uniform3fv(u.uHeadPos, headPos);
      if (u.uHeadDir) gl.uniform3fv(u.uHeadDir, headDir);
      if (u.uRiderPos) gl.uniform3fv(u.uRiderPos, riderPos);
      if (u.uSize) gl.uniform2fv(u.uSize, size);
      if (u.uTime) gl.uniform1f(u.uTime, time);
    }
    const weather = currentWeather();
    if (pipeline.weather !== weather) {
      gl.uniform3fv(u.uSun, weather.sun);
      gl.uniform3fv(u.uFogColor, weather.fog);
      gl.uniform3fv(u.uFillLow, weather.fillLow);
      gl.uniform3fv(u.uFillHigh, weather.fillHigh);
      gl.uniform3fv(u.uSunColor, weather.sunColor);
      gl.uniform4f(u.uAtmosphere, weather.fogDensity, weather.headlight, weather.wetness, weather.cloudShadow ?? 0);
      const scatter = weather.sunScatter ?? weather.fog;
      gl.uniform4f(u.uFogParams, scatter[0], scatter[1], scatter[2], weather.fogHeight ?? .055);
      pipeline.weather = weather;
    }
    const mode = (isReflection ? 8 : 0) | (reflect ? 4 : 0) | (ghost === 2 ? 2 : ghost ? 1 : 0);
    if (pipeline.mode !== mode) {
      if (u.uMirror) gl.uniform1i(u.uMirror, isReflection ? 1 : 0);
      if (u.uGhost) gl.uniform1i(u.uGhost, mode & 3);
      if (u.uReflect) gl.uniform1i(u.uReflect, reflect ? 1 : 0);
      pipeline.mode = mode;
    }
    if (surface === propSurface) {
      propStream.draw(drawMeshes,'scene',u.uBase);
      return;
    }
    if (surface===trafficSurface) {
      if (pipeline.material!==0) {
        gl.uniform1i(u.uMaterial,0);
        pipeline.material=0;
      }
      drawTrafficBatches.draw(objects,u);
      return;
    }
    const submit = surface===opaqueSurface ? rigs.draw : drawMeshes;
    submit(objects, (mesh, model, previous, previousModel) => {
      if (model !== previousModel && model) gl.uniformMatrix4fv(u.uModel, false, model);
      if (u.uMaterial && pipeline.material !== mesh.material) {
        gl.uniform1i(u.uMaterial, mesh.material);
        pipeline.material = mesh.material;
      }
      if (mesh.material===8 && pipeline.layers!==mesh.owner.layers) {
        pipeline.layers=mesh.owner.layers;
        gl.uniform2i(u.uLayers,pipeline.layers[0],pipeline.layers[1]);
      }
      if (mesh.material===7) {
        // The linked mirror/decal shader still has a 2D sampler. Never
        // leave the preceding post-process depth attachment on that unit.
        if (previous?.material!==7) bindTexture(3,flatTexture);
        gl.activeTexture(gl.TEXTURE8);
        gl.bindTexture(gl.TEXTURE_2D_ARRAY,mesh.texture);
      } else if (u.uDecal && mesh.texture !== previous?.texture) bindTexture(3, mesh.texture);
      if (u.uSignColors && mesh.material === 5 && pipeline.palette !== (mesh.palette ?? fullColor)) {
        pipeline.palette = mesh.palette ?? fullColor;
        gl.uniform3fv(u.uSignColors, pipeline.palette);
      }
    },u.uRig);
  }

  function skyPass(camera, mirrored, time) {
    gl.useProgram(sky.p);
    if (clouds) {
      bindTexture(5, clouds.texture);
    }
    gl.uniform3fv(sky.u.uRight, camera.right);
    gl.uniform3fv(sky.u.uUp, camera.up);
    gl.uniform3fv(sky.u.uBack, camera.back);
    const weather = currentWeather();
    if (sky.weather !== weather) {
      gl.uniform3fv(sky.u.uSun, weather.sun);
      gl.uniform3fv(sky.u.uSkyLow, weather.skyLow);
      gl.uniform3fv(sky.u.uSkyHigh, weather.skyHigh);
      gl.uniform3fv(sky.u.uCloudColor, weather.cloudColor);
      gl.uniform3fv(sky.u.uSunGlow, weather.sunGlow);
      gl.uniform1f(sky.u.uCloudAlpha, weather.cloudAlpha);
      sky.weather = weather;
    }
    gl.uniform2fv(sky.u.uTangent, camera.tangent);
    gl.uniform1f(sky.u.uTime,time);
    gl.uniform1i(sky.u.uMirror, mirrored ? 1 : 0);
    gl.depthMask(false);
    gl.depthFunc(gl.LEQUAL);
    gl.bindVertexArray(null);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.depthFunc(gl.LESS);
    gl.depthMask(true);
  }

  const drawWake = createWakeLines(gl, program);
  const visibleStatic = createStaticCuller();

  function draw(camera, world, route, riderObjects, riderPosition, time, ghosts, traffic, aa, head = null, ghostStyle = 1,
    wake = null, trafficBatches = null, rideFrame = undefined, graphics = graphicsPresets.standard) {
    dormBlackout=rideFrame?.dormBlackout===true;
    if (head) { headPos = head.pos; headDir = head.dir; }
    if (riderPosition) riderPos = riderPosition;
    const width = gl.drawingBufferWidth, height = gl.drawingBufferHeight;
    fitShadows(Math.min(width, height), graphics);
    const weather = currentWeather(), weatherId = getActiveWeatherId();
    localLights.update(world.lampSites ?? [], riderPosition, weatherId, rideFrame);
    const frustum = frustumPlanes(camera.vp,lists.planes);
    if (world!==csm.lastWorld) domain=visibilityDomain(world);
    const {solid,foliage:foliageList,surfaces,ground,decals}=lists;
    const tx=camera.tangent[0], ty=camera.tangent[1];
    const clip=Math.ceil(camera.near*Math.sqrt(1+tx*tx+ty*ty)+.001);
    if (mainWindow.refresh(domain,camera.eye,frustum,graphics,clip)) {
      const hidden=world.walls?.length && occlusion.prepare(world.walls,camera.eye,camera.back) ? occlusion.hidden : undefined;
      const blocked=hidden && occlusion.cellHidden;
      const planes=mainWindow.planes;
      visibleStatic(world.solid,planes,null,solid,blocked);
      visibleStatic(world.foliage,planes,null,foliageList,blocked);
      visibleStatic(world.surfaces,planes,null,surfaces,blocked);
      visibleStatic(world.ground,planes,null,ground);
      visibleStatic(world.labels,planes,null,decals,blocked);
      visiblePropBatches(world.roadsideProps,planes,camera.eye,graphics,hidden);
      propStream.prepare('scene',lists.props,camera.eye,clip);
      lists.paving=surfaces.length;
      lists.signs=decals.length;
    }
    if (ground.length) terrainField?.update(camera.eye);
    surfaces.length=lists.paving;
    decals.length=lists.signs;
    const marks = visibleStatic(route,frustum,null,lists.route);
    for (let i=0;i<marks.length;i++) (marks[i][0].material===5 ? decals : surfaces).push(marks[i]);
    const actors=lists.actors;
    let a=0;
    for(let i=0;i<riderObjects.length;i++) actors[a++]=riderObjects[i];
    for(let i=0;i<traffic.length;i++) actors[a++]=traffic[i];
    actors.length=a;

    const fwdLen = Math.hypot(camera.back[0], camera.back[2]) || 1;
    const fwdX = -camera.back[0] / fwdLen, fwdZ = -camera.back[2] / fwdLen;
    const nearCenter = [riderPosition[0] + fwdX * 7, riderPosition[1] + 0.5, riderPosition[2] + fwdZ * 7];
    const farCenter = [riderPosition[0] + fwdX * 42, riderPosition[1], riderPosition[2] + fwdZ * 42];
    const sceneScale = post.sceneScale(width, height, aa, rideFrame?.sceneScale);
    // Keep tall buildings on the light side of the near plane at sunset.
    const nearLight = sceneScale < 1 ? null : lightMatrix(nearCenter, 22, 260, 353, weather.sun, nearDepth.size);

    const movedFar = !csm.lastAnchor
      || Math.hypot(farCenter[0] - csm.lastAnchor[0], farCenter[2] - csm.lastAnchor[2]) > 10.0;
    if (csm.dirty || csm.lastWorld !== world || csm.lastWeatherId !== weatherId || movedFar) {
      csm.farLight = lightMatrix(farCenter, 145, 320, 720, weather.sun, worldDepth.size);
      const farPlanes=frustumPlanes(csm.farLight,lists.lightPlanes);
      const farCasters = visibleStatic(world.shadowCasters ?? world.solid,farPlanes,null,lists.far);
      distantCasters(world.roadsideProps,farPlanes,camera.eye);
      propStream.prepare('far',lists.farProps);
      shadowPass(worldDepth,csm.farLight,farCasters,world.roadsideProps?.vao);
      csm.lastWorld = world;
      csm.lastWeatherId = weatherId;
      csm.lastAnchor = farCenter;
      csm.dirty = false;
    }

    const nearLightPlanes = nearLight && frustumPlanes(nearLight,lists.lightPlanes);
    if (nearLight) {
      const near=lists.near;
      if(lightWindow.refresh(domain,camera.eye,nearLightPlanes,graphics)) {
        visibleStatic(world.shadowCasters ?? world.solid,lightWindow.planes,null,near);
        visiblePropBatches(world.roadsideProps,lightWindow.planes,camera.eye,graphics,undefined,true);
        propStream.prepare('near',lists.casters);
      }
      for(let i=0;i<near.length;i++) actors[a+i]=near[i];
      shadowPass(nearDepth,nearLight,actors,world.roadsideProps?.vao);
      actors.length=a;
    }

    if (reflection.lastWorld && reflection.lastWorld !== world) {
      lists.mirror.length = 0;
      reflection.lastWorld = null;
      reflection.valid = false;
    }
    const area = sceneScale < 1 ? null : reflectionAreaForView(world, camera, frustum, graphics, lakeBounds);
    const resized = area && resizeMirror(width, height, graphics);
    const reflect = area !== null && !!reflection.target;
    if (reflect) {
      const refresh = resized || !reflection.valid || time - reflection.lastAt >= 1 / graphics.mirrorHz ||
        reflection.lastWorld !== world || reflection.lastWeather !== weather || reflectionViewChanged(camera);
      if (refresh) {
        const mirrorSize = [reflection.width, reflection.height];
        const reflectedProjection = multiply(camera.vp, reflectionTransform);
        const reflectedEye = [camera.eye[0], 2 * WATER_Y - camera.eye[1], camera.eye[2]];
        const crop = reflectionCrop(reflectedProjection, area, ...mirrorSize);
        gl.bindFramebuffer(gl.FRAMEBUFFER, reflection.target);
        gl.viewport(0, 0, ...mirrorSize);
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(crop.x, crop.y, crop.width, crop.height);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        const [ex, , ez] = camera.eye;
        const mirrored = visibleStatic(world.mirrored, crop.planes,null,lists.mirror);
        let kept = 0;
        for (const entry of mirrored) {
          const mesh = entry[0];
          const { low, high } = mesh.bounds;
          const dx = ex < low[0] ? low[0] - ex : ex > high[0] ? ex - high[0] : 0;
          const dz = ez < low[2] ? low[2] - ez : ez > high[2] ? ez - high[2] : 0;
          if (dx * dx + dz * dz <= 75625) mirrored[kept++] = entry;
        }
        mirrored.length = kept;
        if (world.horizon && seesBounds(crop.planes,world.horizon[0].bounds)) mirrored.push(world.horizon);
        bindSurfaceInputs(flatTexture);
        surfacePass(maskedSurface, reflectedProjection, reflectedEye, csm.farLight, nearLight, mirrorSize, time, mirrored, { isReflection: true });
        skyPass(camera, true,time);
        gl.disable(gl.SCISSOR_TEST);
        gl.invalidateFramebuffer(gl.FRAMEBUFFER, [gl.DEPTH_ATTACHMENT]);
        reflection.valid = true;
        reflection.lastAt = time;
        reflection.lastWorld = world;
        reflection.lastWeather = weather;
        reflection.lastEye = [...camera.eye];
        reflection.lastVp = [...camera.vp];
      }
    }

    const compactEffects = graphics.effects === 'auto' && nearDepth.size <= nearShadowResolution.compact;
    const target = post.beginScene(width, height, aa, compactEffects, graphics.effects !== 'off', sceneScale);
    if (!target) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, width, height);
    }
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const size = [target?.viewWidth ?? width, target?.viewHeight ?? height];
    const lighting = { reflect, cover: world.groundCover, propFade: graphics.propFade };
    bindSurfaceInputs(reflect ? reflection.texture : flatTexture);
    surfacePass(opaqueSurface, camera.vp, camera.eye, csm.farLight, nearLight, size, time, actors, lighting);
    surfacePass(solidSurface, camera.vp, camera.eye, csm.farLight, nearLight, size, time, solid, lighting);
    if (foliageList.length) {
      surfacePass(foliageSurface, camera.vp, camera.eye, csm.farLight, nearLight, size, time, foliageList, lighting);
    }
    if (lists.props.length) surfacePass(propSurface,camera.vp,camera.eye,csm.farLight,nearLight,size,time,
      lists.props,lighting,world.roadsideProps.vao);
    surfacePass(opaqueSurface, camera.vp, camera.eye, csm.farLight, nearLight, size, time, surfaces, lighting);
    if (ground.length) surfacePass(terrainSurface, camera.vp, camera.eye, csm.farLight, nearLight, size, time, ground, lighting);
    if (trafficBatches?.size) {
      if (!trafficSurface) {
        drawTrafficBatches = createTrafficBatchDrawer(gl);
        const vertex = drawTrafficBatches.vertex(VERTEX);
        const fragment = FRAGMENT.replace('precision highp float;', '#define OPAQUE_PASS\n#define TRAFFIC_INSTANCES\nprecision highp float;');
        trafficSurface = surfaceProgram(vertex, fragment);
      }
      surfacePass(trafficSurface, camera.vp, camera.eye, csm.farLight, nearLight, size, time, trafficBatches, lighting);
    }
    if (decals.length) surfacePass(maskedSurface, camera.vp, camera.eye, csm.farLight, nearLight, size, time, decals, lighting);
    skyPass(camera, false,time);
    if (weather.rain && world.rainPuddles?.length) {
      const { p, u } = puddleProg;
      gl.useProgram(p);
      gl.uniformMatrix4fv(u.uVp, false, camera.vp);
      gl.uniform3fv(u.uEye, camera.eye);
      gl.uniform3fv(u.uSun, weather.sun);
      gl.uniform3fv(u.uFillLow, weather.fillLow);
      gl.uniform3fv(u.uFillHigh, weather.fillHigh);
      gl.uniform3fv(u.uFogColor, weather.fog);
      const scatter = weather.sunScatter ?? weather.fog;
      gl.uniform4f(u.uFogParams, scatter[0], scatter[1], scatter[2], weather.fogHeight ?? .055);
      gl.uniform4f(u.uAtmosphere, weather.fogDensity, weather.headlight, weather.wetness, weather.cloudShadow ?? 0);
      gl.uniform1f(u.uTime, time);
      gl.uniform1f(u.uRipples, graphics.effects === 'off' ? 0 : 1);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      for (const [mesh] of world.rainPuddles) {
        gl.bindVertexArray(mesh.vao);
        gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_INT, mesh.offset);
      }
      gl.bindVertexArray(null);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }
    if (ghosts.length) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      surfacePass(opaqueSurface, camera.vp, camera.eye, csm.farLight, nearLight, size, time, ghosts, { ghost: ghostStyle, reflect });
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }
    if (wake) drawWake(wake, camera.vp, time);
    drawTireEffects(camera, world, rideFrame, weather);
    localLights.draw(camera);
    if (weather.rain) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.useProgram(rainProg.p);
      gl.uniformMatrix4fv(rainProg.u.uVp, false, camera.vp);
      gl.uniform3fv(rainProg.u.uEye, camera.eye);
      gl.uniform1f(rainProg.u.uTime, time);
      gl.bindVertexArray(null);
      gl.drawArrays(gl.LINES, 0, 640);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    } else if (weather.headlight < 0.5) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.useProgram(moteProg.p);
      gl.uniformMatrix4fv(moteProg.u.uVp, false, camera.vp);
      gl.uniform3fv(moteProg.u.uEye, camera.eye);
      gl.uniform1f(moteProg.u.uTime, time);
      gl.bindVertexArray(null);
      gl.drawArrays(gl.POINTS, 0, 220);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }
    if (rideFrame?.controls?.length) {
      // Depth-test the controls against one another without letting an adjacent wall hide the hands.
      gl.depthRange(0,.025);
      try {
        surfacePass(opaqueSurface,camera.vp,camera.eye,csm.farLight,nearLight,size,time,rideFrame.controls,lighting);
      } finally { gl.depthRange(0,1); }
    }
    if (target) {
      post.present(width, height, aa, camera, weather.exposure ?? 0.95,
        weather.headlight > 0.5 ? 0.14 : 0.09, weather.aoStrength ?? 0.60);
    }
    // Dispatch the completed frame before the CPU continues with labels and
    // other UI work. This is nonblocking, never wait for GPU completion.
    gl.flush();
    return { width, height, viewWidth: size[0], viewHeight: size[1], reduced: Boolean(target?.reduced),
      fxaa: Boolean(target && !target.reduced && aa !== 'off'), samples: post.samples };
  }

  return {
    Mesh, draw, instanceMeshes, releaseTargets,
    rigMeshes: shapes=>rigs.upload(Mesh,shapes),
    labels: (sources,retain) => uploadLabelLayers(gl,sources,retain,rasterize,anisoExt,maxAniso),
    checkUpload() {
      const error = gl.getError();
      if (error !== gl.NO_ERROR || gl.isContextLost()) throw new Error('Scene upload failed (WebGL ' + error + ')');
    },
    groundCover: (domain, trees, road) => uploadGroundCover(gl, domain, trees, road),
    maxWidth: Math.min(viewportLimit[0], attachmentLimit),
    maxHeight: Math.min(viewportLimit[1], attachmentLimit),
    bake: () => { csm.dirty = true; },
  };
}
