// Draws the Craterfall logo and exports every brand asset.
// Usage: CHROME_PATH=/path/to/chrome npm run brand
//        node scripts/brand.mjs --svg-only   (skip the PNG exports)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { crc32, deflateSync, inflateSync } from 'node:zlib'
import { chromium } from 'playwright-core'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const out = (p, data) => {
  mkdirSync(dirname(join(root, p)), { recursive: true })
  writeFileSync(join(root, p), data)
}

const n = (v) => +v.toFixed(1)
const pt = ([x, y]) => `${n(x)} ${n(y)}`
const poly = (pts) => `M${pts.map(pt).join('L')}Z`
const rad = (a) => (a * Math.PI) / 180
const polar = (cx, cy, r, a) => [cx + r * Math.cos(rad(a)), cy + r * Math.sin(rad(a))]
const stops = (list) => list.map(([o, c, a = 1]) => `<stop offset="${o}" stop-color="${c}"${a < 1 ? ` stop-opacity="${a}"` : ''}/>`).join('')
const lin = (id, x1, y1, x2, y2, list) => `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${n(x1)}" y1="${n(y1)}" x2="${n(x2)}" y2="${n(y2)}">${stops(list)}</linearGradient>`
const glow = (id, cx, cy, r, list) => `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${n(cx)}" cy="${n(cy)}" r="${n(r)}">${stops(list)}</radialGradient>`
const svg = (w, h, body, box = `0 0 ${n(w)} ${n(h)}`) => `<svg xmlns="http://www.w3.org/2000/svg" width="${n(w)}" height="${n(h)}" viewBox="${box}">${body}</svg>\n`

/* ---------- Mark: a crater rim shaped as a C, with a shell falling into it ---------- */

const CX = 480
const CY = 560
const FALL = -45 // Direction the shell comes from, in degrees.
const OPEN = 52 // Half the angle of the opening in the rim.

/** Point in the shell's frame: `u` along its tail, `v` across it. */
const axis = (u, v = 0) => [CX + u * Math.cos(rad(FALL)) - v * Math.sin(rad(FALL)), CY + u * Math.sin(rad(FALL)) + v * Math.cos(rad(FALL))]

/**
 * The open rim between an outer circle and an inner circle shifted `shift`
 * units toward the opening. Both ends are cut along the same rays.
 */
function ring(outer, inner, shift = 0) {
  const a0 = FALL + OPEN
  const a1 = FALL + 360 - OPEN
  const o = []
  const i = []
  for (let k = 0; k <= 90; k++) {
    const a = a0 + ((a1 - a0) * k) / 90
    o.push(polar(CX, CY, outer, a))
    // Distance from the center to the shifted inner circle along this ray.
    const t = rad(a - FALL)
    const d = shift * Math.cos(t) + Math.sqrt(inner * inner - (shift * Math.sin(t)) ** 2)
    i.push(polar(CX, CY, d, a))
  }
  return poly([...o, ...i.reverse()])
}

const drop = (r, len) => `M0 ${-r}C${n(len * 0.4)} ${-r} ${n(len * 0.72)} ${n(-r * 0.45)} ${len} 0C${n(len * 0.72)} ${n(r * 0.45)} ${n(len * 0.4)} ${r} 0 ${r}A${r} ${r} 0 0 1 0 ${-r}Z`

