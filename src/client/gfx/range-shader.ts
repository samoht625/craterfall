import { BAKE_HEAD, FAST_NOISE } from './baker'

const COMMON = `
uniform int iKind;      // 0 alpine, 1 hills, 2 mesa, 3 terraces, 4 spires, 5 volcanic, 6 islands
uniform int iLayer;
uniform vec4 uField;    // x0, z0, width, depth of the height field
uniform vec4 uShape;    // amplitude, spacing, scale, tilt
uniform vec4 uView;     // x0, top, width, height of the output in range units
uniform float uBaseY;
uniform float uWater;   // water level, or a very low value
uniform vec4 uMarks[8]; // landmark x, z, radius, height
uniform int iMark;      // 1 volcano, 2 buttes, 3 glacier, 4 spires, 5 strait
uniform int iSea;       // 0 lagoon or none, 1 polar, 2 pacific, 3 bay
`

const NOISE = `${FAST_NOISE}
vec2 wrapX(vec2 p) { return p + vec2(uSeed * 3.1, uSeed * 1.7); }
`

/** Builds the height field of one range: r height, g gully, b feature, a forest. */
export const HEIGHT_FRAG = `${BAKE_HEAD}${COMMON}${NOISE}
uniform float uForest;

float smax(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (a - b) / k, 0.0, 1.0);
  return mix(b, a, h) + k * h * (1.0 - h);
}

// Gullies that run down the slope.
vec3 gullies(vec2 p, vec2 dir) {
  vec2 ip = floor(p);
  vec2 fp = fract(p);
  vec3 va = vec3(0.0);
  float wt = 0.0;
  for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) {
    vec2 o = vec2(float(i), float(j));
    vec2 pp = fp - o - gr(ip + o).xy;
    float d = dot(pp, pp);
    float w = exp(-d * 2.5);
    wt += w;
    float mag = dot(pp, dir) * 6.2831;
    va += vec3(cos(mag), -sin(mag) * dir) * w;
  }
  return va / wt;
}

float amp() { return uShape.x; }

// Broad mass of the range before erosion.
float mass(vec2 p) {
  float A = amp();
  float sp = uShape.y;
  float sc = uShape.z;
  vec2 q = wrapX(p);
  float wander = (fn(vec2(q.x / (sp * 1.7), 3.0)) - 0.5) * sp * 0.5;
  float z = p.y - wander;
  float h = 0.0;
  float ci = floor(p.x / sp);
  for (int k = -2; k <= 2; k++) {
    float c = ci + float(k);
    vec4 r = gr(vec2(c * 7.0 + uSeed, float(iLayer) * 13.0 + 5.0));
    vec4 r2 = gr(vec2(c * 3.0 + uSeed + 91.0, float(iLayer) * 29.0 + 40.0));
    vec2 ctr = vec2((c + 0.15 + 0.7 * r.x) * sp, (r.y - 0.5) * sp * 0.45);
    float ph = A * (0.45 + 0.55 * r.z);
    float rad = sp * (0.75 + 0.5 * r.w);
    vec2 d = (vec2(p.x, z) - ctr);
    d.y *= 1.15;
    float v = 0.0;
    if (iKind == 2) {
      // Buttes: a flat cap over a cliff and a talus skirt.
      vec2 e = d / (vec2(rad * 0.8, rad * 0.4));
      float dist = length(e) + (ffbm(q / (50.0 * sc), 3) - 0.5) * 0.45 + (fn(q / 9.0) - 0.5) * 0.04;
      float cap = 0.2 + 0.3 * r2.x;
      float t = clamp((dist - cap) / (1.0 - cap), 0.0, 1.0);
      float talus = 0.42 * pow(max(1.0 - t, 0.0), 2.0);
      float cliff = 1.0 - smoothstep(0.0, 0.08, t);
      float ledge = r2.y > 0.45 ? 0.68 * (1.0 - smoothstep(0.16, 0.23, t)) : 0.0;
      v = max(talus, max(cliff, ledge));
      h = max(h, v * ph);
      continue;
    }
    float dist = length(d) / rad;
    bool soft = iKind == 1 || iKind == 3;
    if (!soft) {
      // Faceted pyramids give each summit its own aretes.
      float ang = atan(d.y, d.x) + r2.w * 6.28;
      float sides = 4.0 + floor(r2.z * 3.0);
      float seg = 6.2831 / sides;
      float fa = mod(ang, seg) - seg * 0.5;
      dist *= mix(1.0, cos(seg * 0.5) / cos(fa) * 1.12, 0.85);
    }
    float t = max(1.0 - dist, 0.0);
    if (soft) v = t * t * (3.0 - 2.0 * t);
    else if (iKind == 4) v = pow(t, 2.0) * 1.2;
    else if (iKind == 6) v = r2.z < 0.5 ? 0.0 : pow(max(1.0 - dist * 1.4, 0.0), 1.3) * 1.5;
    else v = pow(t, 1.3);
    h = smax(h, v * ph, A * (soft ? 0.25 : 0.05));
    // A lower shoulder in front.
    vec2 c2 = ctr + vec2((r2.x - 0.5) * sp * 1.2, sp * (0.45 + 0.3 * r2.y));
    float t2 = max(1.0 - length(vec2(p.x, z) - c2) / (rad * 0.7), 0.0);
    float v2 = (iKind == 1 || iKind == 3) ? t2 * t2 * (3.0 - 2.0 * t2) : pow(t2, 1.5);
    if (iKind != 6) h = smax(h, v2 * ph * 0.5, A * 0.1);
  }
  // The spine that ties the peaks together.
  float spine = exp(-z * z / (sp * sp * 0.35));
  float roll = ffbm(q / (sp * 0.9), 3);
  if (iKind == 6) return h - 16.0 + (roll - 0.5) * 10.0;
  if (iKind == 2) return max(h, (roll - 0.3) * A * 0.25 * spine);
  float under = A * (iKind == 4 ? 0.05 + 0.15 * roll : 0.1 + 0.3 * roll) * spine;
  return smax(h, under, A * 0.15);
}

vec4 field(vec2 p) {
  float A = amp();
  float sc = uShape.z;
  vec2 q = wrapX(p);
  vec2 warp = (fn4(q / (160.0 * sc)).zw - 0.5) * 50.0 * sc;
  vec2 wp = p + warp * (iKind == 2 ? 0.5 : 1.0);
  float e = 6.0 * sc;
  float h = mass(wp);
  vec2 g = vec2(mass(wp + vec2(e, 0.0)) - h, mass(wp + vec2(0.0, e)) - h) / e;
  float feat = 0.0;
  float gul = 0.0;

  // Landmarks rise out of the same ground.
  float mh = -1000.0;
  vec2 mg = vec2(0.0);
  float mf = 0.0;
  float cut = 0.0;
  for (int k = 0; k < 8; k++) {
    vec4 m = uMarks[k];
    if (m.z <= 0.0) continue;
    vec2 d = p - m.xy;
    if (abs(d.x) > m.z * 1.3) continue;
    if (iMark == 5) {
      cut = max(cut, 1.0 - smoothstep(0.45, 1.0, abs(d.x) / m.z + (fn(q / 45.0) - 0.5) * 0.3));
      continue;
    }
    float len = length(d);
    float t = len / m.z;
    float v = -1000.0;
    float slope = 0.0;
    if (iMark == 1) {
      float tt = clamp(1.0 - t, 0.0, 1.0);
      float cone = pow(tt / 0.86, 1.9);
      v = m.w * min(cone, 1.0);
      if (tt > 0.86) v = m.w * (1.0 - (tt - 0.86) * 1.6);
      slope = m.w * 1.9 * pow(max(tt, 0.01), 0.9) / m.z;
      if (v > mh) mf = t;
    } else if (iMark == 2) {
      float tt = t + (ffbm(q / 14.0, 3) - 0.5) * 0.35;
      float col = 1.0 - smoothstep(0.3, 0.42, tt);
      float skirt = 0.4 * pow(clamp(1.0 - tt, 0.0, 1.0), 1.6);
      v = m.w * max(col * (0.97 + 0.03 * fn(q / 8.0)), skirt);
      slope = 1.0;
      if (v > mh) mf = 1.0;
    } else if (iMark == 3) {
      vec2 e2 = d / vec2(m.z, m.z * 0.35);
      float tt = length(e2) + (ffbm(q / 30.0, 3) - 0.5) * 0.3;
      float wall = 1.0 - smoothstep(0.82, 0.95, tt);
      v = m.w * wall * (1.0 - 0.25 * tt * tt) + (fn(q / 12.0) - 0.5) * 8.0 * wall;
      slope = 0.3;
      if (v > mh) mf = wall;
    } else if (iMark == 4) {
      float ang = atan(d.y, d.x);
      float facet = 0.8 + 0.2 * cos(ang * 5.0 + m.x);
      float tt = clamp(1.0 - t / facet, 0.0, 1.0);
      v = m.w * pow(tt, 1.6);
      slope = 2.0;
      if (v > mh) mf = tt;
    }
    if (v > mh) {
      mh = v;
      mg = -d / max(len, 1e-3) * slope;
    }
  }
  float onMark = 0.0;
  if (mh > h - 10.0) {
    onMark = smoothstep(h - 10.0, h + 15.0, mh);
    g = mix(g, mg, onMark);
    h = smax(h, mh, 12.0);
    feat = iMark == 1 ? max(0.001, mf) * onMark : mf * onMark;
  }

  float rough = iKind == 1 ? 0.3 : iKind == 3 ? 0.25 : iKind == 2 ? 0.35 : iKind == 4 ? 0.6 : 1.0;
  if (iMark == 3) rough *= 1.0 - onMark * 0.8;
  if (iMark == 4) rough *= 1.0 - onMark * 0.7;
  if (iMark == 1) rough *= 1.0 - onMark * 0.35;
  float rel = clamp(h / A, 0.0, 1.2);

  if (iKind == 0 || iKind == 5 || iKind == 6 || iKind == 4) {
    // Ridged crags over the mass.
    vec2 rp = q / (190.0 * sc);
    float v = 0.0, a = 0.5, wgt = 1.0;
    for (int i = 0; i < 4; i++) {
      float n = 1.0 - abs(fn(rp) * 2.0 - 1.0);
      n *= n;
      v += n * a * wgt;
      wgt = clamp(n * 1.6, 0.2, 1.0);
      rp = ROT * rp * 2.1 + 7.3;
      a *= 0.5;
    }
    h += (v - 0.28) * A * 0.3 * rough * smoothstep(0.0, 0.5, rel);
  } else if (iKind != 2) {
    h += (ffbm(q / (120.0 * sc), 4) - 0.5) * A * 0.35 * smoothstep(-0.1, 0.4, rel);
  }

  // Erosion.
  float slope = length(g);
  float f = 1.0 / (70.0 * sc);
  float a = A * 0.06 * rough * smoothstep(0.05, 0.6, slope);
  vec2 gd = g;
  for (int i = 0; i < 4; i++) {
    vec2 perp = vec2(gd.y, -gd.x) / max(length(gd), 0.25);
    vec3 er = gullies(q * f + float(i) * 17.0, perp * 0.7);
    // Sharpen crests and round the gully floors.
    float sharp = 1.0 - 2.0 * sqrt(clamp(0.5 - 0.5 * er.x, 0.0, 1.0));
    h += mix(er.x, sharp, 0.5) * a;
    gul += er.x * (i < 2 ? 0.5 : 0.25);
    gd += er.yz * 0.45 * max(slope, 0.3);
    f *= 2.0;
    a *= 0.5;
  }

  if (iKind == 2 || (iMark == 2 && onMark > 0.0)) {
    // Ledges along the strata.
    float st = 16.0 * sc + 6.0;
    float u = h / st;
    float fl = fract(u);
    float stepped = (floor(u) + smoothstep(0.35, 0.75, fl)) * st;
    h = mix(h, stepped, 0.35 * smoothstep(5.0, 30.0, h));
    h += (ffbm(q / 10.0, 2) - 0.5) * 3.0;
  }
  if (iKind == 3 && iLayer > 0) {
    float st = 8.0 + float(iLayer) * 3.0;
    float u = h / st;
    float fl = fract(u);
    h = mix(h, (floor(u) + smoothstep(0.55, 1.0, fl)) * st, 0.8);
  }
  if (iKind == 6) h = max(h, -30.0);
  else h = max(h, 0.0) + (ffbm(q / 200.0, 2) - 0.5) * 16.0;

  // The ground falls away toward the viewer.
  float front = smoothstep(uShape.y * 0.5, uField.y + uField.w, p.y);
  if (iKind != 6) h -= front * front * 60.0;
  h = mix(h, min(h, -30.0), cut);
  if (iSea == 2) {
    // A broken coast: headlands with open bays between them.
    float land = smoothstep(0.4, 0.62, fn(vec2(q.x / 420.0 + float(iLayer) * 5.3, 1.7 + q.y / 900.0)) + (ffbm(q / 60.0, 2) - 0.5) * 0.12);
    h = mix(-30.0, h, land);
  }

  float forest = 0.0;
  if (uForest > 0.0) {
    forest = smoothstep(0.45, 0.55, ffbm(q / 110.0 + 50.0, 3) + uForest - 0.5 + (iKind == 6 ? 0.2 : 0.0));
    forest *= 1.0 - smoothstep(1.0, 1.8, slope);
    forest *= 1.0 - onMark;
    if (uWater > -1000.0) forest *= smoothstep(uWater + 5.0, uWater + 10.0, h);
    if (iKind != 6) forest *= 1.0 - smoothstep(0.55, 0.8, rel) * (iKind == 0 ? 1.0 : 0.3);
  }
  return vec4(h, gul, feat, forest);
}

void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 p = uField.xy + uv * uField.zw;
  outColor = field(p);
}
`

