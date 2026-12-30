import { GLSL_FAST_NOISE } from './gl'

const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform sampler2D uCols;
uniform vec2 uColRange;
uniform vec3 uBake;      // world origin of the bake and texels per world unit
uniform float uLight;
uniform int uStyle;
uniform float uEmit;
uniform vec3 uCrust[3];
uniform vec3 uSoil[5];
uniform vec3 uRock;
uniform vec3 uDeep;
uniform vec3 uStone;
uniform vec3 uFleck;
uniform vec3 uDirt;
uniform vec3 uSun;
uniform vec3 uSky;
uniform vec3 uShade;
${GLSL_FAST_NOISE}
vec4 colAt(float x) {
  float fx = clamp(x - uColRange.x - 0.5, 0.0, uColRange.y - 1.001);
  float i = floor(fx);
  return mix(texelFetch(uCols, ivec2(int(i), 0), 0), texelFetch(uCols, ivec2(int(i) + 1, 0), 0), fx - i);
}
vec2 worldAt() { return uBake.xy + gl_FragCoord.xy / uBake.z; }
`

/** First pass: sculpts the cross-section as a height field with albedo and glow. */
export const sculptFrag = (geo: number) => `${HEAD}
const int uGeo = ${geo};
layout(location = 0) out vec4 oAlbedo;
layout(location = 1) out vec4 oRelief;

const float HMAX = 40.0;
vec3 alb;
float hgt;
float emit;
float gloss;

vec3 soilAt(float i) { return uSoil[clamp(int(mod(i + 5000.0, 5.0)), 0, 4)]; }

struct Cell { float edge; float id; float id2; vec2 rel; vec2 nrm; };

// Voronoi cells with a true distance to the nearest border.
Cell cells(vec2 p, float jit) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 mg = vec2(0.0), mr = vec2(0.0);
  float md = 8.0;
  vec4 best = vec4(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(x, y);
    vec4 q = gr(i + g + 40.0);
    vec2 r = g + 0.5 + (q.xy - 0.5) * jit - f;
    float d = dot(r, r);
    if (d < md) { md = d; mr = r; mg = g; best = q; }
  }
  md = 8.0;
  vec2 n = vec2(0.0, 1.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = mg + vec2(x, y);
    vec2 r = g + 0.5 + (gr(i + g + 40.0).xy - 0.5) * jit - f;
    vec2 dr = r - mr;
    if (dot(dr, dr) > 1e-5) {
      vec2 dn = normalize(dr);
      float d = dot(0.5 * (mr + r), dn);
      if (d < md) { md = d; n = dn; }
    }
  }
  return Cell(md, best.z, best.w, -mr, n);
}

// Bed coordinate with uneven thickness: index and fraction.
vec2 beds(float c, float thick) {
  float u = c / thick;
  u += 0.9 * (vn(vec2(u * 0.37, 7.0 + uSeed)) - 0.5) * 1.6;
  float i = floor(u);
  return vec2(i, u - i);
}

vec3 bedCol(float i, float spread) {
  float h = h11(i * 1.37 + 3.0);
  vec3 c = mix(soilAt(floor(h * 5.0)), soilAt(floor(h * 5.0) + 2.0), h11(i + 13.0) * 0.5);
  return mix(uSoil[0], c, spread) * (1.0 + (h11(i + 40.0) - 0.5) * 0.3 * spread);
}

// Soft earth: mottled loam in loose, wandering bands.
void earth(vec2 p, float coord, float depth) {
  float w = (fbm(p * 0.012 + 3.0, 3) - 0.5) * 50.0;
  float c = coord + w;
  float band = vn(vec2(c / 22.0, p.x * 0.004));
  float band2 = vn(vec2(c / 7.0, p.x * 0.01 + 9.0));
  float m = fbm(p * 0.09, 4);
  float clod = vn(p * 0.45);
  alb = mix(uSoil[1], uSoil[2], smoothstep(0.25, 0.8, band));
  alb = mix(alb, uSoil[3], smoothstep(0.55, 0.7, band2) * 0.5);
  alb *= 0.82 + 0.36 * m;
  hgt = 6.0 + m * 5.0 + clod * 0.5 + band * 2.5;
}

// Fractured rock: big tilted slabs, broken again at a smaller scale.
void rock(vec2 p, vec2 size, float tilt, float rough, float split, vec3 a, vec3 b) {
  vec2 w = (vec2(fbm(p * 0.02, 3), fbm(p * 0.02 + 9.0, 3)) - 0.5) * size.y * 0.7;
  vec2 q = p + w;
  q = vec2(q.x + q.y * tilt, q.y - q.x * tilt * 0.5);
  Cell c = cells(q / size, 0.95);
  float e = c.edge * min(size.x, size.y);
  float bevel = smoothstep(0.0, 5.0 + 7.0 * c.id2, e);
  vec2 lean = (vec2(c.id, c.id2) - 0.5) * 22.0;
  float face = 12.0 + c.id * 6.0 + dot(c.rel, lean);
  float grain = fbm(p * 0.07 + c.id * 50.0, 4);
  float crag = ridged(q * vec2(0.025, 0.05) + c.id2 * 30.0, 3);
  // Some borders stay closed so slabs merge into larger masses.
  float open = smoothstep(0.35, 0.6, fbm(p * 0.02 + 20.0, 2) + 0.05);
  float h = face + (grain - 0.5) * 3.0 * rough + (crag - 0.3) * 6.0 * rough;
  h -= (1.0 - bevel) * (1.2 + 5.0 * open);
  vec3 col = mix(a, b, c.id2 * 0.7) * (0.88 + 0.24 * grain) * mix(0.86, 1.0, mix(1.0, bevel, open));
  if (split > 0.0) {
    Cell s = cells((q + (grain - 0.5) * 6.0) / (size * 0.36) + 13.0, 1.0);
    float se = s.edge * min(size.x, size.y) * 0.36;
    float on = smoothstep(0.5, 0.62, fbm(p * 0.03 + c.id * 7.0, 2)) * split;
    float sb = smoothstep(0.0, 2.5, se);
    h += (s.id - 0.5) * 3.0 * on - (1.0 - sb) * 3.5 * on;
    col *= 1.0 + (s.id2 - 0.5) * 0.16 * on;
  }
  alb = col;
  hgt = h;
}

