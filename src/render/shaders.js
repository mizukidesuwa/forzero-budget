import { frontageMaterial } from '../data/map-assets.js';
import { frontageShader } from './frontage-material.js';
import { LOCAL_LIGHT_FRAGMENT } from './local-lights.js';
import { groundNoiseShader, terrainFieldShader } from './terrain-field.js';

export const VERTEX = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPosition;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec3 aColor;
layout(location = 3) in vec2 aUv;
#ifdef TRAFFIC_INSTANCES
layout(location = 4) in mat4 aTrafficModel;
layout(location = 8) in float aTrafficOpacity;
flat out float vTrafficOpacity;
#elif defined(PROP_INSTANCES)
layout(location = 4) in vec4 aPropPos;
layout(location = 5) in vec4 aPropMeta;
flat out float vPropFoliage;
#endif
uniform mat4 uVp, uModel, uLight, uNearLight;
uniform vec3 uEye;
uniform float uTime;
out vec3 vWorld, vNormal, vColor;
out vec2 vUv;
out vec4 vShadow, vNearShadow;
void main() {
#ifdef STATIC_SCENE
  vec3 pos = aPosition;
#ifdef FOLIAGE_PASS
  float sway = sin(uTime * 1.85 + pos.x * 0.42 + pos.z * 0.37)
             + 0.45 * cos(uTime * 3.05 + pos.x * 1.15 - pos.z * 0.85);
  pos += vec3(0.028, 0.006, 0.018) * sway;
#endif
  vec4 world = vec4(pos, 1.0);
  vNormal = aNormal;
  vColor = aColor;
#elif defined(TRAFFIC_INSTANCES)
  vec4 world = aTrafficModel * vec4(aPosition, 1.0);
  vNormal = mat3(aTrafficModel) * aNormal;
  vTrafficOpacity = aTrafficOpacity;
  vColor = aColor;
#elif defined(PROP_INSTANCES)
  float c = cos(aPropMeta.x);
  float s = sin(aPropMeta.x);
  vec3 localPos = aPosition * aPropPos.w;
  if (aPropMeta.w > 0.5) {
    float gust = sin(uTime * 2.1 + aPropMeta.y + aPropPos.x * 0.31)
               + 0.4 * cos(uTime * 3.6 + aPropMeta.y * 1.7);
    float hWeight = clamp(aPosition.y * 1.4, 0.0, 1.0);
    localPos.x += gust * 0.030 * hWeight * aPropPos.w;
    localPos.z += gust * 0.018 * hWeight * aPropPos.w;
  }
  vec3 rotatedPos = vec3(localPos.x * c - localPos.z * s, localPos.y, localPos.x * s + localPos.z * c);
  vec3 basePos = aPropPos.xyz + rotatedPos;
  float distFade = 1.0 - smoothstep(64.0, 84.0, length(basePos - uEye));
  vec4 world = vec4(aPropPos.xyz + rotatedPos * distFade, 1.0);
  vNormal = vec3(aNormal.x * c - aNormal.z * s, aNormal.y, aNormal.x * s + aNormal.z * c);
  vColor = aColor * aPropMeta.z;
  vPropFoliage = aPropMeta.w;
#else
  vec4 world = uModel * vec4(aPosition, 1.0);
  vNormal = mat3(uModel) * aNormal;
  vColor = aColor;
#endif
  vWorld = world.xyz;
  vUv = aUv;
  vec3 nBias = normalize(vNormal);
  vShadow = uLight * vec4(world.xyz + nBias * 0.16, 1.0);
  vNearShadow = uNearLight * vec4(world.xyz + nBias * 0.065, 1.0);
  gl_Position = uVp * world;
}`;

export const FRAGMENT = `#version 300 es
precision highp float;
#ifdef TRAFFIC_INSTANCES
flat in float vTrafficOpacity;
#elif defined(PROP_INSTANCES)
flat in float vPropFoliage;
#endif
in vec3 vWorld, vNormal, vColor;
in vec2 vUv;
in vec4 vShadow, vNearShadow;
uniform vec3 uEye, uSun, uFogColor, uFillLow, uFillHigh, uSunColor, uHeadPos, uHeadDir, uRiderPos;
uniform vec4 uAtmosphere, uFogParams;
uniform highp sampler2DShadow uDepth, uNearDepth;
uniform sampler2D uReflection, uDecal, uGroundNoise;
uniform vec2 uSize;
uniform float uTime;
#ifdef STATIC_SCENE
const int uMaterial = 0, uMirror = 0, uGhost = 0, uReflect = 0;
#elif defined(TERRAIN_PASS)
const int uMaterial = 1, uMirror = 0, uGhost = 0, uReflect = 0;
#else
uniform int uMaterial, uMirror, uGhost, uReflect;
#endif
#ifdef LOCAL_LIGHTS
${LOCAL_LIGHT_FRAGMENT}
#endif
out vec4 pixel;

