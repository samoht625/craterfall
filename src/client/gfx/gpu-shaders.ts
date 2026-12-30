/** Shaders of the real-time effects pipeline in gpu-fx.ts. */

export const MAX_LIGHTS = 16
export const MAX_WARPS = 12

const HEAD = `#version 300 es
precision highp float;
precision highp int;
`

const FULL_VERT = `${HEAD}
layout(location = 0) in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`
export { FULL_VERT }

/** Light sources: uLight = (x, y, reach, strength) in world units, uLightCol = (rgb, height). */
const LIGHTS = `
uniform vec4 uLight[${MAX_LIGHTS}];
uniform vec4 uLightCol[${MAX_LIGHTS}];
uniform int uLights;
float falloff(float d, float reach) {
  float q = clamp(1.0 - d / reach, 0.0, 1.0);
  return q * q * (3.0 - 2.0 * q) * (0.45 + 0.55 * q) * 1.25;
}
`

/**
 * Light arriving at each point of the view. Inside the terrain it follows the surface normal and fades with
 * depth; tanks are shaded as rounded hulls; above ground it falls on props and the nearer scenery.
 */
export const LIGHT_FRAG = `${HEAD}
in vec2 vUv;
out vec4 o;
uniform sampler2D uField;
uniform vec4 uView;   // world = (pixel - zw) / xy, pixel in device units from the top left
uniform vec2 uSize;
uniform vec2 uWorld;
uniform vec4 uTank[2];
uniform float uShade;
uniform int uSteps;
${LIGHTS}
vec4 field(vec2 w) {
  vec2 uv = clamp(w / uWorld, vec2(0.002), vec2(0.998));
  vec4 f = textureLod(uField, uv, 0.0);
  if (w.y < 0.0) f = vec4(0.0, 0.5, 0.5, 0.0);
  return f;
}
void main() {
  vec2 px = vec2(vUv.x, 1.0 - vUv.y) * uSize;
  vec2 w = (px - uView.zw) / uView.xy;
  vec4 f = field(w);
  float solid = smoothstep(0.35, 0.65, f.r);
  vec2 n2 = f.gb * 2.0 - 1.0;
  float depth = f.a;
  vec3 nGround = normalize(vec3(n2 * 1.5, 0.55 + depth * 0.8));
  // Props stand in the band just above the ground.
  float near = textureLod(uField, clamp((w + vec2(0.0, 34.0)) / uWorld, vec2(0.002), vec2(0.998)), 0.0).r;
  float air = mix(0.36, 0.7, near);
  float hull = 0.0;
  vec3 nHull = vec3(0.0, 0.0, 1.0);
  for (int i = 0; i < 2; i++) {
    vec2 q = (w - uTank[i].xy) / uTank[i].zw;
    float d = dot(q, q);
    if (d < 1.3) {
      float m = 1.0 - smoothstep(0.7, 1.3, d);
      hull = max(hull, m);
      nHull = normalize(vec3(q * 1.3, sqrt(max(0.08, 1.1 - d * 0.8))));
    }
  }
  vec3 sum = vec3(0.0);
  for (int i = 0; i < ${MAX_LIGHTS}; i++) {
    if (i >= uLights) break;
    vec4 L = uLight[i];
    vec2 to = L.xy - w;
    float d = length(to);
    if (d >= L.z) continue;
    float att = falloff(d, L.z) * L.w;
    vec3 dir = normalize(vec3(to, uLightCol[i].a));
    float s = air;
    if (solid > 0.0) {
      float lam = max(dot(nGround, dir), 0.0);
      float sink = exp(-depth * 2.2);
      float g = (0.3 + lam * 1.6) * sink + 0.22 * exp(-depth * 0.8);
      s = mix(air, g, solid);
    }
    if (uSteps > 0 && solid < 0.9) {
      // Hills between a point and the light cast soft shadows.
      float occ = 0.0;
      for (int k = 1; k <= 8; k++) {
        if (k > uSteps) break;
        float t = float(k) / float(uSteps + 1);
        occ += smoothstep(0.5, 0.9, field(w + to * t).r);
      }
      s *= 1.0 - clamp(occ / float(uSteps) * 2.2, 0.0, 0.75) * (1.0 - solid);
    }
    if (hull > 0.0) {
      float lam = max(dot(nHull, dir), 0.0);
      s = mix(s, 0.25 + lam * 2.0, hull);
    }
    sum += uLightCol[i].rgb * (att * s);
  }
  o = vec4(sum * uShade, 1.0);
}
`