function mark({ simple = false, id = 'm' } = {}) {
  const R = 340
  const r = simple ? 196 : 190
  const head = simple ? 120 : 100
  const len = simple ? 420 : 460
  const at = simple ? 30 : 24
  const rim = ring(R, r)
  const steel = ring(R, r + (simple ? 40 : 44), simple ? 26 : 36)
  const [gx, gy] = axis(-110)
  const [hx, hy] = axis(at)
  const defs = [
    lin(`${id}-rim`, CX - 220, CY - 300, CX + 200, CY + 340, [[0, '#ffffff'], [0.55, '#e4e9f1'], [1, '#a9b3c5']]),
    lin(`${id}-wall`, ...axis(-r), ...axis(140), [[0, '#ff5a24'], [0.6, '#ff8a35'], [1, '#ffc247']]),
    glow(`${id}-pit`, gx, gy, r * 1.3, [[0, '#ff6a2a', 0.75], [0.55, '#c2411a', 0.3], [1, '#c2411a', 0]]),
    lin(`${id}-tail`, -head, 0, len, 0, [[0, '#ffd36a'], [0.3, '#ff9a3a'], [0.65, '#f55a24'], [1, '#d8341a']]),
    lin(`${id}-core`, -head * 0.6, 0, len * 0.6, 0, [[0, '#ffffff'], [0.45, '#fff0b0'], [1, '#ffb347']]),
  ].join('')
  const pit = simple ? '' : `<circle cx="${CX}" cy="${CY}" r="${r + 14}" fill="url(#${id}-pit)"/>`
  const lip =
    (simple ? '' : [24, 16, 8].map((d) => `<path d="${rim}" transform="translate(0 ${d})" fill="#4a5466"/>`).join('')) +
    `<path d="${rim}" fill="${simple ? '#ff7a35' : `url(#${id}-wall)`}"/>` +
    `<path d="${steel}" fill="${simple ? '#f4f6fa' : `url(#${id}-rim)`}"/>`
  const shell = `<g transform="translate(${n(hx)} ${n(hy)}) rotate(${FALL})"><path d="${drop(head, len)}" fill="url(#${id}-tail)"/><path d="${drop(n(head * 0.58), n(len * 0.6))}" fill="url(#${id}-core)"/></g>`
  return { defs, pit, lip, shell }
}

const MARK_BOX = [112, 200, 740, 740]
const markBody = (m) => m.pit + m.lip + m.shell

function icon({ scale = 1, round = 0, simple = false } = {}) {
  const m = mark({ simple })
  const s = simple ? 1.14 : scale * 1.06
  const [bx, by, bw] = MARK_BOX
  const place = `translate(512 512) scale(${s}) translate(${-(bx + bw / 2)} ${-(by + bw / 2)})`
  const stars = simple
    ? ''
    : [[170, 180, 6], [300, 110, 4], [110, 320, 4], [900, 600, 5], [860, 420, 3.5], [420, 150, 3.5]]
        .map(([x, y, z]) => `<circle cx="${x}" cy="${y}" r="${z}" fill="#cfe3ff" opacity=".75"/>`)
        .join('')
  const defs =
    lin('sky', 0, 0, 0, 1024, simple ? [[0, '#24365e'], [1, '#1a1630']] : [[0, '#16264a'], [0.55, '#261c3a'], [1, '#0e0d18']]) +
    glow('halo', 500, 560, 560, [[0, '#ff6a2a', 0.8], [0.5, '#d8401a', 0.3], [1, '#d8401a', 0]]) +
    lin('ridge', 0, 780, 0, 1024, [[0, '#3a2230'], [1, '#0e0d18']]) +
    m.defs
  const ridges = simple
    ? ''
    : `<path d="M0 760L120 690L230 740L360 660L520 760L680 680L800 730L920 650L1024 710V1024H0Z" fill="#33243c" opacity=".85"/>` +
      `<path d="M0 880L160 820L300 870L470 800L640 880L820 810L1024 860V1024H0Z" fill="url(#ridge)"/>`
  const clip = round ? `<clipPath id="tile"><rect width="1024" height="1024" rx="${round}"/></clipPath>` : ''
  return svg(
    1024,
    1024,
    `<defs>${defs}${clip}</defs><g${round ? ' clip-path="url(#tile)"' : ''}><rect width="1024" height="1024" fill="url(#sky)"/><rect width="1024" height="1024" fill="url(#halo)"/>${stars}${ridges}<g transform="${place}">${markBody(m)}</g></g>`,
  )
}

/* ---------- Wordmark: custom chamfered capitals, 100 units tall ---------- */

const GLYPHS = {
  C: { w: 76, d: [[[20, 0], [78, 0], [72, 25], [34, 25], [27, 32], [27, 68], [34, 75], [78, 75], [72, 100], [20, 100], [0, 80], [0, 20]]] },
  R: {
    w: 84,
    d: [
      [[0, 0], [66, 0], [82, 16], [82, 50], [70, 62], [86, 100], [57, 100], [44, 68], [27, 68], [27, 100], [0, 100]],
      [[27, 23], [27, 46], [51, 46], [56, 41], [56, 28], [51, 23]],
    ],
  },
  A: {
    w: 94,
    d: [
      [[31, 0], [63, 0], [94, 100], [66, 100], [61, 83], [33, 83], [28, 100], [0, 100]],
      [[37, 63], [57, 63], [47, 27]],
    ],
  },
  T: { w: 78, d: [[[0, 0], [78, 0], [78, 25], [52.5, 25], [52.5, 100], [25.5, 100], [25.5, 25], [0, 25]]] },
  E: { w: 68, d: [[[0, 0], [68, 0], [68, 24], [27, 24], [27, 39], [60, 39], [60, 61], [27, 61], [27, 76], [68, 76], [68, 100], [0, 100]]] },
  F: { w: 66, d: [[[0, 0], [66, 0], [66, 25], [27, 25], [27, 42], [58, 42], [58, 65], [27, 65], [27, 100], [0, 100]]] },
  L: { w: 64, d: [[[0, 0], [27, 0], [27, 75], [64, 75], [64, 100], [0, 100]]] },
}
const KERN = { RA: 10, AT: 6, TE: 14, FA: 7, AL: 11, LL: 14 }
const TRACK = 17
const SLANT = 0.16
const DEPTH = 9

/** Lays out a word. `wide` stretches each letter and `size` scales the result. */
function setWord(word, { wide = 1, size = 1 } = {}) {
  let x = 0
  let d = ''
  for (let k = 0; k < word.length; k++) {
    const g = GLYPHS[word[k]]
    for (const loop of g.d) d += poly(loop.map(([gx, gy]) => [(x + gx * wide + (100 - gy) * SLANT) * size, gy * size]))
    x += g.w * wide + (k < word.length - 1 ? (KERN[word.slice(k, k + 2)] ?? TRACK) : 0)
  }
  return { d, flat: x * size, w: n((x + 100 * SLANT) * size), h: n(100 * size) }
}

const TONES = {
  steel: { face: [[0, '#ffffff'], [0.52, '#eef1f6'], [0.52, '#cfd6e1'], [1, '#aab4c4']], side: '#5f6a7d', edge: '#1d222c' },
  fire: { face: [[0, '#ffe08a'], [0.52, '#ffa23f'], [0.52, '#ff7a35'], [1, '#e8491f']], side: '#a3330f', edge: '#3a1206' },
}

function wordArt(word, tone, id) {
  const t = TONES[tone]
  const defs = lin(`${id}-face`, 0, 0, 0, word.h, t.face)
  const body =
    `<path d="${word.d}" transform="translate(0 ${DEPTH})" fill="${t.edge}" stroke="${t.edge}" stroke-width="8" stroke-linejoin="round"/>` +
    `<path d="${word.d}" fill="${t.edge}" stroke="${t.edge}" stroke-width="8" stroke-linejoin="round"/>` +
    [9, 6, 3].map((d) => `<path d="${word.d}" transform="translate(0 ${d})" fill="${t.side}"/>`).join('') +
    `<path d="${word.d}" fill="url(#${id}-face)"/>`
  return { defs, body }
}

const crater = setWord('CRATER')
const fall = setWord('FALL')
const JOIN = crater.flat + TRACK + 8

// Stacked, FALL grows and widens until it spans the same width as CRATER.
const BIG = 1.3
const natural = setWord('FALL', { size: BIG })
const stretched = setWord('FALL', { size: BIG, wide: 2 })
const fallBig = setWord('FALL', { size: BIG, wide: 1 + (crater.w - natural.w) / (stretched.w - natural.w) })
const LINE = 100 + DEPTH + 30

function words(stacked) {
  const a = wordArt(crater, 'steel', 'wa')
  const second = stacked ? fallBig : fall
  const b = wordArt(second, 'fire', 'wb')
  const [x, y] = stacked ? [0, LINE] : [JOIN, 0]
  return { defs: a.defs + b.defs, body: `<g>${a.body}</g><g transform="translate(${x} ${y})">${b.body}</g>`, w: x + second.w, h: y + second.h + DEPTH }
}

const PAD = 14
const framed = (l) => svg(l.w + PAD * 2, l.h + PAD * 2, `<defs>${l.defs}</defs><g transform="translate(${PAD} ${PAD})">${l.body}</g>`)

function placeMark(x, y, size) {
  const m = mark()
  const k = size / MARK_BOX[2]
  return { defs: m.defs, body: `<g transform="translate(${n(x)} ${n(y)}) scale(${+k.toFixed(4)}) translate(${-MARK_BOX[0]} ${-MARK_BOX[1]})">${markBody(m)}</g>` }
}

/** Mark beside the wordmark, on one line or stacked. */
function lockup(stacked) {
  const t = words(stacked)
  const size = stacked ? t.h * 1.08 : 240
  const gap = 48
  const m = placeMark(0, 0, size)
  return { w: size + gap + t.w, h: size, defs: m.defs + t.defs, body: `${m.body}<g transform="translate(${n(size + gap)} ${n((size - t.h) / 2)})">${t.body}</g>` }
}

/** Mark above the stacked wordmark, for the launch screen. */
function tower() {
  const t = words(true)
  const size = t.w * 0.56
  const m = placeMark((t.w - size) / 2, 0, size)
  return { w: t.w, h: size + 60 + t.h, defs: m.defs + t.defs, body: `${m.body}<g transform="translate(0 ${n(size + 60)})">${t.body}</g>` }
}

function socialSvg() {
  const W = 1200
  const H = 630
  let seed = 7
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const ridge = (base, amp, step) => {
    let d = `M0 ${H}L0 ${base}`
    for (let x = 0; x <= W + step; x += step * (0.6 + rnd() * 0.8)) d += `L${n(x)} ${n(base - rnd() * amp)}`
    return `${d}L${W} ${H}Z`
  }
  let stars = ''
  for (let k = 0; k < 70; k++) stars += `<circle cx="${n(rnd() * W)}" cy="${n(rnd() * 360)}" r="${n(0.6 + rnd() * 1.4)}" fill="#dbe8ff" opacity="${n(0.25 + rnd() * 0.6)}"/>`
  const tank = (x, y, flip, color) =>
    `<g transform="translate(${x} ${y}) scale(${flip ? -2 : 2} 2)"><path d="M4 -30L40 -52" stroke="#cfd6e1" stroke-width="7" stroke-linecap="round"/><path d="M-18 -22a20 17 0 0 1 40 0Z" fill="${color}"/><path d="M-36 -22H34L40 -12H-40Z" fill="${color}"/><path d="M-36 -22H34L36 -18H-38Z" fill="#fff" opacity=".25"/><rect x="-38" y="-14" width="76" height="16" rx="8" fill="#1b1f28"/>${[-26, -13, 0, 13, 26].map((c) => `<circle cx="${c}" cy="-6" r="4.5" fill="#596274"/>`).join('')}</g>`
  const l = lockup(false)
  const k = 1000 / l.w
  const top = 90
  const defs =
    lin('s-sky', 0, 0, 0, H, [[0, '#0d1428'], [0.5, '#2a1f3d'], [0.8, '#7a3328'], [1, '#c2552a']]) +
    glow('s-glow', 600, 540, 520, [[0, '#ff8a3a', 0.7], [0.5, '#e0481c', 0.25], [1, '#e0481c', 0]]) +
    glow('s-pit', 600, 560, 220, [[0, '#ffb347', 0.8], [1, '#ff6a2a', 0]]) +
    lin('s-ground', 0, 500, 0, H, [[0, '#2b2a36'], [1, '#0b0f18']]) +
    lin('s-lava', 0, 530, 0, 600, [[0, '#b8341a'], [0.6, '#ff7a35'], [1, '#ffd36a']]) +
    lin('s-arc', 290, 0, 600, 0, [[0, '#ff7a35', 0.1], [1, '#ffc247', 1]]) +
    l.defs
  const left = 'M0 520C100 505 220 505 320 520C400 532 460 545 500 540'
  const right = 'M700 540C740 545 800 532 880 520C980 505 1100 505 1200 520'
  const ground = `${left}C530 610 670 610 700 540${right.slice(8)}V${H}H0Z`
  const font = readFileSync(join(root, 'src/ios/fonts/outfit.woff2')).toString('base64')
  return svg(
    W,
    H,
    `<defs><style>@font-face{font-family:Outfit;font-weight:100 900;src:url(data:font/woff2;base64,${font})}</style>${defs}</defs>` +
      `<rect width="${W}" height="${H}" fill="url(#s-sky)"/>${stars}<rect width="${W}" height="${H}" fill="url(#s-glow)"/>` +
      `<path d="${ridge(480, 110, 90)}" fill="#4a2a3a" opacity=".7"/><path d="${ridge(520, 70, 70)}" fill="#2e2030"/>` +
      `<rect y="330" width="${W}" height="300" fill="url(#s-pit)"/>` +
      `<path d="M290 400Q470 290 600 560" fill="none" stroke="url(#s-arc)" stroke-width="6" stroke-dasharray="2 16" stroke-linecap="round"/>` +
      `<path d="M500 540C560 525 640 525 700 540C670 610 530 610 500 540Z" fill="url(#s-lava)"/>` +
      `<path d="${ground}" fill="url(#s-ground)"/>` +
      `<path d="M500 540C530 610 670 610 700 540" fill="none" stroke="#ffc247" stroke-width="6"/>` +
      `<path d="${left}${right}" fill="none" stroke="#6fae4f" stroke-width="9" stroke-linecap="round"/>` +
      tank(200, 512, false, '#ff7a45') +
      tank(1000, 512, true, '#3fb8ff') +
      `<g transform="translate(${n((W - l.w * k) / 2)} ${top}) scale(${+k.toFixed(4)})">${l.body}</g>` +
      `<text x="600" y="${n(top + l.h * k + 62)}" text-anchor="middle" font-family="Outfit, sans-serif" font-weight="700" font-size="30" letter-spacing="5" fill="#e6ebf3">391 WEAPONS · 10 VOLLEYS · HIGHEST SCORE WINS</text>`,
  )
}

/* ---------- Output ---------- */

const m = mark()
const art = {
  'mark.svg': svg(1024, 1024, `<defs>${m.defs}</defs>${markBody(m)}`, MARK_BOX.join(' ')),
  'app-icon.svg': icon(),
  'favicon.svg': icon({ simple: true, round: 220 }),
  'wordmark.svg': framed(words(false)),
  'wordmark-stacked.svg': framed(words(true)),
  'logo.svg': framed(lockup(false)),
  'logo-stacked.svg': framed(lockup(true)),
  'launch.svg': framed(tower()),
  'social.svg': socialSvg(),
}
for (const [name, s] of Object.entries(art)) out(`brand/${name}`, s)
out('public/icon.svg', art['favicon.svg'])

const half = (word, tone, id) => ({ ...wordArt(word, tone, id), d: word.d, w: word.w, h: word.h })
const client = {
  mark: { box: MARK_BOX.join(' '), ...m },
  crater: half(crater, 'steel', 'wa'),
  fall: half(fall, 'fire', 'wb'),
  fallBig: half(fallBig, 'fire', 'wc'),
  join: JOIN,
  line: LINE,
  depth: DEPTH,
}
out('src/client/brand-art.ts', `// Generated by scripts/brand.mjs. Edit the art there.\nexport const BRAND = ${JSON.stringify(client, null, 2)} as const\n`)

/* ---------- PNG export ---------- */

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data])
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([len, body, crc])
}

