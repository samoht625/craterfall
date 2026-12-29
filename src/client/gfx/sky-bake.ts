import { Rng } from '../../shared/math'
import { BAKE_HEAD, FAST_NOISE, col3, tryBake } from './baker'
import { hex, type Biome, type RGB, type SkyFocal } from './biome'

const lerp3 = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
const FOCALS: SkyFocal[] = ['sun', 'sunset', 'aurora', 'dawn', 'ember', 'tropical', 'sunrise', 'fullmoon', 'amber', 'twinmoons']

const HEAD = `${BAKE_HEAD}${FAST_NOISE}
vec2 uvTop() { return fragTop() / uRes; }
float sq(float x) { return x * x; }
// Tileable along x with period per.
float tfn(vec2 p, float per) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float x0 = mod(i.x, per), x1 = mod(i.x + 1.0, per);
  float a = gr(vec2(x0, i.y)).x, b = gr(vec2(x1, i.y)).x;
  float c = gr(vec2(x0, i.y + 1.0)).x, d = gr(vec2(x1, i.y + 1.0)).x;
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float tfbm(vec2 p, float per, int oct) {
  float v = 0.0, a = 0.5, t = 0.0;
  for (int i = 0; i < 6; i++) {
    if (i >= oct) break;
    v += tfn(p + vec2(0.0, uSeed + float(i) * 31.0), per) * a;
    t += a;
    p *= 2.0;
    per *= 2.0;
    a *= 0.5;
  }
  return v / t;
}
`

const CLOUD_FRAG = `${HEAD}
uniform vec4 uPuffs[16];
uniform vec3 uHi;
uniform vec3 uLo;
uniform vec3 uRim;
uniform vec3 uL;
uniform float uWisp;
uniform float uLift;

// Billows: rounded cells that read as cauliflower tops.
float billow(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  float m = 1.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(x, y);
    vec2 r = g + gr(i + g).xy - f;
    m = min(m, dot(r, r));
  }
  return 1.0 - sqrt(m);
}

float shape(vec2 p) {
  float v = -1.0;
  for (int i = 0; i < 16; i++) {
    vec4 b = uPuffs[i];
    if (b.z <= 0.0) continue;
    vec2 d = (p - b.xy) / vec2(b.z * b.w, b.z);
    float s = (1.0 - length(d)) * b.z;
    float k = 0.06;
    float h = clamp(0.5 + 0.5 * (s - v) / k, 0.0, 1.0);
    v = mix(v, s, h) + k * h * (1.0 - h);
  }
  return v;
}

float lumps(vec2 p, bool fine) {
  vec2 q = p * 6.0 + uSeed;
  float n = billow(q) * 0.6 + billow(q * 2.3 + 5.0) * 0.3;
  return n + (fine ? billow(q * 5.1) * 0.12 : 0.06);
}
float wisp(vec2 p, bool fine) { return ffbm(p * vec2(7.0, 7.0 + uWisp * 8.0) + uSeed + 11.0, fine ? 4 : 2); }

float dens(vec2 p, float base, bool fine) {
  float n = lumps(p, fine);
  float w = wisp(p, fine);
  float d = base + (n - 0.55) * 0.1 + (w - 0.5) * (0.07 + uWisp * 0.1);
  // Flat, slightly ragged underside.
  return min(d, (0.86 - p.y + (w - 0.5) * 0.05) * 1.6);
}

// Rounded volume of the cloud, used for shading.
float bulk(vec2 p, float base) {
  return sqrt(max(base, 0.0) + 0.002) * 0.5 + lumps(p, false) * 0.05;
}

void main() {
  vec2 uv = uvTop();
  vec2 p = vec2(uv.x * 2.2222, uv.y);
  float base = shape(p);
  if (base < -0.12) { outColor = vec4(0.0); return; }
  float d = dens(p, base, true);
  float a = smoothstep(-0.005, 0.03 + uWisp * 0.05, d);
  if (a <= 0.0) { outColor = vec4(0.0); return; }

  float occ = 0.0;
  float t = 0.03;
  for (int i = 0; i < 5; i++) {
    vec2 s = p + uL.xy * t;
    occ += clamp(dens(s, shape(s), false) * 6.0, 0.0, 1.0) * t;
    t *= 1.6;
  }
  float trans = exp(-occ * 2.6);
  float e = 0.025;
  float b0 = bulk(p, base);
  vec2 g = vec2(bulk(p + vec2(e, 0.0), shape(p + vec2(e, 0.0))) - b0, bulk(p + vec2(0.0, e), shape(p + vec2(0.0, e))) - b0) / e;
  vec3 n = normalize(vec3(-g, 0.7));
  float lam = clamp(dot(n, normalize(vec3(uL.xy, 0.55))) * 0.8 + 0.35, 0.0, 1.0);
  float up = uL.y > 0.0 ? clamp((p.y - 0.3) / 0.55, 0.0, 1.0) : clamp(1.0 - (p.y - 0.35) / 0.55, 0.0, 1.0);
  float l = clamp(trans * 0.45 + lam * 0.5 + up * 0.35 - 0.12 + uLift, 0.0, 1.0);
  l = smoothstep(0.0, 1.0, l);
  vec3 col = mix(uLo, uHi, l);
  // Silver lining on thin edges.
  float thin = 1.0 - smoothstep(0.0, 0.05, d);
  col = mix(col, uRim, thin * (0.2 + 0.5 * trans) * uL.z);
  float edge = smoothstep(0.0, 0.04, uv.x) * smoothstep(1.0, 0.96, uv.x) * smoothstep(0.0, 0.04, uv.y);
  a *= edge * 0.97;
  outColor = vec4(col * a, a);
}
`