vec3 toLinear(vec3 c) {
  return pow(max(c, vec3(0.0)), vec3(2.2));
}
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
${frontageShader}
${groundNoiseShader}
${terrainFieldShader}
#ifdef TERRAIN_PASS
uniform highp sampler2D uTerrainField;
uniform vec3 uTerrainDomain;
vec4 readTerrainField(vec2 p) {
  vec2 uv = (p - uTerrainDomain.xy) * uTerrainDomain.z;
  if (uTerrainDomain.z > 0.0 && all(greaterThan(uv, vec2(0.002))) && all(lessThan(uv, vec2(0.998)))) {
    vec4 field = textureLod(uTerrainField, uv, 0.0);
    return vec4((field.xy - 0.5) / 3.0, field.zw);
  }
  return terrainFieldAt(p);
}
#else
#define readTerrainField terrainFieldAt
#endif
float ign(vec2 xy) {
  return fract(52.9829189 * fract(dot(xy, vec2(0.06711056, 0.00583715))));
}
float shadow1(highp sampler2DShadow depth, vec4 light, float bias) {
  vec3 uvz = light.xyz * 0.5 + 0.5;
  if (uvz.x <= 0.002 || uvz.x >= 0.998 || uvz.y <= 0.002 || uvz.y >= 0.998 || uvz.z > 1.0 || uvz.z < 0.0) return 1.0;
  return texture(depth, vec3(uvz.xy, uvz.z - bias));
}
float shadowsVogel(highp sampler2DShadow depth, vec4 light, float bias, float spread) {
  vec3 uvz = light.xyz * 0.5 + 0.5;
  if (uvz.x <= 0.002 || uvz.x >= 0.998 || uvz.y <= 0.002 || uvz.y >= 0.998 || uvz.z > 1.0 || uvz.z < 0.0) return 1.0;
  vec2 px = spread / vec2(textureSize(depth, 0));
  float angle = ign(gl_FragCoord.xy) * 6.2831853;
  float z = uvz.z - bias;
  float lit = 0.0;
  float c = cos(angle), s = sin(angle);
  mat2 rotation = mat2(c, s, -s, c);
  // Two opposing pairs keep the mean sample position at the receiver.
  const vec2 offsets[4] = vec2[4](vec2(.46, .12), vec2(-.46, -.12), vec2(-.23, .82), vec2(.23, -.82));
  for (int i = 0; i < 4; i++) {
    lit += texture(depth, vec3(uvz.xy + (rotation * offsets[i]) * px, z));
  }
  return lit * 0.25;
}
float sampleCascadeShadow(float sunDot) {
  float rainBlur = mix(1.0, 2.8, uAtmosphere.z);
  float biasFar = 0.00038 + 0.00032 * (1.0 - sunDot);
  if (uMirror == 1) return mix(shadow1(uDepth, vShadow, biasFar), 0.78, 0.78 * uAtmosphere.z);
  vec2 nearAbs = abs(vNearShadow.xy);
  float nearEdge = max(nearAbs.x, nearAbs.y);
  float farShadow = 1.0;
  if (nearEdge >= 0.78 || vNearShadow.z < -1.0 || vNearShadow.z > 1.0) {
    farShadow = shadow1(uDepth, vShadow, biasFar);
  }
  float res = farShadow;
  if (nearEdge < 0.98 && vNearShadow.z >= -1.0 && vNearShadow.z <= 1.0) {
    float biasNear = 0.00022 + 0.00020 * (1.0 - sunDot);
    float nearShadow = shadowsVogel(uNearDepth, vNearShadow, biasNear, 2.1 * rainBlur);
    float blend = smoothstep(0.78, 0.98, nearEdge);
    res = mix(nearShadow, farShadow, blend);
  }
  // Overcast rain softens directional shadows into gentle ambient occlusion.
  return mix(res, 0.76, 0.78 * uAtmosphere.z);
}
float ggxSpec(vec3 n, vec3 v, vec3 l, float rough, float f0) {
  vec3 h = normalize(l + v);
  float NdotL = max(dot(n, l), 0.0);
  float NdotV = max(dot(n, v), 0.001);
  float NdotH = max(dot(n, h), 0.0);
  float VdotH = max(dot(v, h), 0.0);
  float a = max(rough * rough, 0.01);
  float a2 = a * a;
  float denom = NdotH * NdotH * (a2 - 1.0) + 1.0;
  float D = a2 / (3.14159265 * denom * denom);
  float k = (rough + 1.0);
  k = (k * k) * 0.125;
  float G = (NdotV / (NdotV * (1.0 - k) + k)) * (NdotL / (NdotL * (1.0 - k) + k));
  float F = f0 + (1.0 - f0) * pow(1.0 - VdotH, 5.0);
  return min((D * G * F) / max(4.0 * NdotV * NdotL, 0.001), 3.0) * NdotL;
}
vec3 fog(vec3 color) {
  vec3 delta = vWorld - uEye;
  float d = length(delta.xz) + abs(delta.y) * 0.20;
  float fogStart = mix(42.0, 22.0, uAtmosphere.z);
  float distHaze = 1.0 - exp(-max(0.0, d - fogStart) * uAtmosphere.x);
  float heightFactor = exp(-max(0.0, vWorld.y - 1.5) * uFogParams.w);
  float heightHaze = (1.0 - exp(-max(0.0, d - (fogStart + 16.0)) * (uAtmosphere.x * 0.85))) * heightFactor * 0.42;
  float haze = clamp(distHaze + heightHaze * (1.0 - distHaze), 0.0, 0.95);
  float sunAlign = pow(max(dot(normalize(delta), uSun), 0.0), 5.0);
  vec3 fogColor = mix(uFogColor, uFogParams.rgb, sunAlign * 0.48);
  return mix(color, fogColor, haze);
}
void main() {
#ifdef TRAFFIC_INSTANCES
  if (vTrafficOpacity < 1.0) {
    if (ign(gl_FragCoord.xy) >= vTrafficOpacity) discard;
  }
#endif
#ifndef OPAQUE_PASS
  if (uMirror == 1 && vWorld.y < 0.024) discard;
#endif
  vec3 n = normalize(vNormal);
  vec3 viewDir = normalize(uEye - vWorld);
  if (uGhost > 0) {
    float glow = 0.82 + 0.20 * max(dot(n, uSun), 0.0);
    vec3 tint = uGhost == 2 ? mix(toLinear(vColor), vec3(0.72, 0.88, 0.94), 0.12) : vec3(0.14, 0.76, 0.82);
    pixel = vec4(fog(tint * glow * 1.12), uGhost == 2 ? 0.90 : 0.48);
    return;
  }
  vec3 baseColor = vColor;
  bool isFrontage = uMaterial == 0 && vUv.y <= -${frontageMaterial.origin}.0;
  if (isFrontage) baseColor = frontageColor(baseColor);
  vec3 color = toLinear(baseColor);

  bool isFoliageMat = false;
#ifdef FOLIAGE_PASS
  isFoliageMat = true;
#elif defined(PROP_INSTANCES)
  isFoliageMat = vPropFoliage > 0.5;
#endif

  vec4 field;
  if (uMaterial == 1) field = readTerrainField(vWorld.xz);
  if (uMaterial == 1 && n.y > 0.60) {
    // Sculptural LMD semi-faceted relief + gentle macro terrain undulation.
    vec3 rawFace = cross(dFdx(vWorld), dFdy(vWorld));
    float faceLen = length(rawFace);
    vec3 faceN = faceLen > 1e-6 ? (rawFace / faceLen) : n;
    if (faceN.y < 0.0) faceN = -faceN;
    n = normalize(mix(n, faceN, 0.42));
    float relief = smoothstep(0.65, 0.94, n.y) * 0.32;
    n = normalize(n + vec3(field.x * relief, 0.0, field.y * relief));
  } else if (uMaterial == 2) {
    float g = hash(floor(vWorld.xz * 26.0)) - 0.5;
    float g2 = hash(floor(vWorld.xz * 26.0 + vec2(1.0, 0.0))) - 0.5;
    n = normalize(n + vec3(g * 0.075, 0.0, g2 * 0.075));
    if (uAtmosphere.z > 0.01) {
      // Raindrop ripple micro-normals concentrated softly in damp asphalt patches.
      float wetFilm = smoothstep(0.42, 0.72, noise(vWorld.xz * 0.55) * 0.6 + noise(vWorld.xz * 1.6) * 0.4) * uAtmosphere.z;
      vec2 rc = floor(vWorld.xz * 2.8);
      vec2 rl = fract(vWorld.xz * 2.8) - 0.5;
      float rp = fract(uTime * 1.65 + hash(rc));
      float rd = length(rl);
      float ring = sin((rd - rp * 0.45) * 44.0) * exp(-rd * 9.0) * (1.0 - rp) * wetFilm;
      n = normalize(mix(n, vec3(0.0, 1.0, 0.0), 0.28 * wetFilm) + vec3(rl.x * ring * 0.16, 0.0, rl.y * ring * 0.16));
    }
  }

  float sunDot = max(dot(n, uSun), 0.0);
  float wrapSun = isFoliageMat ? max((dot(n, uSun) + 0.18) / 1.18, 0.0) : sunDot;
  float shadow = 1.0;
  if (wrapSun > 0.0) {
    shadow = sampleCascadeShadow(sunDot);
  }
  if (uMirror == 0 && uAtmosphere.w > 0.001) {
    float cloudM = noise(vWorld.xz * 0.013 + vec2(uTime * 0.042, uTime * 0.021)) * 0.65
                 + noise(vWorld.xz * 0.029 - vec2(uTime * 0.026, uTime * 0.017)) * 0.35;
    float cloudShade = 1.0 - smoothstep(0.47, 0.74, cloudM) * uAtmosphere.w;
    shadow *= cloudShade;
  }

  if (uMaterial == 3) {
    float ripple = sin(dot(vWorld.xz, vec2(2.35, 3.85)) - 2.4 * uTime);
    float ripple2 = sin(dot(vWorld.xz, vec2(-0.72, 5.95)) + 1.75 * uTime);
    float broad = sin(dot(vWorld.xz, vec2(0.37, 0.79)) - 0.55 * uTime);
    vec3 surface = normalize(vec3(0.013 * ripple + 0.008 * broad, 1.0, 0.014 * ripple2 - 0.009 * ripple));
    float shore = smoothstep(0.56, 0.98, length(vUv));
    vec3 deep = vec3(0.032, 0.215, 0.305);
    vec3 shallow = vec3(0.095, 0.315, 0.295);
    vec3 waterBase = mix(deep, shallow, shore);
    vec2 screen = gl_FragCoord.xy / uSize;
    vec2 rippleShift = vec2(ripple * 0.0012 + broad * 0.0020, ripple2 * 0.0018 + ripple * 0.0010);
    vec3 reflected = uReflect == 1
      ? texture(uReflection, clamp(screen + rippleShift, 0.002, 0.998)).rgb
      : mix(uFillLow, uFillHigh, 0.78);
    float NdotV = max(dot(surface, viewDir), 0.0);
    float fresnel = 0.08 + 0.36 * pow(1.0 - NdotV, 3.6);
    float shimmer = pow(max(dot(reflect(-uSun, surface), viewDir), 0.0), 150.0);
    float foamLine = smoothstep(0.945, 0.992, length(vUv) + (ripple2 + broad) * 0.014);
    float lakeTone = mix(1.0, 0.72, uAtmosphere.z);
    vec3 lake = mix(waterBase * lakeTone, reflected * vec3(0.76, 0.92, 0.98) * mix(1.0, 0.76, uAtmosphere.z), fresnel)
              + uSunColor * shimmer * 1.10 * (0.35 + 0.65 * shadow)
              + vec3(0.88, 0.94, 0.95) * foamLine * 0.55 * lakeTone;
    lake *= 0.85 + 0.15 * shadow;
    pixel = vec4(fog(lake), 1.0);
    return;
  }

  float rough = 0.72;
  float f0 = 0.03;
  bool allowSpec = false;
  vec3 specLight = vec3(0.0);

  if (uMaterial == 1) {
    float slope = smoothstep(0.76, 0.54, n.y);
    float macroZone = field.z, driftZone = field.w;
    float sunMeadow = smoothstep(0.32, 0.68, macroZone);
    vec3 coolSage = color * vec3(0.76, 1.01, 0.84);
    vec3 warmMeadow = color * vec3(1.15, 1.11, 0.72);
    color = mix(coolSage, warmMeadow, sunMeadow) * (0.93 + 0.14 * driftZone);
    vec3 cliffTint = vec3(0.145, 0.130, 0.112) * (0.88 + 0.22 * noise(vWorld.xz * 0.32));
    color = mix(color, cliffTint, slope * 0.84);
  } else if (uMaterial == 2) {
    float du = clamp(fwidth(vUv.x), 0.0025, 0.06);
    float dv = clamp(fwidth(vUv.y), 0.02, 0.35);
    float isEarth = smoothstep(0.02, 0.10, baseColor.r - baseColor.b);
    float grain = hash(floor(vWorld.xz * 34.0));
    float cloud = noise(vWorld.xz * 0.46);
    float trackN = noise(vWorld.xz * 1.4);
    color *= mix(0.76, 0.90, isEarth) + 0.085 * grain + 0.090 * cloud + 0.035 * trackN;
    // Ordinary mesh quads use [0, 1]. Marked road strips encode chainage + 1.
    // Allow for interpolation rounding at the top of the ordinary UV range.
    bool markedPaved = vUv.y > 1.0001;
    bool hasRoadUv = markedPaved || vUv.y < -0.5;
    float absU = abs(vUv.x);
    float trackBand = exp(-pow((absU - 0.42) / 0.18, 2.0));
    if (hasRoadUv) {
      color *= 1.0 - 0.075 * trackBand * (1.0 - isEarth);
      color = mix(color, vec3(0.18, 0.165, 0.135), smoothstep(0.92, 1.0, absU) * 0.55 * (1.0 - isEarth));
    }
    if (uAtmosphere.z > 0.01) {
      float wetTrack;
      if (hasRoadUv) {
        float wetNoise = noise(vec2(vUv.x * 2.2, vUv.y * 0.14));
        wetTrack = clamp(trackBand * (0.72 + 0.42 * wetNoise) + smoothstep(0.74, 0.94, absU) * 0.65, 0.0, 1.0);
      } else {
        float macroWet = noise(vWorld.xz * 0.16) * 0.45 + noise(vWorld.xz * 0.55) * 0.35 + noise(vWorld.xz * 1.7) * 0.20;
        wetTrack = smoothstep(0.38, 0.72, macroWet);
      }
      float dampVar = 0.86 + 0.18 * noise(vWorld.xz * 0.35);
      color *= mix(1.0, mix(0.46, 0.72, isEarth) * dampVar, uAtmosphere.z);
      rough = mix(0.74, mix(0.24, 0.62, isEarth), uAtmosphere.z * (0.35 + 0.65 * wetTrack));
      f0 = mix(0.025, 0.048, (1.0 - isEarth) * uAtmosphere.z);
      allowSpec = isEarth < 0.5;
      float NdotV = max(dot(n, viewDir), 0.0);
      float fres = 0.03 + 0.34 * pow(1.0 - NdotV, 3.8);
      vec3 wetSky = mix(uFillLow * 1.2, uFillHigh * 1.38, smoothstep(0.15, 0.85, 1.0 - NdotV));
      specLight += wetSky * fres * (0.35 + 0.65 * wetTrack) * (1.0 - isEarth) * uAtmosphere.z;
    }
    if (markedPaved && isEarth < 0.5) {
      float edgeDist = abs(absU - 0.875);
      float edgeMask = 1.0 - smoothstep(0.022, 0.022 + du * 1.4, edgeDist);
      float centerW = 1.0 - smoothstep(0.022, 0.022 + du * 1.4, absU);
      float dashP = fract(vUv.y / 5.6);
      float dashLen = smoothstep(0.0, 0.02 + dv * 0.25, dashP) * (1.0 - smoothstep(0.39, 0.41 + dv * 0.25, dashP));
      float dashDistFade = 1.0 - smoothstep(48.0, 96.0, length(vWorld - uEye));
      float centerMask = centerW * dashLen * dashDistFade;
      float wear = 0.86 + 0.14 * grain;
      float dampStripe = mix(1.0, 0.72, uAtmosphere.z);
      color = mix(color, vec3(0.74, 0.78, 0.75) * wear * dampStripe, edgeMask * 0.88);
      color = mix(color, vec3(0.76, 0.72, 0.58) * wear * dampStripe, centerMask * 0.90);
    }
  } else if (uMaterial == 4) {
    vec2 tiles = vec2(vWorld.x * 2.22 + floor(vWorld.z * 3.32) * 0.5, vWorld.z * 3.32);
    vec2 grout = min(fract(tiles), 1.0 - fract(tiles));
    float joints = smoothstep(0.016, 0.041, min(grout.x, grout.y));
    color *= mix(0.80, 1.0, joints) + 0.050 * hash(floor(tiles)) + 0.024 * noise(vWorld.xz * 6.8);
    if (uAtmosphere.z > 0.01) color *= mix(1.0, 0.68, uAtmosphere.z);
#ifndef OPAQUE_PASS
  } else if (uMaterial == 5) {
    vec4 texel = texture(uDecal, vUv);
    if (texel.a < 0.24) discard;
    color = toLinear(texel.rgb);
#endif
  } else if (!isFoliageMat) {
    rough = isFrontage ? 0.48 : 0.44;
    f0 = isFrontage ? 0.05 : 0.04;
    allowSpec = true;
  }

  if (uAtmosphere.z > 0.01 && uMaterial != 2) {
    // Keep rain foliage lush damp green without turning cold grey.
    float lumC = dot(color, vec3(0.2126, 0.7152, 0.0722));
    color = mix(color, vec3(lumC), uAtmosphere.z * 0.12) * mix(1.0, 0.82, uAtmosphere.z);
  }

  float sky = n.y * 0.5 + 0.5;
  vec3 fill = mix(uFillLow, uFillHigh, sky);
  vec3 light = fill + (uSunColor * wrapSun * shadow);
#ifdef LOCAL_LIGHTS
  light += streetLightAt(vWorld, n);
#endif

  if (isFoliageMat) {
    float sss = pow(clamp(dot(viewDir, -uSun), 0.0, 1.0), 3.0) * (0.30 + 0.70 * shadow);
    light += uSunColor * (sss * 0.18);
  }

  if (uMaterial == 1 || uMaterial == 2 || uMaterial == 4) {
    vec2 rel = vWorld.xz - uRiderPos.xz;
    float dy = abs(vWorld.y - uRiderPos.y);
    if (dot(rel, rel) < 4.5 && dy < 1.0) {
      vec2 fwd = normalize(length(uHeadDir.xz) > 1e-4 ? uHeadDir.xz : vec2(1.0, 0.0));
      vec2 right = vec2(-fwd.y, fwd.x);
      float ax = dot(rel, fwd);
      float az = dot(rel, right);
      float bikeOcc = exp(-(ax * ax) / (0.68 * 0.68) - (az * az) / (0.28 * 0.28));
      float tireOcc = exp(-(ax * ax) / (0.54 * 0.54) - (az * az) / (0.11 * 0.11));
      float contact = clamp(bikeOcc * 0.45 + tireOcc * 0.55, 0.0, 1.0) * (1.0 - smoothstep(0.35, 0.95, dy));
      light *= 1.0 - clamp(contact * mix(0.40, 0.78, uAtmosphere.z), 0.0, 0.72);
      specLight *= 1.0 - clamp(contact * 0.88, 0.0, 0.88);
    }
  }

  if (uAtmosphere.y > 0.01) {
    vec3 toFrag = vWorld - uHeadPos;
    float dist = length(toFrag);
    if (dist < 32.0) {
      vec3 dir = toFrag / max(dist, 0.001);
      float cone = smoothstep(0.76, 0.96, dot(dir, uHeadDir));
      float atten = 1.0 / (1.0 + 0.015 * dist * dist);
      light += vec3(1.55, 1.38, 1.05) * (cone * atten * uAtmosphere.y);
    }
  }

  float specAmt = allowSpec ? ggxSpec(n, viewDir, uSun, rough, f0) * shadow : 0.0;
  float rim = (!isFoliageMat && uMaterial == 0) ? pow(1.0 - max(dot(n, viewDir), 0.0), 3.8) * 0.11 : 0.0;
  vec3 shaded = color * light + uSunColor * specAmt + specLight + uFillHigh * rim;
  pixel = vec4(fog(shaded), 1.0);
}`;

export const SKY_VERTEX = `#version 300 es
precision highp float;
out vec2 vRay;
void main() {
  vec2 pos = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vRay = pos * 2.0 - 1.0;
  gl_Position = vec4(vRay, 1.0, 1.0);
}`;

const cloudNoise = `
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 s = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), s.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1)), s.x), s.y);
}
float cloudDensity(vec2 cloud) {
  return noise(cloud) * 0.59 + noise(cloud * 2.38) * 0.26 + noise(cloud * 5.13) * 0.105 + noise(cloud * 11.77) * 0.045;
}`;

export const CLOUD_DENSITY_FRAGMENT = `#version 300 es
precision highp float;
in vec2 vRay;
uniform vec4 uDomain;
out vec4 pixel;
${cloudNoise}
void main() {
  pixel = vec4(cloudDensity(uDomain.xy + (vRay * 0.5 + 0.5) * uDomain.zw), 0.0, 0.0, 1.0);
}`;

export const SKY_FRAGMENT = `#version 300 es
precision highp float;
in vec2 vRay;
uniform vec3 uRight, uUp, uBack, uSun, uSkyLow, uSkyHigh, uCloudColor, uSunGlow;
uniform vec2 uTangent;
uniform float uCloudAlpha;
uniform int uMirror;
#ifdef CLOUD_TEXTURE
uniform sampler2D uCloudDensity;
uniform vec4 uDomain;
#else
${cloudNoise}
#endif
out vec4 pixel;
void main() {
  vec3 ray = normalize(-uBack + uRight * vRay.x * uTangent.x + uUp * vRay.y * uTangent.y);
  if (uMirror == 1) ray.y = -ray.y;
  float above = clamp(ray.y, 0.0, 1.0);
  vec3 sky = mix(uSkyLow, uSkyHigh, pow(above, 0.62));
  float sunlight = max(dot(ray, uSun), 0.0);
  sky += uSunGlow * pow(sunlight, 7.0);
  float glint = smoothstep(0.9974, 0.9991, sunlight);
  sky = mix(sky, vec3(2.9, 2.5, 1.8), glint * clamp(uSunGlow.r * 2.2, 0.0, 1.0));
  if (above > 0.02) {
    vec2 cloud = ray.xz / (above + 0.115) * vec2(1.61, 2.24) + vec2(8.9, 3.1);
    vec2 sunStep = uSun.xz * 0.14;
#ifdef CLOUD_TEXTURE
    float f = texture(uCloudDensity, (cloud - uDomain.xy) / uDomain.zw).r;
    float fSun = texture(uCloudDensity, (cloud + sunStep - uDomain.xy) / uDomain.zw).r;
#else
    float f = cloudDensity(cloud);
    float fSun = cloudDensity(cloud + sunStep);
#endif
    float wisp = smoothstep(0.52, 0.74, f) * smoothstep(0.02, 0.16, above);
    float cloudShade = clamp(0.72 + (f - fSun) * 2.2, 0.48, 1.08);
    vec3 cloudTone = mix(uSkyLow * 0.85, uCloudColor, cloudShade);
    sky = mix(sky, cloudTone, wisp * uCloudAlpha);
  }
  pixel = vec4(sky, 1.0);
}`;

export const DEPTH_VERTEX = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPosition;
#ifdef PROP_INSTANCES
layout(location = 4) in vec4 aPropPos;
layout(location = 5) in vec4 aPropMeta;
#endif
uniform mat4 uVp, uModel;
void main() {
#ifdef PROP_INSTANCES
  float c = cos(aPropMeta.x);
  float s = sin(aPropMeta.x);
  vec3 localPos = aPosition * aPropPos.w;
  vec3 pos = aPropPos.xyz + vec3(localPos.x * c - localPos.z * s, localPos.y, localPos.x * s + localPos.z * c);
  gl_Position = uVp * vec4(pos, 1.0);
#else
  gl_Position = uVp * uModel * vec4(aPosition, 1.0);
#endif
}`;

