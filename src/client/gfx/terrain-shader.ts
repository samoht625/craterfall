export const TERRAIN_VERT = `#version 300 es
layout(location = 0) in vec2 aPos;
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
precision highp sampler2D;

uniform sampler2D uField;
uniform sampler2D uMat;
uniform sampler2D uCols;
uniform sampler2D uNoise;
uniform sampler2D uGrain;
uniform vec2 uRes;
uniform vec3 uView;      // x, y offset in device px and device px per world unit
uniform vec2 uColRange;  // first column x and column count
uniform float uLight;
uniform float uSeed;
uniform int uStyle;      // 0 grass, 1 sand, 2 snow, 3 moss, 4 rock
uniform int uGeo;        // index into GEOLOGY
uniform float uEmit;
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
vec4 gr(vec2 p) { return textureLod(uGrain, (floor(p) + 0.5) / 256.0, 0.0); }

float vn(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(gr(i).x, gr(i + vec2(1, 0)).x, f.x), mix(gr(i + vec2(0, 1)).x, gr(i + 1.0).x, f.x), f.y);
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
  return uint(texelFetch(uMat, c, 0).r * 255.0 + 0.5);
}

vec3 lighten(vec3 c, float a) { return mix(c, uSun, a); }
vec3 darken(vec3 c, float a) { return mix(c, uDeep * 0.55, a); }

vec3 soilAt(float i) { return uSoil[clamp(int(mod(i + 5000.0, 5.0)), 0, 4)]; }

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
  float a = dot(e, e) < 1e-6 ? 0.0 : atan(e.y, e.x);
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
    vec4 q4 = gr(i + o);
    vec2 r = o + 0.15 + 0.7 * q4.xy - f;
    float d = dot(r, r);
    if (d < d1) { d2 = d1; d1 = d; best = r; hsh = q4.z; }
    else if (d < d2) d2 = d;
  }
  return vec4(sqrt(d2) - sqrt(d1), hsh, -best);
}

vec3 bedColor(float i) {
  float h = h11(i * 1.37);
  return mix(soilAt(floor(h * 5.0)), soilAt(floor(h * 5.0) + 2.0), 0.15 + 0.35 * h11(i + 13.0)) * (0.84 + 0.32 * h11(i + 40.0));
}

// Lit and shadowed faces from a relief sample pair.
float relief(vec2 q) {
  float a = nz(q).r;
  float b = nz(q + vec2(uLight * 1.6, -1.8)).r;
  return clamp((a - b) * 14.0, -1.0, 1.0);
}

// Edge glow for veins and crystals.
vec3 glowVein(vec3 col, float d, float w, vec3 c, float amt) {
  float halo = exp(-d / (w * 4.0 + 1.5));
  col = mix(col, c, halo * 0.35 * amt * uEmit);
  col += c * halo * 0.18 * amt * uEmit;
  vec3 core = mix(c, vec3(1.0, 0.97, 0.85), 0.45 * uEmit * (1.0 - clamp(d / w, 0.0, 1.0)));
  return mix(col, core, aa(d - w) * amt);
}

// Crisp sediment bed coordinates: bed index and position inside the bed.
vec2 beds(float coord, float thick) {
  float u = coord / thick;
  u += 0.22 * sin(u * 2.3 + uSeed * 0.7);
  float i = floor(u);
  return vec2(i, u - i);
}

vec3 bedShade(vec2 bd, float thick, float contrast) {
  vec3 c = bedColor(bd.x);
  float lw = px / thick;
  float top = bd.y * thick;
  float bot = (1.0 - bd.y) * thick;
  c *= mix(1.1, 0.86, bd.y);
  c = lighten(c, (1.0 - smoothstep(0.3, 2.2, top)) * 0.32 * contrast);
  c = darken(c, (1.0 - smoothstep(0.0, 4.0, bot)) * 0.4 * contrast);
  return mix(darken(bedColor(bd.x - 1.0) * 0.86, 0.4 * contrast), c, clamp(bd.y / max(lw * 1.5, 1e-4), 0.0, 1.0));
}

// Masonry blocks with offset rows: edge distance, block hash and local uv.
vec4 blocks(vec2 q, vec2 size) {
  float row = floor(q.y / size.y);
  float off = h11(row + 3.0) * size.x;
  float bx = (q.x + off) / size.x;
  vec2 id = vec2(floor(bx), row);
  vec2 f = vec2(bx - id.x, q.y / size.y - row);
  vec2 e = min(f, 1.0 - f) * size;
  return vec4(min(e.x, e.y), gr(id + 17.0).w, f);
}

vec3 blockLight(vec3 c, vec4 bl, vec2 size, float amt) {
  vec2 lp = bl.zw * size;
  float side = uLight < 0.0 ? lp.x : size.x - lp.x;
  float back = size.x - side;
  c = lighten(c, (1.0 - smoothstep(0.4, 2.4, min(lp.y, side + 0.6))) * 0.3 * amt);
  c = darken(c, (1.0 - smoothstep(0.4, 3.4, min(size.y - lp.y, back + 0.8))) * 0.4 * amt);
  return c;
}

vec3 cellular(vec3 c, vec4 pl, vec2 cell, float crackW, float crack, float face) {
  float sh = clamp(dot(normalize(pl.zw + vec2(1e-4)), normalize(vec2(uLight, -1.0))), -1.0, 1.0);
  c *= 0.86 + 0.28 * pl.y;
  c = sh > 0.0 ? lighten(c, sh * face) : darken(c, -sh * face * 1.3);
  float d = pl.x * min(cell.x, cell.y);
  c = darken(c, (1.0 - smoothstep(0.0, crackW * 4.0, d)) * 0.25 * crack);
  return darken(c, aa(d - crackW) * 0.75 * crack);
}

vec3 geology(vec2 p, vec4 cl, float slope, out float emitOut) {
  emitOut = 0.0;
  float depth = p.y - cl.r;
  float bed = p.y - cl.g;
  vec4 n0 = nz(p * 0.2);
  vec4 n1 = nz(p * 0.8 + 31.0);
  float follow = mix(0.75, 0.25, smoothstep(0.0, 400.0, bed));
  float coord = mix(p.y - 240.0, bed, follow);
  float warp = sin(p.x * 0.008 + uSeed) * 10.0 + (n0.r - 0.5) * 30.0;
  float cw = coord + warp + p.x * 0.03;
  vec3 col;
  float toRock = smoothstep(24.0, 64.0, depth + (n0.a - 0.5) * 70.0 + (n1.g - 0.5) * 14.0);

  if (uGeo == 0) {
    // Granite: meadow loam over jointed, speckled granite.
    col = bedShade(beds(cw, 26.0), 26.0, 1.0);
    if (toRock > 0.0) {
      vec2 cell = vec2(64.0, 34.0);
      vec4 pl = plates((p + (n0.rg - 0.5) * 16.0 + (n1.rg - 0.5) * 10.0) / cell);
      vec3 g = mix(uRock, uStone, 0.25 + 0.3 * pl.y);
      g *= 1.0 + relief(p * 1.1) * 0.16;
      g = cellular(g, pl, cell, 0.8, 0.35 + 0.65 * smoothstep(0.35, 0.6, n0.b), 0.14);
      vec4 sp = gr(p * 1.4);
      g = mix(g, pl.y > 0.5 ? uFleck : uDeep, step(0.9, sp.x) * 0.45);
      g = mix(g, vec3(0.78, 0.55, 0.5), step(0.95, sp.y) * 0.35);
      col = mix(col, g, toRock);
      col = darken(col, (1.0 - smoothstep(0.0, 0.18, abs(toRock - 0.5))) * 0.25);
    }
  } else if (uGeo == 1) {
    // Sandstone: crisp, cross-bedded canyon strata.
    float sc = mix(p.y - 240.0, bed, 0.35) + warp * 0.4;
    vec2 bd = beds(sc, 22.0);
    col = bedShade(bd, 22.0, 1.25);
    float fine = fract(sc / 4.5);
    col *= 1.0 + (fine < 0.2 ? -0.08 : 0.02) * clamp(1.5 - px, 0.3, 1.0);
    float xb = h11(bd.x + 7.0);
    if (xb > 0.45) {
      float x = sin((p.x * 0.35 + bd.y * 14.0 * (xb > 0.7 ? 1.0 : -1.0)) * 1.3);
      col = lighten(col, smoothstep(0.7, 0.9, x) * 0.12 * sin(bd.y * 3.14159));
    }
    float len = mix(40.0, 110.0, xb);
    float bx = (p.x + xb * 90.0) / len;
    float jx = min(fract(bx), 1.0 - fract(bx)) * len;
    col = darken(col, aa(jx - 0.6) * 0.5 * step(0.5, h21(vec2(floor(bx), bd.x))) * smoothstep(40.0, 140.0, depth));
    col = mix(col, uRock * (0.85 + 0.3 * xb), smoothstep(80.0, 320.0, bed) * 0.6);
  } else if (uGeo == 2 || uGeo == 6) {
    // Slate: tilted cleavage sheets, veined with crystal or mossed.
    float tilt = uGeo == 2 ? 0.32 : 0.12;
    vec2 q = vec2(p.x + (n0.g - 0.5) * 18.0 + (n1.r - 0.5) * 4.0, p.y + p.x * tilt + warp * 0.5 + (n1.g - 0.5) * 4.0);
    float th = uGeo == 2 ? 9.0 : 14.0;
    vec2 size = uGeo == 2 ? vec2(70.0, 18.0) : vec2(84.0, 28.0);
    vec4 bl = blocks(q, size);
    float joint = smoothstep(0.3, 0.55, nz(floor(vec2(q.x / 40.0, q.y / size.y)) * 9.0 + q * 0.2).r);
    col = bedShade(beds(q.y, th), th, 1.0) * (0.93 + 0.14 * bl.y);
    col = blockLight(col, bl, size, 0.6 * joint);
    col = darken(col, aa(bl.x - 0.55) * 0.6 * joint);
    if (uGeo == 2) {
      float v = abs(nz(p * 0.35 + 50.0).g - 0.5) * 120.0;
      float on = smoothstep(0.48, 0.62, n0.a) * smoothstep(20.0, 60.0, depth);
      col = glowVein(col, v, 0.9, uFleck, on);
      emitOut = (1.0 - smoothstep(0.0, 4.0, v)) * on;
    } else {
      float moss = smoothstep(0.52, 0.6, nz(p * vec2(0.7, 1.4)).b + (1.0 - clamp(depth / 160.0, 0.0, 1.0)) * 0.18 - bl.w * 0.1);
      moss *= 1.0 - smoothstep(0.0, 5.0, bl.w * size.y - 1.0) * 0.5;
      vec3 mc = mix(uFleck, uCrust[2], 0.35) * (0.8 + 0.4 * n1.r);
      col = mix(col, mc, moss * 0.75);
    }
    col = mix(bedShade(beds(cw, 18.0), 18.0, 0.8), col, toRock);
  } else if (uGeo == 3) {
    // Ice: glassy translucent strata with bright fracture planes.
    vec2 cell = vec2(60.0, 34.0);
    vec4 pl = plates(p / cell);
    col = mix(bedShade(beds(cw, 18.0), 18.0, 1.0), mix(uRock, uFleck, pl.y * 0.6), 0.25);
    float fd = pl.x * 34.0;
    col = mix(col, uFleck, aa(fd - 0.5) * 0.55);
    float sheen = smoothstep(0.86, 0.97, sin((p.x + p.y * 0.7) * 0.06 + n0.g * 3.0) * 0.5 + 0.5);
    col = mix(col, vec3(1.0), sheen * 0.18);
    vec4 bb = pebble(p + 13.0, 12.0, 0.35, 0.6, 1.6);
    col = mix(col, uFleck, bb.x * 0.55);
    emitOut = aa(fd - 0.8) * 0.5;
    col = mix(col, uRock * (1.0 + 0.2 * n1.r), smoothstep(160.0, 320.0, bed + (n0.a - 0.5) * 120.0) * 0.7);
  } else if (uGeo == 4) {
    // Basalt: dark obsidian columns split by molten veins.
    vec2 q = vec2(p.x + sin(p.y * 0.025 + uSeed) * 5.0 + (n0.r - 0.5) * 10.0, p.y);
    vec4 pl = plates(q / vec2(15.0, 52.0));
    float side = clamp(pl.z * uLight * 2.0, -1.0, 1.0);
    col = mix(uRock, uStone, 0.1 + 0.4 * pl.y);
    col *= side > 0.3 ? 1.25 : side < -0.3 ? 0.78 : 1.0;
    col *= 1.0 + relief(p * 1.4) * 0.14;
    float vd = pl.x * 15.0;
    col = darken(col, aa(vd - 0.45) * 0.7);
    vec2 wq = p + (n0.rg - 0.5) * 50.0 + (n1.ba - 0.5) * 8.0 + (nz(p * 2.4).rg - 0.5) * 2.0;
    float mn = nz(wq * vec2(0.42, 0.55) + 40.0).r;
    float mainv = abs(fract((mn - 0.5) * 1.8 + 0.5) - 0.5) * 90.0;
    float branchv = abs(nz(wq * 0.7 + 120.0).g - 0.5) * 80.0;
    float on = smoothstep(8.0, 28.0, depth) * (0.6 + 0.4 * smoothstep(0.35, 0.55, n0.a));
    float bon = on * (1.0 - smoothstep(3.0, 16.0, mainv));
    float w = 1.5 + 2.0 * n1.g;
    col = mix(col, uFleck * 0.85, (1.0 - smoothstep(0.0, 18.0, mainv)) * 0.35 * on);
    col = glowVein(col, branchv, 0.8, uFleck, bon);
    col = glowVein(col, mainv, w, mix(uFleck, vec3(1.0, 0.72, 0.2), n1.b), on);
    float seamv = (1.0 - smoothstep(0.0, w + 4.0, mainv)) * on;
    emitOut = max(seamv, (1.0 - smoothstep(0.0, 3.0, branchv)) * bon);
  } else if (uGeo == 5) {
    // Coral limestone: pitted pale reef rock with coral fans.
    col = mix(bedShade(beds(cw, 30.0), 30.0, 0.7), uRock, 0.35);
    col *= 1.0 + relief(p * 1.6) * 0.18;
    vec4 pl = plates(p / vec2(9.0, 8.0));
    float hole = (length(pl.zw) - 0.22 * pl.y) * 8.0;
    col = darken(col, aa(hole) * 0.45 * toRock);
    vec2 fc = vec2(96.0, 70.0);
    vec2 fid = floor(p / fc);
    vec4 fh = gr(fid + 33.0);
    vec2 fo = (fid + 0.5) * fc + (fh.yz - 0.5) * vec2(50.0, 30.0);
    if (fh.x < 0.5 && fo.y - colAt(fo.x).r > 40.0) {
      // A fossil coral branch pressed into the reef rock.
      vec2 fq = p - fo;
      float ta = fh.w * 6.28;
      fq = mat2(cos(ta), sin(ta), -sin(ta), cos(ta)) * fq;
      vec2 sq = vec2(abs(fq.x), fq.y);
      float stem = length(vec2(sq.x, fq.y - clamp(fq.y, -12.0, 12.0)));
      vec2 bq = sq - vec2(0.0, 2.0);
      float br = length(vec2(bq.x - bq.y * -0.8, 0.0)) + max(bq.y, 0.0) + max(-bq.y - 9.0, 0.0);
      vec2 cq = sq - vec2(0.0, 8.0);
      float br2 = abs(cq.x + cq.y) + max(cq.y, 0.0) + max(-cq.y - 6.0, 0.0);
      float cd2 = min(stem, min(br, br2));
      vec3 cc = mix(col, uFleck, 0.45 + 0.25 * fh.z);
      col = darken(col, aa(cd2 - 2.6) * 0.18);
      col = mix(col, cc * (0.85 + 0.3 * n1.r), aa(cd2 - 1.6) * 0.8);
    }
  } else if (uGeo == 7) {
    // Carved limestone: ancient masonry courses with engraved friezes.
    vec2 q = vec2(p.x, p.y + p.x * 0.04 + warp * 0.25);
    vec2 size = vec2(40.0, 22.0);
    vec4 bl = blocks(q, size);
    col = mix(uRock, uStone, 0.2 + 0.5 * bl.y) * (0.92 + 0.16 * n1.r);
    col *= 1.0 + relief(q * 1.3) * 0.12;
    col = blockLight(col, bl, size, 1.3);
    float row = floor(q.y / size.y);
    if (h11(row + 91.0) > 0.6) {
      vec2 l = bl.zw * size - size * 0.5;
      float gx = abs(l.x) - 13.0;
      float gy = abs(l.y) - 6.0;
      col = darken(col, aa(abs(max(gx, gy)) - 0.6) * 0.6);
      if (gx < 0.0 && gy < 0.0) col = darken(col, (1.0 - smoothstep(0.1, 0.25, abs(sin(l.x * 0.8 + l.y * 0.8)))) * 0.4 + 0.12);
    } else if (bl.y > 0.82) {
      float cr = abs((bl.z - 0.5) * size.x + sin(bl.w * 8.0 + bl.y * 20.0) * 3.0);
      col = darken(col, aa(cr - 0.5) * 0.7);
    }
    col = darken(col, aa(bl.x - 0.8) * 0.8);
    vec3 earth = bedShade(beds(cw, 16.0), 16.0, 0.8) * vec3(0.6, 0.63, 0.7);
    col = mix(earth, col, smoothstep(12.0, 30.0, depth + (n0.b - 0.5) * 24.0));
  } else if (uGeo == 8) {
    // Ochre rock: weathered ochre masses shot through with iron.
    col = bedShade(beds(cw, 20.0), 20.0, 1.1);
    if (toRock > 0.0) {
      vec2 cell = vec2(36.0, 22.0);
      vec4 pl = plates((p + (n0.rg - 0.5) * 14.0) / cell);
      vec3 o = cellular(mix(uRock, uStone, pl.y * 0.6), pl, cell, 1.1, 0.9, 0.26);
      o *= 1.0 + relief(p * 1.2) * 0.15;
      float iron = smoothstep(0.62, 0.66, nz(vec2(p.x * 0.2, cw * 2.0)).g);
      o = mix(o, vec3(0.55, 0.22, 0.1), iron * 0.4);
      col = mix(col, o, toRock * 0.85);
    }
  } else {
    // Alien: swollen organic cells laced with bioluminescent veins.
    vec4 pl = plates((p + (n0.rg - 0.5) * 20.0) / vec2(30.0, 24.0));
    vec3 violet = vec3(0.72, 0.42, 1.0);
    col = mix(uRock, soilAt(floor(pl.y * 4.0)), 0.6);
    float dome = clamp(1.0 - length(pl.zw) * 1.5, 0.0, 1.0);
    float lit = dot(normalize(pl.zw + vec2(1e-4)), normalize(vec2(uLight, -1.0)));
    col *= 0.7 + 0.5 * dome + 0.18 * lit * dome;
    float vd = pl.x * 24.0;
    float on = (0.3 + 0.7 * smoothstep(0.3, 0.6, n0.b)) * smoothstep(8.0, 30.0, depth);
    col = glowVein(col, vd, 0.8, mix(uFleck, violet, smoothstep(0.45, 0.65, n0.a)), on * 0.9);
    vec4 pod = pebble(p + 5.0, 18.0, 0.25, 1.0, 2.2);
    col = mix(col, mix(violet, vec3(1.0), 0.3), pod.x * 0.9 * toRock);
    col += violet * pod.z * 0.25;
    emitOut = max((1.0 - smoothstep(0.0, 3.0, vd)) * on, pod.x * toRock);
  }

  // Mottled tonal drift along the beds.
  vec4 st = nz(vec2(p.x * 0.3, cw * 1.1) + 70.0);
  col *= 0.9 + 0.14 * n0.b + 0.1 * (st.r - 0.5);

  // Embedded stones near the loam line.
  float fade = 1.0 - smoothstep(220.0, 480.0, bed);
  if ((uGeo == 0 || uGeo == 1 || uGeo == 6 || uGeo == 8) && fade > 0.02 && depth > 10.0) {
    vec2 pc = (floor(p / 14.0) + 0.5) * 14.0;
    float cluster = smoothstep(0.42, 0.75, nz(pc * 0.2).g);
    float dens = (0.06 + cluster * 0.5) * smoothstep(12.0, 26.0, pc.y - colAt(pc.x).r) * (1.0 - toRock * 0.6);
    vec4 pb = pebble(p, 14.0, dens, 0.9, 3.0);
    if (pb.x + pb.z > 0.0) col = stoneOver(col, pb, fade * 0.92, 0.3);
    vec2 off = vec2(101.0, 37.0);
    vec2 bc = (floor((p + off) / 48.0) + 0.5) * 48.0 - off;
    float dens2 = bc.y - colAt(bc.x).r > 40.0 ? 0.2 : 0.0;
    vec4 bd2 = pebble(p + off, 48.0, dens2, 4.0, 9.0);
    if (bd2.x + bd2.z > 0.0) col = stoneOver(col, bd2, fade * 0.95 * (1.0 - toRock * 0.4), 0.32);
  }

  // Topsoil and the ambient occlusion tucked beneath the crust.
  float tsEdge = 14.0 + n1.b * 12.0;
  float topsoil = 1.0 - smoothstep(tsEdge - 0.6, tsEdge + 1.5, depth);
  bool turf = uStyle == 0 || uStyle == 3;
  vec3 humus = mix(uSoil[1], uDeep, 0.3) * (0.9 + 0.2 * st.g);
  float tsAmt = turf ? 0.7 : uStyle == 2 ? 0.0 : 0.3;
  col = mix(col, humus, topsoil * tsAmt);
  col = darken(col, aa(abs(depth - tsEdge) - 0.5) * 0.25 * tsAmt);
  float ao = 1.0 - smoothstep(4.0, 34.0, depth);
  col *= 1.0 - ao * ao * (uGeo == 3 ? 0.1 : 0.2) * (1.0 - emitOut);

  if (turf && depth > 5.0 && depth < 36.0) {
    float rw = 15.0;
    float ri = floor(p.x / rw);
    float rh = h11(ri + 300.0);
    if (rh > 0.5) {
      float t = (depth - 7.0) / (8.0 + 18.0 * h11(ri + 301.0));
      if (t > 0.0 && t < 1.0) {
        float cx = (ri + 0.5) * rw + sin(t * 5.0 + rh * 9.0) * 2.2 * t;
        col = mix(col, mix(uDeep, uSoil[2], 0.35), aa(abs(p.x - cx) - mix(0.8, 0.1, t)) * 0.5);
      }
    }
  }

  // Sunlit hillside and large-scale form.
  float face = clamp(slope * uLight * 1.8, -0.7, 0.7) * (1.0 - smoothstep(0.0, 200.0, bed));
  col = face > 0.0 ? lighten(col, face * 0.32) : darken(col, -face * 0.38);
  col *= 1.0 + relief(p * 0.25) * 0.08 * (1.0 - emitOut);

  // Sink into cool shadow with depth, while glowing seams keep shining.
  vec3 shaded = mix(col, mix(col, uSky * 0.5, 0.3), smoothstep(120.0, 380.0, bed) * 0.3);
  shaded = mix(shaded, uDeep, smoothstep(80.0, 520.0, bed) * 0.7);
  return mix(shaded, col * 0.92, emitOut * uEmit);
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
  } else if (uStyle == 4) {
    vec4 pl = plates(p / vec2(7.0, 5.0));
    c = mix(uCrust[0], uCrust[1], clamp(smoothstep(0.0, 0.5, t) * (0.6 + 0.4 * pl.y), 0.0, 1.0));
    c = mix(c, uCrust[2], smoothstep(0.5, 1.0, t));
    float crack = aa(pl.x * 5.0 - 0.35) * step(0.55, patchy);
    c = mix(c, uFleck, crack * 0.85 * uEmit);
  } else {
    float rip = 0.5 + 0.5 * sin(p.x * 0.5 + d * 1.3 + nz(p * 1.2).g * 5.0);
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
  float sTop = (colAt(p.x + 2.0).r - colAt(p.x - 2.0).r) / 4.0;
  float dOrig = (p.y - cl.r) * inversesqrt(1.0 + sTop * sTop);

  // Ground beyond the playfield is pristine in the backdrop only.
  float inside = uScenic == 1 ? smoothstep(0.0, 1.0, p.x) * (1.0 - smoothstep(WORLD.x - 1.0, WORLD.x, p.x)) : 1.0;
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
  if (cover <= 0.0 && (inside <= 0.0 || p.y <= cl.r || p.y - cl.a < -px)) discard;

  float slope = (colAt(p.x + 10.0).g - colAt(p.x - 10.0).g) / 20.0;

  // Recessed bowl of earth behind excavations.
  vec3 back = vec3(0.0);
  float backA = 0.0;
  if (cover < 1.0 && inside > 0.0 && p.y > cl.r) {
    float wallD = p.y - cl.a;
    backA = clamp(wallD / px + 0.5, 0.0, 1.0) * inside;
    if (backA > 0.0) {
      float be;
      back = geology(p + vec2(-uLight * 6.0, 3.0), cl, slope, be);
      float near = smoothstep(-16.0, 0.0, dc);
      float into = smoothstep(0.0, 40.0, wallD);
      float wallSlope = (colAt(p.x + 8.0).a - colAt(p.x - 8.0).a) / 16.0;
      // The far side of the bowl catches the light.
      float bowl = clamp(-wallSlope * uLight * 1.4, -0.6, 0.6);
      back = mix(back, uDeep, (0.35 + 0.35 * into) * (1.0 - be * 0.8));
      back *= 0.82 - 0.38 * near + bowl * 0.45;
      back *= 1.0 + relief(p * 0.9 + 40.0) * 0.15;
      back = lighten(back, (1.0 - smoothstep(0.0, 1.4, wallD)) * 0.35);
      back = mix(back, vec3(0.07, 0.05, 0.05), scorch * near * 0.6);
    }
  }
  if (cover <= 0.0) {
    if (backA <= 0.0) discard;
    outColor = vec4(clamp(back, 0.0, 1.0) * backA, backA);
    return;
  }

  float abyss = p.y - cl.g;
  float em = 0.0;
  vec3 col = uDeep;
  if (abyss <= 640.0) col = geology(p, cl, slope, em);
  col = mix(col, uDeep, smoothstep(470.0, 640.0, abyss));

  // Crisp micro grain, sized to stay sharp at any zoom.
  float gs = clamp(1.0 / max(px, 0.34), 1.0, 3.0);
  vec4 g1 = gr(p * gs);
  float g2 = 0.5 + 0.5 * sin(p.x * 3.1 + nz(p * 2.0).r * 9.0);
  float micro = (g1.x - 0.5) * 0.09 + (g2 - 0.5) * 0.02;
  col *= 1.0 + micro * (1.0 - em);
  col = lighten(col, step(0.985, g1.y) * 0.12 * (1.0 - em));

  // Surface crust.
  float fray = nz(vec2(p.x * 3.0, 17.0)).g;
  float integ = cl.b >= 0.999 ? 1.0 : clamp((cl.b - 0.1 - fray * 0.25) * 1.5, 0.0, 1.0);
  float nC = vn(vec2(p.x * 0.07, 3.0));
  float baseH = uStyle == 2 ? 10.0 : uStyle == 1 ? 5.5 : uStyle == 3 ? 6.0 : uStyle == 4 ? 6.5 : 8.0;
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
  if (cd > -3.0 && cd < ch + 16.0 && integ > 0.01) {
    // Occlusion cast by the overhanging crust.
    float under = 1.0 - smoothstep(0.0, 12.0, cd - ch);
    float contact = aa(cd - ch - 1.1);
    float aoK = integ * (1.0 - lm);
    col = mix(col, uDeep * 0.55, (under * under * 0.55 + contact * 0.3) * aoK);
    crustA = aa(cd - ch) * smoothstep(-2.5, -1.0, cd) * (1.0 - lm);
    if (crustA > 0.0) {
      vec3 cc = crustCol(p, max(cd, 0.0), max(ch, 0.5));
      cc *= 1.0 + (g1.z - 0.5) * 0.08;
      float faceL = clamp(slope * uLight * 1.6, -0.7, 0.7);
      cc = faceL > 0.0 ? lighten(cc, faceL * 0.35) : darken(cc, -faceL * 0.32);
      // Sharp sunlit rim along the skyline.
      float rimW = max(px * 1.5, 0.9 + 0.5 * faceL);
      vec3 rimC = mix(uCrust[0], mix(uSun, vec3(1.0), 0.35), 0.6);
      if (uGeo == 9) rimC = mix(uFleck, vec3(1.0), 0.3);
      cc = mix(cc, rimC, aa(cd - rimW) * 0.92);
      cc = mix(cc, rimC, (1.0 - smoothstep(rimW, rimW + 2.5, cd)) * 0.25);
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
    mc *= mix(0.82, 1.0, smoothstep(0.55, 1.0, loose)) * (1.0 + micro);
    col = mix(col, mc, lm);
  }

  // Blast soot fades out from the cut edge.
  float soot = 0.0;
  if (scorch > 0.004) {
    float sn = nz(p * 1.6 + 90.0).r;
    float reach = mix(3.0, 11.0, sn);
    float fall = 1.0 - smoothstep(0.0, reach, dc);
    soot = clamp(scorch * 1.4, 0.0, 1.0) * (0.35 + 0.65 * fall);
    soot = clamp(soot + (sn - 0.5) * 0.3 * scorch + (g1.w - 0.5) * 0.12 * scorch, 0.0, 1.0);
    col = mix(col, col * vec3(0.74, 0.52, 0.4), smoothstep(0.02, 0.3, soot));
    vec3 charC = mix(vec3(0.09, 0.07, 0.07), col * 0.2, 0.35);
    col = mix(col, charC, smoothstep(0.2, 0.75, soot) * (0.9 - em * 0.6));
  }

  // Bevel and directional light on exposed crater walls.
  if (dc < 16.0 && inside > 0.0) {
    vec2 o = vec2(1.5, 0.0);
    float gx = coarseD(fieldAt(clamp(fp + o, vec2(0.5), WORLD - 0.5))) - coarseD(fieldAt(clamp(fp - o, vec2(0.5), WORLD - 0.5)));
    float gy = coarseD(fieldAt(clamp(fp + o.yx, vec2(0.5), WORLD - 0.5))) - coarseD(fieldAt(clamp(fp - o.yx, vec2(0.5), WORLD - 0.5)));
    vec2 n = -normalize(vec2(gx, gy) + vec2(0.0, 1e-4));
    float cut = smoothstep(2.0, 8.0, dOrig);
    float bevel = 1.0 - smoothstep(0.0, 11.0, dc);
    float lam = dot(n, normalize(vec2(uLight * 0.75, -1.0)));
    float k = (1.0 - crustA) * (1.0 - soot * 0.55) * inside;
    // Freshly cut earth reads lighter and rougher than the old face.
    float raw = cut * (1.0 - smoothstep(2.0, 14.0, dc)) * (1.0 - lm) * (1.0 - soot);
    col = mix(col, mix(col, uDirt, 0.45) * (1.05 + relief(p * 2.2) * 0.3), raw * 0.6);
    if (lam > 0.0) col = lighten(col, bevel * lam * 0.5 * k);
    else col = darken(col, bevel * -lam * 0.55 * k);
    // A fine inked contour keeps cuts crisp against the sky.
    float ink = (1.0 - smoothstep(0.0, max(px * 1.25, 0.8), d)) * (1.0 - crustA) * inside;
    col = mix(col, lam > 0.3 ? lighten(col, 0.5) : darken(col, 0.7), ink * 0.55);
  }

  float alpha = cover + backA * (1.0 - cover);
  vec3 outc = clamp(col, 0.0, 1.0) * cover + clamp(back, 0.0, 1.0) * backA * (1.0 - cover);
  outColor = vec4(clamp(outc, 0.0, alpha), alpha);
}
`