export function bakeCloud(b: Biome, seed: number, L: number) {
  return tryBake((bk) => {
    const rng = new Rng(seed)
    const lowSun = b.sunY > 0.4
    const flat = b.focal === 'sunset' || b.focal === 'dawn' || b.focal === 'sunrise' || b.focal === 'fullmoon' || b.focal === 'aurora'
    const puffs = new Float32Array(64)
    const n = 9 + rng.int(4)
    const peak = rng.range(0.35, 0.65)
    for (let i = 0; i < n; i++) {
      const u = (i + 0.5) / n
      const env = Math.max(0, 1 - Math.abs(u - peak) / (u < peak ? peak + 0.1 : 1.1 - peak))
      const r = (0.08 + Math.pow(env, 0.8) * rng.range(0.12, 0.2)) * (flat ? 1.0 : 1)
      const x = (flat ? 0.42 + u * 1.38 : 0.3 + u * 1.62) + rng.range(-0.05, 0.05)
      puffs.set([x, 0.82 - r * rng.range(0.5, 1.0) - (flat ? env * 0.05 : env * 0.08), r, flat ? 1.45 : 1.15], i * 4)
    }
    puffs.set([1.11, 0.8, 0.11, 7.5], 60)
    if (!flat) {
      puffs.set([0.3 + peak * 1.62, 0.45, 0.16, 1.1], 56)
      puffs.set([0.3 + peak * 1.62 + rng.range(-0.3, 0.3), 0.52, 0.15, 1.1], 52)
    }
    const hi = lerp3(hex(b.cloud[0]), hex(b.glow), 0.2)
    const lo = lerp3(hex(b.cloud[1]), hex(b.sky[1]), 0.3)
    const ember = b.focal === 'ember'
    const dir = ember ? [L * 0.5, 0.85] : lowSun ? [L * 0.95, 0.3] : [L * 0.6, -0.8]
    const w = bk.software ? 320 : 520
    return bk.paint(CLOUD_FRAG, w, (w * 162) / 360, {
      uSeed: seed % 97,
      uPuffs: puffs,
      uHi: col3(hi),
      uLo: col3(lo),
      uLift: ember ? -0.3 : b.moon ? -0.1 : lowSun ? 0.02 : 0.12,
      uRim: col3(lerp3(hex(b.glow), [255, 255, 255], b.moon || ember ? 0.2 : 0.6)),
      uL: [dir[0], dir[1], lowSun || ember ? 0.8 : 0.5],
      uWisp: flat ? 0.6 : ember ? 0.6 : 0.15,
    })
  })
}