/** Rewrites an 8-bit RGBA PNG as RGB, since App Store icons may not carry alpha. */
function dropAlpha(png) {
  const head = png.subarray(16, 29)
  if (head[9] === 2) return png
  const w = head.readUInt32BE(0)
  const h = head.readUInt32BE(4)
  const parts = []
  for (let o = 8; o < png.length; ) {
    const len = png.readUInt32BE(o)
    if (png.toString('ascii', o + 4, o + 8) === 'IDAT') parts.push(png.subarray(o + 8, o + 8 + len))
    o += len + 12
  }
  const raw = inflateSync(Buffer.concat(parts))
  const stride = w * 4
  const px = Buffer.alloc(stride * h)
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)]
    for (let x = 0; x < stride; x++) {
      const i = y * stride + x
      const a = x >= 4 ? px[i - 4] : 0
      const b = y ? px[i - stride] : 0
      const c = x >= 4 && y ? px[i - stride - 4] : 0
      const p = a + b - c
      const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)]
      const pred = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][f]
      px[i] = (raw[y * (stride + 1) + 1 + x] + pred) & 255
    }
  }
  const rgb = Buffer.alloc((w * 3 + 1) * h)
  for (let y = 0; y < h; y++) {
    const row = y * (w * 3 + 1)
    rgb[row] = 1
    for (let x = 0; x < w * 3; x++) {
      const at = (j) => px[y * stride + ((j / 3) | 0) * 4 + (j % 3)]
      rgb[row + 1 + x] = (at(x) - (x >= 3 ? at(x - 3) : 0)) & 255
    }
  }
  const ihdr = Buffer.from(head)
  ihdr[9] = 2
  return Buffer.concat([png.subarray(0, 8), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(rgb, { level: 9 })), chunk('IEND', Buffer.alloc(0))])
}