/** Screen offsets from shockwaves, heat haze and vortices, in world units. */
export const WARP_FRAG = `${HEAD}
in vec2 vUv;
out vec4 o;
uniform sampler2D uNoise;
uniform vec4 uView;
uniform vec2 uSize;
uniform float uTime;
uniform vec4 uWarp[${MAX_WARPS}];  // x, y, radius, strength
uniform vec4 uWarpB[${MAX_WARPS}]; // kind, width, seed, stretch
uniform int uWarps;
uniform float uEncode;
void main() {
  vec2 px = vec2(vUv.x, 1.0 - vUv.y) * uSize;
  vec2 w = (px - uView.zw) / uView.xy;
  vec2 off = vec2(0.0);
  float glint = 0.0;
  for (int i = 0; i < ${MAX_WARPS}; i++) {
    if (i >= uWarps) break;
    vec4 W = uWarp[i];
    vec4 B = uWarpB[i];
    vec2 d = w - W.xy;
    if (B.x < 0.5) {
      float l = length(d);
      float x = (l - W.z) / B.y;
      if (abs(x) > 3.0) continue;
      float prof = exp(-x * x * 1.4);
      vec2 n = d / max(l, 0.001);
      off -= n * prof * W.w * (x * 1.6 + 0.6);
      glint += prof * W.w * 0.006;
    } else if (B.x < 1.5) {
      vec2 q = d / vec2(W.z, W.z * B.w);
      float m = 1.0 - smoothstep(0.2, 1.0, length(q));
      if (m <= 0.0) continue;
      vec2 uv = w * vec2(0.011, 0.007) + vec2(B.z, uTime * 0.55);
      vec4 a = textureLod(uNoise, uv, 0.0);
      vec4 b = textureLod(uNoise, uv * 2.3 + vec2(0.37, uTime * 0.4), 0.0);
      off += ((a.rg - 0.5) * 1.6 + (b.ba - 0.5)) * m * W.w;
    } else {
      float l = length(d) / W.z;
      if (l >= 1.0) continue;
      float m = (1.0 - l) * (1.0 - l);
      vec2 n = d / max(length(d), 0.001);
      off += (vec2(-n.y, n.x) + n * 0.6) * m * W.w;
    }
  }
  off = clamp(off, -24.0, 24.0);
  o = uEncode > 0.5 ? vec4(off / 48.0 + 0.5, clamp(glint, 0.0, 1.0), 1.0) : vec4(off, glint, 1.0);
}
`

export const SPRITE_VERT = `${HEAD}
layout(location = 0) in vec2 aPos;
layout(location = 1) in vec4 iA; // center, half axis x
layout(location = 2) in vec4 iB; // half axis y, uv0
layout(location = 3) in vec4 iC; // uv1, mode, param
layout(location = 4) in vec4 iD; // color, alpha
layout(location = 5) in vec4 iE; // second frame offset, mix, seed
uniform vec4 uView;
uniform vec2 uSize;
uniform float uLightGain;
${LIGHTS}
out vec2 vUv;
out vec2 vUv2;
out vec2 vLocal;
out vec4 vCol;
flat out vec4 vMode;
out vec3 vLight;
void main() {
  vec2 c = aPos;
  vec2 w = iA.xy + iA.zw * c.x + iB.xy * c.y;
  vec2 px = w * uView.xy + uView.zw;
  gl_Position = vec4(px.x / uSize.x * 2.0 - 1.0, 1.0 - px.y / uSize.y * 2.0, 0.0, 1.0);
  vec2 t = c * 0.5 + 0.5;
  vUv = mix(iB.zw, iC.xy, t);
  vUv2 = vUv + iE.xy;
  vLocal = c;
  vCol = iD;
  vMode = vec4(iC.zw, iE.zw);
  vec3 L = vec3(0.0);
  float mode = iC.z;
  if ((mode > 1.5 && mode < 3.5) || (mode > 5.5 && mode < 8.5)) {
    // Sample a little inside the quad so a puff is lit from the side facing the light.
    vec2 at = mix(iA.xy, w, 0.8);
    for (int i = 0; i < ${MAX_LIGHTS}; i++) {
      if (i >= uLights) break;
      vec4 l = uLight[i];
      float d = length(l.xy - at);
      float reach = l.z * 0.75;
      if (d < reach) L += uLightCol[i].rgb * falloff(d, reach) * l.w;
    }
  }
  vLight = L * uLightGain;
}
`