const UPPER_FRAG = `${HEAD}
uniform int iKind;
uniform vec3 uA;
uniform vec3 uB;
uniform vec3 uC;
uniform float uOp;
void main() {
  vec2 uv = uvTop();
  float fadeY = smoothstep(0.0, 0.2, uv.y) * smoothstep(1.0, 0.85, uv.y);
  vec3 col = uA;
  float a = 0.0;
  if (iKind == 2) {
    // Aurora curtains with fine vertical rays.
    for (int k = 0; k < 3; k++) {
      float fk = float(k);
      float x = uv.x + fk * 0.37;
      float fold = tfbm(vec2(x * 6.0, fk * 7.0), 6.0, 3);
      float mid = 0.55 + 0.14 * fk * 0.6 + (fold - 0.5) * 0.7 + sin(x * 12.566 + fk * 2.0) * 0.06;
      float d = mid - uv.y;
      float sway = uv.x + d * 0.03 * sin(fk * 3.0 + 1.0);
      float rays = tfn(vec2(sway * 128.0, fk * 5.0 + d * 2.0), 128.0) * 0.4 + tfn(vec2(sway * 40.0, fk * 9.0 + 3.0), 40.0) * 0.7;
      float env = smoothstep(0.3, 0.65, tfbm(vec2(x * 4.0, 20.0 + fk), 4.0, 2));
      float len = 0.08 + 0.2 * rays;
      float v = d < 0.0 ? exp(d * 60.0) : exp(-d / len);
      v *= (0.55 + rays * 0.75) * env;
      vec3 c = mix(uA, uB, smoothstep(0.02, 0.3, d));
      c = mix(c, uC, exp(-abs(d) * 50.0) * 0.5);
      float w = v * (k == 0 ? 1.0 : 0.6);
      col = mix(col, c, clamp(w / max(a + w, 1e-3), 0.0, 1.0));
      a += w;
    }
    a = clamp(a * 1.1, 0.0, 1.0) * 0.85;
  } else if (iKind == 9 || iKind == 7) {
    // Nebula or the milky way, cut by dust lanes.
    vec2 p = vec2(uv.x * 6.0, uv.y * 2.2);
    float w1 = tfbm(p, 6.0, 4);
    float w2 = tfbm(p * 2.0 + vec2(w1 * 1.5, w1), 12.0, 5);
    float fil = 1.0 - abs(tfbm(p * 2.0 + vec2(w2 * 2.0, 3.0), 12.0, 4) * 2.0 - 1.0);
    float centre = 0.48 + sin(uv.x * 6.2831) * 0.14;
    float band = exp(-sq((uv.y - centre) / (iKind == 9 ? 0.24 : 0.16)));
    float dust = smoothstep(0.5, 0.7, tfbm(p * 2.0 + vec2(w1, 9.0), 12.0, 4));
    float v = smoothstep(0.3, 0.75, w2) * band * (1.0 - dust * 0.7);
    v += pow(fil, 6.0) * band * 0.35 * (1.0 - dust);
    col = mix(uA, uB, smoothstep(0.35, 0.65, w1));
    col = mix(col, uC, smoothstep(0.55, 0.8, w2 * fil));
    vec2 cell = floor(fragTop() / 2.0);
    float star = step(0.992, h21(cell)) * band;
    a = clamp(v * uOp + star * 0.6 * h21(cell + 3.0), 0.0, 1.0);
    col = mix(col, vec3(1.0), star * 0.7);
  } else {
    // Wind-combed cirrus.
    vec2 p = vec2(uv.x * 4.0, uv.y * 5.0);
    float w = tfbm(vec2(uv.x * 4.0, uv.y * 1.5), 4.0, 3);
    float n = tfbm(p + vec2(w * 0.8, w * 2.5), 4.0, 5);
    float fib = tfbm(vec2(uv.x * 8.0 + w, uv.y * 28.0 + w * 6.0), 8.0, 3);
    float cover = smoothstep(0.4, 0.65, tfbm(vec2(uv.x * 3.0, uv.y + 40.0), 3.0, 2));
    float v = smoothstep(0.45, 0.75, n * 0.75 + fib * 0.3) * cover;
    float below = tfbm(p + vec2(w * 0.8, w * 2.5 + 0.25), 4.0, 3);
    col = mix(uA, uB, clamp(uv.y * 0.6 + (n - below) * 3.0, 0.0, 1.0));
    if (iKind == 4) col = mix(uA, uB, smoothstep(0.5, 0.0, v) * 0.7 + smoothstep(0.0, 0.1, n - below) * 0.3);
    a = v * uOp;
  }
  a *= fadeY;
  if (a < 0.012) a = 0.0;
  outColor = vec4(col * a, a);
}
`