/** Packs PNG images into one .ico file. */
function ico(images) {
  const head = Buffer.alloc(6 + 16 * images.length)
  head.writeUInt16LE(1, 2)
  head.writeUInt16LE(images.length, 4)
  let offset = head.length
  images.forEach(([size, png], k) => {
    const e = 6 + 16 * k
    head[e] = head[e + 1] = size
    head.writeUInt16LE(1, e + 4)
    head.writeUInt16LE(32, e + 6)
    head.writeUInt32LE(png.length, e + 8)
    head.writeUInt32LE(offset, e + 12)
    offset += png.length
  })
  return Buffer.concat([head, ...images.map(([, png]) => png)])
}

if (!process.argv.includes('--svg-only')) {
  const mac = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || (existsSync(mac) ? mac : '/usr/local/bin/google-chrome') })
  const page = await browser.newPage()
  const render = async (source, width, opaque = false) => {
    const [, , , vw, vh] = source.match(/viewBox="([\d.-]+) ([\d.-]+) ([\d.]+) ([\d.]+)"/).map(Number)
    const height = Math.round((width * vh) / vw)
    await page.setViewportSize({ width, height })
    await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block;width:${width}px;height:${height}px}</style>${source}`)
    await page.evaluate(() => document.fonts.ready)
    const png = await page.screenshot({ omitBackground: !opaque })
    return opaque ? dropAlpha(png) : png
  }
  const assets = 'ios/Craterfall/Assets.xcassets'
  out(`${assets}/AppIcon.appiconset/icon-1024.png`, await render(art['app-icon.svg'], 1024, true))
  out(`${assets}/LaunchLogo.imageset/logo.png`, await render(art['launch.svg'], 720))
  out('public/apple-touch-icon.png', await render(art['app-icon.svg'], 180, true))
  out('public/icon-192.png', await render(icon({ round: 220 }), 192))
  out('public/icon-512.png', await render(icon({ round: 220 }), 512))
  out('public/icon-maskable-512.png', await render(icon({ scale: 0.8 }), 512, true))
  out('public/social.png', await render(art['social.svg'], 1200, true))
  const sizes = []
  for (const s of [16, 32, 48]) sizes.push([s, await render(art['favicon.svg'], s)])
  out('public/favicon.ico', ico(sizes))
  await browser.close()
}
console.log('Brand assets written.')
