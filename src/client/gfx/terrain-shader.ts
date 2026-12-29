export const TERRAIN_VERT = `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`

/**
 * Shades the battlefield cross-section at device resolution.
 * uField: r fine signed distance, g coarse signed distance, b scorch, a loose material cover.
 * uMat: material id per world cell.
 * uCols: r smoothed original surface, g strata bedding, b crust integrity, a crater back wall top.
 */
export const TERRAIN_FRAG = `#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;
precision highp sampler2D;

uniform sampler2D uField;
uniform usampler2D uMat;
uniform sampler2D uCols;
uniform sampler2D uNoise;
uniform vec2 uRes;
uniform vec3 uView;      // x, y offset in device px and device px per world unit
uniform vec2 uColRange;  // first column x and column count
uniform float uLight;
uniform float uSeed;
uniform int uStyle;      // 0 grass, 1 sand, 2 snow, 3 moss
uniform int uCrystal;
uniform int uScenic;
uniform vec3 uCrust[3];  // light, mid, dark
uniform vec3 uSoil[5];
uniform vec3 uRock;
uniform vec3 uDeep;
uniform vec3 uStone;
uniform vec3 uFleck;
uniform vec3 uDirt;
uniform vec3 uSun;
uniform vec3 uSky;
out vec4 outColor;

const vec2 WORLD = vec2(960.0, 540.0);
float px; // one device pixel in world units

float h11(float n) {
  n = fract(n * 0.1031 + uSeed * 0.013);
  n *= n + 33.33;
  n *= n + n;
  return fract(n);
}
float h21(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031 + uSeed * 0.0137);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
vec2 h22(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973) + uSeed * 0.0071);
  q += dot(q, q.yzx + 33.33);
  return fract((q.xx + q.yz) * q.zy);
}

vec4 nz(vec2 p) { return textureLod(uNoise, p / 256.0, 0.0); }

float vn(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + 1.0), f.x), f.y);
}

float aa(float d) { return clamp(0.5 - d / px, 0.0, 1.0); }
float edge(float d, float w) { return clamp(0.5 - d / max(px, w), 0.0, 1.0); }

vec4 colAt(float x) {
  float n = uColRange.y;
  float fx = x - uColRange.x - 0.5;
  if (uScenic == 1) {
    // Only the menu backdrop extends past the playfield.
    float m = 2.0 * (n - 1.0);
    fx = mod(fx, m);
    if (fx > n - 1.0) fx = m - fx;
  } else fx = clamp(x - uColRange.x - 0.5, -uColRange.x, WORLD.x - 1.0 - uColRange.x);
  float i = floor(fx);
  float t = fx - i;
  int a = int(i);
  int b = min(a + 1, int(n) - 1);
  return mix(texelFetch(uCols, ivec2(a, 0), 0), texelFetch(uCols, ivec2(b, 0), 0), t);
}

vec4 fieldAt(vec2 p) { return textureLod(uField, p / WORLD, 0.0); }
float fineD(vec4 f) { return (f.r - 0.5) * 16.0; }
float coarseD(vec4 f) { return (f.g - 0.5) * 32.0; }

uint matAt(vec2 p) {
  ivec2 c = ivec2(clamp(floor(p), vec2(0.0), WORLD - 1.0));
  return texelFetch(uMat, c, 0).r;
}

vec3 lighten(vec3 c, float a) { return mix(c, uSun, a); }
vec3 darken(vec3 c, float a) { return mix(c, uDeep * 0.55, a); }

vec3 soilAt(float i) { return uSoil[int(mod(i, 5.0))]; }

// Embedded stone on a jittered grid, kept inside its cell.
// Returns coverage, shading (-1..1), drop shadow and a per-stone random.
vec4 pebble(vec2 p, float cell, float density, float rmin, float rmax) {
  vec2 id = floor(p / cell);
  if (h21(id) > density) return vec4(0.0);
  vec2 r2 = h22(id + 17.0);
  float r = min(mix(rmin, rmax, r2.x * r2.x), cell * 0.25);
  float rx = r * (1.15 + 0.35 * h21(id + 8.0));
  float ry = r * (0.7 + 0.2 * r2.y);
  vec2 slack = vec2(cell * 0.5 - rx - 1.5, cell * 0.5 - ry - 2.0);
  vec2 c = (id + 0.5) * cell + (h22(id + 3.0) * 2.0 - 1.0) * max(slack, 0.0);
  vec2 q = p - c;
  if (abs(q.x) > rx + 2.0 || abs(q.y) > ry + 2.5) return vec4(0.0);
  vec2 e = q / vec2(rx, ry);
  float a = atan(e.y, e.x);
  float wob = 0.95 + 0.1 * sin(a * 2.0 + r2.y * 6.28) + 0.07 * sin(a * 3.0 + r2.x * 6.28) + 0.04 * sin(a * 5.0 + r2.y * 3.0);
  float d = (length(e) - wob) * ry;
  float cover = aa(d);
  vec2 sq = (q - vec2(-uLight * 0.4, r * 0.3 + 0.4)) / vec2(rx, ry);
  float shadow = edge((length(sq) - wob) * ry, 0.8);
  float shade = dot(e, vec2(uLight * 0.55, -0.85));
  return vec4(cover, clamp(shade, -1.0, 1.0), shadow, r2.y);
}

vec3 stoneOver(vec3 col, vec4 pb, float amt, float contrast) {
  col = mix(col, uDeep, pb.z * 0.4 * amt);
  vec3 st = mix(col, uStone, 0.45 + pb.w * 0.3);
  st *= 1.0 + pb.y * contrast;
  st = lighten(st, smoothstep(0.45, 0.6, pb.y) * 0.18);
  return mix(col, st, pb.x * amt);
}

vec4 plates(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  float d1 = 8.0, d2 = 8.0;
  vec2 best = vec2(0.0);
  float hsh = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 o = vec2(x, y);
    vec2 r = o + 0.15 + 0.7 * h22(i + o) - f;
    float d = dot(r, r);
    if (d < d1) { d2 = d1; d1 = d; best = r; hsh = h21(i + o + 5.0); }
    else if (d < d2) d2 = d;
  }
  return vec4(sqrt(d2) - sqrt(d1), hsh, -best);
}

vec3 bedColor(float i) {
  float h = h11(i * 1.37);
  return mix(soilAt(floor(h * 5.0)), soilAt(floor(h * 5.0) + 2.0), 0.2 + 0.3 * h11(i + 13.0)) * (0.9 + 0.2 * h11(i + 40.0));
}

float drift(vec2 p) { return nz(p * 0.15).b; }

vec3 geology(vec2 p, vec4 cl, float slope) {
  float depth = p.y - cl.r;
  float bed = p.y - cl.g;
  vec4 n0 = nz(p * 0.2);
  vec4 n1 = nz(p * 0.8 + 31.0);

  // Sediment beds drape beneath the hill and flatten as they deepen.
  float follow = mix(0.7, 0.2, smoothstep(0.0, 400.0, bed));
  float coord = mix(p.y - 240.0, bed, follow);
  float warp = sin(p.x * 0.008 + uSeed) * 10.0 + sin(p.x * 0.021 + uSeed * 1.7) * 4.0 + (n0.r - 0.5) * 30.0;
  coord += warp + p.x * 0.03;
  float c2 = coord + (nz(p * vec2(0.5, 0.25) + 11.0).g - 0.5) * (uStyle == 1 ? 1.5 : 3.0);

  // Packages of three beds with uneven thickness.
  float pack = uStyle == 1 ? 78.0 : 96.0;
  float u = c2 / pack;
  u += 0.18 * sin(u * 2.3 + uSeed * 0.7);
  float pi = floor(u);
  float pf = u - pi;
  float b1 = 0.15 + 0.3 * h11(pi + 100.0);
  float b2 = b1 + 0.12 + (0.88 - b1 - 0.12) * h11(pi + 200.0);
  float k0 = pf < b1 ? 0.0 : pf < b2 ? 1.0 : 2.0;
  float lo = k0 == 0.0 ? 0.0 : k0 == 1.0 ? b1 : b2;
  float hiEnd = k0 == 0.0 ? b1 : k0 == 1.0 ? b2 : 1.0;
  float li = pi * 3.0 + k0;
  float lf = (pf - lo) / (hiEnd - lo);
  float thick = (hiEnd - lo) * pack;
  float lw = px / thick;
  float hi = h11(li + 2.0);

  vec3 base = bedColor(li);
  float toRock = smoothstep(60.0, 300.0, bed + (n0.a - 0.5) * 90.0);
  base = mix(base, uRock * (0.88 + 0.24 * hi), toRock * 0.7);

  // Antialias the step where one bed meets the next.
  float edgeAA = clamp(lf / max(lw * 1.5, 1e-4), 0.0, 1.0);
  vec3 prev = bedColor(li - 1.0);
  prev = mix(prev, uRock * (0.88 + 0.24 * h11(li + 1.0)), toRock * 0.7);
  float fromTop = lf * thick;
  float fromBot = (1.0 - lf) * thick;
  float contrast = mix(0.6, 1.1, h11(li + 55.0));
  vec3 col = base * mix(1.06, 0.9, smoothstep(0.0, 1.0, lf) * contrast);
  float lip = 1.0 - smoothstep(0.5, 4.5, fromTop);
  col = lighten(col, lip * 0.2 * contrast);
  // Soft shadowed foot of each bed.
  col = mix(col, darken(col, 0.45), (1.0 - smoothstep(0.0, 5.0, fromBot)) * 0.4 * contrast);
  col = mix(darken(prev * 0.9, 0.18), col, edgeAA);

  // A thinner companion band in some beds.
  float sub = hi > 0.5 ? smoothstep(0.58, 0.58 + max(lw * 2.0, 0.02), lf) * (1.0 - smoothstep(0.78, 0.78 + max(lw * 2.0, 0.04), lf)) : 0.0;
  col = mix(col, mix(col, uStone, 0.22), sub * 0.55);

  // Fine lamination, faded when too fine to resolve.
  float lamW = px / 5.0;
  float lamv = 0.5 + 0.5 * sin(c2 * 1.2566 + hi * 6.0 + drift(p) * 2.0);
  float lamAmt = (0.4 + 0.6 * hi) * clamp(1.2 - lamW * 3.0, 0.0, 1.0);
  col *= 1.0 + (lamv - 0.5) * (uStyle == 1 ? 0.08 : 0.04) * lamAmt;

  // Broad painterly mottling stretched along the beds.
  vec4 st = nz(vec2(p.x * 0.3, c2 * 1.1) + 70.0);
  col *= 0.93 + 0.1 * n0.b + 0.08 * (st.r - 0.5);
  // Gentle tonal drift across long beds.
  col = mix(col, col * vec3(1.06, 0.98, 0.94), smoothstep(0.3, 0.7, n0.g));

  // Fractured rock within deeper beds.
  float ledge = smoothstep(120.0, 260.0, bed + (n0.a - 0.5) * 80.0);
  if (ledge > 0.01) {
    float len = mix(50.0, 120.0, h11(li + 21.0));
    float skew = (h11(li + 33.0) - 0.5) * 24.0;
    float bx = (p.x + hi * 131.0 + lf * skew + sin(lf * 5.0 + hi * 4.0) * 1.5) / len;
    float bi = floor(bx);
    float bf = bx - bi;
    float bh = h21(vec2(bi, li));
    vec3 blk = col * (0.93 + 0.14 * bh);
    float side = (uLight < 0.0 ? bf : 1.0 - bf);
    blk *= 1.04 - side * 0.08;
    float jx = min(bf, 1.0 - bf) * len;
    float joint = 1.0 - smoothstep(0.2, 0.2 + max(px * 1.5, 0.9), jx);
    float open = smoothstep(0.0, 0.25, lf) * (1.0 - smoothstep(0.6 + 0.3 * bh, 1.0, lf));
    blk = mix(blk, darken(blk, 0.5), joint * 0.55 * open * step(0.35, bh));
    col = mix(col, blk, ledge * 0.55);
  }

  // Stones gather in clusters and gravel seams.
  float fade = 1.0 - smoothstep(240.0, 480.0, bed);
  if (fade > 0.02 && depth > 8.0) {
    // Density is chosen per stone cell so stones are never clipped.
    vec2 pc = (floor(p / 14.0) + 0.5) * 14.0;
    float cluster = smoothstep(0.42, 0.75, nz(pc * 0.2).g);
    float dens = (0.05 + cluster * 0.45) * smoothstep(10.0, 22.0, pc.y - colAt(pc.x).r);
    vec4 pb = pebble(p, 14.0, dens, 0.8, 2.8);
    if (pb.x + pb.z > 0.0) col = stoneOver(col, pb, fade * 0.92, 0.18);
    {
      vec2 off = vec2(101.0, 37.0);
      vec2 bc = (floor((p + off) / 48.0) + 0.5) * 48.0 - off;
      float dens2 = bc.y - colAt(bc.x).r > 36.0 ? 0.18 : 0.0;
      vec4 bd = pebble(p + off, 48.0, dens2, 3.5, 8.0);
      if (bd.x + bd.z > 0.0) col = stoneOver(col, bd, fade * 0.95, 0.2);
    }
  }

  // Topsoil just under the crust.
  float tsEdge = 16.0 + n1.b * 12.0;
  float topsoil = 1.0 - smoothstep(tsEdge - 1.0, tsEdge + 6.0, depth);
  vec3 humus = mix(uSoil[1], uDeep, 0.22) * (0.94 + 0.12 * st.g);
  float tsAmt = uStyle == 1 ? 0.2 : uStyle == 2 ? 0.25 : 0.6;
  col = mix(col, humus, topsoil * tsAmt);

  // Fine roots beneath grassy turf.
  if ((uStyle == 0 || uStyle == 3) && depth > 5.0 && depth < 34.0) {
    float cw = 17.0;
    float ci = floor(p.x / cw);
    float rh = h11(ci + 300.0);
    if (rh > 0.6) {
      float len = 8.0 + 16.0 * h11(ci + 301.0);
      float t = (depth - 7.0) / len;
      if (t > 0.0 && t < 1.0) {
        float cx = (ci + 0.5) * cw + sin(t * 5.0 + rh * 9.0) * 2.0 * t;
        float rd = abs(p.x - cx) - mix(0.7, 0.1, t);
        col = mix(col, mix(uDeep, uSoil[1], 0.3), aa(rd) * 0.35);
      }
    }
  }

  // Crystals or mineral flecks.
  if (uCrystal == 1 && bed > 60.0) {
    vec2 cell = vec2(96.0, 72.0);
    vec2 id = floor(p / cell);
    if (h21(id + 91.0) > 0.8) {
      vec2 c = (id + 0.5 + (h22(id + 4.0) - 0.5) * 0.4) * cell;
      vec2 q = p - c;
      col = mix(col, uFleck, exp(-dot(q, q) / 110.0) * 0.2);
      for (int k = -1; k <= 1; k++) {
        float fk = float(k);
        vec2 dir = normalize(vec2(fk * 0.6 + 0.1, -1.0));
        vec2 o = q - vec2(fk * 1.5, 3.0);
        float along = dot(o, dir);
        float across = dot(o, vec2(-dir.y, dir.x));
        float L = k == 0 ? 11.0 : 7.5;
        float halfw = 1.8 * min(1.0, (L - along) / 3.0);
        float cd = max(abs(across) - max(halfw, 0.0), max(-along, along - L));
        vec3 cc = uFleck * (across * uLight > 0.0 ? 1.0 : 0.75);
        col = mix(col, cc, aa(cd) * 0.92);
      }
    }
  } else if (uCrystal == 0 && depth > 24.0) {
    vec4 fl = pebble(p + 57.0, 10.0, 0.05, 0.5, 0.9);
    col = mix(col, mix(uFleck, col, 0.25), fl.x * 0.7 * fade);
  }

  // Sunlit hillside.
  float face = clamp(slope * uLight * 1.5, -0.6, 0.6) * (1.0 - smoothstep(0.0, 180.0, bed));
  col = face > 0.0 ? lighten(col, face * 0.3) : darken(col, -face * 0.32);
  col = lighten(col, (1.0 - smoothstep(0.0, 80.0, depth)) * 0.07);

  // Sink into cool shadow with depth.
  col = mix(col, mix(col, uSky * 0.5, 0.3), smoothstep(120.0, 380.0, bed) * 0.3);
  col = mix(col, uDeep, smoothstep(60.0, 500.0, bed) * 0.72);
  return col;
}

vec3 crustCol(vec2 p, float d, float ch) {
  float t = clamp(d / ch, 0.0, 1.0);
  float patchy = nz(vec2(p.x * 1.2, 40.0)).a;
  vec3 c;
  if (uStyle == 0 || uStyle == 3) {
    // Overlapping turf clumps: a lit top layer over a shaded underlayer.
    float cw = uStyle == 0 ? 5.0 : 4.0;
    float q = p.x / cw;
    float qi = floor(q);
    float qf = fract(q) * 2.0 - 1.0;
    float topL = 0.32 + (1.0 - qf * qf) * (0.12 + 0.16 * h11(qi + 70.0));
    float aw = max(px / ch, 0.03);
    c = mix(uCrust[1], uCrust[2], smoothstep(0.35, 1.0, t));
    vec3 upper = mix(uCrust[0], uCrust[1], smoothstep(0.0, topL, t) * 0.55);
    c = mix(c, upper, 1.0 - smoothstep(topL - aw, topL + aw, t));
    c *= 0.94 + 0.12 * patchy;
  } else if (uStyle == 2) {
    c = mix(uCrust[0], uCrust[1], smoothstep(0.1, 0.4, t));
    c = mix(c, uCrust[2], smoothstep(0.5, 1.05, t + (patchy - 0.5) * 0.2));
    vec2 g = p / 2.0;
    float sp = h21(floor(g)) > 0.97 ? 1.0 : 0.0;
    c = mix(c, vec3(1.0), sp * aa(length(fract(g) - 0.5) - 0.25) * (1.0 - t));
  } else {
    float rip = 0.5 + 0.5 * sin(p.x * 0.5 + d * 1.3 + vn(p * 0.08) * 5.0);
    c = mix(uCrust[0], uCrust[1], smoothstep(0.05, 0.45, t));
    c = mix(c, uCrust[2], smoothstep(0.6, 1.05, t) * 0.75);
    c *= 0.95 + 0.08 * rip + 0.06 * (patchy - 0.5);
  }
  return c;
}

vec3 material(uint m, vec2 p) {
  vec4 n = nz(p * 1.3);
  float k = n.r;
  if (m == 2u) { // loose dirt
    vec4 pb = pebble(p, 9.0, 0.6, 0.8, 1.8);
    vec3 c = uDirt * (0.86 + 0.28 * k);
    c = mix(c, c * 0.78, pb.z * 0.5);
    return mix(c, c * (1.05 + pb.y * 0.2), pb.x);
  }
  if (m == 4u) { // rubber
    float s = fract((p.x + p.y) / 12.0);
    float w = px / 12.0;
    float st = smoothstep(0.5 - w, 0.5 + w, s) * (1.0 - smoothstep(1.0 - w, 1.0, s));
    return mix(vec3(0.93, 0.38, 0.63), vec3(0.86, 0.32, 0.57), st) * (0.95 + 0.1 * k);
  }
  if (m == 5u) { // glue
    vec4 pb = pebble(p, 10.0, 0.4, 0.8, 1.8);
    vec3 c = vec3(0.77, 0.81, 0.38) * (0.92 + 0.16 * k);
    return mix(c, vec3(0.93, 0.96, 0.6), pb.x * 0.5);
  }
  if (m == 6u) { // ice
    vec4 pl = plates(p / vec2(10.0, 16.0));
    vec3 c = mix(vec3(0.55, 0.8, 0.96), vec3(0.8, 0.93, 1.0), pl.y);
    float cr = 1.0 - smoothstep(0.0, 0.06, pl.x);
    c = mix(c, vec3(0.95, 0.99, 1.0), cr * 0.7);
    float sh = smoothstep(0.9, 1.0, sin(p.x * 0.15 + p.y * 0.08) * 0.5 + 0.5);
    return mix(c, vec3(1.0), sh * 0.35);
  }
  if (m == 7u) { // tar
    float gl = smoothstep(0.62, 0.7, n.g);
    return vec3(0.12, 0.11, 0.13) + vec3(0.06, 0.05, 0.08) * k + gl * 0.08;
  }
  if (m == 8u) { // metal plating
    vec2 cell = vec2(18.0, 11.0);
    vec2 id = floor(p / cell);
    vec2 q = p - id * cell;
    vec3 c = vec3(0.5, 0.53, 0.58) * (0.92 + 0.16 * h21(id)) * (1.08 - q.y / cell.y * 0.16);
    float e = min(min(q.x, cell.x - q.x), min(q.y, cell.y - q.y));
    c *= mix(0.55, 1.0, smoothstep(0.3, 0.3 + max(px, 0.5), e));
    vec2 rq = abs(q - cell * 0.5) - (cell * 0.5 - 2.2);
    return mix(c, vec3(0.82, 0.85, 0.9), aa(length(rq) - 0.8));
  }
  if (m == 9u) { // leaves
    vec4 pl = plates(p / 4.0);
    vec3 c = mix(vec3(0.14, 0.38, 0.17), vec3(0.42, 0.72, 0.28), pl.y);
    return c * (0.85 + 0.25 * clamp(1.0 - length(pl.zw), 0.0, 1.0));
  }
  if (m == 10u) { // candy
    float s = fract((p.x + p.y) / 9.0);
    float w = px / 9.0;
    float st = smoothstep(0.0, w, s) * (1.0 - smoothstep(0.5 - w, 0.5, s));
    return mix(vec3(0.98, 0.43, 0.63), vec3(0.99, 0.93, 0.95), st) * (0.94 + 0.08 * k);
  }
  return uDirt;
}

void main() {
  vec2 dev = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  vec2 p = (dev - uView.xy) / uView.z;
  px = 1.0 / uView.z;
  if (uScenic == 0 && (p.x < -px || p.x > WORLD.x + px || p.y > WORLD.y + px)) {
    outColor = vec4(0.0);
    return;
  }

  vec4 cl = colAt(p.x);
  float slope = (colAt(p.x + 10.0).g - colAt(p.x - 10.0).g) / 20.0;
  float sTop = (colAt(p.x + 2.0).r - colAt(p.x - 2.0).r) / 4.0;
  float dOrig = (p.y - cl.r) * inversesqrt(1.0 + sTop * sTop);

  // Ground beyond the playfield is pristine in the backdrop only.
  float inside = uScenic == 1 ? smoothstep(0.0, 1.0, p.x) * smoothstep(WORLD.x, WORLD.x - 1.0, p.x) : 1.0;
  float below = uScenic == 1 ? smoothstep(WORLD.y - 3.0, WORLD.y - 0.5, p.y) : 0.0;
  vec4 f = vec4(clamp(dOrig / 16.0 + 0.5, 0.0, 1.0), clamp(dOrig / 32.0 + 0.5, 0.0, 1.0), 0.0, 0.0);
  vec2 fp = clamp(p, vec2(0.5), WORLD - 0.5);
  if (inside > 0.0) f = mix(f, fieldAt(fp), inside);
  f = mix(f, vec4(1.0, 1.0, 0.0, 0.0), below);
  float d = fineD(f);
  float dc = coarseD(f);
  float scorch = f.b;
  float loose = f.a;
  float cover = aa(-d);

  // Recessed earth behind excavations.
  vec3 back = vec3(0.0);
  float backA = 0.0;
  if (cover < 1.0 && inside > 0.0 && p.y > cl.r) {
    float wallD = p.y - cl.a;
    backA = clamp(wallD / px + 0.5, 0.0, 1.0) * inside;
    if (backA > 0.0) {
      back = geology(p + vec2(-uLight * 6.0, 3.0), cl, slope);
      float near = smoothstep(-14.0, 0.0, dc);
      float into = smoothstep(0.0, 36.0, wallD);
      back = mix(back, uDeep, 0.32 + 0.35 * into);
      back *= 0.78 - 0.3 * near;
      back = lighten(back, (1.0 - smoothstep(0.0, 1.8, wallD)) * 0.22);
      back = mix(back, vec3(0.07, 0.05, 0.05), scorch * near * 0.6);
    }
  }
  if (cover <= 0.0) {
    if (backA <= 0.0) discard;
    outColor = vec4(back * backA, backA);
    return;
  }

  float abyss = p.y - cl.g;
  vec3 col = abyss > 640.0 ? uDeep : geology(p, cl, slope);
  col = mix(col, uDeep, smoothstep(470.0, 640.0, abyss));

  // Surface crust.
  // Turf frays a little where it meets a cut.
  float fray = vn(vec2(p.x * 0.6, 17.0));
  float integ = cl.b >= 0.999 ? 1.0 : clamp((cl.b - 0.1 - fray * 0.25) * 1.5, 0.0, 1.0);
  float nC = vn(vec2(p.x * 0.07, 3.0));
  float baseH = uStyle == 2 ? 10.0 : uStyle == 1 ? 5.5 : uStyle == 3 ? 6.0 : 8.0;
  float ch = baseH * (0.75 + 0.55 * nC);
  float scW = uStyle == 2 ? 12.0 : uStyle == 0 ? 7.0 : uStyle == 3 ? 5.0 : 9.0;
  float sc = p.x / scW + vn(vec2(p.x * 0.05, 1.0)) * 2.0;
  float si = floor(sc);
  float sf = fract(sc) * 2.0 - 1.0;
  float lobe = sqrt(max(0.0, 1.0 - sf * sf));
  float lobeA = uStyle == 1 ? 0.6 : uStyle == 2 ? 2.6 : 2.2;
  ch += lobe * lobeA * (0.4 + h11(si + 11.0));
  ch *= integ;
  float cd = dOrig;
  float crustA = 0.0;
  float lm = smoothstep(0.3, 0.7, loose);
  if (cd > -3.0 && cd < ch + 10.0 && integ > 0.01) {
    float under = 1.0 - smoothstep(0.0, 7.0, cd - ch);
    col = mix(col, uDeep * 0.6, under * 0.4 * integ * (1.0 - lm));
    crustA = aa(cd - ch) * smoothstep(-2.5, -1.0, cd) * (1.0 - lm);
    if (crustA > 0.0) {
      vec3 cc = crustCol(p, max(cd, 0.0), max(ch, 0.5));
      float faceL = clamp(slope * uLight * 1.4, -0.6, 0.6);
      cc = faceL > 0.0 ? lighten(cc, faceL * 0.3) : darken(cc, -faceL * 0.28);
      cc = mix(cc, mix(uCrust[0], uSun, 0.4), (1.0 - smoothstep(0.5, 1.6, cd)) * 0.55);
      col = mix(col, cc, crustA);
    }
  }

  // Dug-up dirt and weapon materials.
  if (lm > 0.0) {
    uint m = matAt(fp);
    if (m != 2u && m < 4u) {
      for (int r = 0; r < 3 && m != 2u && m < 4u; r++) {
        float o = float(r + 1);
        for (int k = 0; k < 8; k++) {
          float a = float(k) * 0.785398;
          uint n = matAt(floor(fp) + 0.5 + floor(vec2(cos(a), sin(a)) * o + 0.5));
          if (n == 2u || n >= 4u) { m = n; break; }
        }
      }
    }
    vec3 mc = material(m, p);
    mc *= mix(0.82, 1.0, smoothstep(0.55, 1.0, loose));
    col = mix(col, mc, lm);
  }

  // Blast soot fades out from the cut edge.
  float soot = 0.0;
  if (scorch > 0.004) {
    float sn = nz(p * 1.6 + 90.0).r;
    float reach = mix(3.0, 10.0, sn);
    float fall = 1.0 - smoothstep(0.0, reach, dc);
    soot = clamp(scorch * 1.4, 0.0, 1.0) * (0.35 + 0.65 * fall);
    soot = clamp(soot + (sn - 0.5) * 0.3 * scorch, 0.0, 1.0);
    col = mix(col, col * vec3(0.72, 0.5, 0.4), smoothstep(0.02, 0.3, soot));
    vec3 charC = mix(vec3(0.09, 0.07, 0.07), col * 0.2, 0.35);
    col = mix(col, charC, smoothstep(0.2, 0.75, soot) * 0.92);
  }

  // Bevel on exposed edges.
  if (dc < 12.0 && inside > 0.0) {
    vec2 o = vec2(1.5, 0.0);
    float gx = coarseD(fieldAt(clamp(fp + o, vec2(0.5), WORLD - 0.5))) - coarseD(fieldAt(clamp(fp - o, vec2(0.5), WORLD - 0.5)));
    float gy = coarseD(fieldAt(clamp(fp + o.yx, vec2(0.5), WORLD - 0.5))) - coarseD(fieldAt(clamp(fp - o.yx, vec2(0.5), WORLD - 0.5)));
    vec2 n = -normalize(vec2(gx, gy) + vec2(0.0, 1e-4));
    float bevel = 1.0 - smoothstep(0.0, 8.0, dc);
    float lam = dot(n, normalize(vec2(uLight * 0.65, -1.0)));
    float k = (1.0 - crustA) * (1.0 - soot * 0.75) * inside;
    if (lam > 0.0) col = lighten(col, bevel * lam * 0.4 * k);
    else col = darken(col, bevel * -lam * 0.45 * k);
    // A fine inked contour keeps cuts crisp against the sky.
    float ink = (1.0 - smoothstep(0.0, max(px * 1.25, 0.8), d)) * (1.0 - crustA) * inside;
    col = mix(col, darken(col, 0.65), ink * 0.5);
  }

  float alpha = cover + backA * (1.0 - cover);
  vec3 outc = col * cover + back * backA * (1.0 - cover);
  float dither = (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
  outColor = vec4(clamp(outc + dither * alpha, 0.0, alpha), alpha);
}
`
