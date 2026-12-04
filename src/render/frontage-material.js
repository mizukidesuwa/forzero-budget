import { frontageMaterial as material } from '../data/map-assets.js';

// Analytic window courses share the existing world vertex buffer and shadow
// pass. Filter each edge in screen space, including the brickwork at distance.
export const frontageShader = `
float insetRect(vec2 p, vec2 halfSize, vec2 aa) {
  vec2 inside = 1.0 - smoothstep(halfSize-aa, halfSize+aa, abs(p));
  return inside.x * inside.y;
}
vec3 frontageColor(vec3 wall) {
  float family = floor((vUv.x+.0001) / ${material.familyStride}.0);
  vec2 uv = vec2(vUv.x - family * ${material.familyStride}.0, -vUv.y - ${material.origin}.0);
  vec2 cell = floor(uv);
  vec2 p = fract(uv)-.5;
  vec2 aa = clamp(fwidth(uv)*.55,vec2(.0006),vec2(.22));
  float seed = hash(cell + floor(wall.rg*90.0));
  bool metal = family == ${material.steel}.0 || family == ${material.louvre}.0;
  bool shop = family == ${material.shop}.0;
  bool base = family == ${material.rusticated}.0;
  bool stone = base || family == ${material.stone}.0;
  vec2 halfPane = metal ? vec2(.435,.345) : shop ? vec2(.433,.361) :
    base ? vec2(.248,.32) : stone ? vec2(.275,.328) : vec2(.265,.34);
  vec2 brickUV = uv * (stone ? vec2(3.2,6.0) : vec2(10.0,24.0));
  brickUV.x += .5 * mod(floor(brickUV.y),2.0);
  vec2 mortar = abs(fract(brickUV)-.5);
  float joint = smoothstep(.43,.49,max(mortar.x,mortar.y));
  float close = 1.0 - smoothstep(.16,.65,max(aa.x,aa.y)*(stone?6.0:24.0));
  if (!metal && !shop) wall *= 1.0 + close*(.085*joint + .076*(hash(floor(brickUV))-.5));
  if (family == ${material.brickwork}.0) return wall;
  if (family == ${material.gallery}.0) halfPane=vec2(.31,.29);
  vec3 trim = metal ? vec3(.51,.55,.54) : shop ? wall*.72 : mix(wall,vec3(.86,.81,.71),.69);
  if (family == ${material.gallery}.0) trim=wall*.76;
  float skirt = insetRect(p-vec2(0.,-halfPane.y-.041),vec2(halfPane.x+.05,.026),aa);
  wall = mix(wall,trim*.70,skirt);
  wall = mix(wall,trim,insetRect(p,halfPane+vec2(.029,.034),aa));
  wall = mix(wall,trim*.56,insetRect(p,halfPane+vec2(.006,.012),aa));
  vec3 glass = mix(vec3(.15,.217,.235),vec3(.37,.445,.46),seed*.71+p.y*.19+.17);
  float blind = smoothstep(.04,.23,seed-.55) * smoothstep(.15,.19,p.y + (seed-.74)*.8);
  glass = mix(glass,vec3(.58,.54,.46),blind*.72);
  vec2 rails = 1.0-smoothstep(vec2(.008,.010)-aa,vec2(.008,.010)+aa,
    abs(vec2(p.x,p.y-(shop?.19:.034))));
  glass = mix(glass,trim*.90,max(rails.x,rails.y));
  wall = mix(wall,glass,insetRect(p,halfPane,aa));
  if (family == ${material.louvre}.0) {
    float fin = 1.0-smoothstep(.026-aa.x,.026+aa.x,abs(fract(uv.x*3.0)-.5));
    wall = mix(wall,vec3(.62,.36,.24),fin);
  }
  return wall;
}`;