export function bakeUpper(b: Biome, seed: number) {
  const kind = FOCALS.indexOf(b.focal)
  let A = b.cloud[0]
  let B = b.glow
  let C = '#ffffff'
  let op = 0.55
  if (b.focal === 'aurora') [A, B, C] = ['#38f0b0', '#b060ff', '#b0ffe0']
  else if (b.focal === 'twinmoons') [A, B, C, op] = ['#20d8c8', '#a048ff', '#ff78c8', 0.95]
  else if (b.focal === 'fullmoon') [A, B, C, op] = ['#7090c8', '#a0a0d8', '#e0e8ff', 0.45]
  else if (b.focal === 'ember') [A, B, op] = ['#24100f', '#c04a20', 0.75]
  return tryBake((bk) => bk.paint(UPPER_FRAG, bk.software ? 512 : 1024, bk.software ? 160 : 320, { uSeed: seed % 89, iKind: kind, uA: col3(A), uB: col3(B), uC: col3(C), uOp: op }))
}

const DISC_FRAG = `${HEAD}
uniform int iKind; // 0 sun, 1 low sun, 2 moon, 3 full moon, 4 gas giant, 5 small moon
uniform vec3 uA;
uniform vec3 uB;
uniform vec3 uC;
uniform float uR;

float craters(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  float h = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(x, y);
    vec4 r = gr(i + g);
    if (r.w < 0.45) continue;
    float rad = 0.2 + 0.35 * r.z;
    float d = length(g + 0.2 + r.xy * 0.6 - f) / rad;
    h += d < 1.0 ? (d * d - 1.0) * 0.6 : exp(-(d - 1.0) * 6.0) * 0.25;
  }
  return h;
}
float moonH(vec2 p) { return craters(p * 4.0) * 0.5 + craters(p * 9.0 + 7.0) * 0.3 + craters(p * 19.0 + 3.0) * 0.15 + ffbm(p * 8.0, 4) * 0.6; }

void main() {
  vec2 p = (uvTop() * 2.0 - 1.0) / uR;
  float r = length(p);
  float aa = 2.5 / (uRes.x * uR);
  float a = 1.0 - smoothstep(1.0 - aa, 1.0, r);
  if (a <= 0.0) { outColor = vec4(0.0); return; }
  vec3 n = vec3(p, sqrt(max(0.0, 1.0 - r * r)));
  vec3 col;
  if (iKind <= 1) {
    float limb = pow(n.z, 0.5);
    col = mix(uB, uA, smoothstep(0.0, 0.8, limb));
    col = mix(col, vec3(1.0), smoothstep(0.5, 1.0, limb) * 0.6);
    if (iKind == 1) {
      col = mix(col, uB, smoothstep(-0.2, 1.0, p.y) * 0.6);
      float haze = ffbm(vec2(p.x * 1.2, p.y * 9.0) + 4.0, 4);
      col = mix(col, uC, smoothstep(0.45, 0.75, haze) * smoothstep(0.0, 0.9, p.y) * 0.55);
    }
  } else if (iKind == 4) {
    vec2 q = mat2(0.95, 0.31, -0.31, 0.95) * p;
    float lon = asin(clamp(q.x / max(sqrt(1.0 - q.y * q.y), 0.05), -1.0, 1.0));
    float turb = ffbm(vec2(lon * 2.0, q.y * 8.0), 5);
    float band = fn(vec2(q.y * 9.0 + turb * 1.5, 2.0));
    float band2 = fn(vec2(q.y * 28.0 + turb * 3.0, 5.0));
    vec3 alb = mix(uA, uB, band) * (0.85 + 0.3 * band2);
    vec2 st = (vec2(lon, q.y) - vec2(0.3, 0.35)) * vec2(1.0, 2.2);
    alb = mix(alb, uC, (1.0 - smoothstep(0.1, 0.3, length(st) + (turb - 0.5) * 0.2)) * 0.8);
    float l = smoothstep(-0.15, 0.7, dot(n, normalize(vec3(-0.7, -0.45, 0.55))));
    col = alb * (0.18 + 0.95 * l);
    col += uA * pow(1.0 - n.z, 3.0) * (0.3 + 0.7 * l);
  } else {
    vec2 s = vec2(atan(n.x, n.z), asin(clamp(n.y, -1.0, 1.0))) + uSeed;
    float h = moonH(s);
    float e = 0.01;
    vec2 g = vec2(moonH(s + vec2(e, 0.0)) - h, moonH(s + vec2(0.0, e)) - h) / e;
    vec3 nb = normalize(n - vec3(g * 0.025, 0.0));
    float maria = smoothstep(0.45, 0.6, ffbm(s * 1.6 + 3.0, 5));
    vec3 alb = mix(uA, uB, maria * 0.75) * (0.9 + 0.2 * ffbm(s * 12.0, 3));
    vec3 L = iKind == 3 ? normalize(vec3(-0.35, -0.3, 0.88)) : normalize(vec3(-0.75, -0.4, 0.5));
    float l = max(dot(nb, L), 0.0);
    if (iKind == 3) col = alb * (0.72 + 0.35 * l) * (0.85 + 0.15 * n.z);
    else col = mix(uC, alb * 1.05, smoothstep(0.0, 0.6, l));
    col += uA * pow(1.0 - n.z, 4.0) * 0.15;
  }
  outColor = vec4(clamp(col, 0.0, 1.0) * a, a);
}
`