// An embedded stone on a jittered grid.
void stone(vec2 p, float cell, float dens, float rmin, float rmax, vec3 col) {
  vec2 id = floor(p / cell);
  if (h21(id + cell) > dens) return;
  vec2 r2 = h22(id + 17.0 + cell);
  float r = mix(rmin, rmax, r2.x * r2.x);
  vec2 rad = vec2(r * (1.1 + 0.4 * r2.y), r * (0.7 + 0.25 * r2.x));
  vec2 c = (id + 0.5) * cell + (h22(id + 3.0) * 2.0 - 1.0) * max(cell * 0.5 - rad * 1.15, 0.0);
  vec2 e = (p - c) / rad;
  float d = length(e);
  if (d > 1.3) return;
  d += (vn(p * (2.5 / r) + id * 7.0) - 0.5) * 0.3;
  if (d >= 1.0) return;
  float dome = sqrt(max(0.0, 1.0 - d * d));
  float facet = vn(p * (1.4 / r) + id);
  float h = 9.0 + dome * min(r, 9.0) * 0.7 + facet * r * 0.2;
  if (h > hgt - 2.0) {
    hgt = max(hgt + dome * 1.5, h);
    alb = col * (0.8 + 0.35 * r2.y) * (0.9 + 0.2 * vn(p * 0.8));
    gloss = 0.1;
  }
}

void stones(vec2 p, float depth, float amt, vec3 col) {
  if (depth < 12.0) return;
  float cl = smoothstep(0.4, 0.65, fbm(floor(p / 12.0) * 0.2, 2));
  stone(p, 12.0, (0.04 + cl * 0.4) * amt, 1.0, 2.8, col);
  stone(p + 31.0, 30.0, 0.3 * amt, 3.0, 6.5, col);
  if (depth > 30.0) stone(p + 77.0, 70.0, 0.3 * amt, 7.0, 14.0, col);
}

void roots(vec2 p, float depth, vec3 col) {
  if (depth > 70.0) return;
  for (int k = 0; k < 2; k++) {
    float w = k == 0 ? 46.0 : 13.0;
    float i = floor(p.x / w);
    float r = h11(i + 300.0 + float(k) * 50.0);
    if (r < 0.45) continue;
    float len = k == 0 ? 30.0 + 35.0 * h11(i + 9.0) : 10.0 + 16.0 * h11(i + 19.0);
    float t = (depth - 4.0) / len;
    if (t < 0.0 || t > 1.0) continue;
    float cx = (i + 0.5) * w + (vn(vec2(depth * 0.08, i * 3.0)) - 0.5) * w * 0.6 * t;
    float th = mix(k == 0 ? 1.8 : 0.8, 0.15, t);
    float d = abs(p.x - cx);
    float br = abs(p.x - (cx + (t - 0.35) * len * 0.6 * (r > 0.7 ? 1.0 : -1.0)));
    if (k == 0 && t > 0.35 && t < 0.7) d = min(d, br * 1.6);
    if (d < th) {
      alb = col * (0.8 + 0.4 * r);
      hgt = max(hgt, 11.0) + (1.0 - d / th) * 1.5;
    }
  }
}