export const DEPTH_FRAGMENT = `#version 300 es
precision highp float;
void main() {}`;

export const RAIN_VERTEX = `#version 300 es
precision highp float;
uniform mat4 uVp;
uniform vec3 uEye;
uniform float uTime;
out float vAlpha;
float hash1(float n) { return fract(sin(n) * 43758.5453); }
void main() {
  int id = gl_VertexID >> 1;
  int end = gl_VertexID & 1;
  float fi = float(id);
  vec3 span = vec3(28.0, 14.0, 28.0);
  vec3 seed = vec3(hash1(fi * 1.17), hash1(fi * 2.73), hash1(fi * 4.31));
  vec3 local = seed * span;
  local.y = mod(local.y - uTime * (15.0 + seed.x * 4.0), span.y);
  vec3 center = uEye - span * 0.5 + local;
  // Wrap XZ smoothly around camera eye
  center.xz = uEye.xz + mod(center.xz - uEye.xz + span.xz * 0.5, span.xz) - span.xz * 0.5;
  vec3 pos = center + (end == 1 ? vec3(-0.18, -0.60, 0.09) : vec3(0.0));
  float dist = length(center - uEye);
  vAlpha = (1.0 - smoothstep(9.0, 15.5, dist)) * smoothstep(2.2, 4.4, dist) * 0.13;
  gl_Position = uVp * vec4(pos, 1.0);
}`;

