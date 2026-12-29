/**
 * Shades the battlefield cross-section at device resolution.
 * uField: r fine signed distance, g coarse signed distance, b scorch, a loose material cover.
 * uMat: material id per world cell.
 * uBaked: rgb lit relief baked once per match, a glow.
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
uniform sampler2D uBaked;
uniform vec4 uBakeRect;  // world origin and size of the baked relief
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


vec4 baked(vec2 p) {
  vec2 uv = (p - uBakeRect.xy) / uBakeRect.zw;
  return textureLod(uBaked, uv, 0.0);
}

float relief(vec2 q) {
  float a = nz(q).r;
  float b = nz(q + vec2(uLight * 1.6, -1.8)).r;
  return clamp((a - b) * 14.0, -1.0, 1.0);
}

vec3 crustCol(vec2 p, float d, float ch) {
  float t = clamp(d / ch, 0.0, 1.0);
  float patchy = nz(vec2(p.x * 0.9, 40.0)).a;
  vec3 c;
  if (uStyle == 0 || uStyle == 3) {
    // Layered turf: blades of uneven length hang over a shaded underlayer.
    float lean = p.x + d * 0.25 * sin(p.x * 0.05);
    float w1 = uStyle == 0 ? 2.6 : 3.4;
    float q1 = lean / w1;
    float i1 = floor(q1);
    float f1 = abs(fract(q1) * 2.0 - 1.0);
    float l1 = (0.35 + 0.5 * h11(i1 + 70.0)) * (1.0 - f1 * f1 * 0.8);
    float q2 = (lean + 1.3) / (w1 * 1.7);
    float i2 = floor(q2);
    float f2 = abs(fract(q2) * 2.0 - 1.0);
    float l2 = (0.2 + 0.35 * h11(i2 + 170.0)) * (1.0 - f2 * 0.7);
    float aw = max(px / ch, 0.04);
    vec3 mid = mix(uCrust[1], uCrust[0], (patchy - 0.5) * 0.5 + 0.1);
    c = mix(uCrust[1] * 0.85, uCrust[2] * 0.8, smoothstep(0.3, 1.0, t));
    vec3 m1 = mix(mid, uCrust[2], smoothstep(0.2, 1.0, t / max(l1, 0.1)) * 0.45) * (0.9 + 0.2 * h11(i1));
    c = mix(c, m1, 1.0 - smoothstep(l1 - aw, l1 + aw, t));
    vec3 m2 = mix(uCrust[0], mid, smoothstep(0.0, 1.0, t / max(l2, 0.1)) * 0.6);
    c = mix(c, m2, 1.0 - smoothstep(l2 - aw, l2 + aw, t));
    if (uGeo == 9) c += uFleck * (1.0 - smoothstep(0.0, 0.5, t)) * 0.25;
  } else if (uStyle == 2) {
    float drift = nz(vec2(p.x * 0.8, d * 3.0)).r;
    c = mix(uCrust[0], uCrust[1], smoothstep(0.1, 0.4, t));
    c = mix(c, uCrust[2], smoothstep(0.4, 1.1, t + (drift - 0.5) * 0.4));
    vec2 g = p / 2.0;
    float sp = h21(floor(g)) > 0.975 ? 1.0 : 0.0;
    c = mix(c, vec3(1.0), sp * aa(length(fract(g) - 0.5) - 0.25) * (1.0 - t));
  } else if (uStyle == 4) {
    vec4 pl = plates(p / vec2(8.0, 5.0));
    float sh = clamp(dot(pl.zw, vec2(uLight, -1.2)) * 1.5, -1.0, 1.0);
    c = mix(uCrust[1], uCrust[0], clamp(0.35 + sh * 0.5 + (pl.y - 0.5) * 0.4 - t * 0.4, 0.0, 1.0));
    c = mix(c, uCrust[2], smoothstep(0.5, 1.0, t));
    float crack = 1.0 - smoothstep(0.0, 0.9, pl.x * 5.0);
    c = mix(c, uCrust[2], crack * 0.6);
    c = mix(c, uFleck, crack * smoothstep(0.55, 0.65, patchy) * 0.9 * uEmit);
  } else {
    float rip = 0.5 + 0.5 * sin(p.x * 0.35 + d * 1.1 + nz(p * 1.2).g * 6.0);
    c = mix(uCrust[0], uCrust[1], smoothstep(0.05, 0.5, t));
    c = mix(c, uCrust[2], smoothstep(0.55, 1.05, t) * 0.75);
    c *= 0.95 + 0.08 * rip + 0.08 * (patchy - 0.5);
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

  vec2 L2 = normalize(vec2(uLight * 0.75, -1.0));

  // Recessed bowl of earth behind excavations.
  vec3 back = vec3(0.0);
  float backA = 0.0;
  if (cover < 1.0 && inside > 0.0 && p.y > cl.r) {
    float wallD = p.y - cl.a;
    backA = clamp(wallD / px + 0.5, 0.0, 1.0) * inside;
    if (backA > 0.0) {
      vec4 bk = baked(p + vec2(-uLight * 7.0, 5.0));
      back = bk.rgb;
      float be = bk.a;
      float near = smoothstep(-16.0, 0.0, dc);
      float into = smoothstep(0.0, 50.0, wallD);
      float wallSlope = (colAt(p.x + 8.0).a - colAt(p.x - 8.0).a) / 16.0;
      // The far side of the bowl catches the light.
      float bowl = clamp(-wallSlope * uLight * 1.2, -0.5, 0.5);
      float thrown = 0.0;
      if (dc > -16.0) thrown = smoothstep(-8.0, 4.0, coarseD(fieldAt(clamp(fp + L2 * 4.0, vec2(0.5), WORLD - 0.5))));
      back = mix(back, mix(uDeep, uSky * 0.4, 0.25), (0.4 + 0.3 * into) * (1.0 - be * 0.8));
      back *= 0.95 - 0.3 * near - 0.25 * thrown + bowl * 0.5;
      back *= 1.0 + relief(p * 0.9 + 40.0) * 0.18;
      back = lighten(back, (1.0 - smoothstep(0.0, 3.0, wallD)) * 0.22);
      back = mix(back, vec3(0.07, 0.05, 0.05), scorch * near * 0.6);
    }
  }
  if (cover <= 0.0) {
    if (backA <= 0.0) discard;
    outColor = vec4(clamp(back, 0.0, 1.0) * backA, backA);
    return;
  }

  vec4 bk = baked(p);
  vec3 col = bk.rgb;
  float em = bk.a;
  if (uScenic == 1) {
    float past = max(p.y - (uBakeRect.y + uBakeRect.w), abs(p.x - uBakeRect.x - uBakeRect.z * 0.5) - uBakeRect.z * 0.5);
    col = mix(col, uDeep, smoothstep(-40.0, 0.0, past));
  }

  // Crisp micro grain, sized to stay sharp at any zoom.
  float gs = clamp(1.0 / max(px, 0.34), 1.0, 3.0);
  vec4 g1 = gr(p * gs);
  float micro = (g1.x - 0.5) * 0.05 + relief(p * 3.1) * 0.04;
  col *= 1.0 + micro * (1.0 - em);

  // Surface crust.
  float lm = smoothstep(0.3, 0.7, loose);
  float crustA = 0.0;
  float cd = dOrig;
  if (cd > -3.0 && cd < 36.0 && cl.b > 0.01) {
    float fray = nz(vec2(p.x * 3.0, 17.0)).g;
    float integ = cl.b >= 0.999 ? 1.0 : clamp((cl.b - 0.1 - fray * 0.25) * 1.5, 0.0, 1.0);
    float nC = vn(vec2(p.x * 0.05, 3.0));
    float baseH = uStyle == 2 ? 11.0 : uStyle == 1 ? 6.0 : uStyle == 3 ? 6.5 : uStyle == 4 ? 7.0 : 9.0;
    float ch = baseH * (0.7 + 0.6 * nC);
    if (uStyle == 0 || uStyle == 3) {
      // Ragged tufts of turf hanging over the soil.
      float sc = p.x / 6.0 + vn(vec2(p.x * 0.05, 1.0)) * 2.0;
      float sf = abs(fract(sc) * 2.0 - 1.0);
      float lobe = (1.0 - sf * sf) * (1.0 + 3.0 * h11(floor(sc) + 11.0));
      float tq = p.x / 2.2;
      float tf = abs(fract(tq) * 2.0 - 1.0);
      ch += lobe + (1.0 - tf) * 2.4 * h11(floor(tq) + 5.0) * (uStyle == 0 ? 1.0 : 0.5);
    } else {
      float scW = uStyle == 2 ? 14.0 : 9.0;
      float sc = p.x / scW + vn(vec2(p.x * 0.05, 1.0)) * 2.0;
      float sf = fract(sc) * 2.0 - 1.0;
      float lobe = sqrt(max(0.0, 1.0 - sf * sf));
      ch += lobe * (uStyle == 1 ? 0.8 : uStyle == 2 ? 3.0 : 2.2) * (0.4 + h11(floor(sc) + 11.0));
    }
    ch = min(ch, 18.0) * integ;
    if (cd < ch + 16.0 && integ > 0.01) {
      // Shadow cast by the overhanging crust.
      float under = 1.0 - smoothstep(0.0, 16.0, cd - ch);
      float aoK = integ * (1.0 - lm) * (1.0 - em);
      col = mix(col, col * 0.35 + uDeep * 0.2, under * under * 0.85 * aoK);
      crustA = aa(cd - ch) * smoothstep(-2.5, -1.0, cd) * (1.0 - lm);
      if (crustA > 0.0) {
        float slope = (colAt(p.x + 10.0).g - colAt(p.x - 10.0).g) / 20.0;
        vec3 cc = crustCol(p, max(cd, 0.0), max(ch, 0.5));
        cc *= 1.0 + (g1.z - 0.5) * 0.06;
        float faceL = clamp(slope * uLight * 1.6, -0.7, 0.7);
        cc = faceL > 0.0 ? lighten(cc, faceL * 0.35) : mix(cc, cc * 0.6 + uSky * 0.08, -faceL);
        vec3 rimC = mix(uCrust[0], mix(uSun, vec3(1.0), 0.3), 0.55);
        if (uGeo == 9) rimC = mix(uFleck, vec3(1.0), 0.3);
        float rimW = max(px * 1.5, 0.8 + 0.5 * faceL);
        cc = mix(cc, rimC, aa(cd - rimW) * (0.55 + 0.4 * clamp(faceL + 0.4, 0.0, 1.0)));
        cc = mix(cc, rimC, (1.0 - smoothstep(rimW, rimW + 3.0, cd)) * 0.2);
        col = mix(col, cc, crustA);
      }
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
    float rough = relief(p * 2.2);
    float bevel = 1.0 - smoothstep(0.0, 12.0 + rough * 3.0, dc);
    float lam = dot(n, L2);
    float k = (1.0 - crustA) * (1.0 - soot * 0.55) * inside;
    // Freshly cut earth reads lighter and rougher than the old face.
    float raw = cut * (1.0 - smoothstep(2.0, 14.0, dc)) * (1.0 - lm) * (1.0 - soot);
    col = mix(col, mix(col, uDirt, 0.45) * (1.05 + rough * 0.3), raw * 0.6);
    if (lam > 0.0) col = lighten(col, bevel * bevel * lam * 0.55 * k);
    else col = darken(col, bevel * -lam * 0.6 * k);
    float ink = (1.0 - smoothstep(0.0, max(px * 1.25, 0.8), d)) * (1.0 - crustA) * inside;
    col = mix(col, lam > 0.3 ? lighten(col, 0.45) : darken(col, 0.6), ink * 0.5);
  }

  float alpha = cover + backA * (1.0 - cover);
  vec3 outc = clamp(col, 0.0, 1.0) * cover + clamp(back, 0.0, 1.0) * backA * (1.0 - cover);
  outColor = vec4(clamp(outc, 0.0, alpha), alpha);
}
`