void main() {
  vec2 p = worldAt();
  vec4 cl = colAt(p.x);
  float depth = p.y - cl.r;
  // Nothing above the original skyline is ever shown.
  if (depth < -24.0) {
    oAlbedo = vec4(uSoil[1], 0.0);
    oRelief = vec4(0.25, 0.0, 0.0, 1.0);
    return;
  }
  float bed = p.y - cl.g;
  alb = uSoil[0];
  hgt = 8.0;
  emit = 0.0;
  gloss = 0.0;
  float macro = fbm(p * 0.006 + uSeed, 3);
  float follow = mix(0.7, 0.2, smoothstep(0.0, 300.0, bed));
  float coord = mix(p.y - 260.0, bed, follow) + p.x * 0.05;
  float edgeN = (fbm(p * 0.018 + 5.0, 4) - 0.5) * 110.0;

  if (uGeo == 0 || uGeo == 8) {
    bool ochre = uGeo == 8;
    earth(p, coord, depth);
    vec3 ea = alb;
    float eh = hgt;
    float line = (ochre ? 48.0 : 62.0) + edgeN;
    float isRock = smoothstep(line - 1.0, line + 1.0, depth);
    // Outcrops push up into the loam.
    if (depth > line - 30.0) {
      if (ochre) rock(p, vec2(110.0, 50.0), 0.25, 0.9, 0.7, uRock * vec3(0.98, 0.95, 0.95), mix(uStone, uSoil[1], 0.3));
      else rock(p, vec2(120.0, 66.0), 0.35, 0.9, 0.7, uRock * vec3(0.92, 0.97, 1.08), mix(uStone, vec3(0.72, 0.6, 0.55), 0.25));
      if (ochre) {
        float iron = smoothstep(0.55, 0.7, vn(vec2(p.x * 0.01, (coord + macro * 80.0) / 9.0)));
        alb = mix(alb, vec3(0.62, 0.25, 0.12), iron * 0.35);
      } else {
        float q = abs(fbm(p * 0.02 + 40.0, 4) - 0.5);
        float vein = (1.0 - smoothstep(0.0, 0.008, q)) * smoothstep(0.5, 0.6, macro);
        alb = mix(alb, uFleck, vein * 0.6);
        alb = mix(alb, uSoil[0], smoothstep(0.55, 0.75, fbm(p * vec2(0.05, 0.015), 3)) * 0.35 * (1.0 - smoothstep(60.0, 200.0, depth)));
      }
      float lip = smoothstep(line, line + 10.0, depth);
      hgt = mix(eh, hgt + 3.0, 0.4 + 0.6 * lip);
      alb = mix(ea, alb, isRock);
      hgt = mix(eh, hgt, isRock);
    }
    stones(p, depth, 1.0 - isRock, mix(uStone, uSoil[2], 0.4) * 0.92);
    // Dark humus under the turf.
    float hum = 1.0 - smoothstep(10.0, 34.0, depth + edgeN * 0.25);
    alb = mix(alb, mix(uSoil[1], uDeep, 0.45) * (0.8 + 0.4 * vn(p * 0.5)), hum * 0.75);
    roots(p, depth, mix(uSoil[2], vec3(0.75, 0.62, 0.45), 0.3));
  } else if (uGeo == 1) {
    // Canyon sandstone: hard ledges over soft, recessed shale.
    float sc = mix(p.y - 250.0, bed, 0.25) + (macro - 0.5) * 50.0 + p.x * 0.04 + (fbm(p * 0.04, 3) - 0.5) * 6.0;
    vec2 bd = beds(sc, 30.0);
    float hard = h11(bd.x + 7.0);
    float th = 30.0;
    float isHard = step(0.45, hard);
    float prof = isHard > 0.5 ? 14.0 + 5.0 * hard - 3.0 * bd.y : 10.0 + 3.0 * sin(bd.y * 3.14159);
    float lipd = min(bd.y, 1.0 - bd.y) * th;
    hgt = prof - (1.0 - smoothstep(0.0, 4.0, lipd)) * 2.0;
    alb = bedCol(bd.x, 0.85);
    // Fine laminae and cross bedding.
    float lam = vn(vec2(p.x * 0.02 + bd.x * 9.0, sc * 0.55));
    if (hard > 0.3 && hard < 0.7) lam = vn(vec2(p.x * 0.03, (sc + p.x * 0.35 * (hard > 0.5 ? 1.0 : -1.0)) * 0.4));
    alb *= 0.92 + 0.16 * lam;
    hgt += (lam - 0.5) * 0.8;
    // Vertical joints and fluting.
    float jx = p.x + (fbm(p * 0.04, 3) - 0.5) * 14.0 + hard * 300.0;
    float len = 120.0 + 160.0 * h11(bd.x + 21.0);
    float j = jx / len;
    float ji = floor(j);
    float jd = min(fract(j), 1.0 - fract(j)) * len;
    float jOn = isHard * step(0.6, h21(vec2(floor(j + 0.5), bd.x)));
    hgt += (vn(vec2(j, bd.x * 7.0)) - 0.5) * 5.0 * isHard;
    hgt -= (1.0 - smoothstep(0.0, 5.0, jd)) * 3.0 * jOn;
    alb *= 1.0 - (1.0 - smoothstep(0.0, 2.0, jd)) * 0.08 * jOn;
    float flute = fbm(vec2(p.x * 0.05, p.y * 0.01), 3);
    hgt += (flute - 0.5) * (3.0 + 4.0 * isHard) + (fbm(p * 0.1, 3) - 0.5) * 1.5;
    // Desert varnish streaking down the face.
    float varnish = smoothstep(0.55, 0.75, fbm(vec2(p.x * 0.07, p.y * 0.008) + 30.0, 3));
    alb = mix(alb, uDeep * 1.6, varnish * 0.3);
    alb = mix(alb, uRock * (0.8 + 0.4 * hard), smoothstep(80.0, 320.0, bed) * 0.5);
    float sand = 1.0 - smoothstep(8.0, 26.0, depth + edgeN * 0.2);
    alb = mix(alb, uCrust[1] * (0.85 + 0.2 * vn(p * 0.4)), sand * 0.7);
    hgt = mix(hgt, 10.0 + vn(p * 0.3) * 1.5, sand);
  } else if (uGeo == 2 || uGeo == 6) {
    bool mossy = uGeo == 6;
    float tilt = mossy ? 0.14 : 0.34;
    vec2 q = p + (vec2(fbm(p * 0.007, 2), fbm(p * 0.007 + 7.0, 2)) - 0.5) * 50.0 + (fbm(p * 0.05, 2) - 0.5) * 4.0;
    q = vec2(q.x + q.y * tilt, q.y - q.x * tilt);
    float th = mossy ? 28.0 : 22.0;
    vec2 bd = beds(q.y, th);
    float r = h11(bd.x + 5.0);
    float len = (mossy ? 90.0 : 110.0) + 140.0 * r;
    float j = (q.x + r * 400.0 + q.y * 0.6) / len;
    float ji = floor(j);
    float jd = min(fract(j), 1.0 - fract(j)) * len;
    float ed = min(bd.y, 1.0 - bd.y) * th;
    float sid = h21(vec2(ji, bd.x));
    float jOn = step(0.65, h21(vec2(floor(j + 0.5), bd.x + 50.0)));
    // Each sheet is a shingle, thicker at its lower lip.
    hgt = 11.0 + vn(vec2(j, bd.x * 5.0)) * 5.0 + r * 4.0 + (bd.y - 0.5) * 6.0;
    hgt -= (1.0 - smoothstep(0.0, 3.0, ed)) * 3.5 + (1.0 - smoothstep(0.0, 3.5, jd)) * 3.5 * jOn;
    float cleave = vn(vec2(q.x * 0.03, q.y * 0.5));
    float g = fbm(q * vec2(0.03, 0.1), 4);
    hgt += (g - 0.5) * 3.0 + (cleave - 0.5) * 0.6;
    alb = mix(bedCol(bd.x, 0.8), uStone, sid * 0.35) * (0.85 + 0.3 * g) * (0.94 + 0.12 * cleave);
    alb *= mix(0.82, 1.0, smoothstep(0.0, 2.5, ed));
    gloss = mossy ? 0.1 : 0.35;
    if (!mossy) {
      // Crystal seams following the cleavage.
      vec2 vq = q + (fbm(p * 0.08, 3) - 0.5) * 10.0;
      float v = abs(fbm(vq * vec2(0.006, 0.014) + 50.0, 3) - 0.5) * 500.0;
      float on = smoothstep(0.45, 0.6, fbm(p * 0.01 + 80.0, 2)) * smoothstep(20.0, 60.0, depth);
      float core = (1.0 - smoothstep(0.4, 1.8 + vn(p * 0.1) * 1.5, v)) * on;
      alb = mix(alb, uFleck, core);
      emit = core;
      hgt -= core * 3.0;
      Cell gc = cells(p / 9.0, 0.9);
      float gem = step(0.975, gc.id) * (1.0 - smoothstep(0.15, 0.25, length(gc.rel))) * smoothstep(0.4, 0.55, macro);
      alb = mix(alb, mix(uFleck, vec3(0.8, 0.6, 1.0), gc.id2), gem);
      emit = max(emit, gem * 0.8);
    } else {
      float moss = fbm(p * vec2(0.03, 0.06), 4) + (1.0 - clamp(depth / 200.0, 0.0, 1.0)) * 0.2 - bd.y * 0.12 + (vn(p * 0.6) - 0.5) * 0.08;
      float m = smoothstep(0.6, 0.7, moss) * 0.9;
      vec3 mc = mix(uCrust[2], uFleck, vn(p * 0.25) * 0.6 + (1.0 - bd.y) * 0.2) * (0.8 + 0.3 * vn(p * 0.9));
      mc = mix(mc, alb, 0.15);
      alb = mix(alb, mc, m);
      hgt += m * (1.0 + vn(p * 0.5) * 1.5);
      gloss *= 1.0 - m;
    }
    vec3 ra = alb;
    float rh = hgt, re = emit, rg = gloss;
    float line = (mossy ? 34.0 : 26.0) + edgeN * 0.6;
    float isRock = smoothstep(line - 1.0, line + 1.0, depth);
    if (isRock < 1.0) {
      earth(p, coord, depth);
      alb = mossy ? mix(alb, vec3(0.42, 0.33, 0.28) * (0.7 + 0.6 * vn(p * 0.2)), 0.6) : alb * 0.9;
      gloss = 0.0;
      stones(p, depth, 0.8, uStone);
      if (mossy) roots(p, depth, vec3(0.62, 0.5, 0.4));
      alb = mix(alb, ra, isRock);
      hgt = mix(hgt, rh + 2.0, isRock);
      emit = re * isRock;
      gloss = rg * isRock;
    }
  } else if (uGeo == 3) {
    // Glacier ice: deep translucent blue under packed firn, split by bright fractures.
    float g = fbm(p * 0.02, 4);
    float deepIce = smoothstep(10.0, 220.0, depth + (g - 0.5) * 120.0);
    alb = mix(vec3(0.72, 0.9, 0.97), vec3(0.2, 0.55, 0.82), smoothstep(0.0, 0.6, deepIce));
    alb = mix(alb, vec3(0.1, 0.3, 0.58), smoothstep(0.5, 1.0, deepIce));
    float firn = vn(vec2(p.x * 0.01, (coord + g * 30.0) / 10.0));
    alb = mix(alb, vec3(0.9, 0.97, 1.0), smoothstep(0.6, 0.8, firn) * 0.4 * (1.0 - deepIce * 0.7));
    vec2 q = p + (vec2(g, fbm(p * 0.03 + 4.0, 3)) - 0.5) * 16.0;
    Cell c = cells(q / vec2(60.0, 100.0), 1.0);
    float e = c.edge * 46.0;
    float open = smoothstep(0.35, 0.6, fbm(p * 0.02 + 11.0, 2));
    hgt = 14.0 + c.id * 4.0 + dot(c.rel, (vec2(c.id, c.id2) - 0.5) * 14.0) + (g - 0.5) * 6.0;
    hgt -= (1.0 - smoothstep(0.0, 4.0, e)) * 6.0 * open;
    alb *= 0.88 + 0.24 * c.id2;
    float fr = (1.0 - smoothstep(0.0, 1.2, e)) * open;
    float haze = (1.0 - smoothstep(0.0, 12.0, e)) * open;
    alb = mix(alb, vec3(0.6, 0.92, 1.0), haze * 0.35);
    alb = mix(alb, vec3(0.95, 1.0, 1.0), fr * 0.8);
    emit = fr * 0.4 + haze * 0.2;
    // Trapped bubbles in vertical strings.
    Cell bb = cells(p / vec2(6.0, 9.0), 0.8);
    float bub = step(0.92, bb.id) * (1.0 - smoothstep(0.1, 0.2 + bb.id2 * 0.1, length(bb.rel)));
    alb = mix(alb, vec3(0.9, 0.98, 1.0), bub * 0.6);
    gloss = 0.8;
    // Frozen bedrock far below.
    float line = 230.0 + edgeN * 1.5;
    if (bed > line) {
      rock(p, vec2(70.0, 44.0), 0.3, 1.0, 0.6, uRock, uStone);
      alb = mix(alb, vec3(0.3, 0.6, 0.85), 0.3);
      emit = 0.0;
      gloss = 0.3;
      hgt += 4.0;
    }
  } else if (uGeo == 4) {
    // Columnar basalt, split by molten fissures where the ground is live.
    vec2 q = vec2(p.x + sin(p.y * 0.01 + uSeed) * 14.0 + (macro - 0.5) * 90.0, p.y);
    float cw = 24.0;
    float u = q.x / cw;
    u += (vn(vec2(u * 0.4, 3.0)) - 0.5) * 1.4;
    float ci = floor(u);
    float cf = fract(u);
    float r = h11(ci + 1.0);
    float seg = (q.y + r * 200.0 + (cf - 0.5) * 14.0 * (r - 0.5) + sin(cf * 3.14) * 3.0) / (60.0 + 80.0 * r);
    float si = floor(seg);
    float sd = min(fract(seg), 1.0 - fract(seg)) * 80.0;
    float sr = h21(vec2(ci, si));
    // Three faces per hexagonal column.
    float fa = 0.2 + 0.15 * r, fb = 0.6 + 0.2 * sr;
    float prism = cf < fa ? cf / fa : cf > fb ? (1.0 - cf) / (1.0 - fb) : 1.0;
    float g = fbm(p * 0.08, 4);
    hgt = 10.0 + prism * 7.0 + sr * 5.0 + (g - 0.5) * 2.0 - (1.0 - smoothstep(0.0, 2.5, sd)) * 4.0;
    alb = mix(uRock, uStone, 0.1 + 0.5 * sr) * (0.85 + 0.3 * g);
    alb *= mix(0.6, 1.0, smoothstep(0.0, 0.08, min(cf, 1.0 - cf)) * smoothstep(0.0, 2.0, sd));
    gloss = 0.4;
    // Rough clinker near the surface and in broken patches.
    float rough = max(1.0 - smoothstep(30.0, 60.0, depth + edgeN), smoothstep(0.56, 0.62, fbm(p * 0.01 + 33.0, 3)));
    if (rough > 0.0) {
      vec3 ca = alb;
      float chh = hgt;
      rock(p, vec2(48.0, 34.0), 0.2, 1.2, 0.8, uRock, uStone * 0.9);
      alb = mix(ca, alb, rough);
      hgt = mix(chh, hgt, rough);
    }
    vec2 wq = p + (vec2(fbm(p * 0.012, 4), fbm(p * 0.012 + 9.0, 4)) - 0.5) * 130.0;
    Cell c = cells(wq / vec2(170.0, 130.0), 1.0);
    float e = c.edge * 130.0 + (fbm(p * 0.07, 3) - 0.5) * 7.0;
    // Cooled flows carry no lava.
    float on = smoothstep(0.42, 0.58, fbm(p * 0.008 + 60.0, 2) + smoothstep(100.0, 300.0, depth) * 0.15) * smoothstep(14.0, 50.0, depth) * step(0.5, uEmit);
    float wdt = (1.2 + 4.0 * vn(p * 0.025)) * on;
    float core = (1.0 - smoothstep(wdt * 0.5, wdt + 1.0, e)) * smoothstep(0.0, 0.3, on);
    Cell b2 = cells(wq / 30.0 + 5.0, 1.0);
    float br = (1.0 - smoothstep(0.2, 1.2, b2.edge * 30.0)) * (1.0 - smoothstep(3.0, 22.0, e)) * on * step(0.4, b2.id);
    float heat = clamp(1.0 - e / max(wdt, 0.1), 0.0, 1.0);
    float crusty = smoothstep(0.58, 0.7, fbm(p * 0.12 + 3.0, 3));
    vec3 lava = mix(vec3(0.85, 0.14, 0.02), vec3(1.0, 0.55, 0.1), heat);
    lava = mix(lava, vec3(1.0, 0.9, 0.55), smoothstep(0.6, 1.0, heat) * (0.5 + 0.5 * g));
    float lavaA = max(core * (1.0 - crusty * 0.6), br * 0.85);
    float halo = exp(-max(e - wdt, 0.0) / 12.0) * on;
    alb = mix(alb, vec3(0.85, 0.2, 0.04), halo * 0.6);
    alb = mix(alb, lava, lavaA);
    emit = max(lavaA, halo * 0.45);
    hgt -= (1.0 - smoothstep(0.0, wdt + 6.0, e)) * 8.0 * on;
    gloss *= 1.0 - lavaA;
  } else if (uGeo == 5) {
    // Reef limestone: soft layered beds with coral hollows.
    vec2 q = p + (vec2(fbm(p * 0.015, 3), fbm(p * 0.015 + 3.0, 3)) - 0.5) * 50.0;
    Cell c = cells(q / vec2(120.0, 64.0), 1.0);
    float e = c.edge * 64.0;
    float g = fbm(p * 0.04, 5);
    float dome = sqrt(clamp(e / 22.0, 0.0, 1.0));
    float open = smoothstep(0.35, 0.6, fbm(p * 0.015 + 4.0, 2));
    float band = vn(vec2(p.x * 0.005, (coord + g * 30.0) / 24.0));
    float band2 = vn(vec2(p.x * 0.012, (coord + g * 20.0) / 8.0));
    hgt = 10.0 + dome * (2.0 + 4.0 * open) + c.id * 2.5 + (g - 0.5) * 8.0 + band * 6.0 + band2 * 2.0;
    alb = mix(uRock, uSoil[1], smoothstep(0.4, 0.7, band) * 0.85);
    alb = mix(alb, uSoil[2], smoothstep(0.5, 0.8, band2) * 0.5 + c.id2 * 0.2) * (0.9 + 0.2 * g);
    Cell pit = cells(q / 10.0, 1.0);
    float pr = 0.1 + 0.22 * pit.id2;
    float pd = length(pit.rel);
    float hole = (1.0 - smoothstep(pr * 0.3, pr, pd)) * step(0.75, pit.id) * smoothstep(0.45, 0.58, fbm(p * 0.03 + 8.0, 2));
    hgt -= hole * 2.0;
    alb *= 1.0 - hole * 0.12;
    // Coral growths fused into the reef.
    vec2 fc = vec2(130.0, 90.0);
    vec2 fid = floor(p / fc);
    vec4 fh = gr(fid + 33.0);
    vec2 fo = (fid + 0.5) * fc + (fh.yz - 0.5) * vec2(50.0, 24.0);
    if (fh.x < 0.5 && fo.y - colAt(fo.x).r > 60.0) {
      vec2 fq = p - fo;
      float fr = 13.0 + 9.0 * fh.w;
      float fd = length(fq * vec2(0.8, 1.15)) / fr + (g - 0.5) * 0.7;
      float inside = 1.0 - smoothstep(0.75, 1.0, fd);
      if (inside > 0.0) {
        float maze = abs(sin(fbm(fq * 0.1 + fh.xy * 20.0, 2) * 34.0));
        float ang = atan(fq.x, -fq.y + fr * 1.1);
        float fan = abs(sin(ang * 18.0 + g * 3.0));
        float pat = fh.w > 0.5 ? maze : fan;
        vec3 cc = fh.y > 0.5 ? uFleck : mix(vec3(1.0, 0.72, 0.45), vec3(0.8, 0.62, 0.95), step(0.75, fh.z));
        alb = mix(alb, mix(alb, cc, 0.45) * (0.9 + 0.18 * pat), inside * 0.85);
        hgt = mix(hgt, hgt + 2.5 * (1.0 - fd * 0.6) + pat * 1.0, inside);
      }
    }
    vec3 ra = alb;
    float rh = hgt;
    float line = 44.0 + edgeN * 0.7;
    float isRock = smoothstep(line - 2.0, line + 2.0, depth);
    float sb = vn(vec2(p.x * 0.008, (coord + g * 14.0) / 10.0));
    vec3 sa = mix(uCrust[1], uCrust[2], 0.2 + 0.45 * sb + 0.2 * smoothstep(0.0, 60.0, depth)) * (0.96 + 0.08 * vn(p * 0.6));
    alb = mix(sa, ra, isRock);
    hgt = mix(9.0 + sb * 2.5 + g * 2.0, rh + 2.0, isRock);
    if (isRock < 0.5) stone(p, 24.0, 0.14, 1.5, 3.2, mix(uStone, uFleck, 0.3));
  } else if (uGeo == 7) {
    // Buried masonry: weathered ashlar courses, carved friezes and collapsed patches.
    vec2 q = vec2(p.x, p.y + p.x * 0.03);
    float rowH = 28.0;
    float row = floor(q.y / rowH);
    float rr = h11(row + 3.0);
    bool frieze = h11(row + 91.0) > 0.86;
    float bw = frieze ? 112.0 : 40.0 + 36.0 * rr;
    float bx = (q.x + rr * 200.0) / bw;
    vec2 id = vec2(floor(bx), row);
    vec2 l = vec2(fract(bx) * bw, fract(q.y / rowH) * rowH);
    vec2 sz = vec2(bw, rowH);
    float br = h21(id);
    float g = fbm(p * 0.1 + br * 20.0, 4);
    float chip = fbm(p * 0.12, 3);
    float e = min(min(l.x, sz.x - l.x), min(l.y, sz.y - l.y)) - chip * 2.5 * (0.4 + br);
    float bev = smoothstep(0.0, 3.5, e);
    hgt = 8.0 + bev * (7.0 + br * 4.0) + (g - 0.5) * 2.5 + dot(l / sz - 0.5, (h22(id) - 0.5) * 6.0);
    alb = mix(uRock, uStone, 0.15 + 0.6 * br) * (0.82 + 0.3 * g);
    alb *= mix(0.55, 1.0, bev);
    if (frieze) {
      vec2 m = l - sz * 0.5;
      vec2 box = abs(m) - (sz * 0.5 - 5.0);
      float inside = 1.0 - smoothstep(-0.5, 0.5, max(box.x, box.y));
      // A running key carved into the course.
      vec2 k = vec2(mod(m.x, 14.0) - 7.0, m.y);
      float key = abs(max(abs(k.x), abs(k.y)) - 4.5);
      float carve = (1.0 - smoothstep(0.6, 1.4, key)) + (1.0 - smoothstep(0.5, 1.2, abs(k.x) + abs(k.y) - 1.0));
      hgt -= inside * (2.5 + clamp(carve, 0.0, 1.0) * 3.0);
      alb *= 1.0 - inside * 0.12 - clamp(carve, 0.0, 1.0) * inside * 0.25;
    } else if (br > 0.7) {
      float cr = abs(l.x - sz.x * (0.3 + 0.4 * h21(id + 4.0)) + (vn(vec2(l.y * 0.25, br * 50.0)) - 0.5) * 10.0);
      hgt -= (1.0 - smoothstep(0.0, 1.5, cr)) * 6.0;
    }
    // Damp streaks and moss in the joints.
    float streak = smoothstep(0.5, 0.75, fbm(vec2(p.x * 0.06, p.y * 0.01), 3));
    alb *= 1.0 - streak * 0.25;
    float moss = smoothstep(0.55, 0.62, fbm(p * 0.04, 4) + (1.0 - bev) * 0.12 + (1.0 - clamp(depth / 150.0, 0.0, 1.0)) * 0.15);
    alb = mix(alb, mix(uCrust[2], uCrust[1], vn(p * 0.5)), moss * 0.85);
    hgt += moss * 1.5;
    vec3 ra = alb;
    float rh = hgt;
    // Where blocks have fallen out, packed earth shows through.
    float gone = step(0.64, fbm((vec2((id.x + 0.5) * bw - rr * 200.0, (row + 0.5) * rowH)) * 0.012 + 9.0, 2) + (h21(id + 77.0) - 0.5) * 0.12);
    float line = 22.0 + edgeN * 0.5;
    float isRock = smoothstep(line - 1.0, line + 1.0, depth) * (1.0 - gone);
    if (isRock < 1.0) {
      earth(p, coord, depth);
      alb = mix(alb, vec3(0.3, 0.28, 0.3) * (0.7 + 0.6 * vn(p * 0.15)), 0.7);
      stones(p, depth, 1.0, uStone * 0.85);
      roots(p, depth, vec3(0.5, 0.45, 0.4));
      alb = mix(alb, ra, isRock);
      hgt = mix(hgt, rh, isRock);
    }
  } else {
    // Alien flesh-stone: flowing folds, swollen pods and living light.
    vec2 w = vec2(fbm(p * 0.008, 3), fbm(p * 0.008 + 5.2, 3));
    vec2 q = p + (w - 0.5) * 90.0;
    float flow = fbm(q * 0.01, 3);
    float fold = sin(flow * 26.0) * 0.5 + 0.5;
    float fold2 = sin(flow * 120.0) * 0.5 + 0.5;
    hgt = 10.0 + fold * 4.0 + fold2 * 0.6 + (flow - 0.5) * 14.0;
    vec3 violet = vec3(0.72, 0.4, 1.0);
    alb = mix(uSoil[1] * 0.85, uSoil[2] * 1.1, fold * 0.8) * (0.85 + 0.3 * flow) * (0.95 + 0.1 * fold2);
    alb = mix(alb, uSoil[3] * 1.25, smoothstep(0.5, 0.65, w.x));
    gloss = 0.35;
    // Faceted crystal seams grow along the folds.
    float on = smoothstep(14.0, 40.0, depth);
    float zone = smoothstep(0.56, 0.66, fbm(q * 0.012 + 30.0, 3)) * smoothstep(0.3, 0.8, fold);
    float pod = 0.0;
    if (zone > 0.05) {
      Cell c = cells(q / vec2(16.0, 22.0), 1.0);
      float grow = smoothstep(c.id * 0.7, c.id * 0.7 + 0.3, zone);
      float facet = clamp(c.edge * 16.0 / 6.0, 0.0, 1.0);
      vec3 hue = mix(uFleck, violet, step(0.5, w.y) * 0.8 + c.id2 * 0.2);
      pod = grow;
      hgt += grow * (facet * 6.0 + c.id * 3.0);
      alb = mix(alb, hue * (0.3 + 0.35 * c.id2) * (0.7 + 0.3 * facet), grow * 0.8);
      emit = grow * facet * facet * c.id2 * 0.55 * on;
      gloss = mix(gloss, 0.9, grow);
    }
    float v = abs(fbm(q * 0.008 + 70.0, 3) - 0.5) * 700.0;
    float von = smoothstep(0.42, 0.55, macro + 0.05) * on * (1.0 - pod);
    float core = (1.0 - smoothstep(0.6, 2.4, v)) * von;
    float v2 = abs(fbm(q * 0.025 + 20.0, 2) - 0.5) * 260.0;
    core = max(core, (1.0 - smoothstep(0.2, 1.0, v2)) * (1.0 - smoothstep(5.0, 40.0, v)) * von * 0.8);
    vec3 vc = mix(uFleck, violet, smoothstep(0.5, 0.6, w.y));
    float halo = exp(-v / 10.0) * von;
    alb = mix(alb, vc * 0.6, halo * 0.4);
    alb = mix(alb, vc, core);
    emit = max(emit, max(core, halo * 0.3));
    hgt -= core * 3.0;
  }

  // Broad swells give the whole face a sense of mass.
  hgt += (fbm(p * 0.008 + 100.0, 3) - 0.5) * 14.0;
  alb *= 0.9 + 0.2 * macro;

  float hn = clamp(hgt / HMAX, 0.0, 0.999) * 255.0;
  oAlbedo = vec4(clamp(alb, 0.0, 1.0), clamp(emit, 0.0, 1.0));
  oRelief = vec4(floor(hn) / 255.0, fract(hn), gloss, 1.0);
}
`

/** Second pass: lights the sculpted relief with cast shadows, occlusion and bounce from glowing seams. */
export const LIGHT_FRAG = `${HEAD}
uniform sampler2D uAlbedo;
uniform sampler2D uRelief;
uniform ivec2 uSize;
uniform float uExposure;
uniform float uFalloff;
out vec4 outColor;