export const RAIN_FRAGMENT = `#version 300 es
precision highp float;
in float vAlpha;
out vec4 pixel;
void main() {
  pixel = vec4(0.74, 0.82, 0.88, vAlpha);
}`;

export const MOTE_VERTEX = `#version 300 es
precision highp float;
uniform mat4 uVp;
uniform vec3 uEye;
uniform float uTime;
out float vAlpha;
out float vWarm;
float hash1(float n) { return fract(sin(n) * 43758.5453); }
void main() {
  float fi = float(gl_VertexID);
  vec3 span = vec3(32.0, 7.5, 32.0);
  vec3 seed = vec3(hash1(fi * 1.37), hash1(fi * 3.19), hash1(fi * 5.71));
  vec3 drift = vec3(uTime * (0.55 + seed.x * 0.35), sin(uTime * 0.9 + fi) * 0.35 + uTime * 0.12, uTime * (0.38 + seed.z * 0.25));
  vec3 local = mod(seed * span + drift, span);
  vec3 pos = vec3(
    uEye.x + mod(local.x - span.x * 0.5, span.x) - span.x * 0.5,
    max(0.25, uEye.y - 2.2 + local.y),
    uEye.z + mod(local.z - span.z * 0.5, span.z) - span.z * 0.5
  );
  float dist = length(pos - uEye);
  vAlpha = (1.0 - smoothstep(14.0, 22.0, dist)) * smoothstep(2.0, 5.0, dist) * 0.42;
  vWarm = hash1(fi * 7.13);
  gl_PointSize = clamp(18.0 / max(dist, 2.0), 1.5, 4.2);
  gl_Position = uVp * vec4(pos, 1.0);
}`;