export const SPRITE_FRAG = `${HEAD}
in vec2 vUv;
in vec2 vUv2;
in vec2 vLocal;
in vec4 vCol;
flat in vec4 vMode;
in vec3 vLight;
out vec4 o;
uniform sampler2D uAtlas;
uniform sampler2D uNoise;
uniform float uHdr;

vec3 fireRamp(float h) {
  vec3 c = mix(vec3(0.45, 0.06, 0.02), vec3(0.95, 0.32, 0.05), smoothstep(0.0, 0.35, h));
  c = mix(c, vec3(1.0, 0.66, 0.16), smoothstep(0.3, 0.65, h));
  return mix(c, vec3(1.0, 0.86, 0.5), smoothstep(0.7, 1.1, h));
}

void main() {
  float mode = vMode.x;
  float a = vCol.a;
  if (mode > 9.5) {
    vec4 s = texture(uAtlas, vUv) * a;
    float b = max(s.r, max(s.g, s.b)) / max(s.a, 0.004);
    o = vec4(s.rgb * (1.0 + smoothstep(0.6, 1.0, b) * vMode.y * uHdr), s.a);
    return;
  }
  if (mode < 3.5) {
    vec4 s = texture(uAtlas, vUv);
    if (vMode.z > 0.0) s = mix(s, texture(uAtlas, vUv2), vMode.z);
    s *= a;
    s.rgb *= vCol.rgb;
    if (mode < 0.5) { o = s; return; }
    if (mode < 1.5) { o = vec4(s.rgb * vMode.y, 0.0); return; }
    if (s.a < 0.002) { o = vec4(0.0); return; }
    vec3 col = s.rgb / max(s.a, 0.004);
    float lum = dot(col, vec3(0.3, 0.55, 0.15));
    vec3 lit = vLight * (0.18 + lum * 0.9) * s.a;
    if (mode < 2.5) { o = vec4(s.rgb + lit, s.a); return; }
    // Fire: hot, saturated texels burn brighter than white; soot catches the light around it.
    float hot = smoothstep(0.25, 0.75, col.r - col.b * 0.8) * smoothstep(0.3, 0.8, col.r);
    vec3 rgb = s.rgb * (1.0 + hot * vMode.y * uHdr) + lit * (1.0 - hot) * 0.5;
    o = vec4(rgb, s.a);
    return;
  }
  vec2 p = vLocal;
  if (mode < 4.5) {
    // Streak: tail at x = -1, head at x = 1.
    float along = p.x * 0.5 + 0.5;
    float wid = mix(0.25, 1.0, along);
    float across = abs(p.y) / wid;
    float cap = 1.0 - smoothstep(0.75, 1.0, p.x);
    float v = exp(-across * across * 4.0) * along * along * cap;
    vec3 c = mix(vCol.rgb, vec3(1.0), exp(-across * across * 14.0) * along * 0.6);
    o = vec4(c * v * a * vMode.y, v * a * 0.25);
    return;
  }
  if (mode < 5.5) {
    float d = length(p);
    float v = max(1.0 - d, 0.0);
    v = v * v;
    vec3 c = mix(vCol.rgb, vec3(1.0), smoothstep(0.45, 0.0, d) * 0.7);
    o = vec4(c * v * a * vMode.y, 0.0);
    return;
  }
  if (mode < 7.5) {
    // Procedural billow of fire (6) or smoke (7). vMode.y = heat or erosion, vMode.z = age, vMode.w = seed.
    // Nothing reaches the corners of the quad.
    float rim = length(p);
    if (rim >= 1.0) { o = vec4(0.0); return; }
    float age = vMode.z;
    vec2 seed = vec2(vMode.w * 7.31, vMode.w * 3.17);
    vec4 n1 = texture(uNoise, p * 0.16 + seed + vec2(0.0, age * 0.12));
    vec2 q = p + (n1.rg - 0.5) * 0.7;
    vec4 n2 = texture(uNoise, q * 0.34 + seed.yx + vec2(age * 0.05, age * 0.2));
    float d = length(q);
    float billow = n1.a * 0.55 + n2.b * 0.3 + n2.r * 0.15;
    float body = (1.0 - d) * 1.5 + (billow - 0.5) * 1.5;
    float edge = 1.0 - smoothstep(0.7, 1.0, rim);
    if (mode < 6.5) {
      float dens = smoothstep(0.05 + age * 0.35, 0.6 + age * 0.3, body) * edge;
      float heat = clamp(vMode.y * (0.35 + body * 0.9) + (n2.g - 0.5) * 0.5, 0.0, 1.2);
      vec3 flame = fireRamp(heat) * vCol.rgb;
      float burn = smoothstep(0.12, 0.4, heat);
      vec3 soot = vec3(0.16, 0.13, 0.13) * (0.6 + billow) + vLight * 0.5;
      vec3 c = mix(soot, flame * (1.0 + heat * 0.35 * uHdr), burn);
      float al = dens * a;
      o = vec4(c * al, al * mix(0.85, 0.8, burn));
    } else {
      float er = vMode.y;
      float dens = smoothstep(er, er + 0.55, body) * edge;
      float shade = clamp(0.55 - q.y * 0.35 + (billow - 0.5) * 1.2, 0.0, 1.0);
      vec3 c = vCol.rgb * mix(0.45, 1.15, shade) + vLight * (0.25 + shade * 0.55);
      float al = dens * a;
      o = vec4(c * al, al);
    }
    return;
  }
  if (mode < 8.5) {
    // Debris chip.
    float d = max(abs(p.x), abs(p.y) * 1.2) + abs(p.x + p.y) * 0.3;
    float al = (1.0 - smoothstep(0.75, 1.0, d)) * a;
    vec3 c = vCol.rgb * (0.8 - p.y * 0.3) + vLight * 0.35;
    o = vec4(c * al, al);
    return;
  }
  // Line segment with soft edges; vMode.y > 0 makes it additive.
  float v = 1.0 - smoothstep(0.45, 1.0, abs(p.y));
  float al = v * a;
  o = vMode.y > 0.0 ? vec4(vCol.rgb * al * vMode.y, 0.0) : vec4(vCol.rgb * al, al);
}
`