const SAMPLE = `
uniform sampler2D uH;
vec2 fuv(vec2 p) { return (p - uField.xy) / uField.zw; }
vec4 Hs(vec2 p) { return textureLod(uH, fuv(p), 0.0); }
float surf(vec2 p) { return max(Hs(p).r, uWater); }
`

/** Cast shadows and occlusion over the height field. */
export const SHADE_FRAG = `${BAKE_HEAD}${COMMON}${SAMPLE}
uniform vec3 uL;
void main() {
  vec2 p = uField.xy + gl_FragCoord.xy / uRes * uField.zw;
  float h = surf(p);
  vec2 dir = normalize(uL.xz);
  float rise = uL.y / length(uL.xz);
  float sh = 1.0;
  float t = 3.0;
  for (int i = 0; i < 28; i++) {
    float d = h + 1.0 + t * rise - surf(p + dir * t);
    sh = min(sh, clamp(0.5 + d / (t * 0.12 + 1.0), 0.0, 1.0));
    t = t * 1.17 + 1.0;
  }
  float occ = 0.0;
  for (int i = 0; i < 8; i++) {
    float a = float(i) * 0.7854 + 0.3;
    vec2 o = vec2(cos(a), sin(a));
    float m = 0.0;
    for (int j = 1; j <= 3; j++) {
      float r = float(j * j) * 9.0 * uShape.z + 4.0;
      m = max(m, (surf(p + o * r) - h) / r);
    }
    occ += m / sqrt(1.0 + m * m);
  }
  outColor = vec4(sh, 1.0 - occ / 8.0, 0.0, 1.0);
}
`