export function bakeDisc(b: Biome) {
  const f = b.focal
  let kind = 0
  let A: string | RGB = b.sun
  let B: string | RGB = lerp3(hex(b.sun), hex(b.glow), 0.7)
  let C: string | RGB = b.ridges[0]
  if (f === 'sunset' || f === 'ember' || f === 'amber' || f === 'sunrise') {
    kind = 1
    B = lerp3(hex(b.glow), hex(b.sky[2]), 0.4)
  } else if (f === 'twinmoons') {
    kind = 4
    ;[A, B, C] = ['#a8fff0', '#4a78c8', '#e0a0ff']
  } else if (b.moon) {
    kind = f === 'fullmoon' ? 3 : 2
    B = lerp3(hex(b.sun), [110, 120, 160], 0.6)
    C = lerp3(hex(b.sky[1]), hex(b.glow), 0.25)
  }
  return tryBake((bk) => bk.paint(DISC_FRAG, 256, 256, { uSeed: 3.7, iKind: kind, uA: col3(A), uB: col3(B), uC: col3(C), uR: 120 / 128 }))
}

export function bakeTwin(b: Biome) {
  return tryBake((bk) => bk.paint(DISC_FRAG, 192, 192, { uSeed: 11.3, iKind: 5, uA: col3('#f0d0ff'), uB: col3('#a060e0'), uC: col3(lerp3(hex(b.sky[1]), [90, 40, 150], 0.5)), uR: 94 / 96 }))
}