export const BRIGHT_FRAG = `${HEAD}
in vec2 vUv;
out vec4 o;
uniform sampler2D uSrc;
uniform sampler2D uSoft;
uniform sampler2D uHalo;
uniform vec2 uLayers; // x: soft layer in use, y: halo layer in use
uniform vec2 uTexel;
uniform float uThreshold;
void main() {
  vec4 mid = texture(uSrc, vUv);
  vec3 c = mid.rgb * 0.5;
  c += texture(uSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb * 0.125;
  c += texture(uSrc, vUv + uTexel * vec2(1.0, -1.0)).rgb * 0.125;
  c += texture(uSrc, vUv + uTexel * vec2(-1.0, 1.0)).rgb * 0.125;
  c += texture(uSrc, vUv + uTexel * vec2(1.0, 1.0)).rgb * 0.125;
  if (uLayers.x > 0.5) c += texture(uSoft, vUv).rgb * (1.0 - mid.a);
  if (uLayers.y > 0.5) c += texture(uHalo, vUv).rgb;
  c = min(c, vec3(4.0));
  float b = max(c.r, max(c.g, c.b));
  float knee = uThreshold * 0.6;
  float soft = clamp(b - uThreshold + knee, 0.0, 2.0 * knee);
  soft = soft * soft / (4.0 * knee + 1e-4);
  float k = max(soft, b - uThreshold) / max(b, 1e-4);
  o = vec4(c * k, 1.0);
}
`

export const DOWN_FRAG = `${HEAD}
in vec2 vUv;
out vec4 o;
uniform sampler2D uSrc;
uniform vec2 uTexel;
void main() {
  vec3 c = texture(uSrc, vUv).rgb * 4.0;
  c += texture(uSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb;
  c += texture(uSrc, vUv + uTexel * vec2(1.0, -1.0)).rgb;
  c += texture(uSrc, vUv + uTexel * vec2(-1.0, 1.0)).rgb;
  c += texture(uSrc, vUv + uTexel * vec2(1.0, 1.0)).rgb;
  o = vec4(c / 8.0, 1.0);
}
`

export const UP_FRAG = `${HEAD}
in vec2 vUv;
out vec4 o;
uniform sampler2D uSrc;
uniform vec2 uTexel;
uniform float uGain;
void main() {
  vec2 h = uTexel;
  vec3 c = texture(uSrc, vUv + vec2(-h.x * 2.0, 0.0)).rgb;
  c += texture(uSrc, vUv + vec2(h.x * 2.0, 0.0)).rgb;
  c += texture(uSrc, vUv + vec2(0.0, -h.y * 2.0)).rgb;
  c += texture(uSrc, vUv + vec2(0.0, h.y * 2.0)).rgb;
  c += texture(uSrc, vUv + vec2(-h.x, h.y)).rgb * 2.0;
  c += texture(uSrc, vUv + vec2(h.x, h.y)).rgb * 2.0;
  c += texture(uSrc, vUv + vec2(-h.x, -h.y)).rgb * 2.0;
  c += texture(uSrc, vUv + vec2(h.x, -h.y)).rgb * 2.0;
  o = vec4(c / 12.0 * uGain, 1.0);
}
`