export const MOTE_FRAGMENT = `#version 300 es
precision highp float;
in float vAlpha;
in float vWarm;
out vec4 pixel;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float mask = smoothstep(0.5, 0.12, length(d));
  vec3 col = mix(vec3(1.15, 0.98, 0.68), vec3(1.10, 0.84, 0.88), step(0.80, vWarm));
  pixel = vec4(col, vAlpha * mask);
}`;

export const PUDDLE_VERTEX = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPosition;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec3 aColor;
layout(location = 3) in vec2 aUv;
uniform mat4 uVp;
out vec3 vWorld, vNormal, vColor;
out vec2 vUv;
void main() {
  vWorld = aPosition;
  vNormal = aNormal;
  vColor = aColor;
  vUv = aUv;
  gl_Position = uVp * vec4(aPosition, 1.0);
}`;

export const PUDDLE_FRAGMENT = `#version 300 es
precision highp float;
in vec3 vWorld, vNormal, vColor;
in vec2 vUv;
uniform vec3 uEye, uSun, uFillLow, uFillHigh, uFogColor;
uniform vec4 uAtmosphere, uFogParams;
uniform float uTime, uRipples;
out vec4 pixel;
${cloudNoise}
void main() {
  float radial = length(vUv);
  float outerFade = 1.0 - smoothstep(0.86, 1.24, radial);
  if (outerFade <= 0.002) discard;

  vec3 n = normalize(vNormal);
  vec3 viewDir = normalize(uEye - vWorld);
  float dist = length(vWorld - uEye);
  float ringSignal = 0.0;
  if (uRipples > 0.5 && dist < 36.0) {
    vec2 cell = floor(vWorld.xz * 2.5);
    vec2 local = fract(vWorld.xz * 2.5) - 0.5;
    float phase = fract(uTime * 1.45 + hash(cell));
    float d = length(local);
    float ring = sin((d - phase * 0.42) * 38.0) * exp(-d * 9.5) * (1.0 - phase) * (1.0 - smoothstep(18.0, 36.0, dist));
    float waterMask = 1.0 - smoothstep(0.70, 0.96, radial);
    ringSignal = ring * waterMask;
    n = normalize(n + vec3(local.x * ringSignal * 0.14, 0.0, local.y * ringSignal * 0.14));
  }

  float NdotV = max(dot(n, viewDir), 0.0);
  float fresnel = 0.14 + 0.48 * pow(1.0 - NdotV, 3.2);
  vec3 skyRefl = mix(uFillLow * 0.92, uFillHigh * 1.15, smoothstep(0.10, 0.85, 1.0 - NdotV));
  vec3 puddleTint = pow(max(vColor, vec3(0.0)), vec3(2.2)) * 0.42;
  vec3 surface = mix(puddleTint, skyRefl, fresnel) + vec3(0.06, 0.075, 0.085) * max(ringSignal, 0.0);

  // Darken damp asphalt collar smoothly before feathering out to zero alpha.
  float dampRim = smoothstep(0.76, 0.98, radial) * outerFade;
  vec3 dampColor = vec3(0.025, 0.029, 0.032);
  float waterCore = 1.0 - smoothstep(0.80, 1.02, radial);
  vec3 finalRgb = mix(dampColor, surface, waterCore);

  float dXZ = length(vWorld.xz - uEye.xz) + abs(vWorld.y - uEye.y) * 0.20;
  float haze = clamp(1.0 - exp(-max(0.0, dXZ - 22.0) * uAtmosphere.x), 0.0, 0.95);
  float sunAlign = pow(max(dot(normalize(vWorld - uEye), uSun), 0.0), 5.0);
  vec3 fogCol = mix(uFogColor, uFogParams.rgb, sunAlign * 0.48);
  finalRgb = mix(finalRgb, fogCol, haze);

  float alpha = clamp(waterCore * (0.17 + fresnel * 0.24) + dampRim * 0.22, 0.0, 0.36) * outerFade * (1.0 - haze * 0.65);
  pixel = vec4(finalRgb, alpha);
}`;