/** Lowest screen row reached by the skyline in each column, packed into two bytes. */
export const CREST_FRAG = `${BAKE_HEAD}${COMMON}${SAMPLE}
void main() {
  float x = uField.x + gl_FragCoord.x / uRes.x * uField.z;
  float best = 1e4;
  for (int i = 0; i < 96; i++) {
    float z = uField.y + (float(i) + 0.5) / 96.0 * uField.w;
    best = min(best, uBaseY - surf(vec2(x, z)) + z * uShape.w);
  }
  float v = clamp((best + 400.0) / 1200.0, 0.0, 1.0) * 255.0;
  outColor = vec4(floor(v) / 255.0, fract(v), 0.0, 1.0);
}
`

const PROJECT = `
vec4 project(vec3 w) {
  float sy = uBaseY - w.y + w.z * uShape.w;
  vec2 n = (vec2(w.x, sy) - uView.xy) / uView.zw;
  float depth = -(w.z + w.y * uShape.w) / 2000.0;
  return vec4(n.x * 2.0 - 1.0, 1.0 - n.y * 2.0, depth, 1.0);
}
`

export const MESH_VERT = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
${COMMON}${SAMPLE}${PROJECT}
uniform int iCols;
uniform int iRows;
uniform vec4 uGrid; // x0, z0, stepX, stepZ
out vec3 vW;
void main() {
  int quad = gl_VertexID / 6;
  int c = gl_VertexID - quad * 6;
  ivec2 o = c == 0 ? ivec2(0, 0) : c == 1 ? ivec2(1, 0) : c == 2 ? ivec2(0, 1) : c == 3 ? ivec2(1, 0) : c == 4 ? ivec2(1, 1) : ivec2(0, 1);
  int gx = quad - (quad / iCols) * iCols + o.x;
  // Front to back, so hidden ground is rejected before shading.
  int gz = iRows - 1 - quad / iCols + o.y;
  vec2 p = uGrid.xy + vec2(float(gx), float(min(gz, iRows - 1))) * uGrid.zw;
  float h = surf(p);
  vW = vec3(p.x, h, p.y);
  gl_Position = project(vW);
  // A skirt closes the near edge.
  if (gz >= iRows) gl_Position.y = -1.5;
}
`

export const MESH_FRAG = `${BAKE_HEAD}${COMMON}${NOISE}${SAMPLE}
uniform sampler2D uS;
uniform vec3 uL;
uniform vec3 uDark;
uniform vec3 uBody;
uniform vec3 uLit;
uniform vec3 uFoot;
uniform vec3 uGlow;
uniform vec3 uSnowLit;
uniform vec3 uSnowDark;
uniform vec3 uLeaf;
uniform vec3 uLeaf2;
uniform vec3 uAlt;
uniform vec4 uLook;  // snow line, glow kind, forest, air
uniform vec2 uHaze;  // top and bottom of the foot haze
uniform vec3 uSeaA;  // water over the shallows
uniform vec3 uSeaB;
uniform vec3 uSeaC;  // deep water
uniform vec3 uSeaFar;
uniform vec3 uMist;
uniform float uTexel;
in vec3 vW;