const CORONA_FRAG = `${HEAD}
uniform int iKind;
uniform vec3 uA;
uniform vec3 uB;
void main() {
  vec2 p = (uvTop() * 2.0 - 1.0) * 3.2; // in disc radii
  float r = length(p);
  vec2 dir = p / max(r, 1e-3);
  float out1 = max(r - 0.95, 0.0);
  vec3 c = vec3(0.0);
  float streak = fn(dir * 3.0 + uSeed) * 0.6 + fn(dir * 9.0 + uSeed + 7.0) * 0.4;
  float bloom = exp(-out1 * 2.6) * step(0.9, r);
  float ana = exp(-abs(p.y) * 14.0) * exp(-abs(p.x) * 1.1) + exp(-abs(p.y) * 4.0) * exp(-abs(p.x) * 1.6) * 0.3;
  float rays = smoothstep(0.35, 0.9, streak) * exp(-out1 * 1.8) * smoothstep(0.85, 1.1, r);
  if (iKind == 9) {
    vec2 q = mat2(0.949, 0.315, -0.315, 0.949) * p;
    float rr = length(vec2(q.x, q.y / 0.23));
    float band = smoothstep(1.4, 1.5, rr) * (1.0 - smoothstep(2.5, 2.7, rr));
    float gap = smoothstep(0.02, 0.06, abs(rr - 2.15));
    float lines = 0.5 + 0.5 * fn(vec2(rr * 30.0, 1.0)) * (0.6 + 0.6 * fn(vec2(rr * 7.0, 4.0)));
    c = mix(uA, uB, fn(vec2(rr * 4.0, 8.0))) * band * gap * lines * 0.55;
  } else if (iKind == 3) {
    // Ice halo with a warm inner edge and sun dogs.
    float hr = r - 2.45;
    vec3 spec = vec3(exp(-sq(hr * 9.0)), exp(-sq((hr - 0.07) * 8.0)), exp(-sq((hr - 0.14) * 7.0)));
    c = spec * 0.13 + uA * exp(-max(hr, 0.0) * 4.0) * step(0.0, hr) * 0.05;
    vec2 dg = vec2(abs(p.x) - 2.5, p.y);
    c += mix(vec3(1.0, 0.7, 0.5), vec3(0.8, 0.9, 1.0), smoothstep(-0.1, 0.3, dg.x)) * exp(-dot(dg * vec2(3.0, 6.0), dg * vec2(3.0, 6.0))) * 0.6;
    c += uB * bloom * 0.3;
  } else if (iKind == 7 || iKind == 2) {
    float hr = iKind == 7 ? 2.2 : 1.9;
    float ring = exp(-sq((r - hr) * 3.5));
    c = mix(uB, uA, smoothstep(hr - 0.3, hr + 0.3, r)) * ring * (iKind == 7 ? 0.1 : 0.08);
    c += uA * exp(-out1 * 3.0) * 0.25 * step(0.92, r);
  } else {
    float lowSun = (iKind == 1 || iKind == 6 || iKind == 4) ? 1.0 : 0.0;
    c = uA * rays * mix(0.22, 0.12, lowSun) + uB * bloom * 0.35;
    c += mix(uB, uA, 0.5) * ana * mix(0.25, 0.5, lowSun);
    if (iKind == 4) c += uB * smoothstep(0.5, 0.8, ffbm(p * 2.0 + uSeed, 4)) * exp(-out1 * 1.5) * 0.4;
  }
  c *= 1.0 - smoothstep(2.6, 3.2, r);
  c = max(c - 0.008, 0.0);
  c = clamp(c, 0.0, 1.0);
  float a = max(c.r, max(c.g, c.b));
  outColor = vec4(c, a);
}
`

export function bakeCorona(b: Biome, seed: number) {
  const [A, B] = b.focal === 'twinmoons' ? ['#80fff0', '#e0a0ff'] : b.focal === 'aurora' ? ['#7ff0e0', b.glow] : b.focal === 'ember' ? ['#ffb060', '#ff6a20'] : [b.sun, b.glow]
  return tryBake((bk) => bk.paint(CORONA_FRAG, 384, 384, { uSeed: seed % 50, iKind: FOCALS.indexOf(b.focal), uA: col3(A), uB: col3(B) }))
}

const RAYS_FRAG = `${HEAD}
uniform vec3 uA;
void main() {
  vec2 p = uvTop() * 2.0 - 1.0;
  float r = length(p);
  float ang = atan(p.y, p.x);
  // Separate soft shafts of uneven width, reach and strength.
  float shaft = 0.0;
  for (int i = 0; i < 12; i++) {
    float f = float(i);
    float at = 0.3 + (f + h11(f * 3.1 + 1.0) * 0.8) / 12.0 * 2.5;
    float w = 0.025 + h11(f * 7.7 + 2.0) * 0.05;
    float reach = 0.75 + h11(f * 5.3 + 3.0) * 0.19;
    float s = exp(-sq((ang - at) / w)) * pow(max(1.0 - r / reach, 0.0), 0.8);
    shaft += s * (0.7 + 0.3 * h11(f * 9.1 + 4.0));
  }
  shaft *= 0.75 + 0.5 * fn(vec2(ang * 60.0, uSeed));
  float a = clamp(shaft * smoothstep(0.03, 0.12, r) * 0.95, 0.0, 1.0);
  if (a < 0.01) a = 0.0;
  outColor = vec4(uA * a, a);
}
`