float H(ivec2 c) {
  vec2 v = texelFetch(uRelief, clamp(c, ivec2(0), uSize - 1), 0).rg;
  return (v.x + v.y / 255.0) * 40.0;
}

void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  vec2 p = worldAt();
  float k = uBake.z;
  vec4 A = texelFetch(uAlbedo, c, 0);
  float gloss = texelFetch(uRelief, c, 0).b;
  vec4 cl = colAt(p.x);
  float depth = p.y - cl.r;
  float bed = p.y - cl.g;
  if (depth < -16.0) {
    outColor = vec4(A.rgb, 0.0);
    return;
  }
  float h = H(c);
  int s = max(1, int(k * 0.6));
  float hx = H(c + ivec2(s, 0)) - H(c - ivec2(s, 0));
  float hy = H(c + ivec2(0, s)) - H(c - ivec2(0, s));
  vec3 n = normalize(vec3(-hx, -hy, 2.0 * float(s) / k * 1.5));
  vec3 L = normalize(vec3(uLight * 0.62, -0.72, 0.62));

  // Soft cast shadow toward the light.
  vec2 dir = normalize(L.xy);
  float rise = L.z / length(L.xy);
  float sh = 1.0;
  float t = 1.0;
  for (int i = 0; i < 12; i++) {
    float d = H(c + ivec2(round(dir * t * k))) - (h + 0.3 + t * rise * 1.1);
    sh = min(sh, clamp(1.0 - d / (0.6 + t * 0.35), 0.0, 1.0));
    t *= 1.28;
  }
  // Occlusion from the surrounding relief.
  float occ = 0.0;
  const float rot = 0.4;
  for (int i = 0; i < 8; i++) {
    float a = rot + float(i) * 2.39996;
    float r = 2.0 + float(i) * 1.8;
    float d = H(c + ivec2(vec2(cos(a), sin(a)) * r * k)) - h;
    occ += clamp(d / r, -0.5, 1.5);
  }
  occ /= 8.0;
  float ao = clamp(1.0 - occ * 0.9, 0.6, 1.15);

  float lam = max(dot(n, L), 0.0);
  float flat0 = L.z;
  vec3 sunC = mix(vec3(1.0), uSun / max(max(uSun.r, uSun.g), max(uSun.b, 0.01)), 0.55);
  vec3 amb = mix(vec3(1.0), uShade, 0.6);
  float skyv = 0.75 + 0.35 * -n.y;

  // Light falls off with depth below the skyline.
  float fall = mix(1.0, uFalloff, smoothstep(0.0, 300.0, mix(depth, bed, 0.6) + (fbm(p * 0.01, 2) - 0.5) * 60.0));
  float slope = (colAt(p.x + 14.0).g - colAt(p.x - 14.0).g) / 28.0;
  float face = clamp(slope * uLight * 1.5, -0.6, 0.6) * (1.0 - smoothstep(0.0, 160.0, bed));

  vec3 direct = sunC * min(lam / flat0, 1.6) * mix(0.35, 1.0, sh) * 0.62 * (1.0 + face * 0.6);
  vec3 fill = amb * 0.62 * ao * skyv;
  vec3 col = A.rgb * (direct + fill) * fall * uExposure;
  // Bounce from below keeps the undersides from going dead.
  col += A.rgb * amb * max(n.y, 0.0) * 0.08;

  vec3 hv = normalize(L + vec3(0.0, 0.0, 1.0));
  col += sunC * pow(max(dot(n, hv), 0.0), 24.0) * gloss * 0.35 * sh * fall;

  // Sink toward the deep tone.
  col = mix(col, uDeep, smoothstep(120.0, 520.0, bed) * 0.55);

  float em = A.a;
  if (uEmit > 0.2) {
    vec3 glow = vec3(0.0);
    for (int i = 0; i < 24; i++) {
      float a = float(i) * 2.39996;
      float r = 1.0 + float(i) * 0.4;
      vec2 o = vec2(cos(a), sin(a)) * r;
      vec4 g = texelFetch(uAlbedo, clamp(c + ivec2(o * k), ivec2(0), uSize - 1), 0);
      float facing = 0.6 + 0.7 * max(dot(n.xy, o / r), 0.0);
      glow += g.rgb * g.a * facing * (1.0 - r / 12.0);
    }
    glow *= uEmit * 0.16;
    col += glow * (0.3 + A.rgb * 2.0);
  }
  col = mix(col, A.rgb * 1.08, em * min(1.0, uEmit * 1.2));
  // Gentle shoulder so highlights roll off.
  col = col / (1.0 + max(col - 0.8, 0.0) * 0.8);
  outColor = vec4(clamp(col, 0.0, 1.0), em * uEmit);
}
`