vec3 ramp(float l) {
  return l < 0.5 ? mix(uDark, uBody, l * 2.0) : mix(uBody, uLit, (l - 0.5) * 2.0);
}

void main() {
  vec2 p = vW.xz;
  vec4 H = Hs(p);
  vec2 q = wrapX(p);
  float A = uShape.x;
  float sy = uView.y + fragTop().y / uRes.y * uView.w;
  vec2 S = textureLod(uS, fuv(p), 0.0).rg;
  vec3 col;
  float emit = 0.0;

  bool sea = uWater > -1000.0;
  if (H.r < uWater) {
    // Water: pale over the shallows, deeper offshore.
    float dep = uWater - H.r;
    float far = clamp((p.y - uField.y) / uField.w, 0.0, 1.0);
    float reef = ffbm(q / vec2(60.0, 30.0), 3);
    col = mix(uSeaA, uSeaB, smoothstep(1.0, 10.0, dep + (reef - 0.5) * 8.0));
    col = mix(col, uSeaC, smoothstep(8.0, 26.0, dep + (reef - 0.5) * 14.0) * 0.8);
    col = mix(mix(uFoot, uSeaFar, 0.5), col, smoothstep(0.0, 0.3, far));
    float w1 = fn(vec2(q.x / 22.0, q.y / 3.0));
    float w2 = fn(vec2(q.x / 7.0, q.y / 1.6) + 30.0);
    col *= 0.95 + 0.1 * w1;
    float glint = smoothstep(0.78, 0.95, w1 * 0.5 + w2 * 0.6);
    col = mix(col, vec3(1.0, 0.98, 0.92), glint * 0.55 * S.r);
    float foam = 1.0 - smoothstep(0.3, 1.6 + w2, dep);
    foam = max(foam, (1.0 - smoothstep(0.0, 0.5, abs(dep - 3.5 - w1 * 1.5))) * 0.4);
    col = mix(col, vec3(1.0), foam * 0.85);
    col *= 0.8 + 0.2 * S.r;
    col = mix(col, uFoot, smoothstep(uHaze.y - 80.0, uHaze.y, sy));
    float a = iLayer > 1 ? smoothstep(0.0, 0.12, far) : 1.0;
    outColor = vec4(col * a, a);
    return;
  }

  float e = uTexel;
  float hx = Hs(p + vec2(e, 0.0)).r - Hs(p - vec2(e, 0.0)).r;
  float hz = Hs(p + vec2(0.0, e)).r - Hs(p - vec2(0.0, e)).r;
  vec3 n = normalize(vec3(-hx, 2.0 * e, -hz));
  float sc = uShape.z;
  // Fine surface breakup, stretched down the fall line.
  vec2 sp = vec2(q.x + q.y * 0.7, vW.y);
  float det = ffbm(sp / (9.0 * sc + 2.0), 3);
  float det2 = ffbm(sp / (9.0 * sc + 2.0) + vec2(0.35, 0.35), 3);
  float bump = iKind == 1 || iKind == 3 ? 0.3 : 0.7;
  vec3 nb = normalize(n + vec3(det - det2, (det2 - 0.5) * 0.5, det - 0.5) * bump);

  float lam = max(dot(nb, uL), 0.0);
  float light = lam * S.r;
  float ao = S.g;
  float rel = vW.y / A;
  float steep = 1.0 - n.y;
  float l = clamp(0.1 + light * (iKind == 1 || iKind == 3 ? 1.0 : 1.2) + (ao - 0.8) * 0.6, 0.0, 1.0);
  l = mix(l, smoothstep(0.1, 0.9, l), 0.5);
  col = ramp(l);
  col *= 0.93 + 0.14 * det;
  float broad = ffbm(q / 70.0, 3);

  if (iKind == 2) {
    float st = vW.y / (9.0 * sc + 4.0) + broad * 1.5;
    float band = fn(vec2(st, 3.0)) ;
    float fine = fn(vec2(st * 4.0, 9.0));
    col = mix(col, col * vec3(1.12, 0.95, 0.85), smoothstep(0.4, 0.7, band));
    col *= 0.86 + 0.24 * band + 0.1 * fine;
    float varnish = ffbm(vec2(sp.x / 5.0, vW.y / 60.0), 2);
    col *= 1.0 - smoothstep(0.5, 0.75, varnish) * 0.15 * steep;
    if (iSea == 1) {
      // Ice cliffs: fluted faces, blue in the seams and glowing at the waterline.
      col = ramp(l) * (0.94 + 0.12 * det);
      float flute = fn(vec2(sp.x / 3.5, vW.y / 50.0));
      float seam = fn(vec2(vW.y / 5.0 + broad * 2.0, 5.0));
      col *= 0.9 + 0.16 * flute + 0.06 * seam;
      col = mix(col, vec3(0.3, 0.68, 0.9), smoothstep(0.55, 0.8, flute) * 0.4 * steep);
      col = mix(col, vec3(0.5, 0.92, 0.96), (1.0 - smoothstep(0.0, 9.0, vW.y - uWater)) * 0.55);
    }
  } else if (iKind == 1 || iKind == 3 || iKind == 6 || (iKind == 0 && (iLayer >= 2 || iSea == 2))) {
    // Meadows and bare rock.
    float grass = (1.0 - smoothstep(0.35, 0.6, steep + (broad - 0.5) * 0.4));
    vec3 alt = uAlt * (0.55 + 0.75 * l);
    col = mix(col, mix(col, alt, 0.5), grass * smoothstep(0.35, 0.65, broad));
    if (iKind == 3 && iLayer > 0) {
      float st = 8.0 + float(iLayer) * 3.0;
      float fl = fract(vW.y / st);
      col *= 0.9 + 0.2 * smoothstep(0.5, 1.0, fl);
      col = mix(col, uLit, (1.0 - smoothstep(0.0, 0.12, fl)) * 0.25);
    }
    if (iKind == 6) {
      float sand = 1.0 - smoothstep(uWater + 2.0, uWater + 6.0 + det * 3.0, vW.y);
      col = mix(col, mix(vec3(0.75, 0.72, 0.62), vec3(1.0, 0.95, 0.8), l), sand);
    }
  } else {
    // Strata and scree.
    float strata = fn(vec2(vW.y / 7.0 + q.x / 60.0 + broad * 3.0, 1.0));
    col *= 0.94 + 0.12 * strata;
    col = mix(col, mix(uDark, uAlt, l), smoothstep(0.45, 0.7, broad) * 0.3);
  }

  // Forest floor under the trees.
  if (H.a > 0.01) {
    float cn = fn(q / 3.0);
    vec3 leaf = mix(uLeaf, uLeaf2, smoothstep(0.45, 0.6, ffbm(q / 40.0 + 9.0, 2)));
    vec3 fc = mix(leaf * 0.55 + uDark * 0.3, leaf * 1.1 + uLit * 0.15, l) * (0.8 + 0.4 * cn);
    col = mix(col, mix(fc, uBody, uLook.w), smoothstep(0.2, 0.7, H.a + (cn - 0.5) * 0.4) * 0.85);
  }

  if (sea && iKind != 6 && iSea != 1) {
    // Wet rock along the shore.
    float shore = 1.0 - smoothstep(uWater + 1.0, uWater + 4.0 + det * 4.0, vW.y);
    vec3 rockC = iSea == 2 ? mix(vec3(0.07, 0.06, 0.08), vec3(0.34, 0.29, 0.27), l) : mix(vec3(0.36, 0.31, 0.27), vec3(0.86, 0.77, 0.63), l);
    col = mix(col, rockC, shore);
  }

  // Snow settles on gentler ground and runs down the gullies.
  if (uLook.x < 5.0) {
    float line = rel - uLook.x - H.g * 0.12 + (broad - 0.5) * 0.3 + (det - 0.5) * 0.12;
    float hold = 1.0 - smoothstep(0.42, 0.62, steep + H.g * 0.15 + (det - 0.5) * 0.25 - max(line, 0.0) * 0.35);
    float s = smoothstep(0.0, 0.05, line) * hold;
    float sl = clamp(light * 1.6, 0.0, 1.0);
    vec3 sc2 = mix(uSnowDark * (0.85 + 0.2 * ao), uSnowLit, smoothstep(0.05, 0.7, sl));
    col = mix(col, sc2, s);
  }

  if (iMark == 3 && H.b > 0.05) {
    float cr = fn(vec2(sp.x / 4.0, vW.y / 30.0));
    vec3 ice = mix(vec3(0.25, 0.55, 0.75), vec3(0.75, 0.95, 1.0), clamp(l * 0.9 + (cr - 0.5) * 0.6, 0.0, 1.0));
    ice = mix(ice, uSnowLit, smoothstep(0.6, 0.8, n.y));
    col = mix(col, mix(ice, uBody, 0.2), smoothstep(0.05, 0.4, H.b));
  }

  int glowKind = int(uLook.y + 0.5);
  vec3 glowC = vec3(0.0);
  if (glowKind == 1) {
    // Lava follows the gullies.
    float flow = smoothstep(0.45, 0.75, -H.g + (det - 0.5) * 0.3) * smoothstep(0.5, 0.62, ffbm(q / 90.0 + 3.0, 2));
    if (iMark == 1 && H.b > 0.0) {
      for (int k = 0; k < 8; k++) {
        vec4 m = uMarks[k];
        if (m.z <= 0.0) continue;
        vec2 d = p - m.xy;
        float t = length(d) / m.z;
        if (t > 1.0) continue;
        float ang = atan(d.y, d.x);
        float river = fn(vec2(ang * 4.0 + m.x + t * 1.5, t * 5.0));
        float rv = 1.0 - smoothstep(0.0, 0.03 + 0.03 * (1.0 - t), abs(river - 0.5) + (det - 0.5) * 0.04);
        rv *= smoothstep(0.35, 0.6, fn(vec2(ang * 2.0 + m.x, 7.0))) * (1.0 - smoothstep(0.5, 0.9, t));
        float crater = (1.0 - smoothstep(0.08, 0.14 + det * 0.03, t)) * (0.6 + 0.4 * det);
        flow = max(flow * 0.3, max(rv, crater));
        col += vec3(1.0, 0.35, 0.08) * (1.0 - smoothstep(0.1, 0.4, t)) * 0.25;
      }
    } else if (iLayer == 0) flow *= 0.3;
    emit = flow;
    glowC = mix(vec3(1.0, 0.3, 0.05), vec3(1.0, 0.8, 0.35), smoothstep(0.5, 1.0, flow));
  } else if (glowKind == 2) {
    float v = smoothstep(0.5, 0.8, -H.g) * smoothstep(0.45, 0.6, ffbm(q / 80.0, 2));
    vec3 hue = mix(vec3(0.25, 1.0, 0.88), vec3(0.75, 0.45, 1.0), smoothstep(0.45, 0.55, broad));
    float rim = pow(1.0 - max(dot(n, normalize(vec3(0.0, uShape.w, 1.0))), 0.0), 3.0);
    float tip = iMark == 4 ? smoothstep(0.2, 1.0, H.b) * (0.4 + 0.6 * smoothstep(0.4, 0.7, fn(vec2(sp.x / 3.0, vW.y / 40.0)))) : 0.0;
    tip = max(tip, iMark == 4 ? smoothstep(0.75, 1.0, H.b) : 0.0);
    col += hue * rim * 0.25;
    col = mix(col, col + hue * 0.12, step(0.01, H.b));
    emit = max(v * 0.8, tip * (0.5 + 0.5 * det));
    glowC = mix(hue, vec3(1.0), tip * tip * 0.5);
  } else if (glowKind == 3) {
    emit = smoothstep(0.6, 0.85, -H.g) * smoothstep(0.55, 0.65, ffbm(q / 80.0, 2)) * 0.5;
    glowC = vec3(0.55, 0.8, 1.0);
  }

  // Rim of light where slopes turn toward the sun.
  col += uGlow * pow(max(dot(n, uL), 0.0), 4.0) * S.r * 0.08;

  // Air thickens with distance through the range and pools in the valleys.
  float back = 1.0 - clamp((p.y - uField.y) / uField.w, 0.0, 1.0);
  float valley = (1.0 - smoothstep(-0.05, 0.4, rel)) * (iKind == 4 ? 0.12 : 0.22);
  float mist = ffbm(vec2(q.x / 160.0, sy / 30.0), 3);
  float air = clamp(valley * (0.6 + 0.8 * mist) + back * (iKind == 4 ? 0.08 : 0.14), 0.0, 0.8);
  if (sea) air *= 0.3;
  col = mix(col, uMist, air);
  col = mix(col, glowC, emit * (1.0 - air * 0.5));
  float hzT = clamp((sy - uHaze.x) / (uHaze.y - uHaze.x), 0.0, 1.0);
  float foot = hzT < 0.45 ? hzT * 0.8 : mix(0.36, 1.0, smoothstep(0.45, 0.97, hzT));
  if (sea) foot = smoothstep(uHaze.y - 80.0, uHaze.y, sy);
  col = mix(col, uFoot, foot * (1.0 - emit * 0.4 * (1.0 - hzT)));
  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`

const TREE = `
uniform vec4 uTrees; // x0, z0, spacing, size
uniform int iTreeCols;
uniform int iTreeKind; // 0 pine, 1 round, 2 mixed
`

export const TREE_VERT = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
${COMMON}${SAMPLE}${PROJECT}${TREE}
uniform sampler2D uGrain;
uniform sampler2D uS;
out vec2 vQ;
out vec4 vT; // light, random, kind, fade
out float vY;
out vec3 vN;
out float vRel;
void main() {
  int id = gl_VertexID / 6;
  int c = gl_VertexID - id * 6;
  vec2 o = vec2((c == 1 || c == 3 || c == 4) ? 1.0 : 0.0, (c == 2 || c == 4 || c == 5) ? 1.0 : 0.0);
  vec2 cell = floor(uTrees.xy / uTrees.z) + vec2(float(id - (id / iTreeCols) * iTreeCols), float(id / iTreeCols));
  vec4 r = texelFetch(uGrain, ivec2(mod(cell, 256.0)), 0);
  vec2 p = (cell + r.xy) * uTrees.z;
  vec4 H = Hs(p);
  float inside = step(uField.y + 4.0, p.y) * step(p.y, uField.y + uField.w - 4.0);
  if (H.a * inside < 0.25 + r.z * 0.6) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vQ = vec2(0.0); vT = vec4(0.0); vY = 0.0; vN = vec3(0.0, 1.0, 0.0); vRel = 0.0;
    return;
  }
  float kind = iTreeKind == 2 ? step(0.7, r.w) : float(iTreeKind);
  float s = uTrees.w * (0.7 + 0.6 * fract(r.w * 7.31));
  float wdt = kind > 0.5 ? s * 0.5 : s * 0.3;
  vec2 S = textureLod(uS, fuv(p), 0.0).rg;
  float e = 6.0;
  vec3 n = normalize(vec3(Hs(p - vec2(e, 0.0)).r - Hs(p + vec2(e, 0.0)).r, 2.0 * e, Hs(p - vec2(0.0, e)).r - Hs(p + vec2(0.0, e)).r));
  vQ = vec2(o.x * 2.0 - 1.0, o.y);
  vec3 w = vec3(p.x + vQ.x * wdt, H.r - s * 0.12 + o.y * s, p.y);
  vT = vec4(S.r, fract(r.x * 13.7 + r.y * 3.1), kind, S.g);
  vN = n;
  vY = uBaseY - w.y + w.z * uShape.w;
  vRel = H.r / uShape.x;
  gl_Position = project(w);
  gl_Position.z -= 0.004;
}
`

export const TREE_FRAG = `${BAKE_HEAD}${COMMON}${FAST_NOISE}${TREE}
uniform vec3 uL;
uniform vec3 uDark;
uniform vec3 uBody;
uniform vec3 uLit;
uniform vec3 uFoot;
uniform vec3 uLeaf;
uniform vec3 uLeaf2;
uniform vec3 uSnowLit;
uniform vec4 uLook;
uniform vec2 uHaze;
uniform float uSnowy;
in vec2 vQ;
in vec4 vT;
in float vY;
in vec3 vN;
in float vRel;
void main() {
  vec2 q = vQ;
  float a;
  vec3 n;
  float tex = fn(q * vec2(3.0, 6.0) + vT.y * 90.0);
  if (vT.z > 0.5) {
    vec2 c = vec2(q.x, (q.y - 0.58) / 0.42);
    float lump = fn(c * 2.5 + vT.y * 50.0);
    float d = length(c) + (lump - 0.5) * 0.45;
    a = d < 0.92 ? 1.0 : 0.0;
    if (abs(q.x) < 0.1 && q.y < 0.4) a = 1.0;
    n = normalize(vec3(c.x, c.y + 0.2, 0.8) + (tex - 0.5) * 0.8);
  } else {
    float tier = fract(q.y * 4.0 + 0.2);
    float wdt = (1.0 - q.y) * (0.75 + 0.35 * (1.0 - tier)) + 0.04;
    a = abs(q.x) < wdt * (0.9 + 0.2 * tex) && q.y > 0.08 ? 1.0 : 0.0;
    if (abs(q.x) < 0.1 && q.y < 0.2) a = 1.0;
    n = normalize(vec3(q.x / max(wdt, 0.1), 0.5 + (1.0 - tier) * 0.3, 0.7));
  }
  if (a < 0.5) discard;
  float ground = 0.45 + 0.75 * max(dot(vN, uL), 0.0);
  float l = clamp(max(dot(n, uL), 0.0) * mix(0.25, 1.0, vT.x) * ground * 1.3, 0.0, 1.0);
  vec3 leaf = vT.y < 0.45 || (iTreeKind == 2 && vT.z > 0.5) ? uLeaf2 : uLeaf;
  leaf *= 0.85 + 0.3 * fract(vT.y * 5.3);
  vec3 col = mix(leaf * 0.5 + uDark * 0.35, leaf * 1.15 + uLit * 0.2, l);
  col *= 0.75 + 0.25 * q.y;
  if (uSnowy > 0.0) col = mix(col, uSnowLit * (0.7 + 0.3 * l), smoothstep(0.55, 0.8, n.y + (tex - 0.5) * 0.5) * uSnowy);
  col = mix(col, uBody, uLook.w);
  bool sea = uWater > -1000.0;
  float valley = sea ? 0.05 : (1.0 - smoothstep(-0.05, 0.45, vRel)) * 0.3;
  col = mix(col, uFoot, valley);
  float hzT = clamp((vY - uHaze.x) / (uHaze.y - uHaze.x), 0.0, 1.0);
  float foot = hzT < 0.45 ? hzT * 0.8 : mix(0.36, 1.0, smoothstep(0.45, 0.97, hzT));
  if (sea) foot = smoothstep(uHaze.y - 80.0, uHaze.y, vY);
  outColor = vec4(clamp(mix(col, uFoot, foot), 0.0, 1.0), 1.0);
}
`