export const COMPOSE_FRAG = `${HEAD}
in vec2 vUv;
out vec4 o;
uniform sampler2D uScene;
uniform sampler2D uFx;
uniform sampler2D uLightMap;
uniform sampler2D uBloom;
uniform sampler2D uWarpMap;
uniform sampler2D uSoft;
uniform sampler2D uHalo;
uniform vec4 uOn; // which layers hold anything: x warp, y soft, z halo, w light
uniform vec2 uWarpScale; // world units -> uv
uniform float uEncode;
uniform float uChroma;
uniform float uBloomGain;
uniform float uShade;
uniform vec4 uLook; // x: albedo gain, y: scatter, z: exposure, w: relief
uniform vec2 uTexel;
uniform vec4 uGrade0;
uniform vec4 uGrade1;
uniform vec4 uGrade2;
uniform float uGradeMid;

vec3 scene(vec2 uv) { return texture(uScene, vec2(uv.x, 1.0 - uv.y)).rgb; }
float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }

vec3 shoulder(vec3 c) {
  // Untouched below the knee, rolling off smoothly above it.
  const float k = 0.8;
  vec3 over = max(c - k, 0.0);
  return min(c, k) + (1.0 - k) * (1.0 - exp(-over / (1.0 - k)));
}

void main() {
  vec4 wp = vec4(0.0);
  vec2 off = vec2(0.0);
  if (uOn.x > 0.5) {
    wp = texture(uWarpMap, vUv);
    off = (uEncode > 0.5 ? (wp.xy - 0.5) * 48.0 : wp.xy) * uWarpScale;
    if (uEncode > 0.5 && abs(wp.x - 0.5) < 0.004 && abs(wp.y - 0.5) < 0.004) off = vec2(0.0);
  }
  vec2 uv = vUv + off;
  vec3 base = scene(uv);
  float raw = luma(base);
  if (uChroma > 0.0 && dot(off, off) > 1e-7) {
    base.r = scene(uv + off * uChroma).r;
    base.b = scene(uv - off * uChroma).b;
  }
  float y = 1.0 - vUv.y;
  vec4 g = y < uGradeMid ? mix(uGrade0, uGrade1, y / uGradeMid) : mix(uGrade1, uGrade2, (y - uGradeMid) / (1.0 - uGradeMid));
  base = mix(base, g.rgb, g.a);

  vec3 dimmed = base * uLook.z;
  vec3 lit = dimmed + wp.z;
  if (uOn.w > 0.5) {
    vec3 L = texture(uLightMap, uv).rgb / uShade;
    float relief = 1.0;
    if (uLook.w > 0.0 && L.r + L.g + L.b > 0.01) {
      // Fine detail in the painted art catches the light.
      vec2 e = uTexel * 3.0;
      float around;
      if (uLook.w > 3.5) around = (luma(scene(uv + vec2(e.x, 0.0))) + luma(scene(uv - vec2(e.x, 0.0))) + luma(scene(uv + vec2(0.0, e.y))) + luma(scene(uv - vec2(0.0, e.y)))) * 0.25;
      else around = (luma(scene(uv + e * 0.75)) + luma(scene(uv - e * 0.75))) * 0.5;
      relief = clamp(1.0 + (raw - around) * uLook.w, 0.55, 1.7);
    }
    vec3 albedo = mix(vec3(luma(base)), base, 0.75);
    L = L / (1.0 + max(L.r, max(L.g, L.b)) * 0.45);
    lit += (albedo * uLook.x + uLook.y) * L * relief;
  }

  vec4 fx = texture(uFx, uv);
  if (uOn.y > 0.5) fx += texture(uSoft, uv) * (1.0 - fx.a);
  if (uOn.z > 0.5) fx.rgb += texture(uHalo, uv).rgb;
  vec3 c = lit * (1.0 - fx.a) + fx.rgb;
  // Bloom spills around bright effects and stays light over their cores, keeping the painted detail.
  if (uBloomGain > 0.0) {
    vec3 bl = texture(uBloom, uv).rgb * uBloomGain;
    bl /= 1.0 + max(bl.r, max(bl.g, bl.b)) * 0.8;
    c += bl * (1.0 - fx.a * 0.65);
  }
  // Only light added on top of the scene is rolled off, so the untouched scene matches the canvas beneath.
  vec3 keep = min(c, dimmed * (1.0 - fx.a) + min(fx.rgb, vec3(fx.a)));
  vec3 mapped = max(shoulder(c), keep);
  o = vec4(mapped, 1.0);
}
`