export function bakeRays(b: Biome, seed: number) {
  return tryBake((bk) => bk.paint(RAYS_FRAG, 512, 512, { uSeed: (seed % 60) + 0.5, uA: col3(lerp3(hex(b.glow), [255, 255, 255], 0.35)) }))
}

const AIR_FRAG = `${HEAD}
uniform vec3 uSky[4];
uniform vec3 uGlow;
uniform vec3 uHaze;
uniform vec4 uBox;  // x0, width, height, horizon in css px
uniform vec4 uSun;  // x, y, radius, strength
uniform float uDeck;
uniform vec3 uDeckA;
uniform vec3 uDeckB;
void main() {
  vec2 px = vec2(uBox.x, 0.0) + uvTop() * uBox.yz;
  float t = clamp(px.y / uBox.w, 0.0, 1.0);
  vec3 col = t < 0.38 ? mix(uSky[0], uSky[1], t / 0.38) : t < 0.72 ? mix(uSky[1], uSky[2], (t - 0.38) / 0.34) : mix(uSky[2], uSky[3], (t - 0.72) / 0.28);
  vec2 d = (px - uSun.xy) / uBox.w;
  float r = length(d);
  // Forward scattering, stretched along the horizon.
  float wide = exp(-r * 1.6);
  float core = exp(-r * 5.0);
  float band = exp(-abs(t - 0.85) * 5.0) * exp(-abs(d.x) * 0.9);
  float s = uSun.w;
  col = mix(col, uGlow, clamp((wide * 0.3 + band * 0.25) * s, 0.0, 1.0));
  col += uGlow * core * 0.18 * s;
  // The far side of the sky sits a little deeper.
  col *= 1.0 - 0.1 * smoothstep(0.6, 2.2, r) * (1.0 - t);

  if (uDeck > 0.0) {
    // A distant cloud deck receding toward the horizon.
    float hz = 0.78 - t;
    if (hz > 0.0) {
      float z = 0.12 / (hz + 0.04);
      vec2 q = vec2((px.x - uSun.x) / uBox.w * z * 1.6 + 0.0, z * 2.2) + uSeed;
      float n = ffbm(q * vec2(1.0, 1.6), 5);
      float n2 = ffbm(q * vec2(1.0, 1.6) + vec2(0.0, 0.12), 3);
      float cov = smoothstep(0.5, 0.72, n) * smoothstep(0.0, 0.12, hz) * smoothstep(0.75, 0.3, hz);
      float lit = clamp(0.5 + (n - n2) * 6.0 + core, 0.0, 1.0);
      vec3 cc = mix(uDeckB, uDeckA, lit);
      cc = mix(cc, uGlow, wide * 0.5 * s);
      col = mix(col, cc, cov * uDeck);
    }
  }
  col = mix(col, uHaze, smoothstep(0.7, 1.05, t) * 0.25);
  col += (h21(gl_FragCoord.xy) - 0.5) / 255.0;
  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`

/** The still atmosphere: gradient, scattering around the sun and a far cloud deck. */
export function bakeAir(b: Biome, seed: number, x0: number, w: number, h: number, horizon: number, sx: number, sy: number, R: number) {
  const deck = b.stars ? 0.12 : b.focal === 'ember' ? 0.5 : 0.45 * b.cloudAlpha
  return tryBake((bk) => {
    const k = Math.min(1, (bk.software ? 480 : 1024) / Math.max(w, h))
    return bk.paint(AIR_FRAG, w * k, h * k, {
      uSeed: seed % 71,
      uSky: b.sky.flatMap((c) => col3(c)),
      uGlow: col3(b.glow),
      uHaze: col3(b.haze),
      uBox: [x0, w, h, horizon],
      uSun: [sx, sy, R, b.moon ? 0.6 : 1],
      uDeck: deck,
      uDeckA: col3(b.cloud[0]),
      uDeckB: col3(lerp3(hex(b.cloud[1]), hex(b.sky[1]), 0.4)),
    })
  })
}
